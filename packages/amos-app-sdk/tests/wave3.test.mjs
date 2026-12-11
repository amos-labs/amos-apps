import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  AMOS_SANDBOX_COOKIE,
  AmosAuthError,
  DEFAULT_AMOS_JWKS_URL,
  DEFAULT_AMOS_QWEN_MODEL,
  createAmosDb,
  createApprovalRequest,
  createMcpHandler,
  createSandboxLruStore,
  generateWithAmosQwen,
  getQualifiedProcedures,
  jsonWithSession,
  listReceipts,
  resolveAmosSession,
  resolveApprovalRequest,
  sha256Canonical,
  signAmosHs256Token,
  verifyOperationReceiptV2,
} from "../dist/esm/index.js";

test("DEFAULT_AMOS_JWKS_URL points to /.well-known/amos-app-auth/jwks.json", () => {
  assert.equal(
    DEFAULT_AMOS_JWKS_URL,
    "https://app.amoslabs.com/.well-known/amos-app-auth/jwks.json"
  );
});

test("resolveAmosSession assigns HttpOnly; SameSite=Lax; Secure amos_sandbox_sid cookie and isolates sessions in bounded LRU RAM", async () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "amos-sdk-sandbox-"));
  const secret = "wave3-test-secret";

  try {
    const db = createAmosDb({
      fallbackFilePath: path.join(tmpDir, "store.json"),
      maxSandboxSessions: 3,
      sandboxTtlMs: 60_000,
    });
    await db.ensureSchema();

    // Visitor A (unauthenticated) -> gets brand-new sandbox session + Secure HttpOnly cookie
    const sessionA = await resolveAmosSession(new Request("https://app.test/api/items"));
    assert.equal(sessionA.mode, "sandbox");
    assert.equal(sessionA.demo, true);
    assert.ok(sessionA.sandboxSessionId);
    assert.ok(sessionA.orgId.startsWith("sandbox_"));
    assert.ok(sessionA.setCookieHeader);
    assert.match(sessionA.setCookieHeader, new RegExp(`^${AMOS_SANDBOX_COOKIE}=`));
    assert.match(sessionA.setCookieHeader, /HttpOnly/);
    assert.match(sessionA.setCookieHeader, /SameSite=Lax/);
    assert.match(sessionA.setCookieHeader, /Secure/);

    // Visitor B (unauthenticated, no cookie) -> gets a DIFFERENT sandbox session
    const sessionB = await resolveAmosSession(new Request("https://app.test/api/items"));
    assert.equal(sessionB.mode, "sandbox");
    assert.notEqual(sessionB.orgId, sessionA.orgId);

    // Visitor A mutates state; Visitor B does NOT see Visitor A's mutation
    await db.withOrg(sessionA.orgId, (ctx) =>
      ctx.putRecord("items", "item_1", { id: "item_1", title: "Visitor A Secret Draft" })
    );
    const listA = await db.withOrg(sessionA.orgId, (ctx) => ctx.listRecords("items"));
    const listB = await db.withOrg(sessionB.orgId, (ctx) => ctx.listRecords("items"));
    assert.equal(listA.length, 1);
    assert.equal(listB.length, 0);

    // Visitor A returns with amos_sandbox_sid cookie -> reuses exact same sandbox session (no Set-Cookie needed)
    const sessionAReturn = await resolveAmosSession(
      new Request("https://app.test/api/items", {
        headers: {
          Cookie: `${AMOS_SANDBOX_COOKIE}=${sessionA.sandboxSessionId}`,
        },
      })
    );
    assert.equal(sessionAReturn.orgId, sessionA.orgId);
    assert.equal(sessionAReturn.setCookieHeader, null);

    // Signed-in Org user -> strictly authenticated mode, completely isolated from sandbox
    const jwt = signAmosHs256Token(
      {
        org_id: "org_real_tenant_1",
        sub: "user_99",
        email: "ops@tenant.com",
        entitlements: ["app.access"],
      },
      secret
    );
    const authSession = await resolveAmosSession(
      new Request("https://app.test/api/items", {
        headers: {
          Authorization: `Bearer ${jwt}`,
          Cookie: `${AMOS_SANDBOX_COOKIE}=${sessionA.sandboxSessionId}`,
        },
      }),
      { sharedSecret: secret }
    );
    assert.equal(authSession.mode, "authenticated");
    assert.equal(authSession.demo, false);
    assert.equal(authSession.orgId, "org_real_tenant_1");
    assert.equal(authSession.setCookieHeader, null);

    // Forged JWT MUST fail closed with 401 (never fall back to sandbox!)
    await assert.rejects(
      () =>
        resolveAmosSession(
          new Request("https://app.test/api/items", {
            headers: { Authorization: "Bearer invalid.forged.token" },
          }),
          { sharedSecret: secret }
        ),
      (err) => err instanceof AmosAuthError && err.status === 401
    );

    // jsonWithSession attaches mode + Set-Cookie header
    const res = jsonWithSession({ ok: true }, sessionA);
    assert.match(res.headers.get("set-cookie") ?? "", /amos_sandbox_sid=/);
    const body = await res.json();
    assert.equal(body.mode, "sandbox");
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("createSandboxLruStore enforces maxSessions LRU eviction and TTL expiration", () => {
  let clock = 1_000_000;
  const store = createSandboxLruStore({
    maxSessions: 2,
    ttlMs: 5_000,
    now: () => clock,
    createInitialState: (sid) => ({ sid, count: 0 }),
  });

  store.getOrCreate("s1").count = 1;
  clock += 100;
  store.getOrCreate("s2").count = 2;
  assert.equal(store.size(), 2);

  // Touch s1 so s2 becomes least-recently-used
  clock += 100;
  assert.equal(store.get("s1")?.count, 1);

  // Creating s3 evicts s2 (LRU) while keeping s1
  clock += 100;
  store.getOrCreate("s3").count = 3;
  assert.equal(store.size(), 2);
  assert.equal(store.has("s1"), true);
  assert.equal(store.has("s2"), false);
  assert.equal(store.has("s3"), true);

  // Advance clock past TTL -> both expire
  clock += 10_000;
  assert.equal(store.size(), 0);
  assert.equal(store.get("s1"), undefined);
});

test("resolveApprovalRequest preserves (initial_draft, final_output), computes wasEdited, and posts episode to /api/v1/apps/episodes", async () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "amos-sdk-episodes-"));
  try {
    const db = createAmosDb({ fallbackFilePath: path.join(tmpDir, "store.json") });
    await db.ensureSchema();

    const initialPayload = {
      subject: "Initial Draft Subject",
      body: "Hello Marcus, your invoice INV-101 is 15 days past due. [procedure:nudge_polite@2]",
      amountCents: 185000,
    };

    const created = await createApprovalRequest(db, {
      orgId: "org_contractor_1",
      appSlug: "amos-invoice-recovery",
      title: "Send 15-Day Payment Reminder — INV-101",
      summary: "SMS/Email reminder for INV-101",
      actionType: "recovery_nudge",
      requestedBy: "qwen4-drafter",
      targetRef: "INV-101",
      payload: initialPayload,
    });

    assert.deepEqual(created.approval.initial_payload, initialPayload);
    assert.equal(created.approval.initial_payload_digest, sha256Canonical(initialPayload));
    assert.equal(created.approval.was_edited, false);
    assert.deepEqual(created.approval.cited_procedures, ["procedure:nudge_polite@2"]);

    const editedPayload = {
      ...initialPayload,
      subject: "Friendly Note from Apex HVAC — Invoice INV-101",
      body: "Hi Marcus, hope the new heat pump is running great! Here is the quick link for INV-101.",
    };

    const capturedRequests = [];
    const mockFetch = async (url, init) => {
      capturedRequests.push({
        url: String(url),
        method: init.method,
        headers: init.headers,
        body: init.body ? JSON.parse(init.body) : null,
      });
      return new Response(JSON.stringify({ ok: true }), { status: 202 });
    };

    const resolved = await resolveApprovalRequest(
      db,
      created.approval.id,
      "approved",
      "owner@apexhvac.com",
      "Softened tone and personalized greeting.",
      {
        orgId: "org_contractor_1",
        editedPayload,
        platformUrl: "https://app.amoslabs.test",
        authHeaders: {
          authorization: "Bearer user_jwt_abc",
          xAmosIdentity: "user_jwt_abc",
        },
        fetch: mockFetch,
        awaitEpisode: true,
      }
    );

    assert.equal(resolved.wasEdited, true);
    assert.equal(resolved.approval.was_edited, true);
    assert.deepEqual(resolved.approval.initial_payload, initialPayload);
    assert.deepEqual(resolved.approval.payload, editedPayload);
    assert.equal(verifyOperationReceiptV2(resolved.receipt).valid, true);

    const episodeCall = capturedRequests.find((r) =>
      r.url.endsWith("/api/v1/apps/episodes")
    );
    assert.ok(episodeCall, "Expected POST to /api/v1/apps/episodes");
    assert.equal(episodeCall.headers.Authorization, "Bearer user_jwt_abc");
    assert.equal(episodeCall.headers["X-Amos-Identity"], "user_jwt_abc");
    assert.deepEqual(episodeCall.body, {
      app_slug: "amos-invoice-recovery",
      episode_key: `amos-invoice-recovery:${created.approval.id}`,
      task_family: "amos-invoice-recovery.recovery_nudge",
      objective: "Send 15-Day Payment Reminder — INV-101",
      initial_draft: initialPayload,
      final_output: editedPayload,
      was_edited: true,
      decision: "approved",
      rationale: "Softened tone and personalized greeting.",
      verified_outcome: "pass",
      cited_procedures: ["procedure:nudge_polite@2"],
      receipt_hash: resolved.receipt.receipt_hash,
    });

    // Also test unedited approval -> was_edited === false
    const created2 = await createApprovalRequest(db, {
      orgId: "org_contractor_1",
      appSlug: "amos-invoice-recovery",
      title: "Send 30-Day Reminder — INV-102",
      summary: "Reminder",
      actionType: "recovery_nudge",
      requestedBy: "qwen4-drafter",
      payload: initialPayload,
    });
    const resolvedUnedited = await resolveApprovalRequest(
      db,
      created2.approval.id,
      "approved",
      "owner@apexhvac.com",
      "Looks great as-is",
      {
        orgId: "org_contractor_1",
        editedPayload: { ...initialPayload }, // Identical canonical content -> wasEdited must be false!
        platformUrl: "https://app.amoslabs.test",
        authHeaders: { authorization: "Bearer user_jwt_abc" },
        fetch: mockFetch,
        awaitEpisode: true,
      }
    );
    assert.equal(resolvedUnedited.wasEdited, false);
    assert.equal(resolvedUnedited.episode.was_edited, false);

    const receipts = await listReceipts(db, "org_contractor_1");
    assert.equal(receipts.length, 4);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("getQualifiedProcedures and generateWithAmosQwen inject Strategy Genes and fall back deterministically when offline or in sandbox", async () => {
  // 1. Unauthenticated sandbox -> immediate deterministic fallback with zero network calls
  let networkCalled = false;
  const sandboxDraft = await generateWithAmosQwen({
    systemPrompt: "You are a legal intake assistant.",
    userPrompt: "Draft engagement letter for Acme Corp.",
    fallback: () => "DETERMINISTIC_ENGAGEMENT_LETTER",
  });
  assert.equal(sandboxDraft.output, "DETERMINISTIC_ENGAGEMENT_LETTER");
  assert.equal(sandboxDraft.source, "deterministic-fallback");
  assert.equal(networkCalled, false);

  // 2. Authenticated with mocked /api/v1/apps/procedures + Qwen4 /v1/chat/completions
  const seenCalls = [];
  const mockFetch = async (url, init) => {
    networkCalled = true;
    const href = String(url);
    seenCalls.push({ url: href, body: init?.body ? JSON.parse(init.body) : null });

    if (href.includes("/api/v1/apps/procedures")) {
      return Response.json({
        procedures: [
          {
            id: "engagement_retainer_clarity",
            version: 3,
            guidance: "Always state trust retainer amount and conflict clearance date in paragraph 1.",
            avoid: ["Ambiguous hourly billing start dates"],
          },
        ],
      });
    }

    if (href.endsWith("/api/v1/intelligence/v1/chat/completions")) {
      return Response.json({
        choices: [
          {
            message: {
              content:
                "Dear Acme Corp, following conflict clearance on 2026-12-10, our trust retainer is $5,000 (procedure:engagement_retainer_clarity@3).",
            },
          },
        ],
      });
    }

    throw new Error(`Unexpected URL: ${href}`);
  };

  const procs = await getQualifiedProcedures({
    appSlug: "amos-law-intake",
    platformUrl: "https://app.amoslabs.test",
    authHeaders: { authorization: "Bearer valid_jwt" },
    fetch: mockFetch,
  });
  assert.equal(procs.status, "ok");
  assert.equal(procs.procedures.length, 1);

  const qwenDraft = await generateWithAmosQwen({
    appSlug: "amos-law-intake",
    taskFamily: "amos-law-intake.engagement_letter",
    systemPrompt: "Draft a concise engagement letter.",
    userPrompt: "Client: Acme Corp, Retainer: $5,000",
    platformUrl: "https://app.amoslabs.test",
    authHeaders: { authorization: "Bearer valid_jwt" },
    fetch: mockFetch,
    fallback: () => "FALLBACK_NOT_USED",
  });

  assert.equal(qwenDraft.source, "amos-qwen4");
  assert.equal(qwenDraft.model, DEFAULT_AMOS_QWEN_MODEL);
  assert.deepEqual(qwenDraft.citedProcedures, [
    "procedure:engagement_retainer_clarity@3",
  ]);
  assert.match(qwenDraft.output, /\$5,000/);

  const completionCall = seenCalls.find((c) =>
    c.url.endsWith("/api/v1/intelligence/v1/chat/completions")
  );
  assert.ok(completionCall);
  assert.equal(completionCall.body.model, "qwen4-35b-a3b-q6-128k");
  assert.match(
    completionCall.body.messages[0].content,
    /procedure:engagement_retainer_clarity@3/
  );

  // 3. Qwen4 endpoint error/offline -> clean deterministic fallback
  const offlineDraft = await generateWithAmosQwen({
    systemPrompt: "Draft nudge",
    userPrompt: "INV-999",
    platformUrl: "https://app.amoslabs.test",
    authHeaders: { authorization: "Bearer valid_jwt" },
    fetch: async () => new Response("Gateway Timeout", { status: 504 }),
    fallback: () => "SAFE_FALLBACK_NUDGE",
  });
  assert.equal(offlineDraft.source, "deterministic-fallback");
  assert.equal(offlineDraft.output, "SAFE_FALLBACK_NUDGE");
});

test("MCP write tools stay fail-closed (401) by default unless explicit X-Amos-Sandbox header is enabled and sent", async () => {
  const mcp = createMcpHandler({
    appName: "Test Governed App",
    appSlug: "amos-test-app",
    version: "1.0.0",
    auth: {
      sharedSecret: "secret-123",
      allowDemoMode: false,
      allowSandboxHeader: true,
    },
    tools: [
      {
        name: "mutate_item",
        description: "Write item",
        access: "write",
        inputSchema: { type: "object", properties: {} },
        handler: async (_args, ctx) => ({ orgId: ctx.identity?.orgId }),
      },
    ],
  });

  // Unauthenticated without X-Amos-Sandbox -> 401 fail-closed
  const blocked = await mcp.POST(
    new Request("https://app.test/api/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "mutate_item", arguments: {} },
      }),
    })
  );
  assert.equal(blocked.status, 401);

  // Explicit X-Amos-Sandbox-Session header -> isolated sandbox orgId
  const allowedSandbox = await mcp.POST(
    new Request("https://app.test/api/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Amos-Sandbox-Session": "11111111-2222-3333-4444-555555555555",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "mutate_item", arguments: {} },
      }),
    })
  );
  assert.equal(allowedSandbox.status, 200);
  const json = await allowedSandbox.json();
  assert.equal(
    json.result.structuredContent.orgId,
    "sandbox_11111111-2222-3333-4444-555555555555"
  );
  assert.equal(json.result.structuredContent.demo, true);
});

test("MCP POST rejects malformed JSON payloads (null/array/primitive) with -32600 / 400", async () => {
  // Note: unauthenticated requests are rejected with 401 before body parsing; use sandbox auth.
  const sandboxHeaders = { "Content-Type": "application/json", "X-Amos-Sandbox": "1" };
  const mcpSandbox = createMcpHandler({
    appName: "Test Governed App",
    appSlug: "amos-test-app",
    version: "1.0.0",
    auth: { sharedSecret: "secret-123", allowDemoMode: false, allowSandboxHeader: true },
    tools: [],
  });
  const sandboxPost = (body) =>
    mcpSandbox.POST(
      new Request("https://app.test/api/mcp", {
        method: "POST",
        headers: sandboxHeaders,
        body: JSON.stringify(body),
      })
    );
  const nullRes = await sandboxPost(JSON.stringify(null));
  assert.equal(nullRes.status, 400);
  const nullJson = await nullRes.json();
  assert.equal(nullJson.error.code, -32600);

  const arrRes = await sandboxPost(JSON.stringify([1, 2, 3]));
  assert.equal(arrRes.status, 400);
  assert.equal((await arrRes.json()).error.code, -32600);

  const strRes = await sandboxPost(JSON.stringify("hello"));
  assert.equal(strRes.status, 400);
  assert.equal((await strRes.json()).error.code, -32600);

  // Auth still fails closed for unauthenticated non-JSON payloads (parse error 400 before sandbox auth)
  const blocked = await mcpSandbox.POST(
    new Request("https://app.test/api/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not-json",
    })
  );
  assert.equal(blocked.status, 400);
  assert.equal((await blocked.json()).error.code, -32700);
});

test("MCP POST rejects non-object params / arguments with -32602 / 400", async () => {
  const mcp = createMcpHandler({
    appName: "Test Governed App",
    appSlug: "amos-test-app",
    version: "1.0.0",
    auth: { sharedSecret: "secret-123", allowDemoMode: false, allowSandboxHeader: true },
    tools: [
      {
        name: "echo",
        description: "Echo input",
        access: "read",
        inputSchema: { type: "object", properties: {} },
        handler: async (args) => ({ got: args }),
      },
    ],
  });

  const call = async (body) =>
    mcp.POST(
      new Request("https://app.test/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Amos-Sandbox": "1" },
        body: JSON.stringify(body),
      })
    );

  // Non-plain-object params
  const badParams = await call({ jsonrpc: "2.0", id: 10, method: "tools/call", params: ["nope"] });
  assert.equal(badParams.status, 400);
  const badParamsJson = await badParams.json();
  assert.equal(badParamsJson.error.code, -32602);
  assert.equal(badParamsJson.id, 10);

  // Non-plain-object params.arguments
  const badArgs = await call({
    jsonrpc: "2.0",
    id: 11,
    method: "tools/call",
    params: { name: "echo", arguments: "not-an-object" },
  });
  assert.equal(badArgs.status, 400);
  assert.equal((await badArgs.json()).error.code, -32602);

  // null arguments are treated as absent and dispatch normally.
  const nullArgs = await call({
    jsonrpc: "2.0",
    id: 12,
    method: "tools/call",
    params: { name: "echo", arguments: null },
  });
  assert.equal(nullArgs.status, 200);
  const nullArgsJson = await nullArgs.json();
  assert.deepEqual(nullArgsJson.result.structuredContent, { got: {} });

  // Well-formed object params/arguments still dispatch normally.
  const okRes = await call({
    jsonrpc: "2.0",
    id: 13,
    method: "tools/call",
    params: { name: "echo", arguments: { msg: "hi" } },
  });
  assert.equal(okRes.status, 200);
});

test("MCP POST wraps unexpected tool execution errors as -32603 Internal MCP server error (500)", async () => {
  const mcp = createMcpHandler({
    appName: "Test Governed App",
    appSlug: "amos-test-app",
    version: "1.0.0",
    auth: { sharedSecret: "secret-123", allowDemoMode: false, allowSandboxHeader: true },
    tools: [
      {
        name: "explode",
        description: "Always throws with a raw stack",
        access: "read",
        inputSchema: { type: "object", properties: {} },
        handler: async () => {
          throw new Error("secret internal details: at Object.handler (/app/src/x.ts:1:1)");
        },
      },
    ],
  });

  const res = await mcp.POST(
    new Request("https://app.test/api/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Amos-Sandbox": "1" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 20,
        method: "tools/call",
        params: { name: "explode", arguments: {} },
      }),
    })
  );
  assert.equal(res.status, 500);
  const json = await res.json();
  assert.equal(json.error.code, -32603);
  assert.equal(json.error.message, "Internal MCP server error");
  // No raw stack traces leak to the client.
  const text = JSON.stringify(json);
  assert.ok(!text.includes("at Object.handler"));
  assert.ok(!text.includes("/app/src/x.ts"));
});
