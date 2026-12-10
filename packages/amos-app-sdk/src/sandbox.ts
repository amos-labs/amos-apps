import crypto from "node:crypto";
import {
  requireEntitlement,
  verifyAmosRequest,
  type AmosIdentity,
  type RequestLike,
  type VerifyAmosRequestOptions,
} from "./auth.js";

export const AMOS_SANDBOX_COOKIE = "amos_sandbox_sid";
export const SANDBOX_ORG_PREFIX = "sandbox_";
export const DEFAULT_SANDBOX_MAX_SESSIONS = 250;
export const DEFAULT_SANDBOX_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
export const DEFAULT_SANDBOX_COOKIE_MAX_AGE_SEC = 2 * 60 * 60; // 2 hours

export type AmosSessionMode = "sandbox" | "authenticated";

export interface ForwardedAuthHeaders {
  authorization?: string;
  xAmosIdentity?: string;
}

export interface ResolvedAmosSession {
  mode: AmosSessionMode;
  identity: AmosIdentity | null;
  orgId: string;
  tenantId: string;
  actor: string;
  demo: boolean;
  sandboxSessionId: string | null;
  setCookieHeader: string | null;
  authHeaders: ForwardedAuthHeaders;
}

export interface ResolveAmosSessionOptions extends VerifyAmosRequestOptions {
  /** Entitlement required when authenticated credentials are present (default "app.access"). */
  requiredEntitlement?: string;
  /** Default actor name in isolated sandbox mode. */
  sandboxActor?: string;
  /** Cookie name override (defaults to "amos_sandbox_sid"). */
  cookieName?: string;
  /** Cookie max-age in seconds (default 7200 = 2 hours). */
  cookieMaxAgeSec?: number;
}

export interface SandboxLruOptions<TState> {
  maxSessions?: number;
  ttlMs?: number;
  now?: () => number;
  createInitialState?: (sessionId: string) => TState;
}

interface SandboxEntry<TState> {
  state: TState;
  createdAt: number;
  lastAccessedAt: number;
  expiresAt: number;
}

export interface SandboxLruStore<TState> {
  get(sessionId: string): TState | undefined;
  getOrCreate(sessionId: string, factory?: (sessionId: string) => TState): TState;
  set(sessionId: string, state: TState): TState;
  has(sessionId: string): boolean;
  delete(sessionId: string): boolean;
  clear(): void;
  pruneExpired(): number;
  size(): number;
  readonly maxSessions: number;
  readonly ttlMs: number;
}

export function isSandboxOrgId(orgId: string | null | undefined): boolean {
  return typeof orgId === "string" && orgId.startsWith(SANDBOX_ORG_PREFIX);
}

export function isValidSandboxSessionId(sid: string | null | undefined): sid is string {
  return typeof sid === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(sid);
}

function readHeader(req: RequestLike | null | undefined, name: string): string | null {
  const headers = req?.headers;
  if (!headers) return null;

  if (typeof (headers as Headers).get === "function") {
    const val = (headers as Headers).get(name);
    return typeof val === "string" && val.trim().length > 0 ? val.trim() : null;
  }

  const record = headers as Record<string, string | string[] | undefined>;
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(record)) {
    if (k.toLowerCase() === target) {
      if (Array.isArray(v)) {
        return typeof v[0] === "string" && v[0].trim().length > 0 ? v[0].trim() : null;
      }
      return typeof v === "string" && v.trim().length > 0 ? v.trim() : null;
    }
  }
  return null;
}

export function extractForwardAuthHeaders(
  req?: RequestLike | null
): ForwardedAuthHeaders {
  const authorization = readHeader(req, "authorization") ?? undefined;
  const xAmosIdentity = readHeader(req, "x-amos-identity") ?? undefined;
  return {
    ...(authorization ? { authorization } : {}),
    ...(xAmosIdentity ? { xAmosIdentity } : {}),
  };
}

export function parseCookieHeader(cookieHeader: string | null | undefined): Record<string, string> {
  if (!cookieHeader || typeof cookieHeader !== "string") return {};
  const out: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const rawVal = part.slice(eq + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

export function buildSandboxCookieHeader(
  sessionId: string,
  opts: { cookieName?: string; maxAgeSec?: number } = {}
): string {
  const cookieName = opts.cookieName ?? AMOS_SANDBOX_COOKIE;
  const maxAge = opts.maxAgeSec ?? DEFAULT_SANDBOX_COOKIE_MAX_AGE_SEC;
  return `${cookieName}=${encodeURIComponent(sessionId)}; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=${maxAge}`;
}

/**
 * Bounded in-memory LRU + TTL sandbox session store (default max 250 sessions, 2h TTL).
 * Eliminates cross-visitor RAM mutation leaks while bounding memory strictly.
 */
export function createSandboxLruStore<TState>(
  opts: SandboxLruOptions<TState> = {}
): SandboxLruStore<TState> {
  const maxSessions = Math.max(1, opts.maxSessions ?? DEFAULT_SANDBOX_MAX_SESSIONS);
  const ttlMs = Math.max(1_000, opts.ttlMs ?? DEFAULT_SANDBOX_TTL_MS);
  const nowFn = opts.now ?? Date.now;
  const entries = new Map<string, SandboxEntry<TState>>();

  function pruneExpired(): number {
    const now = nowFn();
    let pruned = 0;
    for (const [key, entry] of entries.entries()) {
      if (now >= entry.expiresAt) {
        entries.delete(key);
        pruned += 1;
      }
    }
    return pruned;
  }

  function touch(key: string, entry: SandboxEntry<TState>, now: number): TState {
    entries.delete(key);
    entry.lastAccessedAt = now;
    entry.expiresAt = now + ttlMs;
    entries.set(key, entry);
    return entry.state;
  }

  function evictIfNeeded(): void {
    pruneExpired();
    while (entries.size >= maxSessions) {
      const oldestKey = entries.keys().next().value;
      if (oldestKey === undefined) break;
      entries.delete(oldestKey);
    }
  }

  return {
    maxSessions,
    ttlMs,

    get(sessionId: string): TState | undefined {
      const now = nowFn();
      const entry = entries.get(sessionId);
      if (!entry) return undefined;
      if (now >= entry.expiresAt) {
        entries.delete(sessionId);
        return undefined;
      }
      return touch(sessionId, entry, now);
    },

    getOrCreate(sessionId: string, factory?: (sessionId: string) => TState): TState {
      const existing = this.get(sessionId);
      if (existing !== undefined) return existing;

      const builder = factory ?? opts.createInitialState;
      if (!builder) {
        throw new Error(`SandboxLruStore: no factory provided to initialize session '${sessionId}'`);
      }
      const state = builder(sessionId);
      return this.set(sessionId, state);
    },

    set(sessionId: string, state: TState): TState {
      const now = nowFn();
      if (entries.has(sessionId)) {
        entries.delete(sessionId);
      } else {
        evictIfNeeded();
      }
      entries.set(sessionId, {
        state,
        createdAt: now,
        lastAccessedAt: now,
        expiresAt: now + ttlMs,
      });
      return state;
    },

    has(sessionId: string): boolean {
      return this.get(sessionId) !== undefined;
    },

    delete(sessionId: string): boolean {
      return entries.delete(sessionId);
    },

    clear(): void {
      entries.clear();
    },

    pruneExpired,

    size(): number {
      pruneExpired();
      return entries.size;
    },
  };
}

/**
 * Resolve an incoming UI/API HTTP request into either:
 * - `"authenticated"` mode (when `X-Amos-Identity` or `Authorization: Bearer <jwt>` is present —
 *   strictly verified via JWKS/HS256 + required entitlement; invalid tokens ALWAYS fail closed with 401/403), OR
 * - `"sandbox"` mode (when no auth token is sent — isolated per `amos_sandbox_sid` HttpOnly cookie
 *   so public visitors never hit 401 and never mutate a shared global RAM object).
 */
export async function resolveAmosSession(
  request: RequestLike,
  opts: ResolveAmosSessionOptions = {}
): Promise<ResolvedAmosSession> {
  const authHeaders = extractForwardAuthHeaders(request);
  const hasAuth = Boolean(authHeaders.xAmosIdentity || authHeaders.authorization);

  if (hasAuth) {
    const identity = await verifyAmosRequest(request, {
      ...opts,
      allowDemoMode: false,
    });
    const entitlementKey = opts.requiredEntitlement ?? "app.access";
    requireEntitlement(identity, entitlementKey, { allowDemoMode: false });

    return {
      mode: identity.demo ? "sandbox" : "authenticated",
      identity,
      orgId: identity.orgId,
      tenantId: identity.tenantId,
      actor: identity.email ?? identity.userId,
      demo: identity.demo,
      sandboxSessionId: null,
      setCookieHeader: null,
      authHeaders,
    };
  }

  const cookieName = opts.cookieName ?? AMOS_SANDBOX_COOKIE;
  const cookies = parseCookieHeader(readHeader(request, "cookie"));
  const rawCookieSid = cookies[cookieName];
  const headerSid = readHeader(request, "x-amos-sandbox-session");

  const existingSid = isValidSandboxSessionId(rawCookieSid)
    ? rawCookieSid
    : isValidSandboxSessionId(headerSid)
      ? headerSid
      : null;

  const sid = existingSid ?? crypto.randomUUID();
  const needsSetCookie = !isValidSandboxSessionId(rawCookieSid);
  const setCookieHeader = needsSetCookie
    ? buildSandboxCookieHeader(sid, {
        cookieName,
        maxAgeSec: opts.cookieMaxAgeSec,
      })
    : null;

  const sandboxOrgId = `${SANDBOX_ORG_PREFIX}${sid}`;

  return {
    mode: "sandbox",
    identity: null,
    orgId: sandboxOrgId,
    tenantId: sandboxOrgId,
    actor: opts.sandboxActor ?? "sandbox-visitor@amoslabs.preview",
    demo: true,
    sandboxSessionId: sid,
    setCookieHeader,
    authHeaders: {},
  };
}

/**
 * Attach `Set-Cookie: amos_sandbox_sid=...` (when newly assigned) and `X-Amos-Session-Mode`
 * headers onto an outgoing `Response`.
 */
export function withSessionHeaders(
  response: Response,
  session: Pick<ResolvedAmosSession, "mode" | "setCookieHeader">
): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Amos-Session-Mode", session.mode);
  if (session.setCookieHeader) {
    headers.append("Set-Cookie", session.setCookieHeader);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Build a JSON `Response` carrying `"mode": "sandbox" | "authenticated"` and
 * the `amos_sandbox_sid` cookie header when running in an isolated public sandbox session.
 */
export function jsonWithSession(
  body: Record<string, unknown>,
  session: Pick<ResolvedAmosSession, "mode" | "setCookieHeader">,
  init: ResponseInit = {}
): Response {
  const headers = new Headers(init.headers);
  headers.set("X-Amos-Session-Mode", session.mode);
  if (session.setCookieHeader) {
    headers.append("Set-Cookie", session.setCookieHeader);
  }
  return Response.json(
    {
      mode: session.mode,
      ...body,
    },
    {
      ...init,
      headers,
    }
  );
}
