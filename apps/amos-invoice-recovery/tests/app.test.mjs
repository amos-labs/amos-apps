import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createAmosDb,
  signAmosHs256Token,
  verifyOperationReceiptV2,
} from "@amos/app-sdk";

import { GET as healthGet } from "../src/app/api/health/route.ts";
import { GET as upGet, HEAD as upHead } from "../src/app/up/route.ts";
import {
  GET as invoicesGet,
  POST as invoicesPost,
  PATCH as invoicesPatch,
} from "../src/app/api/invoices/route.ts";
import {
  GET as approvalsGet,
  POST as approvalsPost,
  PATCH as approvalsPatch,
} from "../src/app/api/approvals/route.ts";
import { GET as receiptsGet } from "../src/app/api/receipts/route.ts";
import {
  GET as mcpGet,
  POST as mcpPost,
} from "../src/app/api/mcp/route.ts";
import {
  getAgentCard,
  getLlmsTxt,
  setDbForTesting,
  ensureAppSchema,
} from "../src/lib/amos.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const TEST_SECRET = "invoice-recovery-test-hs256-secret";
let tempDir = "";
let storeFile = "";

function makeToken(claims = {}) {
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
    TEST_SECRET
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

function setupFreshDb() {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "amos-invoice-recovery-test-"));
  storeFile = path.join(tempDir, "store.json");
  setDbForTesting(createAmosDb({ fallbackFilePath: storeFile }));
  process.env.AMOS_APP_SHARED_SECRET = TEST_SECRET;
  delete process.env.AMOS_DEMO_MODE;
  delete process.env.AMOS_PLATFORM_URL;
  delete process.env.AMOS_PLATFORM_API_KEY;
}

function cleanupTempDir() {
  setDbForTesting(null);
  if (tempDir && fs.existsSync(tempDir)) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

describe("amos-invoice-recovery health, SDK discovery & deployment artifacts", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("GET /api/health reports truthful storageMode ('file-dev' & 'postgres') and amos.receipt.v2", async () => {
    const res = await healthGet();
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.service, "amos-invoice-recovery");
    assert.equal(body.product_shape, "standalone-app");
    assert.equal(body.ecosystem, "amos");
    assert.equal(body.version, "1.0.0");
    assert.equal(body.storageMode, "file-dev");
    assert.equal(body.databaseConfigured, false);
    assert.equal(body.receiptSchema, "amos.receipt.v2");

    // Verify postgres mode reporting with mocked pg.Pool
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
    const pgRes = await healthGet();
    assert.equal(pgRes.status, 200);
    const pgBody = await pgRes.json();
    assert.equal(pgBody.ok, true);
    assert.equal(pgBody.storageMode, "postgres");
    assert.equal(pgBody.databaseConfigured, true);
    assert.ok(pgQueries.some((q) => q.includes("FORCE ROW LEVEL SECURITY")));
    assert.ok(pgQueries.some((q) => q.includes("SELECT 1")));
  });

  it("verifies SDK-built agent.json, llms.txt, Dockerfile sdk-builder stage, and amos.yaml", () => {
    const agentJsonRaw = fs.readFileSync(
      path.join(ROOT, "public/.well-known/agent.json"),
      "utf8"
    );
    const agentCard = JSON.parse(agentJsonRaw);

    assert.deepEqual(agentCard, getAgentCard());
    assert.equal(agentCard.slug, "amos-invoice-recovery");
    assert.equal(agentCard.name, "Estimate & Invoice Recovery Desk");
    assert.equal(agentCard.receipt_schema, "amos.receipt.v2");
    assert.equal(agentCard.auth.fail_closed, true);
    assert.equal(agentCard.auth.required_entitlement, "app.access");
    assert.equal(agentCard.mcp_endpoint, "/api/mcp");
    assert.ok(Array.isArray(agentCard.mcp_tools) && agentCard.mcp_tools.length === 4);

    const llmsTxt = fs.readFileSync(path.join(ROOT, "public/llms.txt"), "utf8");
    assert.equal(llmsTxt, getLlmsTxt());
    assert.ok(llmsTxt.includes("amos-invoice-recovery"));
    assert.ok(llmsTxt.includes("/api/mcp"));
    assert.ok(llmsTxt.includes("amos.receipt.v2"));
    assert.ok(llmsTxt.includes("$99/mo"));

    const dockerfile = fs.readFileSync(path.join(ROOT, "Dockerfile"), "utf8");
    assert.match(dockerfile, /AS sdk-builder/);
    assert.ok(dockerfile.includes("public.ecr.aws/docker/library/node:20-alpine"));
    assert.ok(!/FROM\s+node:20-alpine/.test(dockerfile));
    assert.ok(
      dockerfile.includes('CMD ["node", "apps/amos-invoice-recovery/server.js"]')
    );

    const amosYaml = fs.readFileSync(path.join(ROOT, "amos.yaml"), "utf8");
    assert.ok(amosYaml.includes("name: amos-invoice-recovery"));
    assert.ok(amosYaml.includes("path: /api/health"));
  });
});

describe("Auth fail-closed, entitlements, multi-tenant RLS isolation & durable lifecycle (/api/invoices)", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("isolates unauthenticated visitors per amos_sandbox_sid cookie (no 401, no cross-visitor RAM leak) while failing closed on forged tokens & missing entitlements", async () => {
    const visitorARes = await invoicesGet(
      new Request("http://localhost:3000/api/invoices")
    );
    assert.equal(visitorARes.status, 200);
    const cookieAHeader = visitorARes.headers.get("set-cookie") ?? "";
    assert.match(cookieAHeader, /amos_sandbox_sid=/);
    assert.match(cookieAHeader, /HttpOnly/);
    assert.match(cookieAHeader, /SameSite=Lax/);
    assert.match(cookieAHeader, /Secure/);
    const cookieAPair = cookieAHeader.split(";")[0];

    const previewA = await visitorARes.json();
    assert.equal(previewA.mode, "sandbox");
    assert.equal(previewA.demo, true);
    const initialCount = previewA.invoices.length;
    assert.ok(initialCount >= 8);
    assert.ok(previewA.metrics.pendingApprovalsCount >= 3);

    // Visitor A creates a new invoice in isolated sandbox -> succeeds with 201!
    const visitorAPost = await invoicesPost(
      makeJsonRequest(
        "http://localhost:3000/api/invoices",
        "POST",
        {
          customerName: "Visitor A Roofing Co",
          contactName: "Alice",
          jobTitle: "Roof Patch",
          amountDollars: 1000,
          daysAging: 15,
        },
        { Cookie: cookieAPair }
      )
    );
    assert.equal(visitorAPost.status, 201);
    const postAData = await visitorAPost.json();
    assert.equal(postAData.mode, "sandbox");
    assert.equal(postAData.snapshot.invoices.length, initialCount + 1);

    // Visitor B (no cookie) gets a brand-new sandbox session without Visitor A's invoice!
    const visitorBRes = await invoicesGet(
      new Request("http://localhost:3000/api/invoices")
    );
    const previewB = await visitorBRes.json();
    assert.equal(previewB.mode, "sandbox");
    assert.equal(previewB.invoices.length, initialCount);
    assert.ok(
      !previewB.invoices.some((inv) => inv.customerName === "Visitor A Roofing Co"),
      "Visitor A sandbox mutation must never leak to Visitor B"
    );

    // Sandbox /api/approvals and /api/receipts return 200 mode: "sandbox"
    assert.equal(
      (
        await approvalsGet(
          new Request("http://localhost:3000/api/approvals", {
            headers: { Cookie: cookieAPair },
          })
        )
      ).status,
      200
    );
    assert.equal(
      (
        await receiptsGet(
          new Request("http://localhost:3000/api/receipts", {
            headers: { Cookie: cookieAPair },
          })
        )
      ).status,
      200
    );

    // Forged JWT MUST fail closed with 401
    const forgedPost = await invoicesPost(
      makeJsonRequest(
        "http://localhost:3000/api/invoices",
        "POST",
        {
          customerName: "Forged Co",
          contactName: "Bad",
          jobTitle: "Roof Patch",
          amountDollars: 1000,
          daysAging: 15,
        },
        { Authorization: "Bearer forged.jwt.token" }
      )
    );
    assert.equal(forgedPost.status, 401);

    // Valid token missing app.access entitlement -> 403
    const noEntToken = makeToken({ entitlements: ["other.app"] });
    const forbidden = await invoicesPost(
      makeJsonRequest(
        "http://localhost:3000/api/invoices",
        "POST",
        {
          customerName: "No Access",
          contactName: "Bob",
          jobTitle: "HVAC Check",
          amountDollars: 500,
          daysAging: 20,
        },
        { Authorization: `Bearer ${noEntToken}` }
      )
    );
    assert.equal(forbidden.status, 403);
  });

  it("isolates orgs, persists durably across restarts, and runs full POST -> draft -> edit -> approve -> mark_paid lifecycle with OperationReceipt v2", async () => {
    const shopAToken = makeToken({
      org_id: "org_shop_alpha",
      email: "owner@shopalpha.example",
    });
    const shopBToken = makeToken({
      org_id: "org_shop_beta",
      email: "owner@shopbeta.example",
    });

    // 1. Shop A adds overdue invoice
    const createRes = await invoicesPost(
      makeJsonRequest(
        "http://localhost:3000/api/invoices",
        "POST",
        {
          customerName: "Redwood Storage Units",
          contactName: "Brenda Cole",
          contactEmail: "bcole@redwoodstorage.com",
          contactPhone: "+1-512-555-0190",
          trade: "roofing",
          jobTitle: "Metal Roof Ridge Cap & Skylight Reseal",
          amountDollars: 9200,
          daysAging: 36,
          recordType: "invoice",
        },
        { "X-Amos-Identity": shopAToken }
      )
    );
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.record.bucket, "30d");
    assert.equal(created.record.amountCents, 920000);
    assert.equal(
      verifyOperationReceiptV2(created.operationReceipt).valid,
      true
    );

    // 2. Shop B sees 0 invoices (strict org isolation)
    const shopBRes = await invoicesGet(
      new Request("http://localhost:3000/api/invoices", {
        headers: { Authorization: `Bearer ${shopBToken}` },
      })
    );
    const shopBData = await shopBRes.json();
    assert.equal(shopBData.orgId, "org_shop_beta");
    assert.equal(shopBData.invoices.length, 0);

    // 3. Simulate restart with brand-new DB handle on same file
    setDbForTesting(createAmosDb({ fallbackFilePath: storeFile }));
    const shopAAfterRestart = await invoicesGet(
      new Request("http://localhost:3000/api/invoices", {
        headers: { Authorization: `Bearer ${shopAToken}` },
      })
    );
    const shopAData = await shopAAfterRestart.json();
    assert.equal(shopAData.invoices.length, 1);
    assert.equal(shopAData.invoices[0].id, created.record.id);

    // 4. Draft nudge -> persists in canonical amos_approval_queue
    const draftRes = await invoicesPatch(
      makeJsonRequest(
        "http://localhost:3000/api/invoices",
        "PATCH",
        {
          action: "draft_nudge",
          invoiceId: created.record.id,
        },
        { Authorization: `Bearer ${shopAToken}` }
      )
    );
    assert.equal(draftRes.status, 200);
    const drafted = await draftRes.json();
    assert.equal(drafted.nudge.status, "pending_approval");
    assert.equal(
      verifyOperationReceiptV2(drafted.operationReceipt).valid,
      true
    );

    // 5. Edit draft prior to approval
    const editRes = await invoicesPatch(
      makeJsonRequest(
        "http://localhost:3000/api/invoices",
        "PATCH",
        {
          action: "edit_nudge",
          nudgeId: drafted.nudge.id,
          subject: "Updated Roof Invoice Reminder",
          body: "Hi Brenda, sharing your direct payment link for the ridge cap job.",
        },
        { Authorization: `Bearer ${shopAToken}` }
      )
    );
    assert.equal(editRes.status, 200);
    const edited = await editRes.json();
    assert.equal(edited.nudge.subject, "Updated Roof Invoice Reminder");
    assert.equal(
      verifyOperationReceiptV2(edited.operationReceipt).valid,
      true
    );

    // 6. Approve via canonical PATCH /api/approvals (Portfolio Inbox compatible!)
    const approveRes = await approvalsPatch(
      makeJsonRequest(
        "http://localhost:3000/api/approvals",
        "PATCH",
        {
          id: drafted.nudge.id,
          decision: "approved",
          approver: "Rick (Owner)",
          rationale: "Confirmed invoice balance in QuickBooks.",
        },
        { Authorization: `Bearer ${shopAToken}` }
      )
    );
    assert.equal(approveRes.status, 200);
    const approved = await approveRes.json();
    assert.equal(approved.mode, "authenticated");
    assert.equal(approved.approval.status, "approved");
    assert.equal(approved.wasEdited, true);
    assert.equal(approved.approval.was_edited, true);
    assert.equal(approved.approval.initial_payload.subject, drafted.nudge.subject);
    assert.equal(approved.approval.payload.subject, "Updated Roof Invoice Reminder");
    assert.equal(approved.nudge.status, "dispatched");
    assert.equal(verifyOperationReceiptV2(approved.receipt).valid, true);
    assert.equal(approved.feedbackSignal.signal_type, "human_approval_decision");

    // 7. Mark Paid -> updates recovered total & emits canonical OperationReceipt v2
    const paidRes = await invoicesPatch(
      makeJsonRequest(
        "http://localhost:3000/api/invoices",
        "PATCH",
        {
          action: "mark_paid",
          invoiceId: created.record.id,
          recoveryMethod: "ach_transfer",
        },
        { Authorization: `Bearer ${shopAToken}` }
      )
    );
    assert.equal(paidRes.status, 200);
    const paid = await paidRes.json();
    assert.equal(paid.record.status, "recovered");
    assert.equal(paid.snapshot.metrics.recoveredThisMonthCents, 920000);
    assert.equal(
      verifyOperationReceiptV2(paid.operationReceipt).valid,
      true
    );

    // 8. Verify canonical /api/receipts ledger
    const receiptsRes = await receiptsGet(
      new Request("http://localhost:3000/api/receipts", {
        headers: { Authorization: `Bearer ${shopAToken}` },
      })
    );
    assert.equal(receiptsRes.status, 200);
    const receiptsJson = await receiptsRes.json();
    assert.equal(receiptsJson.receiptSchema, "amos.receipt.v2");
    assert.ok(receiptsJson.receipts.length >= 4);
    for (const r of receiptsJson.receipts) {
      assert.equal(verifyOperationReceiptV2(r).valid, true);
    }
  });
});

describe("Authenticated MCP JSON-RPC 2.0 endpoint (/api/mcp)", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("handles GET discovery, initialize, tools/list (all 4 tools), and fails closed on unauthenticated writes", async () => {
    const infoRes = await mcpGet();
    assert.equal(infoRes.status, 200);
    const info = await infoRes.json();
    assert.equal(info.server.name, "amos-invoice-recovery");
    assert.equal(info.receipt_schema, "amos.receipt.v2");
    assert.equal(info.tools.length, 4);

    const initRes = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2024-11-05" },
      })
    );
    assert.equal(initRes.status, 200);
    const initJson = await initRes.json();
    assert.equal(initJson.result.serverInfo.name, "amos-invoice-recovery");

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
      "list_overdue_invoices",
      "draft_recovery_nudge",
      "mark_invoice_recovered",
      "get_recovery_metrics",
    ]);

    // Unauthenticated write tool -> HTTP 401 fail-closed
    const blockedDraft = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "draft_recovery_nudge",
          arguments: { invoiceId: "INV-4821" },
        },
      })
    );
    assert.equal(blockedDraft.status, 401);
  });

  it("executes all 4 MCP tools with valid AMOS JWT and emits verifiable OperationReceipt v2 on writes", async () => {
    // 1. Read-only get_recovery_metrics on demo preview
    const metricsRes = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: { name: "get_recovery_metrics", arguments: {} },
      })
    );
    const metricsJson = await metricsRes.json();
    assert.equal(metricsJson.result.isError, false);
    assert.ok(metricsJson.result.structuredContent.recoveredThisMonthCents > 0);
    assert.ok(metricsJson.result.structuredContent.totalOverdueCents > 0);

    // 2. Read-only list_overdue_invoices filtered to 60d+
    const list60Res = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: {
          name: "list_overdue_invoices",
          arguments: { bucket: "60d+" },
        },
      })
    );
    const list60Json = await list60Res.json();
    assert.equal(list60Json.result.structuredContent.count, 1);
    assert.equal(list60Json.result.structuredContent.invoices[0].id, "INV-4821");

    // 3. Authenticated tenant workflow via REST create + MCP draft_recovery_nudge + MCP mark_invoice_recovered
    const token = makeToken({ org_id: "org_mcp_contractor" });
    const authHeaders = { Authorization: `Bearer ${token}` };

    const createRes = await invoicesPost(
      makeJsonRequest(
        "http://localhost:3000/api/invoices",
        "POST",
        {
          customerName: "Pinecrest Property Management",
          contactName: "Heather Brooks",
          contactEmail: "hbrooks@pinecrestpm.com",
          contactPhone: "+1-512-555-0191",
          trade: "roofing",
          jobTitle: "4-Building TPO Flat Roof Elastomeric Coating",
          amountDollars: 18450,
          daysAging: 34,
          recordType: "invoice",
        },
        authHeaders
      )
    );
    const created = await createRes.json();
    const invoiceId = created.record.id;

    // draft_recovery_nudge
    const draftRes = await mcpPost(
      makeJsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 12,
          method: "tools/call",
          params: {
            name: "draft_recovery_nudge",
            arguments: {
              invoiceId,
              channel: "email",
              customNote: "Crew available Thursday morning.",
            },
          },
        },
        authHeaders
      )
    );
    assert.equal(draftRes.status, 200);
    const draftJson = await draftRes.json();
    assert.equal(draftJson.result.isError, false);
    assert.equal(draftJson.result.structuredContent.queuedForOwnerApproval, true);
    assert.equal(draftJson.result.structuredContent.autonomousDispatchBlocked, true);
    assert.equal(draftJson.result.structuredContent.nudge.status, "pending_approval");
    assert.equal(
      verifyOperationReceiptV2(draftJson.result.structuredContent.receipt).valid,
      true
    );

    // mark_invoice_recovered -> supersedes pending nudge & emits OperationReceipt v2
    const recoverRes = await mcpPost(
      makeJsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 13,
          method: "tools/call",
          params: {
            name: "mark_invoice_recovered",
            arguments: {
              invoiceId,
              recoveryMethod: "stripe_payment_link",
              paymentReference: "pi_test_mcp",
            },
          },
        },
        authHeaders
      )
    );
    assert.equal(recoverRes.status, 200);
    const recoverJson = await recoverRes.json();
    assert.equal(recoverJson.result.isError, false);
    assert.equal(recoverJson.result.structuredContent.record.status, "recovered");
    assert.equal(recoverJson.result.structuredContent.supersededNudges, 1);
    assert.equal(
      recoverJson.result.structuredContent.metrics.recoveredThisMonthCents,
      1845000
    );
    assert.equal(
      verifyOperationReceiptV2(recoverJson.result.structuredContent.receipt).valid,
      true
    );

    // Explicit AMOS_DEMO_MODE=1 sandbox opt-in
    process.env.AMOS_DEMO_MODE = "1";
    const demoDraft = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 14,
        method: "tools/call",
        params: {
          name: "draft_recovery_nudge",
          arguments: { invoiceId: "EST-2104", channel: "email" },
        },
      })
    );
    assert.equal(demoDraft.status, 200);
    const demoDraftJson = await demoDraft.json();
    assert.equal(demoDraftJson.result.isError, false);
    assert.equal(demoDraftJson.result.structuredContent.demo, true);
    delete process.env.AMOS_DEMO_MODE;

    // Unknown method returns -32601
    const unknownRes = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 99,
        method: "tools/does_not_exist",
      })
    );
    const unknownJson = await unknownRes.json();
    assert.equal(unknownJson.error.code, -32601);
  });

  it("rejects non-object JSON bodies (null, arrays, scalars) with HTTP 400 on POST & PATCH /api/invoices", async () => {
    const token = makeToken({ org_id: "org_body_guard" });
    const authHeaders = { Authorization: `Bearer ${token}` };

    for (const badBody of [null, [1, 2, 3], "just-a-string", 42, true]) {
      const postRes = await invoicesPost(
        makeJsonRequest(
          "http://localhost:3000/api/invoices",
          "POST",
          badBody,
          authHeaders
        )
      );
      assert.equal(postRes.status, 400);
      const postJson = await postRes.json();
      assert.equal(typeof postJson.error, "string");
      assert.match(postJson.error, /object/i);
    }

    for (const badBody of [null, ["approve"], 7, false]) {
      const patchRes = await invoicesPatch(
        makeJsonRequest(
          "http://localhost:3000/api/invoices",
          "PATCH",
          badBody,
          authHeaders
        )
      );
      assert.equal(patchRes.status, 400);
      const patchJson = await patchRes.json();
      assert.equal(typeof patchJson.error, "string");
    }
  });

  it("validates ?status= on /api/approvals, clamps ?limit=, and never defaults unknown decisions to approved", async () => {
    const token = makeToken({ org_id: "org_approvals_guard" });
    const authHeaders = { Authorization: `Bearer ${token}` };

    // Unknown status -> 400 (never silently ignored)
    const badStatusRes = await approvalsGet(
      new Request("http://localhost:3000/api/approvals?status=nonsense", {
        headers: authHeaders,
      })
    );
    assert.equal(badStatusRes.status, 400);

    // Known status passes validation
    const okStatusRes = await approvalsGet(
      new Request("http://localhost:3000/api/approvals?status=pending", {
        headers: authHeaders,
      })
    );
    assert.equal(okStatusRes.status, 200);

    // limit= clamps NaN/negative/huge values instead of throwing or overflowing
    for (const limit of ["0", "-5", "not-a-number", "999999"]) {
      const limitRes = await approvalsGet(
        new Request(`http://localhost:3000/api/approvals?limit=${encodeURIComponent(limit)}`, {
          headers: authHeaders,
        })
      );
      assert.equal(limitRes.status, 200);
      const limitJson = await limitRes.json();
      assert.ok(Array.isArray(limitJson.approvals));
      assert.ok(limitJson.approvals.length <= 500);
    }

    // Missing or unrecognized decision/action -> 400, never defaulted to approval
    const createRes = await approvalsPost(
      makeJsonRequest(
        "http://localhost:3000/api/approvals",
        "POST",
        { title: "Guard test approval", summary: "Never defaulted to approval." },
        authHeaders
      )
    );
    assert.equal(createRes.status, 201);
    const createdApproval = await createRes.json();
    const approvalId = createdApproval.approval?.id ?? createdApproval.id;

    for (const badDecision of [undefined, "maybe", "", 42, { approved: true }]) {
      const body = badDecision === undefined ? { id: approvalId } : { id: approvalId, decision: badDecision };
      const patchRes = await approvalsPatch(
        makeJsonRequest(
          "http://localhost:3000/api/approvals",
          "PATCH",
          body,
          authHeaders
        )
      );
      assert.equal(patchRes.status, 400);
      const patchJson = await patchRes.json();
      assert.equal(patchJson.ok, false);
      assert.match(patchJson.error, /decision/i);
    }

    // Fallback key `action` is honored strictly too
    const actionBadRes = await approvalsPatch(
      makeJsonRequest(
        "http://localhost:3000/api/approvals",
        "PATCH",
        { id: approvalId, action: "sounds-fine" },
        authHeaders
      )
    );
    assert.equal(actionBadRes.status, 400);

    // Approval record is still pending — nothing was implicitly approved
    const stillPendingRes = await approvalsGet(
      new Request("http://localhost:3000/api/approvals?status=pending", {
        headers: authHeaders,
      })
    );
    assert.equal(stillPendingRes.status, 200);
    const stillPendingJson = await stillPendingRes.json();
    assert.ok(
      stillPendingJson.approvals.some((a) => a.id === approvalId),
      "Unknown decisions must leave the approval pending, never auto-approved"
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
    assert.equal(body.service, "amos-invoice-recovery");
    assert.equal(body.error, "health_check_failed");
  });
});
