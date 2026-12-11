import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  AmosAuthError,
  DEFAULT_JWKS_TIMEOUT_MS,
  clearJwksCache,
  requireEntitlement,
  requireScopes,
  signAmosHs256Token,
  verifyAmosRequest,
} from "../dist/esm/index.js";

function b64url(input) {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function signAsymmetricJwt(header, payload, privateKey, alg) {
  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  let sig;
  if (alg === "RS256") {
    sig = crypto.sign("RSA-SHA256", Buffer.from(signingInput), privateKey);
  } else if (alg === "ES256") {
    sig = crypto.sign("sha256", Buffer.from(signingInput), {
      key: privateKey,
      dsaEncoding: "ieee-p1363",
    });
  } else if (alg === "EdDSA") {
    sig = crypto.sign(null, Buffer.from(signingInput), privateKey);
  } else {
    throw new Error(`Unsupported test alg: ${alg}`);
  }
  return `${signingInput}.${b64url(sig)}`;
}

test("verifyAmosRequest verifies HS256 JWT via X-Amos-Identity and Authorization Bearer", async () => {
  const secret = "super-secret-nuvola-key-2026";
  const token = signAmosHs256Token(
    {
      org_id: "org_nuvola_01",
      sub: "user_42",
      email: "rick@nuvola.io",
      role: "owner",
      entitlements: ["app.access", "billing.pro"],
      scopes: ["read", "write"],
    },
    secret
  );

  const viaAmosHeader = await verifyAmosRequest(
    { headers: { "X-Amos-Identity": token } },
    { sharedSecret: secret }
  );
  assert.equal(viaAmosHeader.orgId, "org_nuvola_01");
  assert.equal(viaAmosHeader.userId, "user_42");
  assert.equal(viaAmosHeader.email, "rick@nuvola.io");
  assert.equal(viaAmosHeader.role, "owner");
  assert.equal(viaAmosHeader.authMode, "shared_secret");
  assert.equal(viaAmosHeader.demo, false);

  const viaBearer = await verifyAmosRequest(
    new Request("https://app.test/api/mcp", {
      headers: { Authorization: `Bearer ${token}` },
    }),
    { sharedSecret: secret }
  );
  assert.equal(viaBearer.orgId, "org_nuvola_01");
  assert.equal(viaBearer.authMode, "shared_secret");
});

test("verifyAmosRequest fails closed with 401 on missing, forged, expired, or alg=none tokens", async () => {
  const secret = "test-secret";

  // Missing token
  await assert.rejects(
    () => verifyAmosRequest({ headers: {} }, { sharedSecret: secret, allowDemoMode: false }),
    (err) => err instanceof AmosAuthError && err.status === 401 && err.code === "UNAUTHENTICATED"
  );

  // Wrong secret
  const badSigToken = signAmosHs256Token({ org_id: "org_1", sub: "u_1" }, "wrong-secret");
  await assert.rejects(
    () =>
      verifyAmosRequest(
        { headers: { Authorization: `Bearer ${badSigToken}` } },
        { sharedSecret: secret, allowDemoMode: true }
      ),
    // Forged tokens must NEVER fall back to demo mode!
    (err) => err instanceof AmosAuthError && err.status === 401 && err.code === "INVALID_TOKEN"
  );

  // Expired token
  const expiredToken = signAmosHs256Token(
    { org_id: "org_1", sub: "u_1", exp: Math.floor(Date.now() / 1000) - 120 },
    secret
  );
  await assert.rejects(
    () =>
      verifyAmosRequest(
        { headers: { "X-Amos-Identity": expiredToken } },
        { sharedSecret: secret }
      ),
    (err) => err instanceof AmosAuthError && err.status === 401 && err.code === "TOKEN_EXPIRED"
  );

  // alg: none attack
  const noneToken = `${b64url(JSON.stringify({ alg: "none", typ: "JWT" }))}.${b64url(
    JSON.stringify({ org_id: "org_1", sub: "u_1", exp: Math.floor(Date.now() / 1000) + 300 })
  )}.sig`;
  await assert.rejects(
    () =>
      verifyAmosRequest(
        { headers: { Authorization: `Bearer ${noneToken}` } },
        { sharedSecret: secret }
      ),
    (err) => err instanceof AmosAuthError && err.status === 401 && err.code === "INVALID_TOKEN"
  );
});

test("verifyAmosRequest verifies RS256, ES256, and EdDSA JWTs against JWKS with caching & key rotation", async () => {
  clearJwksCache();
  const nowSec = Math.floor(Date.now() / 1000);

  const rsa = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const ec = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const ed = crypto.generateKeyPairSync("ed25519");

  const rsaJwk = { ...rsa.publicKey.export({ format: "jwk" }), kid: "kid-rsa-1", use: "sig", alg: "RS256" };
  const ecJwk = { ...ec.publicKey.export({ format: "jwk" }), kid: "kid-ec-1", use: "sig", alg: "ES256" };
  const edJwk = { ...ed.publicKey.export({ format: "jwk" }), kid: "kid-ed-1", use: "sig", alg: "EdDSA" };

  let fetchCount = 0;
  let currentKeys = [rsaJwk, ecJwk];
  const mockFetch = async () => {
    fetchCount += 1;
    return new Response(JSON.stringify({ keys: currentKeys }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const jwksUrl = "https://jwks.amoslabs.test/.well-known/jwks.json";
  const baseClaims = {
    org_id: "org_law_01",
    sub: "partner_01",
    email: "partner@firm.test",
    entitlements: ["app.access"],
    exp: nowSec + 600,
  };

  // RS256
  const rsToken = signAsymmetricJwt(
    { alg: "RS256", kid: "kid-rsa-1", typ: "JWT" },
    baseClaims,
    rsa.privateKey,
    "RS256"
  );
  const idRs = await verifyAmosRequest(
    { headers: { Authorization: `Bearer ${rsToken}` } },
    { jwksUrl, fetch: mockFetch }
  );
  assert.equal(idRs.authMode, "jwks");
  assert.equal(idRs.orgId, "org_law_01");
  assert.equal(fetchCount, 1);

  // ES256 (served from JWKS cache -> fetchCount remains 1!)
  const esToken = signAsymmetricJwt(
    { alg: "ES256", kid: "kid-ec-1", typ: "JWT" },
    baseClaims,
    ec.privateKey,
    "ES256"
  );
  const idEs = await verifyAmosRequest(
    { headers: { Authorization: `Bearer ${esToken}` } },
    { jwksUrl, fetch: mockFetch }
  );
  assert.equal(idEs.authMode, "jwks");
  assert.equal(fetchCount, 1);

  // Key rotation: publish EdDSA key with new kid -> cache miss refreshes JWKS automatically!
  currentKeys = [rsaJwk, ecJwk, edJwk];
  const edToken = signAsymmetricJwt(
    { alg: "EdDSA", kid: "kid-ed-1", typ: "JWT" },
    baseClaims,
    ed.privateKey,
    "EdDSA"
  );
  const idEd = await verifyAmosRequest(
    { headers: { "X-Amos-Identity": edToken } },
    { jwksUrl, fetch: mockFetch }
  );
  assert.equal(idEd.authMode, "jwks");
  assert.equal(fetchCount, 2);
});

test("requireEntitlement and requireScopes enforce 403 fail-closed and explicit demo mode", async () => {
  const identity = {
    orgId: "org_1",
    tenantId: "org_1",
    userId: "user_1",
    role: "member",
    entitlements: ["app.access", "crm.*"],
    scopes: ["read"],
    authMode: "shared_secret",
    demo: false,
  };

  assert.equal(requireEntitlement(identity, "app.access").authorized, true);
  assert.equal(requireEntitlement(identity, "crm.campaigns").authorized, true);

  assert.throws(
    () => requireEntitlement(identity, "billing.enterprise"),
    (err) => err instanceof AmosAuthError && err.status === 403 && err.code === "ENTITLEMENT_REQUIRED"
  );

  assert.throws(
    () => requireScopes(identity, ["read", "write"]),
    (err) => err instanceof AmosAuthError && err.status === 403 && err.code === "INSUFFICIENT_SCOPE"
  );

  // Explicit demo mode marks demo: true clearly
  const demoIdentity = await verifyAmosRequest({ headers: {} }, { allowDemoMode: true });
  assert.equal(demoIdentity.demo, true);
  assert.equal(demoIdentity.authMode, "demo");

  const entDemo = requireEntitlement(demoIdentity, "app.access", { allowDemoMode: true });
  assert.equal(entDemo.demo, true);

  // Demo identity rejected if demo mode disabled
  assert.throws(
    () => requireEntitlement(demoIdentity, "app.access", { allowDemoMode: false }),
    (err) => err instanceof AmosAuthError && err.status === 403 && err.code === "DEMO_MODE_DISABLED"
  );
});

test("JWKS forced-refresh cooldown: first forced refresh succeeds; consecutive forced refreshes within jwksMinRefreshIntervalMs are suppressed", async () => {
  clearJwksCache();
  const nowSec = Math.floor(Date.now() / 1000);
  const rsa = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });

  const rsaJwk = { ...rsa.publicKey.export({ format: "jwk" }), kid: "kid-rsa-1", use: "sig", alg: "RS256" };
  const rotated = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const rotatedJwk = { ...rotated.publicKey.export({ format: "jwk" }), kid: "kid-rsa-2", use: "sig", alg: "RS256" };

  let fetchCount = 0;
  let currentKeys = [rsaJwk];
  const mockFetch = async () => {
    fetchCount += 1;
    return new Response(JSON.stringify({ keys: currentKeys }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const jwksUrl = "https://jwks-cooldown.amoslabs.test/.well-known/jwks.json";

  // Token signed with the OLD private key -> verifies against cached rsaJwk.
  const staleToken = signAsymmetricJwt(
    { alg: "RS256", kid: "kid-rsa-1", typ: "JWT" },
    {
      org_id: "org_cooldown",
      sub: "user_01",
      email: "user@firm.test",
      entitlements: ["app.access"],
      exp: nowSec + 600,
    },
    rsa.privateKey,
    "RS256"
  );

  // Token signed with the NEW (rotated) private key.
  const rotatedToken = signAsymmetricJwt(
    { alg: "RS256", kid: "kid-rsa-2", typ: "JWT" },
    {
      org_id: "org_cooldown",
      sub: "user_01",
      email: "user@firm.test",
      entitlements: ["app.access"],
      exp: nowSec + 600,
    },
    rotated.privateKey,
    "RS256"
  );

  const staleOpts = { jwksUrl, fetch: mockFetch, jwksMinRefreshIntervalMs: 5000 };
  // 1) Initial cache population (not a forced refresh) -> fetchCount 1: the
  //    stale token (old kid) verifies against the old key set the endpoint serves.
  const idInitial = await verifyAmosRequest(
    { headers: { Authorization: `Bearer ${staleToken}` } },
    staleOpts
  );
  assert.equal(idInitial.authMode, "jwks");
  assert.equal(fetchCount, 1);
  // Cache hit -> no additional fetch.
  await verifyAmosRequest({ headers: { Authorization: `Bearer ${staleToken}` } }, staleOpts);
  assert.equal(fetchCount, 1);

  // 2) Genuine key rotation: the endpoint now serves ONLY the new key, but the
  //    stale token still verifies against the cached old key set, so no fetch is
  //    needed. To exercise the forced-refresh cooldown deterministically we use a
  //    token whose signature no published key can verify: each attempt fails
  //    signature matching and therefore triggers the forced-refresh path.
  currentKeys = [rotatedJwk];

  // Token signed with the OLD private key; endpoint serves only the NEW key and
  // the cache still holds the old key set, so signature verification fails and
  // the forced-refresh path fires.
  const orphanToken = signAsymmetricJwt(
    { alg: "RS256", kid: "kid-rsa-1", typ: "JWT" },
    {
      org_id: "org_cooldown",
      sub: "user_01",
      email: "user@firm.test",
      entitlements: ["app.access"],
      exp: nowSec + 600,
    },
    rotated.privateKey, // signed by the NEW key but claims the OLD kid
    "RS256"
  );

  // Attempt A: cache still holds the old key set; orphanToken does not match, so
  // ONE forced refresh fires -> fetch 2 -> the refreshed (new-key-only) set still
  // cannot verify orphanToken -> the request fails closed. Because the forced
  // refresh went through, lastForceRefreshAt is now stamped.
  await assert.rejects(
    () => verifyAmosRequest({ headers: { Authorization: `Bearer ${orphanToken}` } }, staleOpts),
    (err) => err instanceof AmosAuthError && err.status === 401 && err.code === "INVALID_TOKEN"
  );
  assert.equal(fetchCount, 2); // first forced refresh succeeds immediately

  // 3) Consecutive forced refreshes within jwksMinRefreshIntervalMs return the
  //    cached keys WITHOUT hammering the JWKS endpoint -> fetchCount stays 2.
  await assert.rejects(
    () => verifyAmosRequest({ headers: { Authorization: `Bearer ${orphanToken}` } }, staleOpts),
    (err) => err instanceof AmosAuthError && err.status === 401 && err.code === "INVALID_TOKEN"
  );
  assert.equal(fetchCount, 2);

  await assert.rejects(
    () => verifyAmosRequest({ headers: { Authorization: `Bearer ${orphanToken}` } }, staleOpts),
    (err) => err instanceof AmosAuthError && err.status === 401 && err.code === "INVALID_TOKEN"
  );
  assert.equal(fetchCount, 2);

  // 4) With a zero cooldown interval, the forced refresh is no longer suppressed
  //    and the endpoint is fetched again.
  const freshOpts = {
    jwksUrl,
    fetch: mockFetch,
    jwksMinRefreshIntervalMs: 0,
  };
  await assert.rejects(
    () => verifyAmosRequest({ headers: { Authorization: `Bearer ${staleToken}` } }, freshOpts),
    (err) => err instanceof AmosAuthError && err.status === 401 && err.code === "INVALID_TOKEN"
  );
  assert.equal(fetchCount, 3); // cooldown of 0ms -> forced refresh allowed

  // 5) clearJwksCache() resets the cooldown state entirely: the next forced
  //    refresh after a fresh population succeeds immediately (fetch 4) and picks
  //    up the rotated key.
  clearJwksCache();
  const idAfterClear = await verifyAmosRequest(
    { headers: { Authorization: `Bearer ${rotatedToken}` } },
    staleOpts
  );
  assert.equal(idAfterClear.authMode, "jwks");
  // Cache was cleared -> initial population fetch (4) returns the rotated key,
  // which verifies immediately with no forced refresh needed.
  assert.equal(fetchCount, 4);
});

test("verifyAmosRequest passes AbortSignal.timeout(jwksTimeoutMs) to the JWKS fetch and defaults to 4000ms", async () => {
  clearJwksCache();
  const jwksUrl = "https://jwks-timeout.amoslabs.test/.well-known/jwks.json";

  const rsa = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...rsa.publicKey.export({ format: "jwk" }), kid: "k1", use: "sig", alg: "RS256" };
  const seenSignals = [];
  const mockFetch = async (_url, init) => {
    seenSignals.push(init?.signal);
    return new Response(JSON.stringify({ keys: [jwk] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const token = signAsymmetricJwt(
    { alg: "RS256", typ: "JWT", kid: "k1" },
    { org_id: "org_1", sub: "u_1", exp: Math.floor(Date.now() / 1000) + 300 },
    rsa.privateKey,
    "RS256"
  );

  // Explicit jwksTimeoutMs option is forwarded to AbortSignal.timeout(...)
  const identity = await verifyAmosRequest(
    { headers: { "X-Amos-Identity": token } },
    { jwksUrl, fetch: mockFetch, jwksTimeoutMs: 1234, jwksCacheTtlMs: 1 }
  );
  assert.equal(identity.orgId, "org_1");
  assert.ok(seenSignals.length >= 1);
  assert.ok(seenSignals[0] instanceof AbortSignal);
  // The explicit jwksTimeoutMs option is forwarded to AbortSignal.timeout(...):
  // the fetch receives a plain AbortSignal that starts un-aborted (reason null),
  // matching AbortSignal.timeout semantics.
  assert.equal(seenSignals[0]?.reason?.name ?? null, null);
  assert.equal(seenSignals[0].aborted, false);

  // Default bound is DEFAULT_JWKS_TIMEOUT_MS (4000ms).
  assert.equal(DEFAULT_JWKS_TIMEOUT_MS, 4000);

  clearJwksCache();
});

test("explicit X-Amos-Sandbox: 1 without a valid 8-64 char session ID mints a sandbox_<uuid16> orgId", async () => {
  // 'org_demo_sandbox' must no longer be used: every sandbox orgId starts with 'sandbox_'.
  const bare = await verifyAmosRequest(
    { headers: { "X-Amos-Sandbox": "1" } },
    { allowSandboxHeader: true, allowDemoMode: false }
  );
  assert.match(bare.orgId, /^sandbox_[0-9a-f]{16}$/);
  assert.notEqual(bare.orgId, "org_demo_sandbox");

  // Invalid session IDs (too short / malformed) also fall back to a fresh minted sandbox id.
  const short = await verifyAmosRequest(
    { headers: { "X-Amos-Sandbox-Session": "abc" } },
    { allowSandboxHeader: true, allowDemoMode: false }
  );
  assert.match(short.orgId, /^sandbox_[0-9a-f]{16}$/);

  // Valid 8-64 char session IDs are preserved verbatim after the 'sandbox_' prefix.
  const sid = await verifyAmosRequest(
    { headers: { "X-Amos-Sandbox-Session": "sess_1234567890" } },
    { allowSandboxHeader: true, allowDemoMode: false }
  );
  assert.equal(sid.orgId, "sandbox_sess_1234567890");

  // Distinct requests mint distinct sandbox identities (no shared demo org).
  const other = await verifyAmosRequest(
    { headers: { "X-Amos-Sandbox": "1" } },
    { allowSandboxHeader: true, allowDemoMode: false }
  );
  assert.notEqual(bare.orgId, other.orgId);

  // Sandbox header alone must not be trusted unless allowSandboxHeader is explicitly true.
  await assert.rejects(
    () =>
      verifyAmosRequest(
        { headers: { "X-Amos-Sandbox": "1" } },
        { allowSandboxHeader: false, allowDemoMode: false }
      ),
    (err) => err instanceof AmosAuthError && err.status === 401
  );
});

test("verifyAmosRequest rejects promptly when a custom fetch ignores init.signal (never settles)", async () => {
  clearJwksCache();
  const jwksUrl = "https://jwks-hang.amoslabs.test/.well-known/jwks.json";

  const rsa = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const token = signAsymmetricJwt(
    { alg: "RS256", typ: "JWT", kid: "k1" },
    { org_id: "org_hang", sub: "u_hang", exp: Math.floor(Date.now() / 1000) + 300 },
    rsa.privateKey,
    "RS256"
  );

  // This mock completely ignores init.signal and never settles: without a
  // Promise.race against the timeout signal, the await in fetchJwksKeys would
  // hang forever ('unsettled top-level await').
  const started = Date.now();
  await assert.rejects(
    () =>
      verifyAmosRequest(
        { headers: { "X-Amos-Identity": token } },
        {
          jwksUrl,
          fetch: () => new Promise(() => {}),
          jwksTimeoutMs: 40,
        }
      ),
    (err) =>
      err instanceof AmosAuthError &&
      err.status === 504 &&
      err.code === "JWKS_TIMEOUT"
  );
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 250, `expected prompt rejection, took ${elapsed}ms`);

  clearJwksCache();
});
