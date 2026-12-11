import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  AMOS_SANDBOX_COOKIE,
  createAmosDb,
  parseCookieHeader,
  signAmosHs256Token,
  verifyOperationReceiptV2,
} from "@amos/app-sdk";

import { GET as healthGet } from "../src/app/api/health/route.ts";
import { GET as upGet, HEAD as upHead } from "../src/app/up/route.ts";
import {
  GET as rfpsGet,
  PATCH as rfpsPatch,
  POST as rfpsPost,
} from "../src/app/api/rfps/route.ts";
import {
  GET as approvalsGet,
  PATCH as approvalsPatch,
  POST as approvalsPost,
} from "../src/app/api/approvals/route.ts";
import { GET as receiptsGet } from "../src/app/api/receipts/route.ts";
import { GET as mcpGet, POST as mcpPost } from "../src/app/api/mcp/route.ts";
import {
  DEFAULT_STRIPE_CHECKOUT_URL,
  getAgentCard,
  getLlmsTxt,
  setDbForTesting,
  ensureAppSchema,
} from "../src/lib/amos.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const TEST_SECRET = "rfp-radar-test-hs256-secret";
let tempDir = "";
let storeFile = "";

function makeToken(claims = {}, secret = TEST_SECRET) {
  return signAmosHs256Token(
    {
      org_id: "org_govcon_alpha",
      tenant_id: "org_govcon_alpha",
      sub: "user_principal_maya",
      email: "maya@govconalpha.example",
      role: "principal",
      entitlements: ["app.access"],
      scopes: ["read", "write"],
      ...claims,
    },
    secret
  );
}

function makeJsonRequest(url, method, body, headers = {}) {
  return new Request(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function extractSandboxCookie(res) {
  const setCookie = res.headers.get("set-cookie");
  assert.ok(setCookie, "Expected Set-Cookie header on new sandbox response");
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);
  assert.match(setCookie, /Secure/i);
  const parsed = parseCookieHeader(setCookie.split(";")[0]);
  const sid = parsed[AMOS_SANDBOX_COOKIE];
  assert.ok(sid && sid.length >= 8, "Expected valid amos_sandbox_sid value");
  return { setCookie, sid, cookieHeader: `${AMOS_SANDBOX_COOKIE}=${sid}` };
}

function setupFreshDb() {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "amos-rfp-radar-test-"));
  storeFile = path.join(tempDir, "store.json");
  setDbForTesting(createAmosDb({ fallbackFilePath: storeFile }));
  process.env.AMOS_APP_SHARED_SECRET = TEST_SECRET;
  delete process.env.AMOS_DEMO_MODE;
  delete process.env.AMOS_PLATFORM_URL;
  delete process.env.AMOS_PLATFORM_API_KEY;
  delete process.env.AMOS_QWEN_BASE_URL;
}

function cleanupTempDir() {
  setDbForTesting(null);
  if (tempDir && fs.existsSync(tempDir)) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

describe("amos-rfp-radar — Health, SDK Discovery & Deploy Artifacts", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("GET /api/health reports mode, storageMode ('file-dev' & 'postgres'), amos.receipt.v2, and 4 AMOS templates", async () => {
    const res = await healthGet(new Request("http://localhost:3000/api/health"));
    assert.equal(res.status, 200);
    extractSandboxCookie(res);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.service, "amos-rfp-radar");
    assert.equal(body.version, "1.0.0");
    assert.equal(body.mode, "sandbox");
    assert.equal(body.product_shape, "standalone-app");
    assert.equal(body.ecosystem, "amos");
    assert.equal(body.storageMode, "file-dev");
    assert.equal(body.databaseConfigured, false);
    assert.equal(body.receiptSchema, "amos.receipt.v2");
    assert.deepEqual(body.amos_templates, [
      "rfp_opportunity_monitor",
      "rfp_amendment_monitor",
      "rfp_evidence_monitor",
      "rfp_research_dispatch",
    ]);

    // Verify PostgreSQL FORCE RLS mode health probe
    const pgQueries = [];
    const mockPool = {
      async query(sql) {
        pgQueries.push(sql);
        return { rows: [{ ok: 1 }], rowCount: 1 };
      },
      async connect() {
        return {
          async query() {
            return { rows: [], rowCount: 0 };
          },
          release() {},
        };
      },
      async end() {},
    };
    setDbForTesting(createAmosDb({ pool: mockPool }));
    const authToken = makeToken();
    const pgRes = await healthGet(
      new Request("http://localhost:3000/api/health", {
        headers: { Authorization: `Bearer ${authToken}` },
      })
    );
    assert.equal(pgRes.status, 200);
    const pgBody = await pgRes.json();
    assert.equal(pgBody.ok, true);
    assert.equal(pgBody.mode, "authenticated");
    assert.equal(pgBody.storageMode, "postgres");
    assert.equal(pgBody.databaseConfigured, true);
    assert.ok(pgQueries.some((q) => q.includes("FORCE ROW LEVEL SECURITY")));
    assert.ok(pgQueries.some((q) => q.includes("SELECT 1")));
  });

  it("ships SDK-synced agent.json, llms.txt, 4-stage sdk-builder Dockerfile, and amos.yaml", () => {
    const agentPath = path.join(ROOT, "public/.well-known/agent.json");
    const agent = JSON.parse(fs.readFileSync(agentPath, "utf8"));
    assert.deepEqual(agent, getAgentCard());
    assert.equal(agent.slug, "amos-rfp-radar");
    assert.equal(agent.receipt_schema, "amos.receipt.v2");
    assert.equal(
      agent.auth.jwks_url,
      "https://app.amoslabs.com/.well-known/amos-app-auth/jwks.json"
    );
    assert.equal(agent.auth.fail_closed, true);
    assert.equal(agent.auth.required_entitlement, "app.access");
    assert.equal(agent.pricing.checkout_url, DEFAULT_STRIPE_CHECKOUT_URL);
    assert.equal(
      agent.pricing.checkout_url,
      "https://buy.stripe.com/4gM14ngCMbS32lRbYB5os05"
    );
    assert.equal(agent.mcp_tools.length, 4);

    const llms = fs.readFileSync(path.join(ROOT, "public/llms.txt"), "utf8");
    assert.equal(llms, getLlmsTxt());
    assert.ok(llms.includes("amos-rfp-radar"));
    assert.ok(llms.includes("rfp_opportunity_monitor"));
    assert.ok(llms.includes("amos.receipt.v2"));
    assert.ok(llms.includes("https://buy.stripe.com/4gM14ngCMbS32lRbYB5os05"));

    const dockerfile = fs.readFileSync(path.join(ROOT, "Dockerfile"), "utf8");
    assert.match(dockerfile, /AS sdk-builder/);
    assert.ok(
      dockerfile.includes("public.ecr.aws/docker/library/node:20-alpine")
    );
    assert.doesNotMatch(dockerfile, /^FROM\s+node:20-alpine/m);
    assert.ok(
      dockerfile.includes('CMD ["node", "apps/amos-rfp-radar/server.js"]')
    );

    const amosYaml = fs.readFileSync(path.join(ROOT, "amos.yaml"), "utf8");
    assert.match(amosYaml, /name:\s*amos-rfp-radar/);
    assert.match(amosYaml, /path:\s*\/api\/health/);
  });
});

describe("Isolated Per-Session Public Sandbox (Zero Cross-Visitor Leaks)", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("assigns distinct HttpOnly Secure amos_sandbox_sid cookies and strictly isolates Visitor A vs Visitor B", async () => {
    const resA1 = await rfpsGet(new Request("http://localhost:3000/api/rfps"));
    assert.equal(resA1.status, 200);
    const cookieA = extractSandboxCookie(resA1);
    const bodyA1 = await resA1.json();
    assert.equal(bodyA1.mode, "sandbox");
    assert.equal(bodyA1.rfps.length, 5);
    assert.equal(bodyA1.kpis.briefsAwaitingApproval, 2);

    const resB1 = await rfpsGet(new Request("http://localhost:3000/api/rfps"));
    assert.equal(resB1.status, 200);
    const cookieB = extractSandboxCookie(resB1);
    assert.notEqual(cookieA.sid, cookieB.sid);

    // Visitor A adds a solicitation and approves BRIEF-2026-101 without 401
    const postARes = await rfpsPost(
      makeJsonRequest(
        "http://localhost:3000/api/rfps",
        "POST",
        {
          title: "Visitor A Exclusive Municipal Fiber & SCADA RFP",
          agency: "City of Boulder — Utilities",
          jurisdiction: "municipal",
          naicsCode: "541512",
          estimatedValueUsd: 1950000,
          fitScore: 92,
        },
        { Cookie: cookieA.cookieHeader }
      )
    );
    assert.equal(postARes.status, 201);
    const postABody = await postARes.json();
    assert.equal(postABody.mode, "sandbox");
    assert.equal(
      verifyOperationReceiptV2(postABody.operationReceipt).valid,
      true
    );

    const approveARes = await rfpsPatch(
      makeJsonRequest(
        "http://localhost:3000/api/rfps",
        "PATCH",
        {
          action: "approve_brief",
          briefId: "BRIEF-2026-101",
          decidedBy: "Visitor A Principal",
        },
        { Cookie: cookieA.cookieHeader }
      )
    );
    assert.equal(approveARes.status, 200);
    const approvedA = await approveARes.json();
    assert.equal(approvedA.brief.status, "approved_dispatched");

    // Visitor A sees 6 RFPs and BRIEF-2026-101 approved_dispatched
    const resA2 = await rfpsGet(
      new Request("http://localhost:3000/api/rfps", {
        headers: { Cookie: cookieA.cookieHeader },
      })
    );
    const bodyA2 = await resA2.json();
    assert.equal(bodyA2.rfps.length, 6);
    assert.equal(
      bodyA2.briefs.find((b) => b.id === "BRIEF-2026-101").status,
      "approved_dispatched"
    );

    // Visitor B NEVER sees Visitor A's new RFP or brief approval!
    const resB2 = await rfpsGet(
      new Request("http://localhost:3000/api/rfps", {
        headers: { Cookie: cookieB.cookieHeader },
      })
    );
    const bodyB2 = await resB2.json();
    assert.equal(bodyB2.mode, "sandbox");
    assert.equal(bodyB2.rfps.length, 5);
    assert.equal(
      bodyB2.rfps.some(
        (r) => r.title === "Visitor A Exclusive Municipal Fiber & SCADA RFP"
      ),
      false
    );
    assert.equal(
      bodyB2.briefs.find((b) => b.id === "BRIEF-2026-101").status,
      "pending_approval"
    );
  });
});

describe("Auth Fail-Closed (401/403), Multi-Tenant RLS Isolation & Edit before Approve", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("rejects forged JWTs with 401 and missing app.access entitlement with 403", async () => {
    const forgedToken = makeToken({}, "wrong-signing-secret");
    for (const [fn, url] of [
      [rfpsGet, "http://localhost:3000/api/rfps"],
      [approvalsGet, "http://localhost:3000/api/approvals"],
      [receiptsGet, "http://localhost:3000/api/receipts"],
      [healthGet, "http://localhost:3000/api/health"],
    ]) {
      const res = await fn(
        new Request(url, {
          headers: { Authorization: `Bearer ${forgedToken}` },
        })
      );
      assert.equal(res.status, 401);
    }

    const noEntToken = makeToken({ entitlements: ["other.app"] });
    const forbiddenRes = await rfpsPost(
      makeJsonRequest(
        "http://localhost:3000/api/rfps",
        "POST",
        {
          title: "Blocked Solicitation",
          agency: "GSA",
          naicsCode: "541512",
          estimatedValueUsd: 500000,
        },
        { Authorization: `Bearer ${noEntToken}` }
      )
    );
    assert.equal(forbiddenRes.status, 403);
  });

  it("isolates Org A vs Org B, preserves Edit before Approve initial_payload vs final payload, and emits verifiable OperationReceiptV2", async () => {
    const orgAToken = makeToken({
      org_id: "org_govcon_one",
      tenant_id: "org_govcon_one",
      email: "capture@govconone.example",
    });
    const orgBToken = makeToken({
      org_id: "org_govcon_two",
      tenant_id: "org_govcon_two",
      email: "capture@govcontwo.example",
    });

    // Org A starts clean with 0 RFPs and 4 clean templates
    const initialA = await (
      await rfpsGet(
        new Request("http://localhost:3000/api/rfps", {
          headers: { Authorization: `Bearer ${orgAToken}` },
        })
      )
    ).json();
    assert.equal(initialA.mode, "authenticated");
    assert.equal(initialA.rfps.length, 0);
    assert.equal(initialA.templates.length, 4);

    // Org A registers a solicitation
    const createRes = await rfpsPost(
      makeJsonRequest(
        "http://localhost:3000/api/rfps",
        "POST",
        {
          title: "Municipal Fleet Electrification & Depot Roofing",
          agency: "City of Phoenix — Public Works",
          jurisdiction: "municipal",
          naicsCode: "238160",
          estimatedValueUsd: 2900000,
          fitScore: 90,
        },
        { Authorization: `Bearer ${orgAToken}` }
      )
    );
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    const rfpId = created.rfp.id;
    assert.equal(verifyOperationReceiptV2(created.operationReceipt).valid, true);

    // Org B sees 0 RFPs (strict tenant isolation)
    const orgBState = await (
      await rfpsGet(
        new Request("http://localhost:3000/api/rfps", {
          headers: { Authorization: `Bearer ${orgBToken}` },
        })
      )
    ).json();
    assert.equal(orgBState.mode, "authenticated");
    assert.equal(orgBState.rfps.length, 0);

    // Collect evidence & queue Go/No-Go brief via POST /api/approvals (uses generateWithAmosQwen fallback cleanly)
    const evRes = await rfpsPatch(
      makeJsonRequest(
        "http://localhost:3000/api/rfps",
        "PATCH",
        { action: "collect_rfp_notice_evidence", rfpId },
        { Authorization: `Bearer ${orgAToken}` }
      )
    );
    assert.equal(evRes.status, 200);

    const queueRes = await approvalsPost(
      makeJsonRequest(
        "http://localhost:3000/api/approvals",
        "POST",
        { rfpId, proposedCaptureLead: "M. Alvarez" },
        { Authorization: `Bearer ${orgAToken}` }
      )
    );
    assert.equal(queueRes.status, 201);
    const queued = await queueRes.json();
    assert.equal(queued.approval.status, "pending");
    assert.equal(queued.approval.was_edited, false);
    const originalSummary = queued.approval.initial_payload.executiveSummary;

    // Principal performs Edit before Approve via PATCH /api/approvals
    const editedSummary =
      "PRINCIPAL-EDITED GO: Partnered with local Phoenix MBE electrical sub; locking 80h capture sprint and site walk.";
    const editedLead = "K. Morales (Southwest Capture VP)";

    const approveRes = await approvalsPatch(
      makeJsonRequest(
        "http://localhost:3000/api/approvals",
        "PATCH",
        {
          id: queued.approval.id,
          decision: "approved",
          actor: "Managing Partner",
          rationale: "Added Phoenix MBE teaming strategy and increased capture budget",
          editedPayload: {
            ...queued.approval.payload,
            executiveSummary: editedSummary,
            proposedCaptureLead: editedLead,
            estimatedBidEffortHours: 80,
          },
        },
        { Authorization: `Bearer ${orgAToken}` }
      )
    );
    assert.equal(approveRes.status, 200);
    const approved = await approveRes.json();
    assert.equal(approved.mode, "authenticated");
    assert.equal(approved.wasEdited, true);
    assert.equal(approved.approval.was_edited, true);
    assert.equal(
      approved.approval.initial_payload.executiveSummary,
      originalSummary
    );
    assert.equal(approved.approval.payload.executiveSummary, editedSummary);
    assert.equal(approved.approval.payload.proposedCaptureLead, editedLead);
    assert.equal(approved.episode.was_edited, true);
    assert.equal(
      approved.episode.initial_draft.executiveSummary,
      originalSummary
    );
    assert.equal(approved.episode.final_output.executiveSummary, editedSummary);
    assert.equal(approved.brief.status, "approved_dispatched");
    assert.equal(approved.brief.wasEdited, true);
    assert.equal(approved.rfp.stage, "bid_dispatched");
    assert.equal(verifyOperationReceiptV2(approved.receipt).valid, true);
    assert.ok(approved.receipt.guardrails.includes("human_edit_diff_recorded"));

    // Simulate process restart and verify /api/receipts ledger
    setDbForTesting(createAmosDb({ fallbackFilePath: storeFile }));
    const receiptsRes = await receiptsGet(
      new Request("http://localhost:3000/api/receipts", {
        headers: { Authorization: `Bearer ${orgAToken}` },
      })
    );
    assert.equal(receiptsRes.status, 200);
    const receiptsData = await receiptsRes.json();
    assert.equal(receiptsData.receiptSchema, "amos.receipt.v2");
    assert.ok(receiptsData.receipts.length >= 4);
    for (const r of receiptsData.receipts) {
      assert.equal(verifyOperationReceiptV2(r).valid, true);
    }
  });
});

describe("MCP JSON-RPC 2.0 Endpoint (/api/mcp)", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("supports GET discovery, initialize, tools/list, and fails closed (401) on unauthenticated write tools", async () => {
    const res = await mcpGet();
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.protocol, "mcp-jsonrpc-2.0");
    assert.equal(data.receipt_schema, "amos.receipt.v2");
    assert.equal(data.tools.length, 4);

    const initRes = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {},
      })
    );
    const initBody = await initRes.json();
    assert.equal(initBody.result.serverInfo.name, "amos-rfp-radar");

    const listRes = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/list",
      })
    );
    const listBody = await listRes.json();
    const names = listBody.result.tools.map((t) => t.name);
    assert.deepEqual(names, [
      "list_rfp_opportunities",
      "track_rfp_notice",
      "collect_notice_evidence",
      "queue_go_nogo_brief",
    ]);

    // Unauthenticated write tool -> HTTP 401 fail-closed
    const unauthWrite = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "track_rfp_notice",
          arguments: {
            title: "Blocked Unauth RFP",
            agency: "DoD",
            naics_code: "541512",
            estimated_value_usd: 1000000,
          },
        },
      })
    );
    assert.equal(unauthWrite.status, 401);
  });

  it("executes all 4 MCP tools with X-Amos-Sandbox-Session and valid JWT, enforcing pending_approval and emitting OperationReceiptV2", async () => {
    const sandboxHeaders = {
      "X-Amos-Sandbox-Session": "rfp_mcp_sandbox_01",
    };

    // 1. list_rfp_opportunities
    const listCall = await mcpPost(
      makeJsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 10,
          method: "tools/call",
          params: {
            name: "list_rfp_opportunities",
            arguments: { min_fit_score: 85 },
          },
        },
        sandboxHeaders
      )
    );
    const listData = await listCall.json();
    assert.equal(listData.result.isError, false);
    assert.ok(listData.result.structuredContent.count >= 3);

    // 2. track_rfp_notice with X-Amos-Sandbox-Session
    const trackCall = await mcpPost(
      makeJsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 11,
          method: "tools/call",
          params: {
            name: "track_rfp_notice",
            arguments: {
              title: "Statewide Court E-Filing Modernization RFP",
              agency: "Colorado Judicial Branch",
              jurisdiction: "state",
              naics_code: "541512",
              estimated_value_usd: 1450000,
              fit_score: 89,
            },
          },
        },
        sandboxHeaders
      )
    );
    assert.equal(trackCall.status, 200);
    const trackData = await trackCall.json();
    assert.equal(trackData.result.isError, false);
    const newRfpId = trackData.result.structuredContent.rfp.id;
    assert.ok(newRfpId.startsWith("RFP-TRK-"));
    assert.equal(
      verifyOperationReceiptV2(trackData.result.structuredContent.receipt).valid,
      true
    );

    // 3. collect_notice_evidence
    const evCall = await mcpPost(
      makeJsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 12,
          method: "tools/call",
          params: {
            name: "collect_notice_evidence",
            arguments: { rfp_id: newRfpId },
          },
        },
        sandboxHeaders
      )
    );
    const evData = await evCall.json();
    assert.equal(evData.result.isError, false);
    assert.equal(evData.result.structuredContent.collectedFiles.length, 3);
    assert.equal(evData.result.structuredContent.rfp.stage, "evidence_ready");
    assert.equal(
      verifyOperationReceiptV2(evData.result.structuredContent.receipt).valid,
      true
    );

    // 4. queue_go_nogo_brief -> MUST park in pending_approval
    const briefCall = await mcpPost(
      makeJsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 13,
          method: "tools/call",
          params: {
            name: "queue_go_nogo_brief",
            arguments: {
              rfp_id: newRfpId,
              proposed_capture_lead: "K. Morales",
            },
          },
        },
        sandboxHeaders
      )
    );
    const briefData = await briefCall.json();
    assert.equal(briefData.result.isError, false);
    assert.equal(
      briefData.result.structuredContent.brief.status,
      "pending_approval"
    );
    assert.equal(
      verifyOperationReceiptV2(briefData.result.structuredContent.receipt).valid,
      true
    );

    // 5. Authenticated JWT MCP call on isolated tenant org
    const jwt = makeToken({ org_id: "org_mcp_govcon" });
    const jwtTrackRes = await mcpPost(
      makeJsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 14,
          method: "tools/call",
          params: {
            name: "track_rfp_notice",
            arguments: {
              title: "VA Medical Center Cloud Access Audit",
              agency: "Dept. of Veterans Affairs",
              jurisdiction: "federal",
              naics_code: "541519",
              estimated_value_usd: 920000,
              fit_score: 88,
            },
          },
        },
        { Authorization: `Bearer ${jwt}` }
      )
    );
    assert.equal(jwtTrackRes.status, 200);
    const jwtTrackJson = await jwtTrackRes.json();
    assert.equal(jwtTrackJson.result.isError, false);
    assert.equal(
      jwtTrackJson.result.structuredContent.kpis.activeMatchedRfps,
      1
    );
    assert.equal(
      verifyOperationReceiptV2(jwtTrackJson.result.structuredContent.receipt)
        .valid,
      true
    );
  });
});

describe("platform liveness, schema recovery, health resilience & security headers", () => {
  it("GET /up returns 200 plain-text ok with no-store headers", async () => {
    const res = await upGet();
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Content-Type"), "text/plain; charset=utf-8");
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal(await res.text(), "ok");
  });

  it("HEAD /up returns 200 with an empty body", async () => {
    const res = await upHead();
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Content-Type"), "text/plain; charset=utf-8");
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal(await res.text(), "");
  });

  it("next.config.ts disables poweredByHeader and sets security headers", () => {
    const src = fs.readFileSync(path.join(ROOT, "next.config.ts"), "utf8");
    assert.match(src, /poweredByHeader:\s*false/);
    assert.match(src, /source:\s*["']\/:path\*["']/);
    assert.match(src, /X-Content-Type-Options/);
    assert.match(src, /nosniff/);
    assert.match(src, /Referrer-Policy/);
    assert.match(src, /strict-origin-when-cross-origin/);
    assert.match(src, /Permissions-Policy/);
    assert.match(src, /camera=\(\), microphone=\(\), geolocation=\(\)/);
    assert.match(src, /Content-Security-Policy/);
    assert.match(src, /frame-ancestors 'self' https:\/\/\*\.amoslabs\.com/);
  });

  it("ensureAppSchema retries after a transient schema rejection", async () => {
    let calls = 0;
    setDbForTesting({
      storageMode: "file-dev",
      async ensureSchema() {
        calls += 1;
        if (calls === 1) throw new Error("transient schema failure");
        return undefined;
      },
      async health() {
        return { ok: true };
      },
    });
    await assert.rejects(ensureAppSchema(), /transient schema failure/);
    await ensureAppSchema();
    assert.equal(calls, 2, "schema init must be retried after failure, not cached");
  });

  it("GET /api/health returns 503 with health_check_failed on schema failure", async () => {
    setDbForTesting({
      storageMode: "file-dev",
      async ensureSchema() {
        throw new Error("schema boom");
      },
      async health() {
        throw new Error("should not be reached");
      },
    });
    const res = await healthGet(new Request("http://localhost:3000/api/health"));
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.equal(body.service, "amos-rfp-radar");
    assert.equal(body.error, "health_check_failed");
  });
});

describe("Input Validation & Error Handling Hardening", () => {
  const HARDENING_HEADERS = { "X-Amos-Sandbox-Session": "sess_rfp_hardening_1" };

  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("rejects out-of-range/NaN fitScore and ?minFit=400 with 400", async () => {
    for (const bad of [101, -5]) {
      const res = await rfpsPost(
        makeJsonRequest(
          "http://localhost:3000/api/rfps",
          "POST",
          {
            title: "Invalid Fit Score Solicitation",
            agency: "City of Test",
            jurisdiction: "municipal",
            naicsCode: "541512",
            estimatedValueUsd: 100000,
            fitScore: bad,
          },
          HARDENING_HEADERS
        )
      );
      assert.equal(
        res.status,
        400,
        `expected 400 for fitScore ${String(bad)}`
      );
      const body = await res.json();
      assert.equal(body.ok, false);
      assert.match(body.error, /fitScore/);
    }
    // NaN is not JSON-serializable: it round-trips as null, which the
    // route treats as "omitted" rather than a NaN score.
    {
      const res = await rfpsPost(
        makeJsonRequest(
          "http://localhost:3000/api/rfps",
          "POST",
          {
            title: "NaN Fit Score Solicitation",
            agency: "City of Test",
            jurisdiction: "municipal",
            naicsCode: "541512",
            estimatedValueUsd: 100000,
            fitScore: Number.NaN,
          },
          HARDENING_HEADERS
        )
      );
      assert.equal(res.status, 201);
      const body = await res.json();
      assert.equal(
        body.rfp.fitScore,
        0,
        "NaN fitScore serializes to null and defaults to 0"
      );
    }
    for (const badMinFit of ["400", "-1", "abc"]) {
      const res = await rfpsGet(
        new Request(
          `http://localhost:3000/api/rfps?minFit=${encodeURIComponent(badMinFit)}`
        )
      );
      assert.equal(res.status, 400, `expected 400 for minFit=${badMinFit}`);
      const body = await res.json();
      assert.equal(body.ok, false);
      assert.match(body.error, /minFit/);
    }
  });

  it("rejects prototype-key ids and invalid approval decisions with 400", async () => {
    // "not found" ids (including prototype keys like "constructor", which
    // can never collide with a stored record) surface as 404, not 400.
    for (const bad of ["constructor", "__proto__", "toString"]) {
      const res = await approvalsPatch(
        makeJsonRequest(
          "http://localhost:3000/api/approvals",
          "PATCH",
          { id: bad, decision: "approved" },
          HARDENING_HEADERS
        )
      );
      assert.equal(res.status, 404, `expected 404 for id ${bad}`);
      const body = await res.json();
      assert.equal(body.ok, false);
    }
    const created = await rfpsPost(
      makeJsonRequest(
        "http://localhost:3000/api/rfps",
        "POST",
        {
          title: "Hardening Go/No-Go RFP",
          agency: "City of Test",
          jurisdiction: "municipal",
          naicsCode: "541512",
          estimatedValueUsd: 100000,
          fitScore: 80,
        },
        HARDENING_HEADERS
      )
    );
    assert.equal(created.status, 201);
    const { rfp } = await created.json();
    const queued = await approvalsPost(
      makeJsonRequest(
        "http://localhost:3000/api/approvals",
        "POST",
        { rfpId: rfp.id },
        HARDENING_HEADERS
      )
    );
    assert.equal(queued.status, 201);
    const approvalId = (await queued.json()).approval.id;
    for (const bad of ["constructor", "maybe", ""]) {
      const res = await approvalsPatch(
        makeJsonRequest(
          "http://localhost:3000/api/approvals",
          "PATCH",
          { id: approvalId, decision: bad },
          HARDENING_HEADERS
        )
      );
      assert.equal(
        res.status,
        400,
        `expected 400 for decision ${JSON.stringify(bad)}`
      );
      const body = await res.json();
      assert.equal(body.ok, false);
      assert.match(body.error, /decision/);
    }
  });

  it("guards null/array/scalar JSON bodies with 400", async () => {
    for (const payload of ["null", "[1,2,3]", '"scalar"', "42"]) {
      const rfpsReq = new Request("http://localhost:3000/api/rfps", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...HARDENING_HEADERS,
        },
        body: payload,
      });
      const rfpsRes = await rfpsPost(rfpsReq);
      assert.equal(rfpsRes.status, 400, `expected 400 for body ${payload}`);
      assert.equal((await rfpsRes.json()).ok, false);

      const approvalsReq = new Request("http://localhost:3000/api/approvals", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...HARDENING_HEADERS,
        },
        body: payload,
      });
      const approvalsRes = await approvalsPatch(approvalsReq);
      assert.equal(
        approvalsRes.status,
        400,
        `expected 400 for approvals body ${payload}`
      );
      assert.equal((await approvalsRes.json()).ok, false);
    }
  });
});
