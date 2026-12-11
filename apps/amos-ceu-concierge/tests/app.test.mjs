import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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
  GET as licensesGet,
  POST as licensesPost,
  PATCH as licensesPatch,
} from "../src/app/api/licenses/route.ts";
import { POST as creditsPost } from "../src/app/api/licenses/credits/route.ts";
import { GET as binderGet } from "../src/app/api/licenses/binder/route.ts";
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
  DEFAULT_STRIPE_CHECKOUT_URL,
  getAgentCard,
  getLlmsTxt,
  setDbForTesting,
  ensureAppSchema,
} from "../src/lib/amos.ts";
import { queueReminderApprovalForOrg } from "../src/lib/store.ts";

const ROOT = path.resolve(import.meta.dirname, "..");

const TEST_SECRET = "ceu-concierge-test-hs256-secret";
let tempDir = "";
let storeFile = "";

function makeToken(claims = {}, secret = TEST_SECRET) {
  return signAmosHs256Token(
    {
      org_id: "org_lonestar_clinic",
      tenant_id: "org_lonestar_clinic",
      sub: "user_admin_elena",
      email: "admin@lonestarsurgery.example",
      role: "compliance_admin",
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
  assert.ok(setCookie, "Expected Set-Cookie header on new sandbox session");
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Lax/);
  assert.match(setCookie, /Secure/);
  const parsed = parseCookieHeader(setCookie.split(";")[0]);
  const sid = parsed[AMOS_SANDBOX_COOKIE];
  assert.ok(sid && sid.length >= 8, "Expected valid amos_sandbox_sid value");
  return `${AMOS_SANDBOX_COOKIE}=${sid}`;
}

function setupFreshDb() {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "amos-ceu-concierge-test-"));
  storeFile = path.join(tempDir, "store.json");
  setDbForTesting(createAmosDb({ fallbackFilePath: storeFile }));
  process.env.AMOS_APP_SHARED_SECRET = TEST_SECRET;
  process.env.AMOS_PLATFORM_URL = "http://127.0.0.1:9";
  delete process.env.AMOS_DEMO_MODE;
  delete process.env.AMOS_PLATFORM_API_KEY;
  delete process.env.AMOS_QWEN_BASE_URL;
}

function cleanupTempDir() {
  setDbForTesting(null);
  if (tempDir && fs.existsSync(tempDir)) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

describe("1. amos-ceu-concierge health, SDK discovery & deployment artifacts", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("GET /api/health returns truthful storageMode ('file-dev' & 'postgres'), session mode, cookie, and amos.receipt.v2", async () => {
    const res = await healthGet(new Request("http://localhost:3000/api/health"));
    assert.equal(res.status, 200);
    extractSandboxCookie(res);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.service, "amos-ceu-concierge");
    assert.equal(data.version, "1.0.0");
    assert.equal(data.mode, "sandbox");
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
    const token = makeToken();
    const pgRes = await healthGet(
      new Request("http://localhost:3000/api/health", {
        headers: { Authorization: `Bearer ${token}` },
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

  it("verifies SDK-built agent.json, llms.txt, live Stripe Connect URL, Dockerfile sdk-builder stage, and amos.yaml", () => {
    const agentJsonRaw = fs.readFileSync(
      path.join(ROOT, "public", ".well-known", "agent.json"),
      "utf8"
    );
    const card = JSON.parse(agentJsonRaw);

    assert.deepEqual(card, getAgentCard());
    assert.equal(card.slug, "amos-ceu-concierge");
    assert.equal(card.name, "CEU & License Renewal Concierge");
    assert.equal(card.receipt_schema, "amos.receipt.v2");
    assert.equal(card.auth.fail_closed, true);
    assert.equal(
      card.auth.jwks_url,
      "https://app.amoslabs.com/.well-known/amos-app-auth/jwks.json"
    );
    assert.equal(card.auth.required_entitlement, "app.access");
    assert.equal(
      card.pricing.checkout_url,
      "https://buy.stripe.com/28EcN55Y83lx4tZ8Mp5os03"
    );
    assert.equal(card.pricing.checkout_url, DEFAULT_STRIPE_CHECKOUT_URL);
    assert.equal(card.mcp_endpoint, "/api/mcp");
    assert.equal(card.mcp_tools.length, 4);

    const llms = fs.readFileSync(path.join(ROOT, "public", "llms.txt"), "utf8");
    assert.equal(llms, getLlmsTxt());
    assert.match(llms, /amos-ceu-concierge/);
    assert.match(llms, /\/api\/mcp/);
    assert.match(llms, /amos\.receipt\.v2/);
    assert.ok(llms.includes("https://buy.stripe.com/28EcN55Y83lx4tZ8Mp5os03"));

    const dockerfile = fs.readFileSync(path.join(ROOT, "Dockerfile"), "utf8");
    assert.match(dockerfile, /AS sdk-builder/);
    assert.ok(dockerfile.includes("public.ecr.aws/docker/library/node:20-alpine"));
    assert.ok(!/FROM\s+node:20-alpine/.test(dockerfile));
    assert.ok(
      dockerfile.includes('CMD ["node", "apps/amos-ceu-concierge/server.js"]')
    );

    const amosYaml = fs.readFileSync(path.join(ROOT, "amos.yaml"), "utf8");
    assert.match(amosYaml, /name:\s*amos-ceu-concierge/);
    assert.match(amosYaml, /path:\s*\/api\/health/);
  });
});

describe("2. Isolated per-session public sandbox (zero cross-visitor leaks, zero 401s)", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("assigns distinct HttpOnly SameSite=Lax Secure cookies to Visitor A and Visitor B and strictly isolates compliance mutations", async () => {
    // Visitor A initial GET
    const resA1 = await licensesGet(
      new Request("http://localhost:3000/api/licenses")
    );
    assert.equal(resA1.status, 200);
    const cookieA = extractSandboxCookie(resA1);
    const bodyA1 = await resA1.json();
    assert.equal(bodyA1.mode, "sandbox");
    assert.equal(bodyA1.licenses.length, 7);
    assert.equal(bodyA1.approvals.length, 3);

    // Visitor B initial GET
    const resB1 = await licensesGet(
      new Request("http://localhost:3000/api/licenses")
    );
    assert.equal(resB1.status, 200);
    const cookieB = extractSandboxCookie(resB1);
    const bodyB1 = await resB1.json();
    assert.equal(bodyB1.mode, "sandbox");
    assert.notEqual(cookieA, cookieB);
    assert.notEqual(bodyA1.orgId, bodyB1.orgId);

    // Visitor A logs credit on lic-il-ins-005 (flips to compliant), enrolls a new license, and generates a binder without 401
    const creditRes = await creditsPost(
      makeJsonRequest(
        "http://localhost:3000/api/licenses/credits",
        "POST",
        {
          licenseId: "lic-il-ins-005",
          title: "Illinois Producer Ethics Live Webinar",
          provider: "WebCE",
          accreditor: "IDOI",
          certificateNumber: "IDOI-ETH-2026-991",
          hours: 3,
          topicTags: ["il-ins-ethics"],
        },
        { Cookie: cookieA }
      )
    );
    assert.equal(creditRes.status, 201);
    const creditPayload = await creditRes.json();
    assert.equal(creditPayload.mode, "sandbox");
    assert.equal(creditPayload.license.status, "compliant");
    assert.equal(creditPayload.license.auditReady, true);
    assert.equal(verifyOperationReceiptV2(creditPayload.receipt).valid, true);

    const enrollRes = await licensesPost(
      makeJsonRequest(
        "http://localhost:3000/api/licenses",
        "POST",
        {
          holderName: "Jordan Reyes, RN",
          holderEmail: "jordan.reyes@clinic.example",
          organization: "Austin Heart Center",
          profession: "Nursing",
          credentialTitle: "Registered Nurse (RN)",
          state: "TX",
          boardName: "Texas Board of Nursing (BON)",
          licenseNumber: "TX-RN-774921",
          expirationDate: "2027-06-30",
          requiredTotalHours: 20,
        },
        { Cookie: cookieA }
      )
    );
    assert.equal(enrollRes.status, 201);

    const binderRes = await binderGet(
      new Request(
        "http://localhost:3000/api/licenses/binder?licenseId=lic-il-ins-005",
        { headers: { Cookie: cookieA } }
      )
    );
    assert.equal(binderRes.status, 200);
    const binderJson = await binderRes.json();
    assert.equal(binderJson.binder.auditReady, true);
    assert.match(binderJson.binder.integrityHash, /^sha256:[0-9a-f]{64}$/);
    assert.equal(verifyOperationReceiptV2(binderJson.receipt).valid, true);

    // Visitor A now has 8 licenses
    const checkA = await (
      await licensesGet(
        new Request("http://localhost:3000/api/licenses", {
          headers: { Cookie: cookieA },
        })
      )
    ).json();
    assert.equal(checkA.licenses.length, 8);

    // Visitor B NEVER sees Visitor A's enrolled license or logged credit!
    const checkB = await (
      await licensesGet(
        new Request("http://localhost:3000/api/licenses", {
          headers: { Cookie: cookieB },
        })
      )
    ).json();
    assert.equal(checkB.licenses.length, 7);
    const visitorBIns = checkB.licenses.find((l) => l.id === "lic-il-ins-005");
    assert.equal(visitorBIns.status, "at_risk");
    assert.equal(visitorBIns.effectiveMissingHours, 3);
  });
});

describe("3. Auth fail-closed (401/403) & multi-tenant Org A vs Org B isolation", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("rejects forged JWTs with 401, missing app.access entitlement with 403, and strictly isolates Org A vs Org B", async () => {
    const forgedToken = makeToken({}, "forged-secret");
    const forgedRes = await licensesGet(
      new Request("http://localhost:3000/api/licenses", {
        headers: { Authorization: `Bearer ${forgedToken}` },
      })
    );
    assert.equal(forgedRes.status, 401);

    const malformedRes = await approvalsGet(
      new Request("http://localhost:3000/api/approvals", {
        headers: { "X-Amos-Identity": "corrupt.jwt" },
      })
    );
    assert.equal(malformedRes.status, 401);

    const noEntToken = makeToken({ entitlements: ["other.entitlement"] });
    const forbiddenRes = await licensesPost(
      makeJsonRequest(
        "http://localhost:3000/api/licenses",
        "POST",
        {
          holderName: "Blocked RN",
          holderEmail: "blocked@clinic.example",
          profession: "Nursing",
          credentialTitle: "RN",
          state: "TX",
          boardName: "TX BON",
          licenseNumber: "TX-RN-000",
          expirationDate: "2027-01-01",
          requiredTotalHours: 20,
        },
        { Authorization: `Bearer ${noEntToken}` }
      )
    );
    assert.equal(forbiddenRes.status, 403);

    const clinicAToken = makeToken({
      org_id: "org_clinic_alpha",
      email: "admin@clinicalpha.example",
    });
    const clinicBToken = makeToken({
      org_id: "org_clinic_beta",
      email: "admin@clinicbeta.example",
    });

    // Clinic A starts clean (0 licenses) and enrolls a license
    const initialA = await (
      await licensesGet(
        new Request("http://localhost:3000/api/licenses", {
          headers: { Authorization: `Bearer ${clinicAToken}` },
        })
      )
    ).json();
    assert.equal(initialA.mode, "authenticated");
    assert.equal(initialA.licenses.length, 0);

    const enrollARes = await licensesPost(
      makeJsonRequest(
        "http://localhost:3000/api/licenses",
        "POST",
        {
          holderName: "Dr. Samira Kouri, FNP",
          holderEmail: "skouri@clinicalpha.example",
          organization: "Clinic Alpha",
          profession: "Nursing",
          credentialTitle: "Family Nurse Practitioner",
          state: "TX",
          boardName: "Texas Board of Nursing",
          licenseNumber: "TX-FNP-550192",
          expirationDate: "2027-03-15",
          requiredTotalHours: 20,
          mandatoryTopics: [
            { topic: "Nursing Jurisprudence & Ethics", requiredHours: 2 },
          ],
        },
        { Authorization: `Bearer ${clinicAToken}` }
      )
    );
    assert.equal(enrollARes.status, 201);
    const enrolledA = await enrollARes.json();
    assert.equal(verifyOperationReceiptV2(enrolledA.receipt).valid, true);

    // Clinic B sees 0 licenses & 0 receipts
    const checkB = await (
      await licensesGet(
        new Request("http://localhost:3000/api/licenses", {
          headers: { Authorization: `Bearer ${clinicBToken}` },
        })
      )
    ).json();
    assert.equal(checkB.orgId, "org_clinic_beta");
    assert.equal(checkB.licenses.length, 0);

    // Simulate durable restart
    setDbForTesting(createAmosDb({ fallbackFilePath: storeFile }));
    const afterRestartA = await (
      await licensesGet(
        new Request("http://localhost:3000/api/licenses", {
          headers: { Authorization: `Bearer ${clinicAToken}` },
        })
      )
    ).json();
    assert.equal(afterRestartA.licenses.length, 1);
    assert.equal(afterRestartA.licenses[0].licenseNumber, "TX-FNP-550192");
  });
});

describe("4. Edit before Approve, Qwen4 reminder drafting & SHA-256 OperationReceiptV2 verification", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("supports Qwen4 drafting + Edit before Approve (initial_payload vs payload, was_edited: true, learning episode, and verifiable OperationReceiptV2)", async () => {
    const token = makeToken({ org_id: "org_ceu_learning" });
    const authHeaders = { Authorization: `Bearer ${token}` };

    // Enroll a license for org_ceu_learning
    const createdLic = await (
      await licensesPost(
        makeJsonRequest(
          "http://localhost:3000/api/licenses",
          "POST",
          {
            holderName: "Maya Lin, CPA",
            holderEmail: "mlin@harborcpa.example",
            organization: "Harbor CPA",
            profession: "CPA",
            credentialTitle: "Certified Public Accountant",
            state: "CA",
            boardName: "California Board of Accountancy",
            licenseNumber: "CA-CPA-884120",
            expirationDate: "2026-12-31",
            requiredTotalHours: 80,
            mandatoryTopics: [{ topic: "California Ethics", requiredHours: 4 }],
          },
          authHeaders
        )
      )
    ).json();

    // Draft renewal reminder via generateWithAmosQwen (mocked Qwen4 + procedures)
    const drafted = await queueReminderApprovalForOrg(
      "org_ceu_learning",
      createdLic.license.id,
      {
        actor: "AMOS Compliance Agent",
        authHeaders: { authorization: `Bearer ${token}` },
        qwenBaseUrl: "http://qwen.mock/v1",
        fetch: async (url) => {
          const urlStr = String(url);
          if (urlStr.includes("/api/v1/apps/procedures")) {
            return new Response(
              JSON.stringify({
                procedures: [
                  {
                    id: "board_deadline_clarity",
                    version: 2,
                    guidance: "State exact mandatory ethics deficit in subject.",
                  },
                ],
              }),
              { status: 200 }
            );
          }
          if (urlStr.includes("/chat/completions")) {
            return new Response(
              JSON.stringify({
                choices: [
                  {
                    message: {
                      content: JSON.stringify({
                        subject:
                          "AI Draft: CA CPA #CA-CPA-884120 — 4h Ethics Required",
                        bodyPreview:
                          "Per procedure:board_deadline_clarity@2 — please complete 4h California Ethics before renewal.",
                      }),
                    },
                  },
                ],
              }),
              { status: 200 }
            );
          }
          return new Response("{}", { status: 200 });
        },
      }
    );

    assert.ok(drafted);
    assert.equal(drafted.approval.draftSource, "amos-qwen4");
    assert.deepEqual(drafted.approvalRecord.cited_procedures, [
      "procedure:board_deadline_clarity@2",
    ]);
    assert.equal(verifyOperationReceiptV2(drafted.receipt).valid, true);

    // Human performs Edit before Approve via PATCH /api/approvals
    const approveRes = await approvalsPatch(
      makeJsonRequest(
        "http://localhost:3000/api/approvals",
        "PATCH",
        {
          id: drafted.approval.id,
          decision: "approved",
          approver: "admin@lonestarsurgery.example",
          rationale: "Added firm CalCPA voucher code to reminder body.",
          editedPayload: {
            subject:
              "Human Edited: Action Required — CA CPA #CA-CPA-884120 Ethics Voucher Enclosed",
            bodyPreview:
              "Hi Maya — use firm voucher HARBOR-ETHICS-26 on CalCPA to complete your 4h California Ethics requirement this week.",
          },
        },
        authHeaders
      )
    );
    assert.equal(approveRes.status, 200);
    const approved = await approveRes.json();

    assert.equal(approved.wasEdited, true);
    assert.equal(approved.approval.was_edited, true);
    assert.equal(
      approved.approval.initial_payload.subject,
      "AI Draft: CA CPA #CA-CPA-884120 — 4h Ethics Required"
    );
    assert.equal(
      approved.approval.payload.subject,
      "Human Edited: Action Required — CA CPA #CA-CPA-884120 Ethics Voucher Enclosed"
    );
    assert.equal(approved.approvalItem.status, "approved_sent");
    assert.equal(approved.approvalItem.wasEdited, true);

    // Verify episode preference pair
    assert.equal(approved.episode.was_edited, true);
    assert.equal(approved.episode.decision, "approved");
    assert.equal(
      approved.episode.initial_draft.subject,
      "AI Draft: CA CPA #CA-CPA-884120 — 4h Ethics Required"
    );
    assert.equal(
      approved.episode.final_output.subject,
      "Human Edited: Action Required — CA CPA #CA-CPA-884120 Ethics Voucher Enclosed"
    );
    assert.equal(verifyOperationReceiptV2(approved.receipt).valid, true);

    // Duplicate approval must fail with 409
    const dupRes = await approvalsPatch(
      makeJsonRequest(
        "http://localhost:3000/api/approvals",
        "PATCH",
        { id: drafted.approval.id, decision: "approved" },
        authHeaders
      )
    );
    assert.equal(dupRes.status, 409);

    // Also test PATCH /api/licenses queue_reminder + approve_reminder with editedPayload
    const patchQueueRes = await licensesPatch(
      makeJsonRequest(
        "http://localhost:3000/api/licenses",
        "PATCH",
        { action: "queue_reminder", licenseId: createdLic.license.id },
        authHeaders
      )
    );
    assert.equal(patchQueueRes.status, 201);
    const patchQueued = await patchQueueRes.json();

    const patchApproveRes = await licensesPatch(
      makeJsonRequest(
        "http://localhost:3000/api/licenses",
        "PATCH",
        {
          action: "approve_reminder",
          approvalId: patchQueued.approval.id,
          decidedBy: "Compliance Director",
          editedPayload: { subject: "Edited via PATCH /api/licenses" },
        },
        authHeaders
      )
    );
    assert.equal(patchApproveRes.status, 200);
    const patchApproved = await patchApproveRes.json();
    assert.equal(patchApproved.wasEdited, true);
    assert.equal(patchApproved.approval.subject, "Edited via PATCH /api/licenses");

    // Also test POST /api/approvals convenience licenseId path
    const postAprRes = await approvalsPost(
      makeJsonRequest(
        "http://localhost:3000/api/approvals",
        "POST",
        { licenseId: createdLic.license.id },
        authHeaders
      )
    );
    assert.equal(postAprRes.status, 201);

    // Verify GET /api/receipts returns canonical SHA-256 OperationReceiptV2 entries
    const rcptRes = await receiptsGet(
      new Request("http://localhost:3000/api/receipts", {
        headers: authHeaders,
      })
    );
    assert.equal(rcptRes.status, 200);
    const rcptJson = await rcptRes.json();
    assert.equal(rcptJson.receiptSchema, "amos.receipt.v2");
    assert.ok(rcptJson.receipts.length >= 4);
    for (const r of rcptJson.receipts) {
      assert.equal(verifyOperationReceiptV2(r).valid, true);
      assert.equal(r.receipt_hash.length, 64);
    }
  });
});

describe("5. MCP JSON-RPC 2.0 endpoint (/api/mcp)", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("handles GET discovery, initialize, tools/list, fails closed (401/403) on unauthenticated writes, and succeeds with JWT or X-Amos-Sandbox-Session", async () => {
    const infoRes = await mcpGet();
    assert.equal(infoRes.status, 200);
    const info = await infoRes.json();
    assert.equal(info.server.name, "amos-ceu-concierge");
    assert.equal(info.receipt_schema, "amos.receipt.v2");

    const initRes = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
      })
    );
    const initJson = await initRes.json();
    assert.equal(initJson.jsonrpc, "2.0");
    assert.equal(initJson.result.serverInfo.name, "amos-ceu-concierge");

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
      "list_licenses",
      "calculate_ce_gap",
      "log_completed_credit",
      "generate_renewal_binder",
    ]);

    // Read tools work without auth on isolated sandbox fixtures
    const listCall = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: {
          name: "list_licenses",
          arguments: { profession: "Nursing" },
        },
      })
    );
    const listPayload = await listCall.json();
    assert.equal(listPayload.result.structuredContent.count, 2);

    const gapCall = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: {
          name: "calculate_ce_gap",
          arguments: { licenseId: "lic-tx-rn-001" },
        },
      })
    );
    const gapPayload = await gapCall.json();
    assert.equal(gapPayload.result.structuredContent.effectiveMissingHours, 6);

    // Unauthenticated write tool -> HTTP 401 fail-closed
    const blockedWrite = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 12,
        method: "tools/call",
        params: {
          name: "log_completed_credit",
          arguments: {
            licenseId: "lic-tx-rn-001",
            title: "Blocked Course",
            provider: "TNA",
            hours: 2,
          },
        },
      })
    );
    assert.equal(blockedWrite.status, 401);

    // Missing entitlement on write tool -> HTTP 403
    const noEntToken = makeToken({ entitlements: ["viewer.only"] });
    const forbiddenWrite = await mcpPost(
      makeJsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 13,
          method: "tools/call",
          params: {
            name: "generate_renewal_binder",
            arguments: { licenseId: "lic-tx-rn-001" },
          },
        },
        { Authorization: `Bearer ${noEntToken}` }
      )
    );
    assert.equal(forbiddenWrite.status, 403);

    // Valid JWT executes write tools (after enrolling a license for the tenant)
    const token = makeToken({ org_id: "org_mcp_ceu" });
    const authHeaders = { Authorization: `Bearer ${token}` };

    const createdLic = await (
      await licensesPost(
        makeJsonRequest(
          "http://localhost:3000/api/licenses",
          "POST",
          {
            holderName: "Elena Test, RN",
            holderEmail: "elena@mcpclinic.example",
            profession: "Nursing",
            credentialTitle: "Registered Nurse (RN)",
            state: "TX",
            boardName: "Texas Board of Nursing",
            licenseNumber: "TX-RN-990112",
            expirationDate: "2027-09-01",
            requiredTotalHours: 6,
            mandatoryTopics: [
              { topic: "Nursing Jurisprudence & Ethics", requiredHours: 2 },
            ],
          },
          authHeaders
        )
      )
    ).json();

    const logCall = await mcpPost(
      makeJsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 14,
          method: "tools/call",
          params: {
            name: "log_completed_credit",
            arguments: {
              licenseId: createdLic.license.id,
              title: "TX Jurisprudence, Ethics & Clinical Bundle",
              provider: "Texas Nurses Association",
              hours: 6,
              topicTags: ["tx-nursing-jurisprudence-ethics"],
            },
          },
        },
        authHeaders
      )
    );
    assert.equal(logCall.status, 200);
    const logPayload = await logCall.json();
    assert.equal(logPayload.result.isError, false);
    assert.equal(
      logPayload.result.structuredContent.license.effectiveMissingHours,
      0
    );
    assert.equal(logPayload.result.structuredContent.license.auditReady, true);
    assert.equal(
      verifyOperationReceiptV2(logPayload.result.structuredContent.receipt).valid,
      true
    );

    const binderCall = await mcpPost(
      makeJsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 15,
          method: "tools/call",
          params: {
            name: "generate_renewal_binder",
            arguments: { licenseId: createdLic.license.id, format: "markdown" },
          },
        },
        authHeaders
      )
    );
    assert.equal(binderCall.status, 200);
    const binderPayload = await binderCall.json();
    assert.equal(binderPayload.result.isError, false);
    assert.equal(binderPayload.result.structuredContent.auditReady, true);
    assert.match(
      binderPayload.result.content[0].text,
      /AUDIT READY — COMPLIANT/
    );
    assert.equal(
      verifyOperationReceiptV2(binderPayload.result.structuredContent.receipt)
        .valid,
      true
    );

    // Explicit X-Amos-Sandbox-Session header executes write tools on isolated sandbox fixtures
    const sandboxLogCall = await mcpPost(
      makeJsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 16,
          method: "tools/call",
          params: {
            name: "log_completed_credit",
            arguments: {
              licenseId: "lic-tx-rn-001",
              title: "TX Jurisprudence, Ethics & Human Trafficking Bundle",
              provider: "Texas Nurses Association",
              hours: 6,
              topicTags: ["tx-nursing-jurisprudence", "tx-human-trafficking"],
            },
          },
        },
        { "X-Amos-Sandbox-Session": "ceu_sandbox_mcp_01" }
      )
    );
    assert.equal(sandboxLogCall.status, 200);
    const sandboxLogJson = await sandboxLogCall.json();
    assert.equal(sandboxLogJson.result.isError, false);
    assert.equal(sandboxLogJson.result.structuredContent.demo, true);
    assert.equal(
      sandboxLogJson.result.structuredContent.license.auditReady,
      true
    );

    // Unknown method returns -32601
    const errCall = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 17,
        method: "nonexistent/method",
      })
    );
    const errPayload = await errCall.json();
    assert.equal(errPayload.error.code, -32601);
  });
});

describe("6. Hardened numeric, email, approval-decision and JSON payload validation", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  const authHeadersFor = (orgId) => ({
    Authorization: `Bearer ${makeToken({ org_id: orgId })}`,
  });

  const validLicenseBody = (overrides = {}) => ({
    holderName: "Maya Lin, CPA",
    holderEmail: "mlin@harborcpa.example",
    organization: "Harbor CPA",
    profession: "CPA",
    credentialTitle: "Certified Public Accountant",
    state: "CA",
    boardName: "California Board of Accountancy",
    licenseNumber: "CA-CPA-884120",
    expirationDate: "2026-12-31",
    requiredTotalHours: 80,
    mandatoryTopics: [{ topic: "California Ethics", requiredHours: 4 }],
    ...overrides,
  });

  it("rejects 'abc'/NaN/Infinity/negative requiredTotalHours and mandatoryTopics[].requiredHours with 400", async () => {
    const authHeaders = authHeadersFor("org_hardening_hours");
    const badHourCases = [
      "abc",
      -10,
      1001, // exceeds the <= 1000 ceiling
    ];
    for (const badHours of badHourCases) {
      const res = await licensesPost(
        makeJsonRequest(
          "http://localhost:3000/api/licenses",
          "POST",
          validLicenseBody({ requiredTotalHours: badHours }),
          authHeaders
        )
      );
      assert.equal(res.status, 400, `requiredTotalHours=${JSON.stringify(badHours)}`);
      const body = await res.json();
      assert.equal(body.ok, false);
      assert.match(body.error, /requiredTotalHours/);
    }

    for (const badTopicHours of ["abc", -1, 1001]) {
      const res = await licensesPost(
        makeJsonRequest(
          "http://localhost:3000/api/licenses",
          "POST",
          validLicenseBody({
            mandatoryTopics: [{ topic: "California Ethics", requiredHours: badTopicHours }],
          }),
          authHeaders
        )
      );
      assert.equal(res.status, 400, `topic requiredHours=${JSON.stringify(badTopicHours)}`);
      const body = await res.json();
      assert.match(body.error, /requiredHours/);
    }

    // NaN / Infinity literals are not valid JSON; the route must answer with a
    // structured 400 (parse failure) rather than throwing a 500.
    for (const raw of [
      '{"holderName":"NaN Person","holderEmail":"nan@example.com","expirationDate":"2026-12-31","requiredTotalHours":NaN}',
      '{"holderName":"Inf Person","holderEmail":"inf@example.com","expirationDate":"2026-12-31","requiredTotalHours":Infinity}',
    ]) {
      const res = await licensesPost(
        new Request("http://localhost:3000/api/licenses", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders },
          body: raw,
        })
      );
      assert.equal(res.status, 400, `NaN/Inf body status ${res.status}`);
      const body = await res.json();
      assert.equal(body.ok, false);
      assert.match(body.error, /JSON/i);
    }
  });

  it("rejects non-finite/negative renewalFeeUsd, invalid holderEmail and unparseable expirationDate with 400", async () => {
    const authHeaders = authHeadersFor("org_hardening_fee");
    for (const badFee of ["abc", -5, 1e21]) {
      const res = await licensesPost(
        makeJsonRequest(
          "http://localhost:3000/api/licenses",
          "POST",
          validLicenseBody({ renewalFeeUsd: badFee }),
          authHeaders
        )
      );
      assert.equal(res.status, 400, `renewalFeeUsd=${JSON.stringify(badFee)}`);
      const body = await res.json();
      assert.match(body.error, /renewalFeeUsd/);
    }

    // renewalFeeUsd = 0 is valid (>= 0 boundary)
    const zeroFee = await licensesPost(
      makeJsonRequest(
        "http://localhost:3000/api/licenses",
        "POST",
        validLicenseBody({ licenseNumber: "CA-CPA-884121", renewalFeeUsd: 0 }),
        authHeaders
      )
    );
    assert.equal(zeroFee.status, 201);

    for (const badEmail of ["not-an-email", "missing@tld", "a@b", ""]) {
      const res = await licensesPost(
        makeJsonRequest(
          "http://localhost:3000/api/licenses",
          "POST",
          validLicenseBody({ licenseNumber: `CA-CPA-88${Math.abs(badEmail.length) * 7 + 100}`, holderEmail: badEmail }),
          authHeaders
        )
      );
      assert.equal(res.status, 400, `holderEmail=${JSON.stringify(badEmail)}`);
    }

    for (const badExpiry of ["not-a-date", "31/12/2026", ""]) {
      const res = await licensesPost(
        makeJsonRequest(
          "http://localhost:3000/api/licenses",
          "POST",
          validLicenseBody({ licenseNumber: `CA-CPA-88${badExpiry.length}4120`, expirationDate: badExpiry }),
          authHeaders
        )
      );
      assert.equal(res.status, 400, `expirationDate=${JSON.stringify(badExpiry)}`);
    }

    // Credits route rejects bad hours
    const listRes = await licensesGet(
      new Request("http://localhost:3000/api/licenses", { headers: authHeaders })
    );
    const listJson = await listRes.json();
    const licenseId = listJson.licenses[0].id;
    for (const badHours of ["abc", -3, 1001]) {
      const res = await creditsPost(
        makeJsonRequest(
          "http://localhost:3000/api/licenses/credits",
          "POST",
          { licenseId, title: "Ethics", provider: "CalCPA", hours: badHours },
          authHeaders
        )
      );
      assert.equal(res.status, 400, `credit hours=${JSON.stringify(badHours)}`);
      const body = await res.json();
      assert.equal(body.ok, false);
      assert.match(body.error, /hours/i);
    }
  });

  it("rejects null/array/malformed JSON bodies with HTTP 400 instead of throwing", async () => {
    const authHeaders = authHeadersFor("org_hardening_json");
    for (const raw of ["null", "[1,2,3]", '"just-a-string"', "{oops"]) {
      const res = await licensesPost(
        new Request("http://localhost:3000/api/licenses", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders },
          body: raw,
        })
      );
      assert.equal(res.status, 400, `body=${raw}`);
      const body = await res.json();
      assert.equal(body.ok, false);
      assert.match(body.error, /JSON/i);
    }

    for (const raw of ["null", "[1,2,3]"]) {
      const res = await approvalsPatch(
        new Request("http://localhost:3000/api/approvals", {
          method: "PATCH",
          headers: { "Content-Type": "application/json", ...authHeaders },
          body: raw,
        })
      );
      assert.equal(res.status, 400, `approvals body=${raw}`);
      const body = await res.json();
      assert.equal(body.ok, false);
      assert.match(body.error, /JSON/i);
    }
  });

  it("strictly validates approval decisions (never 'constructor', never defaults to approved)", async () => {
    const authHeaders = authHeadersFor("org_hardening_decision");
    // Queue a reminder approval against a real license
    const createRes = await licensesPost(
      makeJsonRequest(
        "http://localhost:3000/api/licenses",
        "POST",
        validLicenseBody({ licenseNumber: "CA-CPA-990001" }),
        authHeaders
      )
    );
    assert.equal(createRes.status, 201);
    const created = await createRes.json();

    const queued = await queueReminderApprovalForOrg(
      "org_hardening_decision",
      created.license.id,
      { actor: "AMOS Compliance Agent", authHeaders }
    );
    assert.ok(queued);

    for (const badDecision of ["constructor", "__proto__", "toString", "APPROVED", "yes", "", 42, null]) {
      const res = await approvalsPatch(
        makeJsonRequest(
          "http://localhost:3000/api/approvals",
          "PATCH",
          { id: queued.approval.id, decision: badDecision },
          authHeaders
        )
      );
      assert.equal(res.status, 400, `decision=${JSON.stringify(badDecision)}`);
      const body = await res.json();
      assert.equal(body.ok, false);
      assert.match(body.error, /decision/i);
    }

    // Missing decision is never defaulted to 'approved'
    const missingRes = await approvalsPatch(
      makeJsonRequest(
        "http://localhost:3000/api/approvals",
        "PATCH",
        { id: queued.approval.id },
        authHeaders
      )
    );
    assert.equal(missingRes.status, 400);
    const missingBody = await missingRes.json();
    assert.equal(missingBody.ok, false);

    // The approval is still pending (no bad decision mutated it)
    const stillPending = await approvalsGet(
      new Request("http://localhost:3000/api/approvals?status=pending", {
        headers: authHeaders,
      })
    );
    const pending = await stillPending.json();
    assert.ok(pending.approvals.some((a) => a.id === queued.approval.id));

    // A valid 'denied' decision is still accepted
    const denyRes = await approvalsPatch(
      makeJsonRequest(
        "http://localhost:3000/api/approvals",
        "PATCH",
        { id: queued.approval.id, decision: "denied", approver: "admin@lonestarsurgery.example" },
        authHeaders
      )
    );
    assert.equal(denyRes.status, 200);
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
    assert.equal(body.service, "amos-ceu-concierge");
    assert.equal(body.error, "health_check_failed");
  });
});
