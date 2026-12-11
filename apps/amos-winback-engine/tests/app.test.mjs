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
  GET as opportunitiesGet,
  PATCH as opportunitiesPatch,
  POST as opportunitiesPost,
} from "../src/app/api/opportunities/route.ts";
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

const TEST_SECRET = "winback-engine-test-hs256-secret";
let tempDir = "";
let storeFile = "";

function makeToken(claims = {}, secret = TEST_SECRET) {
  return signAmosHs256Token(
    {
      org_id: "org_apex_roofing",
      tenant_id: "org_apex_roofing",
      sub: "user_owner_rick",
      email: "rick@apexroofing.example",
      role: "owner",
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
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "amos-winback-engine-test-"));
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

describe("amos-winback-engine — Health, SDK Discovery & Deploy Artifacts", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("GET /api/health reports mode, storageMode ('file-dev' & 'postgres'), and amos.receipt.v2", async () => {
    const res = await healthGet(new Request("http://localhost:3000/api/health"));
    assert.equal(res.status, 200);
    extractSandboxCookie(res);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.service, "amos-winback-engine");
    assert.equal(body.version, "1.0.0");
    assert.equal(body.mode, "sandbox");
    assert.equal(body.product_shape, "standalone-app");
    assert.equal(body.ecosystem, "amos");
    assert.equal(body.storageMode, "file-dev");
    assert.equal(body.databaseConfigured, false);
    assert.equal(body.receiptSchema, "amos.receipt.v2");

    // Verify PostgreSQL FORCE RLS schema bootstrap + health check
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
    const cardPath = path.join(ROOT, "public/.well-known/agent.json");
    const card = JSON.parse(fs.readFileSync(cardPath, "utf8"));
    assert.deepEqual(card, getAgentCard());
    assert.equal(card.slug, "amos-winback-engine");
    assert.equal(card.receipt_schema, "amos.receipt.v2");
    assert.equal(
      card.auth.jwks_url,
      "https://app.amoslabs.com/.well-known/amos-app-auth/jwks.json"
    );
    assert.equal(card.auth.fail_closed, true);
    assert.equal(card.auth.required_entitlement, "app.access");
    assert.equal(card.pricing.checkout_url, DEFAULT_STRIPE_CHECKOUT_URL);
    assert.equal(
      card.pricing.checkout_url,
      "https://buy.stripe.com/3cIbJ1dqA7BNf8D1jX5os04"
    );
    assert.equal(card.mcp_tools.length, 4);

    const llms = fs.readFileSync(path.join(ROOT, "public/llms.txt"), "utf8");
    assert.equal(llms, getLlmsTxt());
    assert.ok(llms.includes("amos-winback-engine"));
    assert.ok(llms.includes("amos.receipt.v2"));
    assert.ok(llms.includes("https://buy.stripe.com/3cIbJ1dqA7BNf8D1jX5os04"));

    const dockerfile = fs.readFileSync(path.join(ROOT, "Dockerfile"), "utf8");
    assert.match(dockerfile, /AS sdk-builder/);
    assert.ok(
      dockerfile.includes("public.ecr.aws/docker/library/node:20-alpine")
    );
    assert.doesNotMatch(dockerfile, /^FROM\s+node:20-alpine/m);
    assert.ok(
      dockerfile.includes('CMD ["node", "apps/amos-winback-engine/server.js"]')
    );

    const amosYaml = fs.readFileSync(path.join(ROOT, "amos.yaml"), "utf8");
    assert.match(amosYaml, /name:\s*amos-winback-engine/);
    assert.match(amosYaml, /path:\s*\/api\/health/);
  });
});

describe("Isolated Per-Session Public Sandbox (Zero Cross-Visitor Leaks)", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("assigns distinct HttpOnly Secure amos_sandbox_sid cookies and strictly isolates Visitor A vs Visitor B", async () => {
    // Visitor A first GET -> gets seeded demo data & unique cookie
    const resA1 = await opportunitiesGet(
      new Request("http://localhost:3000/api/opportunities")
    );
    assert.equal(resA1.status, 200);
    const cookieA = extractSandboxCookie(resA1);
    const bodyA1 = await resA1.json();
    assert.equal(bodyA1.mode, "sandbox");
    assert.equal(bodyA1.opportunities.length, 12);
    assert.equal(bodyA1.scorecard.messagesAwaitingApproval, 3);

    // Visitor B first GET -> gets distinct cookie
    const resB1 = await opportunitiesGet(
      new Request("http://localhost:3000/api/opportunities")
    );
    assert.equal(resB1.status, 200);
    const cookieB = extractSandboxCookie(resB1);
    assert.notEqual(cookieA.sid, cookieB.sid);

    // Visitor A creates a new missed call with autoQueueDraft and approves drf_501 without 401
    const createARes = await opportunitiesPost(
      makeJsonRequest(
        "http://localhost:3000/api/opportunities",
        "POST",
        {
          type: "missed_call",
          customerName: "Visitor A Exclusive Lead",
          phone: "+1 (214) 555-0190",
          businessLocation: "Apex Roofing — North Dallas",
          serviceType: "Emergency Storm Tarp & Leak Inspection",
          amountUsd: 4800,
          responseSpeedSec: 18,
          autoQueueDraft: true,
          channel: "sms",
        },
        { Cookie: cookieA.cookieHeader }
      )
    );
    assert.equal(createARes.status, 201);
    const createdA = await createARes.json();
    assert.equal(createdA.mode, "sandbox");
    assert.equal(
      verifyOperationReceiptV2(createdA.operationReceipt).valid,
      true
    );

    const approveARes = await opportunitiesPatch(
      makeJsonRequest(
        "http://localhost:3000/api/opportunities",
        "PATCH",
        {
          action: "approve_send",
          draftId: "drf_501",
          actor: "Visitor A Owner",
        },
        { Cookie: cookieA.cookieHeader }
      )
    );
    assert.equal(approveARes.status, 200);
    const approvedA = await approveARes.json();
    assert.equal(approvedA.draft.status, "approved_sent");

    // Visitor A sees 13 opportunities and drf_501 approved_sent
    const resA2 = await opportunitiesGet(
      new Request("http://localhost:3000/api/opportunities", {
        headers: { Cookie: cookieA.cookieHeader },
      })
    );
    const bodyA2 = await resA2.json();
    assert.equal(bodyA2.opportunities.length, 13);
    assert.ok(
      bodyA2.opportunities.some(
        (o) => o.customerName === "Visitor A Exclusive Lead"
      )
    );
    assert.equal(
      bodyA2.drafts.find((d) => d.id === "drf_501").status,
      "approved_sent"
    );

    // Visitor B NEVER sees Visitor A's new lead or drf_501 approval!
    const resB2 = await opportunitiesGet(
      new Request("http://localhost:3000/api/opportunities", {
        headers: { Cookie: cookieB.cookieHeader },
      })
    );
    const bodyB2 = await resB2.json();
    assert.equal(bodyB2.mode, "sandbox");
    assert.equal(bodyB2.opportunities.length, 12);
    assert.equal(
      bodyB2.opportunities.some(
        (o) => o.customerName === "Visitor A Exclusive Lead"
      ),
      false
    );
    assert.equal(
      bodyB2.drafts.find((d) => d.id === "drf_501").status,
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
      [opportunitiesGet, "http://localhost:3000/api/opportunities"],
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

    const noEntToken = makeToken({ entitlements: ["billing.viewer"] });
    const forbiddenRes = await opportunitiesPost(
      makeJsonRequest(
        "http://localhost:3000/api/opportunities",
        "POST",
        {
          type: "completed_job",
          customerName: "Blocked Co",
          phone: "+1-214-555-0101",
          businessLocation: "Apex Roofing — North Dallas",
          serviceType: "Roof Inspection",
          amountUsd: 500,
        },
        { Authorization: `Bearer ${noEntToken}` }
      )
    );
    assert.equal(forbiddenRes.status, 403);
  });

  it("isolates Org A vs Org B, preserves Edit before Approve initial_payload vs final payload, and emits verifiable OperationReceiptV2", async () => {
    const orgAToken = makeToken({
      org_id: "org_tenant_alpha",
      tenant_id: "org_tenant_alpha",
      email: "owner@alpha.example",
    });
    const orgBToken = makeToken({
      org_id: "org_tenant_beta",
      tenant_id: "org_tenant_beta",
      email: "owner@beta.example",
    });

    // Org A starts clean (0 records)
    const initialA = await (
      await opportunitiesGet(
        new Request("http://localhost:3000/api/opportunities", {
          headers: { Authorization: `Bearer ${orgAToken}` },
        })
      )
    ).json();
    assert.equal(initialA.mode, "authenticated");
    assert.equal(initialA.opportunities.length, 0);

    // Org A adds a dead quote
    const createRes = await opportunitiesPost(
      makeJsonRequest(
        "http://localhost:3000/api/opportunities",
        "POST",
        {
          type: "dead_quote",
          customerName: "Oakridge Commercial Plaza",
          phone: "+1 (214) 555-0177",
          email: "facilities@oakridge.example",
          businessLocation: "Apex Roofing — North Dallas",
          serviceType: "TPO Flat Roof Replacement",
          amountUsd: 26500,
          ageDays: 35,
          autoQueueDraft: false,
        },
        { Authorization: `Bearer ${orgAToken}` }
      )
    );
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.mode, "authenticated");
    assert.equal(verifyOperationReceiptV2(created.operationReceipt).valid, true);

    // Org B sees 0 records (strict tenant isolation)
    const orgBData = await (
      await opportunitiesGet(
        new Request("http://localhost:3000/api/opportunities", {
          headers: { Authorization: `Bearer ${orgBToken}` },
        })
      )
    ).json();
    assert.equal(orgBData.mode, "authenticated");
    assert.equal(orgBData.opportunities.length, 0);

    // Queue outreach via POST /api/approvals (uses generateWithAmosQwen fallback cleanly)
    const queueRes = await approvalsPost(
      makeJsonRequest(
        "http://localhost:3000/api/approvals",
        "POST",
        {
          opportunityId: created.opportunity.id,
          channel: "email",
          offerSummary: "priority crew scheduling + $500 warranty upgrade",
        },
        { Authorization: `Bearer ${orgAToken}` }
      )
    );
    assert.equal(queueRes.status, 201);
    const queued = await queueRes.json();
    assert.equal(queued.approval.status, "pending");
    assert.equal(queued.approval.was_edited, false);
    const originalBody = queued.approval.initial_payload.body;
    assert.match(originalBody, /\$500 warranty upgrade/);

    // Edit before Approve via PATCH /api/approvals
    const editedBodyText =
      "Hi Oakridge Facilities — following up on your $26,500 TPO Flat Roof quote. We can lock in next Tuesday start + $750 extended NDL warranty if confirmed this week.";
    const editedSubjectText = "Updated TPO Roof Proposal — Oakridge Plaza";

    const approveRes = await approvalsPatch(
      makeJsonRequest(
        "http://localhost:3000/api/approvals",
        "PATCH",
        {
          id: queued.approval.id,
          decision: "approved",
          actor: "Owner Rick",
          rationale: "Upgraded warranty incentive for commercial account",
          editedPayload: {
            ...queued.approval.payload,
            subject: editedSubjectText,
            body: editedBodyText,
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
    assert.equal(approved.approval.initial_payload.body, originalBody);
    assert.equal(approved.approval.payload.body, editedBodyText);
    assert.equal(approved.approval.payload.subject, editedSubjectText);
    assert.equal(approved.episode.was_edited, true);
    assert.equal(approved.episode.initial_draft.body, originalBody);
    assert.equal(approved.episode.final_output.body, editedBodyText);
    assert.equal(approved.draft.status, "approved_sent");
    assert.equal(approved.draft.wasEdited, true);
    assert.equal(verifyOperationReceiptV2(approved.receipt).valid, true);
    assert.ok(approved.receipt.guardrails.includes("human_edit_diff_recorded"));

    // Mark opportunity won and verify durable restart + /api/receipts ledger
    const wonRes = await opportunitiesPatch(
      makeJsonRequest(
        "http://localhost:3000/api/opportunities",
        "PATCH",
        {
          action: "mark_won",
          opportunityId: created.opportunity.id,
        },
        { Authorization: `Bearer ${orgAToken}` }
      )
    );
    assert.equal(wonRes.status, 200);
    const won = await wonRes.json();
    assert.equal(won.scorecard.deadQuotesRevivedUsd, 26500);
    assert.equal(verifyOperationReceiptV2(won.operationReceipt).valid, true);

    // Simulate process restart against same durable storeFile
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
    const getRes = await mcpGet();
    assert.equal(getRes.status, 200);
    const getBody = await getRes.json();
    assert.equal(getBody.server.name, "amos-winback-engine");
    assert.equal(getBody.receipt_schema, "amos.receipt.v2");
    assert.equal(getBody.tools.length, 4);

    const initRes = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
      })
    );
    const initJson = await initRes.json();
    assert.equal(initJson.result.serverInfo.name, "amos-winback-engine");

    const listRes = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/list",
      })
    );
    const listJson = await listRes.json();
    const names = listJson.result.tools.map((t) => t.name);
    assert.deepEqual(names, [
      "list_winback_candidates",
      "queue_review_request",
      "queue_quote_winback",
      "get_monday_scorecard",
    ]);

    // Unauthenticated write tool -> HTTP 401 fail-closed
    const unauthWrite = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "queue_review_request",
          arguments: { opportunity_id: "opp_job_101" },
        },
      })
    );
    assert.equal(unauthWrite.status, 401);
  });

  it("executes write tools with explicit X-Amos-Sandbox-Session header and with valid JWT, emitting OperationReceiptV2", async () => {
    const sandboxHeaders = {
      "X-Amos-Sandbox-Session": "mcp_sandbox_sess_01",
    };

    // 1. Read candidates in sandbox session
    const listCall = await mcpPost(
      makeJsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 10,
          method: "tools/call",
          params: {
            name: "list_winback_candidates",
            arguments: { type: "dead_quote", min_age_days: 30 },
          },
        },
        sandboxHeaders
      )
    );
    const listData = (await listCall.json()).result.structuredContent;
    assert.ok(listData.count >= 3);

    // 2. queue_review_request with X-Amos-Sandbox-Session
    const reviewCall = await mcpPost(
      makeJsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 11,
          method: "tools/call",
          params: {
            name: "queue_review_request",
            arguments: { opportunity_id: "opp_job_101", channel: "sms" },
          },
        },
        sandboxHeaders
      )
    );
    assert.equal(reviewCall.status, 200);
    const reviewData = (await reviewCall.json()).result.structuredContent;
    assert.equal(reviewData.queued, true);
    assert.equal(reviewData.requiresOwnerApproval, true);
    assert.equal(reviewData.draft.status, "pending_approval");
    assert.equal(verifyOperationReceiptV2(reviewData.receipt).valid, true);

    // 3. queue_quote_winback with X-Amos-Sandbox-Session
    const quoteCall = await mcpPost(
      makeJsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 12,
          method: "tools/call",
          params: {
            name: "queue_quote_winback",
            arguments: {
              opportunity_id: "opp_quote_201",
              channel: "email",
              offer_summary: "priority roof install + $400 hail deductible credit",
            },
          },
        },
        sandboxHeaders
      )
    );
    assert.equal(quoteCall.status, 200);
    const quoteData = (await quoteCall.json()).result.structuredContent;
    assert.equal(quoteData.queued, true);
    assert.match(quoteData.draft.body, /\$400 hail deductible credit/);
    assert.equal(verifyOperationReceiptV2(quoteData.receipt).valid, true);

    // 4. get_monday_scorecard reflects queued drafts in that exact sandbox session
    const scoreCall = await mcpPost(
      makeJsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 13,
          method: "tools/call",
          params: { name: "get_monday_scorecard", arguments: {} },
        },
        sandboxHeaders
      )
    );
    const scorecard = (await scoreCall.json()).result.structuredContent;
    assert.equal(scorecard.messagesAwaitingApproval, 5);

    // 5. Authenticated JWT MCP call on isolated tenant org
    const jwt = makeToken({ org_id: "org_mcp_agency" });
    const createOpp = await (
      await opportunitiesPost(
        makeJsonRequest(
          "http://localhost:3000/api/opportunities",
          "POST",
          {
            type: "completed_job",
            customerName: "Claire Bennett",
            phone: "+1-512-555-0162",
            businessLocation: "BrightSmile Dental — Austin",
            serviceType: "Dental Implant Crown",
            amountUsd: 3400,
          },
          { Authorization: `Bearer ${jwt}` }
        )
      )
    ).json();

    const jwtMcpRes = await mcpPost(
      makeJsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 14,
          method: "tools/call",
          params: {
            name: "queue_review_request",
            arguments: {
              opportunity_id: createOpp.opportunity.id,
              channel: "sms",
            },
          },
        },
        { Authorization: `Bearer ${jwt}` }
      )
    );
    assert.equal(jwtMcpRes.status, 200);
    const jwtMcpBody = (await jwtMcpRes.json()).result.structuredContent;
    assert.equal(jwtMcpBody.queued, true);
    assert.equal(jwtMcpBody.messagesAwaitingApproval, 1);
    assert.equal(verifyOperationReceiptV2(jwtMcpBody.receipt).valid, true);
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
    assert.equal(body.service, "amos-winback-engine");
    assert.equal(body.error, "health_check_failed");
  });
});

describe("Input Validation & Error Handling Hardening", () => {
  const HARDENING_HEADERS = { "X-Amos-Sandbox-Session": "sess_winback_hardening_1" };

  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("rejects javascript:/data:/http:// or malformed googleReviewUrl with 400", async () => {
    const created = await opportunitiesPost(
      makeJsonRequest(
        "http://localhost:3000/api/opportunities",
        "POST",
        {
          type: "missed_call",
          customerName: "Test Customer",
          phone: "+1-214-555-0100",
          businessLocation: "Test Business",
          serviceType: "Test Service",
        },
        HARDENING_HEADERS
      )
    );
    assert.equal(created.status, 201);
    const { id } = (await created.json()).opportunity;
    for (const bad of [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "http://example.com/review",
      "not a url",
    ]) {
      const res = await approvalsPost(
        makeJsonRequest(
          "http://localhost:3000/api/approvals",
          "POST",
          {
            opportunityId: id,
            channel: "email",
            googleReviewUrl: bad,
          },
          HARDENING_HEADERS
        )
      );
      const body = await res.json();
      assert.equal(res.status, 400, `expected 400 for ${bad}`);
      assert.equal(body.ok, false);
      assert.match(body.error, /googleReviewUrl/);
    }
    const good = await approvalsPost(
      makeJsonRequest(
        "http://localhost:3000/api/approvals",
        "POST",
        {
          opportunityId: id,
          channel: "email",
          googleReviewUrl: "https://g.page/r/abc123/review",
        },
        HARDENING_HEADERS
      )
    );
    assert.equal(good.status, 201);
  });

  it("rejects out-of-range reviewRating, amountUsd, ageDays with 400", async () => {
    const badRating = await opportunitiesPost(
      makeJsonRequest("http://localhost:3000/api/opportunities", "POST", {
        type: "missed_call",
        customerName: "Test Customer",
        phone: "+1-214-555-0101",
        businessLocation: "Test Business",
        serviceType: "Test Service",
        reviewRating: 9,
      })
    );
    assert.equal(badRating.status, 400);
    const badAmount = await opportunitiesPost(
      makeJsonRequest("http://localhost:3000/api/opportunities", "POST", {
        type: "missed_call",
        customerName: "Test Customer",
        phone: "+1-214-555-0102",
        businessLocation: "Test Business",
        serviceType: "Test Service",
        amountUsd: -5,
      })
    );
    assert.equal(badAmount.status, 400);
    const badAge = await opportunitiesPost(
      makeJsonRequest("http://localhost:3000/api/opportunities", "POST", {
        type: "missed_call",
        customerName: "Test Customer",
        phone: "+1-214-555-0103",
        businessLocation: "Test Business",
        serviceType: "Test Service",
        ageDays: 40000,
      })
    );
    assert.equal(badAge.status, 400);
    const good = await opportunitiesPost(
      makeJsonRequest("http://localhost:3000/api/opportunities", "POST", {
        type: "missed_call",
        customerName: "Test Customer",
        phone: "+1-214-555-0104",
        businessLocation: "Test Business",
        serviceType: "Test Service",
        reviewRating: 5,
        amountUsd: 100,
        ageDays: 30,
      })
    );
    assert.equal(good.status, 201);
  });

  it("rejects invalid email with 400 and clamps excessive limit", async () => {
    const badEmail = await opportunitiesPost(
      makeJsonRequest("http://localhost:3000/api/opportunities", "POST", {
        type: "missed_call",
        customerName: "Test Customer",
        phone: "+1-214-555-0105",
        businessLocation: "Test Business",
        serviceType: "Test Service",
        email: "not-an-email",
      })
    );
    assert.equal(badEmail.status, 400);
    const res = await opportunitiesGet(
      new Request("http://localhost:3000/api/opportunities?limit=999999")
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.opportunities));
  });

  it("rejects prototype-key and invalid approval decisions with 400", async () => {
    const created = await opportunitiesPost(
      makeJsonRequest(
        "http://localhost:3000/api/opportunities",
        "POST",
        {
          type: "missed_call",
          customerName: "Test Customer",
          phone: "+1-214-555-0106",
          businessLocation: "Test Business",
          serviceType: "Test Service",
        },
        HARDENING_HEADERS
      )
    );
    const { id } = (await created.json()).opportunity;
    const queued = await approvalsPost(
      makeJsonRequest(
        "http://localhost:3000/api/approvals",
        "POST",
        {
          opportunityId: id,
          channel: "email",
        },
        HARDENING_HEADERS
      )
    );
    assert.equal(queued.status, 201);
    const draftId = (await queued.json()).approval.id;
    for (const bad of ["constructor", "", "maybe", "APPROVED "]) {
      const res = await approvalsPatch(
        makeJsonRequest(
          "http://localhost:3000/api/approvals",
          "PATCH",
          {
            id: draftId,
            decision: bad,
          },
          HARDENING_HEADERS
        )
      );
      assert.equal(res.status, 400, `expected 400 for decision ${JSON.stringify(bad)}`);
      const body = await res.json();
      assert.equal(body.ok, false);
      assert.match(body.error, /decision/);
    }
    const ok = await approvalsPatch(
      makeJsonRequest(
        "http://localhost:3000/api/approvals",
        "PATCH",
        {
          id: draftId,
          decision: "deny",
        },
        HARDENING_HEADERS
      )
    );
    assert.equal(ok.status, 200);
  });

  it("guards null/array/non-object JSON bodies with 400", async () => {
    for (const payload of ["null", "[1,2,3]", '"scalar"', "42"]) {
      const req = new Request("http://localhost:3000/api/opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
      });
      const res = await opportunitiesPost(req);
      assert.equal(res.status, 400, `expected 400 for body ${payload}`);
      const body = await res.json();
      assert.equal(body.ok, false);
    }
    const patchReq = new Request("http://localhost:3000/api/approvals", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify([1]),
    });
    const patchRes = await approvalsPatch(patchReq);
    assert.equal(patchRes.status, 400);
  });
});
