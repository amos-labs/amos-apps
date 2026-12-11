import crypto from "node:crypto";

export const DEFAULT_AMOS_JWKS_URL =
  "https://app.amoslabs.com/.well-known/amos-app-auth/jwks.json";
export const DEFAULT_JWKS_CACHE_TTL_MS = 5 * 60 * 1000;
/** Minimum interval (ms) between forced JWKS refreshes (signature-miss rotation refreshes). */
export const DEFAULT_JWKS_MIN_REFRESH_INTERVAL_MS = 5 * 1000;
/** Timeout (ms) applied to remote JWKS fetches so a slow endpoint cannot hang requests. */
export const DEFAULT_JWKS_TIMEOUT_MS = 4000;

export type AmosAuthMode = "jwks" | "shared_secret" | "demo";

export interface AmosIdentity {
  orgId: string;
  tenantId: string;
  userId: string;
  email?: string;
  role: string;
  entitlements: string[];
  scopes: string[];
  authMode: AmosAuthMode;
  demo: boolean;
  tokenClaims?: Record<string, unknown>;
}

export interface JwkKey extends Record<string, unknown> {
  kty: string;
  kid?: string;
  use?: string;
  alg?: string;
  n?: string;
  e?: string;
  crv?: string;
  x?: string;
  y?: string;
}

export interface JwksDocument {
  keys: JwkKey[];
}

export interface RequestLike {
  headers:
    | Headers
    | Record<string, string | string[] | undefined>
    | { get(name: string): string | null | undefined };
}

export interface VerifyAmosRequestOptions {
  /** JWKS endpoint URL. Defaults to process.env.AMOS_JWKS_URL or https://app.amoslabs.com/.well-known/amos-app-auth/jwks.json */
  jwksUrl?: string;
  /** Optional static JWKS document (skips network fetch when provided; ideal for tests or air-gapped verification). */
  jwks?: JwksDocument;
  /** Cache TTL in milliseconds for remote JWKS fetches (default 300000 = 5 minutes). */
  jwksCacheTtlMs?: number;
  /**
   * Minimum interval in milliseconds between forced JWKS refreshes (default 5000).
   * Forced refreshes (triggered by signature mismatch / key rotation) that arrive within
   * this cooldown return the cached keys instead of hammering the JWKS endpoint.
   * The first forced refresh after cache population always succeeds immediately.
   */
  jwksMinRefreshIntervalMs?: number;
  /**
   * Timeout in milliseconds for remote JWKS fetches (default 4000).
   * The fetch is bounded by AbortSignal.timeout(jwksTimeoutMs); exceeding it aborts with a DOMException named 'TimeoutError'.
   */
  jwksTimeoutMs?: number;
  /** Shared HS256 secret for Nuvola / service-to-service calls. Defaults to process.env.AMOS_APP_SHARED_SECRET. */
  sharedSecret?: string;
  /** Expected JWT `iss` claim if enforced. */
  issuer?: string;
  /** Expected JWT `aud` claim if enforced. */
  audience?: string;
  /** Allowed clock skew in seconds for `exp` / `nbf` validation (default 30). */
  clockToleranceSec?: number;
  /** Require `exp` claim on JWTs (default true). */
  requireExp?: boolean;
  /**
   * Explicitly allow preview sandbox demo mode when no credentials are sent.
   * Defaults to `process.env.AMOS_DEMO_MODE === "1"`.
   * Invalid or expired tokens are ALWAYS rejected with 401 even when demo mode is enabled.
   */
  allowDemoMode?: boolean;
  /**
   * Allow explicit `X-Amos-Sandbox: 1` or `X-Amos-Sandbox-Session: <uuid>` header to run in isolated sandbox mode
   * (useful for explicit sandbox MCP tool testing while keeping default unauthenticated MCP writes fail-closed).
   */
  allowSandboxHeader?: boolean;
  /** Org ID assigned in explicit demo mode. */
  demoOrgId?: string;
  /** User ID assigned in explicit demo mode. */
  demoUserId?: string;
  /** Entitlements assigned in explicit demo mode. */
  demoEntitlements?: string[];
  /** Custom fetch implementation for JWKS retrieval (primarily for testing). */
  fetch?: typeof globalThis.fetch;
}

export interface EntitlementResult {
  authorized: true;
  entitlement: string;
  demo: boolean;
  identity: AmosIdentity;
}

export type AmosAuthErrorCode =
  | "UNAUTHENTICATED"
  | "INVALID_TOKEN"
  | "TOKEN_EXPIRED"
  | "TOKEN_NOT_ACTIVE"
  | "ENTITLEMENT_REQUIRED"
  | "INSUFFICIENT_SCOPE"
  | "DEMO_MODE_DISABLED"
  | "JWKS_ERROR"
  | "JWKS_TIMEOUT";

export class AmosAuthError extends Error {
  readonly status: 401 | 403 | 504;
  readonly code: AmosAuthErrorCode;

  constructor(status: 401 | 403 | 504, code: AmosAuthErrorCode, message: string) {
    super(message);
    this.name = "AmosAuthError";
    this.status = status;
    this.code = code;
  }

  toResponse(): Response {
    return Response.json(
      {
        ok: false,
        error: {
          code: this.code,
          message: this.message,
        },
      },
      { status: this.status }
    );
  }
}

interface CachedJwks {
  keys: JwkKey[];
  expiresAt: number;
  /** Timestamp of the most recent forced refresh, tracked ONLY when forceRefresh === true. */
  lastForceRefreshAt: number | null;
}

const jwksCache = new Map<string, CachedJwks>();

export function clearJwksCache(): void {
  // Reset all cache state including the forced-refresh cooldown so a fresh
  // forced refresh is allowed immediately after clearing.
  jwksCache.clear();
}

function getHeader(req: RequestLike, name: string): string | null {
  const headers = req?.headers;
  if (!headers) return null;

  if (typeof (headers as Headers).get === "function") {
    const val = (headers as Headers).get(name);
    return typeof val === "string" && val.trim().length > 0 ? val.trim() : null;
  }

  const record = headers as Record<string, string | string[] | undefined>;
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(record)) {
    if (key.toLowerCase() === target) {
      if (Array.isArray(value)) {
        const first = value[0];
        return typeof first === "string" && first.trim().length > 0 ? first.trim() : null;
      }
      return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
    }
  }
  return null;
}

function extractToken(req: RequestLike): string | null {
  const amosHeader = getHeader(req, "x-amos-identity");
  if (amosHeader) {
    if (amosHeader.toLowerCase().startsWith("bearer ")) {
      return amosHeader.slice(7).trim() || null;
    }
    return amosHeader;
  }

  const authHeader = getHeader(req, "authorization");
  if (authHeader) {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader);
    if (match && match[1].trim().length > 0) {
      return match[1].trim();
    }
    throw new AmosAuthError(
      401,
      "INVALID_TOKEN",
      "Authorization header must use 'Bearer <token>' format"
    );
  }

  return null;
}

function base64UrlDecode(segment: string): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) {
    throw new AmosAuthError(401, "INVALID_TOKEN", "Malformed base64url segment in JWT");
  }
  const padLen = (4 - (segment.length % 4)) % 4;
  const padded = segment.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(padLen);
  return Buffer.from(padded, "base64");
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

interface ParsedJwt {
  header: { alg?: string; kid?: string; typ?: string; [key: string]: unknown };
  payload: Record<string, unknown>;
  signingInput: string;
  signature: Buffer;
}

function parseJwt(token: string): ParsedJwt {
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((p) => p.length === 0)) {
    throw new AmosAuthError(401, "INVALID_TOKEN", "Malformed JWT: expected 3 dot-separated segments");
  }

  let header: ParsedJwt["header"];
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(base64UrlDecode(parts[0]).toString("utf8")) as ParsedJwt["header"];
    payload = JSON.parse(base64UrlDecode(parts[1]).toString("utf8")) as Record<string, unknown>;
  } catch {
    throw new AmosAuthError(401, "INVALID_TOKEN", "Malformed JWT: header or payload is not valid JSON");
  }

  if (!header || typeof header !== "object" || typeof header.alg !== "string") {
    throw new AmosAuthError(401, "INVALID_TOKEN", "JWT header missing 'alg'");
  }

  if (header.alg.toLowerCase() === "none") {
    throw new AmosAuthError(401, "INVALID_TOKEN", "Unsigned JWT algorithm 'none' is forbidden");
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new AmosAuthError(401, "INVALID_TOKEN", "JWT payload must be a JSON object");
  }

  return {
    header,
    payload,
    signingInput: `${parts[0]}.${parts[1]}`,
    signature: base64UrlDecode(parts[2]),
  };
}

function verifyHs256(signingInput: string, signature: Buffer, secret: string): boolean {
  const expected = crypto.createHmac("sha256", secret).update(signingInput, "utf8").digest();
  if (expected.length !== signature.length) {
    return false;
  }
  return crypto.timingSafeEqual(expected, signature);
}

const ASYMMETRIC_ALGS = new Set([
  "RS256",
  "RS384",
  "RS512",
  "ES256",
  "ES384",
  "ES512",
  "EdDSA",
]);

function verifyWithJwk(alg: string, signingInput: string, signature: Buffer, jwk: JwkKey): boolean {
  const data = Buffer.from(signingInput, "utf8");
  let keyObj: crypto.KeyObject;
  try {
    keyObj = crypto.createPublicKey({
      key: jwk as unknown as crypto.JsonWebKey,
      format: "jwk",
    });
  } catch {
    return false;
  }

  if (alg === "RS256" || alg === "RS384" || alg === "RS512") {
    const digest = alg === "RS256" ? "RSA-SHA256" : alg === "RS384" ? "RSA-SHA384" : "RSA-SHA512";
    return crypto.verify(digest, data, keyObj, signature);
  }

  if (alg === "ES256" || alg === "ES384" || alg === "ES512") {
    const digest = alg === "ES256" ? "sha256" : alg === "ES384" ? "sha384" : "sha512";
    return crypto.verify(digest, data, { key: keyObj, dsaEncoding: "ieee-p1363" }, signature);
  }

  if (alg === "EdDSA") {
    return crypto.verify(null, data, keyObj, signature);
  }

  return false;
}

function jwkMatchesAlg(jwk: JwkKey, alg: string): boolean {
  if (jwk.use && jwk.use !== "sig") return false;
  if (jwk.alg && jwk.alg !== alg) return false;
  if (alg.startsWith("RS") && jwk.kty !== "RSA") return false;
  if (alg.startsWith("ES") && jwk.kty !== "EC") return false;
  if (alg === "EdDSA" && jwk.kty !== "OKP") return false;
  return true;
}

async function fetchJwksKeys(
  jwksUrl: string,
  ttlMs: number,
  forceRefresh: boolean,
  fetchImpl: typeof globalThis.fetch,
  minRefreshIntervalMs: number = DEFAULT_JWKS_MIN_REFRESH_INTERVAL_MS,
  timeoutMs: number = DEFAULT_JWKS_TIMEOUT_MS
): Promise<JwkKey[]> {
  const now = Date.now();
  const cached = jwksCache.get(jwksUrl);
  if (!forceRefresh && cached && cached.expiresAt > now) {
    return cached.keys;
  }

  if (forceRefresh && cached) {
    // Forced-refresh cooldown: only forced refreshes update `lastForceRefreshAt`,
    // so the first forced refresh (e.g. genuine key rotation) always goes through.
    // Consecutive forced refreshes within `minRefreshIntervalMs` return the cached
    // keys instead of hammering the JWKS endpoint.
    if (
      cached.lastForceRefreshAt !== null &&
      now - cached.lastForceRefreshAt < minRefreshIntervalMs
    ) {
      return cached.keys;
    }
    cached.lastForceRefreshAt = now;
  }

  let res: Response;
  let doc: Partial<JwksDocument>;
  // Bound the JWKS fetch with AbortSignal.timeout(jwksTimeoutMs). The signal
  // starts un-aborted (reason null, aborted false); when the bound is exceeded
  // it aborts with a DOMException named 'TimeoutError'.
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  // A caller-provided fetchImpl may ignore init.signal (e.g. a test mock like
  // `() => new Promise(() => {})`), which would otherwise hang this await forever.
  // RACE the fetch and res.json() against the timeout signal's abort event so the
  // operation always settles within timeoutMs. The listener is removed in `finally`
  // so a fast response does not keep the timer/abort listener on the event loop.
  let onAbort: (() => void) | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    onAbort = () =>
      reject(
        timeoutSignal.reason instanceof Error
          ? timeoutSignal.reason
          : new Error("AMOS JWKS fetch timed out")
      );
    if (timeoutSignal.aborted) {
      onAbort();
    } else {
      timeoutSignal.addEventListener("abort", onAbort, { once: true });
    }
  });
  try {
    try {
      res = await Promise.race([
        fetchImpl(jwksUrl, {
          method: "GET",
          headers: { Accept: "application/json" },
          signal: timeoutSignal,
        }),
        timeoutPromise,
      ]);
      // Check res.ok BEFORE parsing: a non-OK plain-text body (e.g. an HTML or
      // "Service Unavailable" error page) must surface as an HTTP <status>
      // error, not a JSON parse SyntaxError from res.json().
      if (!res.ok) {
        throw new AmosAuthError(
          401,
          "JWKS_ERROR",
          `AMOS JWKS endpoint ${jwksUrl} returned HTTP ${res.status}`
        );
      }
      doc = (await Promise.race([res.json(), timeoutPromise])) as Partial<JwksDocument>;
    } finally {
      if (onAbort) {
        timeoutSignal.removeEventListener("abort", onAbort);
      }
    }
  } catch (err) {
    // AmosAuthError (e.g. the !res.ok HTTP status error above) is already a
    // typed error with its own status/code; rethrow it untouched.
    if (err instanceof AmosAuthError) {
      throw err;
    }
    const cause = timeoutSignal.aborted ? timeoutSignal.reason : undefined;
    const aborted = cause?.name === "TimeoutError";
    throw new AmosAuthError(
      aborted ? 504 : 401,
      aborted ? "JWKS_TIMEOUT" : "JWKS_ERROR",
      aborted
        ? `AMOS JWKS fetch from ${jwksUrl} timed out after ${timeoutMs}ms`
        : `Failed to fetch AMOS JWKS from ${jwksUrl}: ${err instanceof Error ? err.message : "network error"}`
    );
  }

  if (!doc || !Array.isArray(doc.keys)) {
    throw new AmosAuthError(401, "JWKS_ERROR", "AMOS JWKS response missing 'keys' array");
  }

  jwksCache.set(jwksUrl, {
    keys: doc.keys,
    expiresAt: now + ttlMs,
    // Only forced refreshes stamp the cooldown; initial cache population leaves it null.
    lastForceRefreshAt: forceRefresh ? now : null,
  });

  return doc.keys;
}

function normalizeEntitlements(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
  }
  if (raw && typeof raw === "object") {
    return Object.entries(raw as Record<string, unknown>)
      .filter(([, enabled]) => enabled === true || enabled === "active")
      .map(([key]) => key);
  }
  return [];
}

function normalizeScopes(claims: Record<string, unknown>): string[] {
  if (Array.isArray(claims.scopes)) {
    return claims.scopes.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
  }
  if (typeof claims.scope === "string" && claims.scope.trim().length > 0) {
    return claims.scope
      .trim()
      .split(/\s+/)
      .filter(Boolean);
  }
  return [];
}

function validateClaims(payload: Record<string, unknown>, opts: VerifyAmosRequestOptions): void {
  const nowSec = Math.floor(Date.now() / 1000);
  const tolerance = opts.clockToleranceSec ?? 30;
  const requireExp = opts.requireExp ?? true;

  if (payload.exp !== undefined) {
    if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
      throw new AmosAuthError(401, "INVALID_TOKEN", "JWT 'exp' claim must be a number");
    }
    if (nowSec >= payload.exp + tolerance) {
      throw new AmosAuthError(401, "TOKEN_EXPIRED", "AMOS identity token has expired");
    }
  } else if (requireExp) {
    throw new AmosAuthError(401, "INVALID_TOKEN", "AMOS identity token missing required 'exp' claim");
  }

  if (payload.nbf !== undefined) {
    if (typeof payload.nbf !== "number" || !Number.isFinite(payload.nbf)) {
      throw new AmosAuthError(401, "INVALID_TOKEN", "JWT 'nbf' claim must be a number");
    }
    if (nowSec + tolerance < payload.nbf) {
      throw new AmosAuthError(401, "TOKEN_NOT_ACTIVE", "AMOS identity token is not yet valid (nbf)");
    }
  }

  if (opts.issuer && payload.iss !== opts.issuer) {
    throw new AmosAuthError(401, "INVALID_TOKEN", "JWT 'iss' claim does not match expected issuer");
  }

  if (opts.audience) {
    const aud = payload.aud;
    const ok =
      aud === opts.audience || (Array.isArray(aud) && aud.includes(opts.audience));
    if (!ok) {
      throw new AmosAuthError(
        401,
        "INVALID_TOKEN",
        "JWT 'aud' claim does not match expected audience"
      );
    }
  }
}

function claimsToIdentity(
  payload: Record<string, unknown>,
  authMode: "jwks" | "shared_secret"
): AmosIdentity {
  const orgRaw =
    payload.org_id ??
    payload.orgId ??
    payload.organization_id ??
    payload.tenant_id ??
    payload.tenantId;
  const orgId = typeof orgRaw === "string" && orgRaw.trim().length > 0 ? orgRaw.trim() : "";
  if (!orgId) {
    throw new AmosAuthError(
      401,
      "INVALID_TOKEN",
      "AMOS identity token missing org_id / tenant_id claim"
    );
  }

  const tenantRaw = payload.tenant_id ?? payload.tenantId ?? orgId;
  const tenantId =
    typeof tenantRaw === "string" && tenantRaw.trim().length > 0 ? tenantRaw.trim() : orgId;

  const userRaw = payload.user_id ?? payload.userId ?? payload.sub;
  const userId = typeof userRaw === "string" && userRaw.trim().length > 0 ? userRaw.trim() : "";
  if (!userId) {
    throw new AmosAuthError(
      401,
      "INVALID_TOKEN",
      "AMOS identity token missing sub / user_id claim"
    );
  }

  const email =
    typeof payload.email === "string" && payload.email.trim().length > 0
      ? payload.email.trim()
      : undefined;

  const role =
    typeof payload.role === "string" && payload.role.trim().length > 0
      ? payload.role.trim()
      : "member";

  return {
    orgId,
    tenantId,
    userId,
    email,
    role,
    entitlements: normalizeEntitlements(payload.entitlements),
    scopes: normalizeScopes(payload),
    authMode,
    demo: false,
    tokenClaims: payload,
  };
}

/**
 * Verify an incoming HTTP request carrying `X-Amos-Identity` or `Authorization: Bearer <jwt>`.
 *
 * Supports:
 * - Asymmetric JWTs (RS256/RS384/RS512, ES256/ES384/ES512, EdDSA) verified against `AMOS_JWKS_URL` (cached with TTL)
 * - Symmetric HS256 JWTs verified against `AMOS_APP_SHARED_SECRET` (Nuvola / service-to-service fallback)
 * - Explicit opt-in preview sandbox mode (`AMOS_DEMO_MODE=1`) ONLY when no credentials are supplied
 *
 * Fails closed with HTTP 401 (`AmosAuthError`) by default.
 */
export async function verifyAmosRequest(
  req: RequestLike,
  opts: VerifyAmosRequestOptions = {}
): Promise<AmosIdentity> {
  const token = extractToken(req);

  const sandboxHeaderVal =
    opts.allowSandboxHeader !== false
      ? getHeader(req, "x-amos-sandbox-session") ?? getHeader(req, "x-amos-sandbox")
      : null;
  const explicitSandboxFlag =
    opts.allowSandboxHeader === true &&
    Boolean(
      sandboxHeaderVal &&
        sandboxHeaderVal !== "0" &&
        sandboxHeaderVal.toLowerCase() !== "false"
    );

  const demoModeEnabled =
    opts.allowDemoMode === true ||
    explicitSandboxFlag ||
    (opts.allowDemoMode !== false && process.env.AMOS_DEMO_MODE === "1");

  if (!token) {
    if (demoModeEnabled) {
      const cleanSid =
        sandboxHeaderVal && /^[A-Za-z0-9_-]{8,64}$/.test(sandboxHeaderVal)
          ? sandboxHeaderVal
          : null;
      const demoOrgId =
        opts.demoOrgId ??
        (cleanSid
          ? `sandbox_${cleanSid}`
          : `sandbox_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`);
      return {
        orgId: demoOrgId,
        tenantId: demoOrgId,
        userId: opts.demoUserId ?? "user_demo_sandbox",
        email: "demo@amoslabs.com",
        role: "demo_operator",
        entitlements: opts.demoEntitlements ?? ["app.access", "demo.sandbox"],
        scopes: ["read", "write"],
        authMode: "demo",
        demo: true,
      };
    }

    throw new AmosAuthError(
      401,
      "UNAUTHENTICATED",
      "Missing AMOS identity credentials. Provide 'X-Amos-Identity' or 'Authorization: Bearer <jwt>'."
    );
  }

  const parsed = parseJwt(token);
  const alg = parsed.header.alg as string;

  if (alg === "HS256") {
    const secret = opts.sharedSecret ?? process.env.AMOS_APP_SHARED_SECRET;
    if (!secret || secret.trim().length === 0) {
      throw new AmosAuthError(
        401,
        "INVALID_TOKEN",
        "HS256 token cannot be verified: AMOS_APP_SHARED_SECRET is not configured"
      );
    }

    if (!verifyHs256(parsed.signingInput, parsed.signature, secret)) {
      throw new AmosAuthError(401, "INVALID_TOKEN", "Invalid HS256 token signature");
    }

    validateClaims(parsed.payload, opts);
    return claimsToIdentity(parsed.payload, "shared_secret");
  }

  if (ASYMMETRIC_ALGS.has(alg)) {
    const jwksUrl = opts.jwksUrl ?? process.env.AMOS_JWKS_URL ?? DEFAULT_AMOS_JWKS_URL;
    const ttlMs = opts.jwksCacheTtlMs ?? DEFAULT_JWKS_CACHE_TTL_MS;
    const minRefreshMs =
      opts.jwksMinRefreshIntervalMs ?? DEFAULT_JWKS_MIN_REFRESH_INTERVAL_MS;
    const jwksTimeoutMs = opts.jwksTimeoutMs ?? DEFAULT_JWKS_TIMEOUT_MS;
    const fetchImpl = opts.fetch ?? globalThis.fetch;

    const tryKeys = (keys: JwkKey[]): boolean => {
      const candidates = keys.filter((k) => {
        if (parsed.header.kid && k.kid && k.kid !== parsed.header.kid) {
          return false;
        }
        return jwkMatchesAlg(k, alg);
      });

      const exactKidCandidates = parsed.header.kid
        ? candidates.filter((k) => k.kid === parsed.header.kid)
        : candidates;

      const listToCheck = exactKidCandidates.length > 0 ? exactKidCandidates : candidates;

      for (const jwk of listToCheck) {
        if (verifyWithJwk(alg, parsed.signingInput, parsed.signature, jwk)) {
          return true;
        }
      }
      return false;
    };

    let keys: JwkKey[];
    if (opts.jwks) {
      keys = opts.jwks.keys;
    } else {
      keys = await fetchJwksKeys(jwksUrl, ttlMs, false, fetchImpl, minRefreshMs, jwksTimeoutMs);
    }

    let verified = tryKeys(keys);

    // Key rotation resilience: on cache miss / signature mismatch with remote JWKS, refresh once
    // (subject to the forced-refresh cooldown so consecutive misses don't hammer the endpoint).
    if (!verified && !opts.jwks) {
      const freshKeys = await fetchJwksKeys(jwksUrl, ttlMs, true, fetchImpl, minRefreshMs, jwksTimeoutMs);
      verified = tryKeys(freshKeys);
    }

    if (!verified) {
      throw new AmosAuthError(
        401,
        "INVALID_TOKEN",
        `JWT signature verification failed against JWKS (${alg})`
      );
    }

    validateClaims(parsed.payload, opts);
    return claimsToIdentity(parsed.payload, "jwks");
  }

  throw new AmosAuthError(401, "INVALID_TOKEN", `Unsupported JWT algorithm: ${alg}`);
}

function entitlementMatches(granted: string[], requiredKey: string): boolean {
  for (const item of granted) {
    if (item === "*" || item === requiredKey) return true;
    if (item.endsWith(".*")) {
      const prefix = item.slice(0, -1);
      if (requiredKey.startsWith(prefix)) return true;
    }
  }
  return false;
}

/**
 * Enforce an active subscription entitlement on a verified `AmosIdentity`.
 * Throws HTTP 403 (`AmosAuthError`) when the required entitlement is missing.
 * Demo identities are only authorized when demo mode is explicitly active, and always report `demo: true`.
 */
export function requireEntitlement(
  identity: AmosIdentity,
  key = "app.access",
  opts: { allowDemoMode?: boolean } = {}
): EntitlementResult {
  if (identity.demo) {
    const demoModeEnabled =
      opts.allowDemoMode === true ||
      (opts.allowDemoMode !== false && process.env.AMOS_DEMO_MODE === "1");

    if (!demoModeEnabled) {
      throw new AmosAuthError(
        403,
        "DEMO_MODE_DISABLED",
        "Demo identity rejected because AMOS_DEMO_MODE=1 is not explicitly enabled"
      );
    }

    return {
      authorized: true,
      entitlement: key,
      demo: true,
      identity,
    };
  }

  if (!entitlementMatches(identity.entitlements, key)) {
    throw new AmosAuthError(
      403,
      "ENTITLEMENT_REQUIRED",
      `Active entitlement '${key}' is required for org '${identity.orgId}'`
    );
  }

  return {
    authorized: true,
    entitlement: key,
    demo: false,
    identity,
  };
}

/**
 * Enforce one or more required OAuth/MCP scopes on a verified `AmosIdentity`.
 */
export function requireScopes(identity: AmosIdentity, requiredScopes: string[]): void {
  if (requiredScopes.length === 0) return;
  if (identity.scopes.includes("*")) return;

  const missing = requiredScopes.filter((s) => !identity.scopes.includes(s));
  if (missing.length > 0) {
    throw new AmosAuthError(
      403,
      "INSUFFICIENT_SCOPE",
      `Missing required scope(s): ${missing.join(", ")}`
    );
  }
}

/**
 * Sign an HS256 AMOS identity JWT (utility for Nuvola / service-to-service callers and automated tests).
 */
export function signAmosHs256Token(
  claims: {
    org_id: string;
    tenant_id?: string;
    sub: string;
    email?: string;
    role?: string;
    entitlements?: string[];
    scopes?: string[];
    iss?: string;
    aud?: string | string[];
    exp?: number;
    nbf?: number;
    [key: string]: unknown;
  },
  secret: string,
  opts: { expiresInSec?: number; kid?: string } = {}
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header: Record<string, string> = { alg: "HS256", typ: "JWT" };
  if (opts.kid) header.kid = opts.kid;

  const payload: Record<string, unknown> = {
    iat: nowSec,
    exp: claims.exp ?? nowSec + (opts.expiresInSec ?? 3600),
    ...claims,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const sig = crypto.createHmac("sha256", secret).update(signingInput, "utf8").digest();
  return `${signingInput}.${base64UrlEncode(sig)}`;
}
