import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  createAmosDb,
  signAmosHs256Token,
  verifyOperationReceiptV2,
} from "@amos/app-sdk";

import { GET as healthGet } from "../src/app/api/health/route.ts";
import { GET as upGet, HEAD as upHead } from "../src/app/up/route.ts";
import {
  GET as intakesGet,
  PATCH as intakesPatch,
  POST as intakesPost,
} from "../src/app/api/intakes/route.ts";
import {
  GET as approvalsGet,
  POST as approvalsPost,
  PATCH as approvalsPatch,
} from "../src/app/api/approvals/route.ts";
import { GET as receiptsGet } from "../src/app/api/receipts/route.ts";
import { GET as mcpGet, POST as mcpPost } from "../src/app/api/mcp/route.ts";
import {
  getAgentCard,
  getLlmsTxt,
  setDbForTesting,
  ensureAppSchema,
} from "../src/lib/amos.ts";
import {
  DEFAULT_STRIPE_CHECKOUT_URL,
  buildMatterRetainerUrl,
  getStripeCheckoutUrl,
} from "../src/lib/config.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const TEST_SECRET = "law-intake-test-hs256-secret";
let tempDir = "";
let storeFile = "";

function makeToken(claims = {}) {
  return signAmosHs256Token(
    {
      org_id: "org_vanguard_law",
      tenant_id: "org_vanguard_law",
      sub: "user_partner_sterling",
      email: "dsterling@vanguardsterling.law",
      role: "partner",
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
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "amos-law-intake-test-"));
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

describe("amos-law-intake health, SDK discovery & deployment contracts", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("GET /api/health reports truthful storageMode ('file-dev' & 'postgres') and amos.receipt.v2", async () => {
    const res = await healthGet();
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.service, "amos-law-intake");
    assert.equal(data.version, "1.0.0");
    assert.equal(data.product_shape, "standalone-app");
    assert.equal(data.ecosystem, "amos");
    assert.equal(data.storageMode, "file-dev");
    assert.equal(data.databaseConfigured, false);
    assert.equal(data.receiptSchema, "amos.receipt.v2");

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
    const pgData = await pgRes.json();
    assert.equal(pgData.ok, true);
    assert.equal(pgData.storageMode, "postgres");
    assert.equal(pgData.databaseConfigured, true);
    assert.ok(pgQueries.some((q) => q.includes("FORCE ROW LEVEL SECURITY")));
    assert.ok(pgQueries.some((q) => q.includes("SELECT 1")));
  });

  it("verifies SDK-built agent.json, llms.txt, Dockerfile sdk-builder stage, and amos.yaml", () => {
    const agentJsonPath = path.join(ROOT, "public", ".well-known", "agent.json");
    const llmsTxtPath = path.join(ROOT, "public", "llms.txt");
    const agentContextPath = path.join(ROOT, "public", "agent-context.md");
    const amosYamlPath = path.join(ROOT, "amos.yaml");
    const dockerfilePath = path.join(ROOT, "Dockerfile");

    for (const filePath of [
      agentJsonPath,
      llmsTxtPath,
      agentContextPath,
      amosYamlPath,
      dockerfilePath,
    ]) {
      assert.ok(fs.existsSync(filePath), `Missing required file: ${filePath}`);
    }

    const agentCard = JSON.parse(fs.readFileSync(agentJsonPath, "utf8"));
    assert.deepEqual(agentCard, getAgentCard());
    assert.equal(agentCard.slug, "amos-law-intake");
    assert.equal(agentCard.receipt_schema, "amos.receipt.v2");
    assert.equal(agentCard.auth.fail_closed, true);
    assert.equal(agentCard.auth.required_entitlement, "app.access");
    assert.equal(agentCard.mcp_endpoint, "/api/mcp");

    const llmsTxt = fs.readFileSync(llmsTxtPath, "utf8");
    assert.equal(llmsTxt, getLlmsTxt());
    assert.match(llmsTxt, /amos-law-intake/);
    assert.match(llmsTxt, /amos\.receipt\.v2/);
    assert.match(llmsTxt, /\/api\/mcp/);

    const dockerfile = fs.readFileSync(dockerfilePath, "utf8");
    assert.match(dockerfile, /AS sdk-builder/);
    assert.match(dockerfile, /public\.ecr\.aws\/docker\/library\/node:20-alpine/);
    assert.doesNotMatch(dockerfile, /^FROM node:20-alpine/m);
    assert.match(dockerfile, /CMD \["node", "apps\/amos-law-intake\/server\.js"\]/);

    const amosYaml = fs.readFileSync(amosYamlPath, "utf8");
    assert.match(amosYaml, /name:\s*amos-law-intake/);
    assert.match(amosYaml, /path:\s*\/api\/health/);
  });
});

describe("Auth fail-closed, entitlements, multi-tenant RLS isolation & durable persistence", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("separates law firm SaaS Stripe checkout link from prospective client trust retainer URL", () => {
    delete process.env.NEXT_PUBLIC_STRIPE_CHECKOUT_URL;
    delete process.env.NEXT_PUBLIC_FIRM_RETAINER_CHECKOUT_URL;
    assert.equal(
      getStripeCheckoutUrl(),
      "https://buy.stripe.com/28EaEXfyI7BN0dJ1jX5os00"
    );
    assert.equal(getStripeCheckoutUrl(), DEFAULT_STRIPE_CHECKOUT_URL);

    const retainerUrl = buildMatterRetainerUrl("MAT-2026-0199", 750000);
    assert.equal(retainerUrl, "/intake?retainer=1&matter=MAT-2026-0199&retainer_usd=7500");
    assert.ok(
      !retainerUrl.includes(DEFAULT_STRIPE_CHECKOUT_URL),
      "Client retainer link must never point prospective clients to the firm's AMOS SaaS subscription checkout"
    );
  });

  it("isolates unauthenticated visitors per amos_sandbox_sid cookie (no 401, no cross-visitor RAM leak) while failing closed on forged tokens & missing entitlements", async () => {
    // Visitor A (unauthenticated) -> gets amos_sandbox_sid cookie + mode: "sandbox"
    const visitorAGet = await intakesGet(
      new Request("http://localhost:3000/api/intakes")
    );
    assert.equal(visitorAGet.status, 200);
    const cookieAHeader = visitorAGet.headers.get("set-cookie") ?? "";
    assert.match(cookieAHeader, /amos_sandbox_sid=/);
    assert.match(cookieAHeader, /HttpOnly/);
    assert.match(cookieAHeader, /SameSite=Lax/);
    assert.match(cookieAHeader, /Secure/);
    const cookieAPair = cookieAHeader.split(";")[0];

    const previewA = await visitorAGet.json();
    assert.equal(previewA.ok, true);
    assert.equal(previewA.mode, "sandbox");
    assert.equal(previewA.demo, true);
    const initialCount = previewA.intakes.length;
    assert.ok(initialCount >= 6);

    // Visitor A submits anonymous public intake (source: "public_portal") -> succeeds with 201!
    const visitorAPost = await intakesPost(
      makeJsonRequest(
        "http://localhost:3000/api/intakes",
        "POST",
        {
          clientName: "Visitor A Sandbox Client",
          clientEmail: "visitorA@example.com",
          practiceArea: "Commercial Litigation",
          summary: "Isolated sandbox public intake submission.",
          source: "public_portal",
        },
        { Cookie: cookieAPair }
      )
    );
    assert.equal(visitorAPost.status, 201);
    const postAData = await visitorAPost.json();
    assert.equal(postAData.mode, "sandbox");
    assert.equal(postAData.intake.source, "public_portal");
    assert.equal(postAData.snapshot.intakes.length, initialCount + 1);

    // Visitor B (unauthenticated, no cookie) -> gets a fresh isolated sandbox session WITHOUT Visitor A's intake!
    const visitorBGet = await intakesGet(
      new Request("http://localhost:3000/api/intakes")
    );
    assert.equal(visitorBGet.status, 200);
    const previewB = await visitorBGet.json();
    assert.equal(previewB.mode, "sandbox");
    assert.equal(previewB.intakes.length, initialCount);
    assert.ok(
      !previewB.intakes.some((i) => i.clientEmail === "visitorA@example.com"),
      "Visitor A sandbox mutation must never leak to Visitor B"
    );

    // Unauthenticated /api/approvals and /api/receipts also work cleanly in isolated sandbox mode
    const sandboxApprovals = await approvalsGet(
      new Request("http://localhost:3000/api/approvals", {
        headers: { Cookie: cookieAPair },
      })
    );
    assert.equal(sandboxApprovals.status, 200);
    assert.equal((await sandboxApprovals.json()).mode, "sandbox");

    const sandboxReceipts = await receiptsGet(
      new Request("http://localhost:3000/api/receipts", {
        headers: { Cookie: cookieAPair },
      })
    );
    assert.equal(sandboxReceipts.status, 200);
    assert.equal((await sandboxReceipts.json()).mode, "sandbox");

    // Forged / malformed JWT MUST fail closed with 401 (never fall back to sandbox!)
    const forgedPost = await intakesPost(
      makeJsonRequest(
        "http://localhost:3000/api/intakes",
        "POST",
        {
          clientName: "Forged Token Client",
          clientEmail: "forged@example.com",
          practiceArea: "Commercial Litigation",
          summary: "Must fail closed.",
        },
        { Authorization: "Bearer forged.jwt.token" }
      )
    );
    assert.equal(forgedPost.status, 401);

    // Valid token WITHOUT app.access entitlement -> 403
    const noEntitlementToken = makeToken({ entitlements: ["billing.only"] });
    const forbiddenRes = await intakesPost(
      makeJsonRequest(
        "http://localhost:3000/api/intakes",
        "POST",
        {
          clientName: "No Access",
          clientEmail: "noaccess@example.com",
          practiceArea: "Estate Planning",
          summary: "Should fail closed with 403.",
        },
        { Authorization: `Bearer ${noEntitlementToken}` }
      )
    );
    assert.equal(forbiddenRes.status, 403);
  });

  it("isolates orgs, persists durably across DB restarts, and emits verifiable OperationReceipt v2 + unified approvals", async () => {
    const firmAToken = makeToken({
      org_id: "org_firm_alpha",
      email: "elena@firmalpha.law",
    });
    const firmBToken = makeToken({
      org_id: "org_firm_beta",
      email: "julian@firmbeta.law",
    });

    // 1. Firm A creates a new intake
    const createRes = await intakesPost(
      makeJsonRequest(
        "http://localhost:3000/api/intakes",
        "POST",
        {
          clientName: "Jordan Ellis",
          clientEmail: "jellis@meridianbiolabs.com",
          companyName: "Meridian BioLabs LLC",
          practiceArea: "Commercial Litigation",
          opposingParty: "Pacific Coast Development Corp",
          urgency: "urgent",
          summary: "Disputed laboratory build-out milestone withholding of $145,000.",
        },
        { "X-Amos-Identity": firmAToken }
      )
    );
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.ok, true);
    assert.equal(created.intake.stage, "new");
    assert.equal(
      verifyOperationReceiptV2(created.operationReceipt).valid,
      true
    );
    const intakeId = created.intake.id;

    // 2. Firm B CANNOT see Firm A's intake (org isolation)
    const firmBList = await intakesGet(
      new Request("http://localhost:3000/api/intakes", {
        headers: { Authorization: `Bearer ${firmBToken}` },
      })
    );
    assert.equal(firmBList.status, 200);
    const firmBData = await firmBList.json();
    assert.equal(firmBData.orgId, "org_firm_beta");
    assert.equal(firmBData.intakes.length, 0);

    // 3. Simulate process restart (brand-new AmosDb instance reading same storeFile)
    setDbForTesting(createAmosDb({ fallbackFilePath: storeFile }));
    const firmAListAfterRestart = await intakesGet(
      new Request("http://localhost:3000/api/intakes", {
        headers: { Authorization: `Bearer ${firmAToken}` },
      })
    );
    const firmAData = await firmAListAfterRestart.json();
    assert.equal(firmAData.intakes.length, 1);
    assert.equal(firmAData.intakes[0].id, intakeId);

    // 4. Run conflict check -> flags Pacific Coast Development Corp AND creates pending conflict_override approval
    const conflictRes = await intakesPatch(
      makeJsonRequest(
        "http://localhost:3000/api/intakes",
        "PATCH",
        {
          action: "run_conflict_check",
          intakeId,
          checkedBy: "Elena Vance, Esq.",
        },
        { Authorization: `Bearer ${firmAToken}` }
      )
    );
    assert.equal(conflictRes.status, 200);
    const conflictData = await conflictRes.json();
    assert.equal(conflictData.conflictCheck.status, "potential_conflict");
    assert.ok(conflictData.conflictOverrideApproval);
    assert.equal(conflictData.conflictOverrideApproval.actionType, "conflict_override");
    assert.equal(
      verifyOperationReceiptV2(conflictData.operationReceipt).valid,
      true
    );

    // 5. Partner clears conflict waiver -> resolves canonical conflict_override approval + receipt v2
    const waiverRes = await intakesPatch(
      makeJsonRequest(
        "http://localhost:3000/api/intakes",
        "PATCH",
        {
          action: "clear_conflict_waiver",
          intakeId,
          partnerName: "David Sterling, Esq.",
          waiverNotes: "Informed written conflict waiver signed by both parties.",
        },
        { Authorization: `Bearer ${firmAToken}` }
      )
    );
    assert.equal(waiverRes.status, 200);
    const waiverData = await waiverRes.json();
    assert.equal(waiverData.intake.conflictCheck.status, "cleared_with_waiver");
    assert.equal(waiverData.approval.status, "approved");
    assert.equal(
      verifyOperationReceiptV2(waiverData.operationReceipt).valid,
      true
    );

    // 6. Queue engagement letter -> creates canonical approval in amos_approval_queue
    const queueRes = await intakesPatch(
      makeJsonRequest(
        "http://localhost:3000/api/intakes",
        "PATCH",
        {
          action: "queue_engagement_letter",
          intakeId,
        },
        { Authorization: `Bearer ${firmAToken}` }
      )
    );
    assert.equal(queueRes.status, 200);
    const queueData = await queueRes.json();
    assert.equal(queueData.approval.status, "pending_approval");
    assert.equal(
      verifyOperationReceiptV2(queueData.operationReceipt).valid,
      true
    );

    // 7. Resolve engagement approval via canonical PATCH /api/approvals WITH partner edit ("Edit before Approve") -> preserves initial_payload, sets was_edited: true, and advances intake stage to engagement_sent!
    const originalBody = queueData.approval.draftBody;
    const redlinedBody = `${originalBody}\n\nPartner Addendum: Milestones billed monthly against trust retainer.`;
    const approveRes = await approvalsPatch(
      makeJsonRequest(
        "http://localhost:3000/api/approvals",
        "PATCH",
        {
          id: queueData.approval.id,
          decision: "approved",
          partnerName: "David Sterling, Esq.",
          rationale: "Conflict waived, added milestone billing addendum.",
          editedDraftBody: redlinedBody,
        },
        { Authorization: `Bearer ${firmAToken}` }
      )
    );
    assert.equal(approveRes.status, 200);
    const approveData = await approveRes.json();
    assert.equal(approveData.mode, "authenticated");
    assert.equal(approveData.approval.status, "approved");
    assert.equal(approveData.wasEdited, true);
    assert.equal(approveData.approval.was_edited, true);
    assert.equal(approveData.approval.initial_payload.draftBody, originalBody);
    assert.equal(approveData.approval.payload.draftBody, redlinedBody);
    assert.equal(approveData.intake.stage, "engagement_sent");
    assert.equal(verifyOperationReceiptV2(approveData.receipt).valid, true);
    assert.equal(approveData.feedbackSignal.signal_type, "human_approval_decision");

    // 8. Verify canonical /api/receipts ledger
    const receiptsRes = await receiptsGet(
      new Request("http://localhost:3000/api/receipts", {
        headers: { Authorization: `Bearer ${firmAToken}` },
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

  it("exposes GET discovery, initialize, tools/list (all 4 tools), and fails closed on unauthenticated writes", async () => {
    const getRes = await mcpGet();
    assert.equal(getRes.status, 200);
    const meta = await getRes.json();
    assert.equal(meta.server.name, "amos-law-intake");
    assert.equal(meta.receipt_schema, "amos.receipt.v2");

    const initRes = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
      })
    );
    assert.equal(initRes.status, 200);
    const initJson = await initRes.json();
    assert.equal(initJson.result.serverInfo.name, "amos-law-intake");

    const listRes = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/list",
      })
    );
    const listJson = await listRes.json();
    const toolNames = listJson.result.tools.map((t) => t.name);
    assert.deepEqual(toolNames, [
      "list_intakes",
      "create_intake",
      "run_conflict_check",
      "queue_engagement_letter",
    ]);

    // Unauthenticated write tool -> HTTP 401 fail-closed
    const blockedWrite = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "create_intake",
          arguments: {
            clientName: "Unauth Client",
            clientEmail: "unauth@example.com",
            practiceArea: "Corporate & Formation",
            summary: "Must be rejected with 401.",
          },
        },
      })
    );
    assert.equal(blockedWrite.status, 401);
  });

  it("executes all 4 MCP tools with valid AMOS JWT and emits verifiable OperationReceipt v2 on every write", async () => {
    const token = makeToken({ org_id: "org_mcp_law" });
    const authHeaders = { "X-Amos-Identity": token };

    // Read tool list_intakes (unauthenticated returns seeded demo preview)
    const demoList = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: { name: "list_intakes", arguments: { stage: "new" } },
      })
    );
    const demoPayload = await demoList.json();
    assert.equal(demoPayload.result.isError, false);
    assert.ok(demoPayload.result.structuredContent.count >= 2);

    // Authenticated create_intake
    const createCall = await mcpPost(
      makeJsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 11,
          method: "tools/call",
          params: {
            name: "create_intake",
            arguments: {
              clientName: "Sonia Patel",
              clientEmail: "sonia@lumencloud.dev",
              practiceArea: "Corporate & Formation",
              opposingParty: "None (Seed Financing)",
              urgency: "high",
              summary: "Delaware C-Corp formation and IP assignment before seed round.",
            },
          },
        },
        authHeaders
      )
    );
    assert.equal(createCall.status, 200);
    const createPayload = await createCall.json();
    assert.equal(createPayload.result.isError, false);
    assert.equal(
      verifyOperationReceiptV2(createPayload.result.structuredContent.receipt).valid,
      true
    );
    const newIntakeId = createPayload.result.structuredContent.intake.id;

    // Authenticated run_conflict_check
    const checkCall = await mcpPost(
      makeJsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 12,
          method: "tools/call",
          params: {
            name: "run_conflict_check",
            arguments: { intakeId: newIntakeId },
          },
        },
        authHeaders
      )
    );
    const checkPayload = await checkCall.json();
    assert.equal(checkPayload.result.isError, false);
    assert.equal(checkPayload.result.structuredContent.conflictCheck.status, "clear");
    assert.equal(
      verifyOperationReceiptV2(checkPayload.result.structuredContent.receipt).valid,
      true
    );

    // Authenticated queue_engagement_letter -> MUST queue into pending_approval
    const queueCall = await mcpPost(
      makeJsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 13,
          method: "tools/call",
          params: {
            name: "queue_engagement_letter",
            arguments: { intakeId: newIntakeId },
          },
        },
        authHeaders
      )
    );
    const queuePayload = await queueCall.json();
    assert.equal(queuePayload.result.isError, false);
    assert.equal(
      queuePayload.result.structuredContent.approval.status,
      "pending_approval"
    );
    assert.equal(
      verifyOperationReceiptV2(queuePayload.result.structuredContent.receipt).valid,
      true
    );

    // Explicit AMOS_DEMO_MODE=1 sandbox write works and tags demo: true
    process.env.AMOS_DEMO_MODE = "1";
    const demoWrite = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 14,
        method: "tools/call",
        params: {
          name: "queue_engagement_letter",
          arguments: { intakeId: "int-103" },
        },
      })
    );
    assert.equal(demoWrite.status, 200);
    const demoWriteJson = await demoWrite.json();
    assert.equal(demoWriteJson.result.isError, false);
    assert.equal(demoWriteJson.result.structuredContent.demo, true);
    delete process.env.AMOS_DEMO_MODE;

    // Unknown method returns -32601
    const errCall = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 15,
        method: "unknown/method",
      })
    );
    const errJson = await errCall.json();
    assert.equal(errJson.error.code, -32601);
  });
});

describe("Input validation guards (/api/intakes, /api/approvals, lib/config.ts)", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("rejects missing/invalid clientEmail and non-object POST bodies with HTTP 400", async () => {
    const firmAToken = makeToken({
      org_id: "org_guard_alpha",
      email: "elena@firmalpha.law",
    });
    const authHeaders = { Authorization: `Bearer ${firmAToken}` };

    // Non-object bodies (null, arrays, scalars) -> 400, not a crash
    for (const badBody of [null, [1, 2, 3], "just-a-string", 42, true]) {
      const badRes = await intakesPost(
        makeJsonRequest("http://localhost:3000/api/intakes", "POST", badBody, authHeaders)
      );
      assert.equal(badRes.status, 400);
    }

    // Missing clientEmail -> 400
    const missingEmailRes = await intakesPost(
      makeJsonRequest(
        "http://localhost:3000/api/intakes",
        "POST",
        {
          clientName: "No Email Person",
          practiceArea: "Estate Planning",
          summary: "Missing clientEmail should be rejected.",
        },
        authHeaders
      )
    );
    assert.equal(missingEmailRes.status, 400);

    // Invalid email shapes -> 400
    for (const badEmail of [
      "not-an-email",
      "a@b",
      `${"a".repeat(320)}@example.com`,
    ]) {
      const badEmailRes = await intakesPost(
        makeJsonRequest(
          "http://localhost:3000/api/intakes",
          "POST",
          {
            clientName: "Bad Email Person",
            clientEmail: badEmail,
            practiceArea: "Estate Planning",
            summary: "Invalid clientEmail should be rejected.",
          },
          authHeaders
        )
      );
      assert.equal(
        badEmailRes.status,
        400,
        `expected 400 for clientEmail=${badEmail.slice(0, 30)}`
      );
    }

    // Nothing was persisted for the rejected attempts
    const listRes = await intakesGet(
      new Request("http://localhost:3000/api/intakes", { headers: authHeaders })
    );
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    assert.equal(listJson.intakes.length, 0);
  });

  it("validates retainerCents and checkout URL safety in lib/config.ts", async () => {
    const config = await import("../src/lib/config.ts");

    // Checkout URL validation: https absolute or same-origin relative only
    assert.equal(config.isSafeCheckoutUrl("https://buy.stripe.com/test_123"), true);
    assert.equal(config.isSafeCheckoutUrl("/intake?retainer=1"), true);
    assert.equal(config.isSafeCheckoutUrl("http://evil.example.com/pay"), false);
    assert.equal(config.isSafeCheckoutUrl("//evil.example.com/pay"), false);
    assert.equal(config.isSafeCheckoutUrl("javascript:alert(1)"), false);
    assert.equal(config.isSafeCheckoutUrl("not a url"), false);
    assert.equal(config.isSafeCheckoutUrl(""), false);

    // retainerCents validation: only positive finite numbers accepted
    for (const bad of [0, -100, NaN, Infinity, -Infinity]) {
      assert.throws(
        () => config.buildMatterRetainerUrl("MAT-2026-0001", bad),
        /positive, finite retainer amount/,
        `expected throw for retainerCents=${bad}`
      );
    }
    assert.ok(
      config.buildMatterRetainerUrl("MAT-2026-0001", 500000).includes("retainer_usd=5000")
    );
  });

  it("validates ?status= on /api/approvals, clamps ?limit=, and never defaults unknown decisions to approved", async () => {
    const firmAToken = makeToken({
      org_id: "org_guard_alpha",
      email: "elena@firmalpha.law",
    });
    const authHeaders = { Authorization: `Bearer ${firmAToken}` };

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
        new Request(
          `http://localhost:3000/api/approvals?limit=${encodeURIComponent(limit)}`,
          { headers: authHeaders }
        )
      );
      assert.equal(limitRes.status, 200);
      const limitJson = await limitRes.json();
      assert.ok(Array.isArray(limitJson.approvals));
      assert.ok(limitJson.approvals.length <= 500);
    }

    // Create an approval to test strict decision handling
    const createRes = await approvalsPost(
      makeJsonRequest(
        "http://localhost:3000/api/approvals",
        "POST",
        { title: "Guard test approval", summary: "Must never be implicitly approved." },
        authHeaders
      )
    );
    assert.equal(createRes.status, 201);
    const createdApproval = await createRes.json();
    const approvalId = createdApproval.approval?.id ?? createdApproval.id;
    assert.ok(typeof approvalId === "string" && approvalId.length > 0);

    // Missing or unrecognized decision -> 400, never defaulted to approval
    for (const badDecision of [undefined, "maybe", "", 42, { approved: true }]) {
      const body =
        badDecision === undefined
          ? { id: approvalId }
          : { id: approvalId, decision: badDecision };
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
    assert.equal(body.service, "amos-law-intake");
    assert.equal(body.error, "health_check_failed");
  });
});
