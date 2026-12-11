import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  AMOS_SANDBOX_COOKIE,
  createAmosDb,
  parseCookieHeader,
  signAmosHs256Token,
  verifyOperationReceiptV2,
} from "@amos/app-sdk";

import { GET as getHealth } from "../src/app/api/health/route.ts";
import { GET as upGet, HEAD as upHead } from "../src/app/up/route.ts";
import {
  GET as getLeads,
  POST as postLead,
  PATCH as patchLead,
} from "../src/app/api/leads/route.ts";
import {
  GET as getCampaigns,
  POST as postCampaign,
  PATCH as patchCampaign,
} from "../src/app/api/campaigns/route.ts";
import {
  GET as getApprovals,
  POST as postApprovals,
  PATCH as patchApprovals,
} from "../src/app/api/approvals/route.ts";
import { GET as getReceipts } from "../src/app/api/receipts/route.ts";
import {
  GET as getMcp,
  POST as postMcp,
} from "../src/app/api/mcp/route.ts";
import {
  DEFAULT_STRIPE_CHECKOUT_URL,
  getAgentCard,
  getLlmsTxt,
  setDbForTesting,
  ensureAppSchema,
} from "../src/lib/amos.ts";
import { draftCampaignForOrg } from "../src/lib/store.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const TEST_SECRET = "crm-funnel-test-hs256-secret";
let tempDir = "";
let storeFile = "";

function makeToken(claims = {}, secret = TEST_SECRET) {
  return signAmosHs256Token(
    {
      org_id: "org_mercer_ops",
      tenant_id: "org_mercer_ops",
      sub: "user_founder_hannah",
      email: "hannah@mercerops.example",
      role: "owner",
      entitlements: ["app.access"],
      scopes: ["read", "write"],
      ...claims,
    },
    secret
  );
}

function jsonRequest(url, method, body, headers = {}) {
  return new Request(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

// JSON.stringify would turn NaN/Infinity into null; send raw JSON bodies to
// exercise malformed and non-finite payload paths against the route.
function rawJsonRequest(url, method, rawBody, headers = {}) {
  return new Request(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: rawBody,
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
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "amos-crm-funnel-test-"));
  storeFile = path.join(tempDir, "store.json");
  setDbForTesting(createAmosDb({ fallbackFilePath: storeFile }));
  process.env.AMOS_APP_SHARED_SECRET = TEST_SECRET;
  // Point platform URL to closed localhost port so episode/qwen fail-safe paths resolve in <5ms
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

describe("1. amos-crm-funnel health, SDK discovery & deployment artifacts", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("GET /api/health returns truthful storageMode ('file-dev' & 'postgres'), session mode, cookie, and amos.receipt.v2", async () => {
    const res = await getHealth(new Request("http://localhost:3000/api/health"));
    assert.equal(res.status, 200);
    extractSandboxCookie(res);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.service, "amos-crm-funnel");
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
    const pgRes = await getHealth(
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
      path.join(ROOT, "public/.well-known/agent.json"),
      "utf8"
    );
    const agentCard = JSON.parse(agentJsonRaw);

    assert.deepEqual(agentCard, getAgentCard());
    assert.equal(agentCard.slug, "amos-crm-funnel");
    assert.equal(agentCard.name, "AMOS CRM & Marketing Funnel");
    assert.equal(agentCard.receipt_schema, "amos.receipt.v2");
    assert.equal(agentCard.auth.fail_closed, true);
    assert.equal(
      agentCard.auth.jwks_url,
      "https://app.amoslabs.com/.well-known/amos-app-auth/jwks.json"
    );
    assert.equal(agentCard.auth.required_entitlement, "app.access");
    assert.equal(
      agentCard.pricing.checkout_url,
      "https://buy.stripe.com/9B63cvaeocW7bWr9Qt5os02"
    );
    assert.equal(agentCard.pricing.checkout_url, DEFAULT_STRIPE_CHECKOUT_URL);
    assert.equal(agentCard.mcp_endpoint, "/api/mcp");
    assert.ok(Array.isArray(agentCard.mcp_tools) && agentCard.mcp_tools.length === 4);

    const llmsTxt = fs.readFileSync(path.join(ROOT, "public/llms.txt"), "utf8");
    assert.equal(llmsTxt, getLlmsTxt());
    assert.ok(llmsTxt.includes("amos-crm-funnel"));
    assert.ok(llmsTxt.includes("/api/mcp"));
    assert.ok(llmsTxt.includes("amos.receipt.v2"));
    assert.ok(llmsTxt.includes("https://buy.stripe.com/9B63cvaeocW7bWr9Qt5os02"));

    const dockerfile = fs.readFileSync(path.join(ROOT, "Dockerfile"), "utf8");
    assert.match(dockerfile, /AS sdk-builder/);
    assert.ok(dockerfile.includes("public.ecr.aws/docker/library/node:20-alpine"));
    assert.ok(!/FROM\s+node:20-alpine/.test(dockerfile));
    assert.ok(dockerfile.includes('CMD ["node", "apps/amos-crm-funnel/server.js"]'));

    const amosYaml = fs.readFileSync(path.join(ROOT, "amos.yaml"), "utf8");
    assert.match(amosYaml, /name:\s*amos-crm-funnel/);
    assert.match(amosYaml, /path:\s*\/api\/health/);
  });
});

describe("2. Isolated per-session public sandbox (zero cross-visitor leaks, zero 401s)", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("assigns distinct HttpOnly SameSite=Lax Secure cookies to Visitor A and Visitor B and strictly isolates mutations", async () => {
    // Visitor A initial GET
    const resA1 = await getLeads(new Request("http://localhost:3000/api/leads"));
    assert.equal(resA1.status, 200);
    const cookieA = extractSandboxCookie(resA1);
    const bodyA1 = await resA1.json();
    assert.equal(bodyA1.mode, "sandbox");
    assert.equal(bodyA1.leads.length, 9);

    // Visitor B initial GET
    const resB1 = await getLeads(new Request("http://localhost:3000/api/leads"));
    assert.equal(resB1.status, 200);
    const cookieB = extractSandboxCookie(resB1);
    const bodyB1 = await resB1.json();
    assert.equal(bodyB1.mode, "sandbox");
    assert.notEqual(cookieA, cookieB);
    assert.notEqual(bodyA1.orgId, bodyB1.orgId);

    // Visitor A creates a lead, advances it to won, drafts & approves a campaign without 401
    const createLeadA = await postLead(
      jsonRequest(
        "http://localhost:3000/api/leads",
        "POST",
        {
          name: "Avery Quinn",
          email: "avery@quinnroofing.co",
          company: "Quinn Roofing Co",
          value: 2500,
          source: "Referral",
          stage: "proposal",
        },
        { Cookie: cookieA }
      )
    );
    assert.equal(createLeadA.status, 201);
    const createdA = await createLeadA.json();
    assert.equal(createdA.mode, "sandbox");
    assert.equal(verifyOperationReceiptV2(createdA.receipt).valid, true);

    const advanceA = await patchLead(
      jsonRequest(
        "http://localhost:3000/api/leads",
        "PATCH",
        { id: createdA.lead.id, advanceStage: true },
        { Cookie: cookieA }
      )
    );
    assert.equal(advanceA.status, 200);
    const advancedA = await advanceA.json();
    assert.equal(advancedA.lead.stage, "won");
    assert.ok(advancedA.lead.stripeCustomerId?.startsWith("cus_"));

    const draftCmpA = await postCampaign(
      jsonRequest(
        "http://localhost:3000/api/campaigns",
        "POST",
        {
          name: "Visitor A Exclusive Blast",
          segment: "quiet_30d",
          autoDraft: true,
        },
        { Cookie: cookieA }
      )
    );
    assert.equal(draftCmpA.status, 201);
    const draftedA = await draftCmpA.json();
    assert.equal(draftedA.campaign.status, "pending_approval");

    const approveCmpA = await patchCampaign(
      jsonRequest(
        "http://localhost:3000/api/campaigns",
        "PATCH",
        {
          id: draftedA.campaign.id,
          action: "approve",
          approvedBy: "visitor-a@preview",
        },
        { Cookie: cookieA }
      )
    );
    assert.equal(approveCmpA.status, 200);

    // Visitor A sees 10 leads & approved campaign
    const checkA = await (
      await getLeads(
        new Request("http://localhost:3000/api/leads", {
          headers: { Cookie: cookieA },
        })
      )
    ).json();
    assert.equal(checkA.leads.length, 10);

    // Visitor B NEVER sees Visitor A's lead or campaign!
    const checkBLeads = await (
      await getLeads(
        new Request("http://localhost:3000/api/leads", {
          headers: { Cookie: cookieB },
        })
      )
    ).json();
    assert.equal(checkBLeads.leads.length, 9);
    assert.equal(
      checkBLeads.leads.some((l) => l.email === "avery@quinnroofing.co"),
      false
    );

    const checkBCampaigns = await (
      await getCampaigns(
        new Request("http://localhost:3000/api/campaigns", {
          headers: { Cookie: cookieB },
        })
      )
    ).json();
    assert.equal(
      checkBCampaigns.campaigns.some(
        (c) => c.name === "Visitor A Exclusive Blast"
      ),
      false
    );
  });
});

describe("3. Auth fail-closed (401/403) & multi-tenant Org A vs Org B isolation", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("rejects forged JWTs with 401, missing app.access entitlement with 403, and strictly isolates Org A vs Org B", async () => {
    const forgedToken = makeToken({}, "wrong-signing-secret");
    const forgedRes = await getLeads(
      new Request("http://localhost:3000/api/leads", {
        headers: { Authorization: `Bearer ${forgedToken}` },
      })
    );
    assert.equal(forgedRes.status, 401);

    const malformedRes = await postLead(
      jsonRequest(
        "http://localhost:3000/api/leads",
        "POST",
        {
          name: "Blocked",
          email: "b@example.com",
          company: "Bad Token Co",
          value: 1000,
        },
        { "X-Amos-Identity": "not.a.jwt" }
      )
    );
    assert.equal(malformedRes.status, 401);

    const noEntToken = makeToken({ entitlements: ["billing.viewer"] });
    const forbiddenRes = await getCampaigns(
      new Request("http://localhost:3000/api/campaigns", {
        headers: { Authorization: `Bearer ${noEntToken}` },
      })
    );
    assert.equal(forbiddenRes.status, 403);

    const orgAToken = makeToken({
      org_id: "org_tenant_alpha",
      email: "alpha@tenant.example",
    });
    const orgBToken = makeToken({
      org_id: "org_tenant_beta",
      email: "beta@tenant.example",
    });

    // Org A starts clean (0 leads) and creates a lead
    const orgAInitial = await (
      await getLeads(
        new Request("http://localhost:3000/api/leads", {
          headers: { Authorization: `Bearer ${orgAToken}` },
        })
      )
    ).json();
    assert.equal(orgAInitial.mode, "authenticated");
    assert.equal(orgAInitial.leads.length, 0);

    const createARes = await postLead(
      jsonRequest(
        "http://localhost:3000/api/leads",
        "POST",
        {
          name: "Clara Sterling",
          email: "clara@alphaops.io",
          company: "Alpha Industrial",
          value: 4800,
          source: "Direct",
          stage: "won",
        },
        { Authorization: `Bearer ${orgAToken}` }
      )
    );
    assert.equal(createARes.status, 201);
    const createdA = await createARes.json();
    assert.equal(createdA.mode, "authenticated");
    assert.equal(verifyOperationReceiptV2(createdA.receipt).valid, true);

    // Org B sees 0 leads & 0 receipts from Org A
    const orgBLeads = await (
      await getLeads(
        new Request("http://localhost:3000/api/leads", {
          headers: { Authorization: `Bearer ${orgBToken}` },
        })
      )
    ).json();
    assert.equal(orgBLeads.orgId, "org_tenant_beta");
    assert.equal(orgBLeads.leads.length, 0);

    const orgBReceipts = await (
      await getReceipts(
        new Request("http://localhost:3000/api/receipts", {
          headers: { Authorization: `Bearer ${orgBToken}` },
        })
      )
    ).json();
    assert.equal(orgBReceipts.receipts.length, 0);

    // Simulate process restart against durable storeFile
    setDbForTesting(createAmosDb({ fallbackFilePath: storeFile }));
    const orgAAfterRestart = await (
      await getLeads(
        new Request("http://localhost:3000/api/leads", {
          headers: { Authorization: `Bearer ${orgAToken}` },
        })
      )
    ).json();
    assert.equal(orgAAfterRestart.leads.length, 1);
    assert.equal(orgAAfterRestart.leads[0].company, "Alpha Industrial");
  });
});

describe("4. Edit before Approve, Qwen4 drafting & OperationReceiptV2 verification", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  it("supports Qwen4 drafting + Edit before Approve (initial_payload vs payload, was_edited: true, learning episode, and verifiable OperationReceiptV2)", async () => {
    const token = makeToken({ org_id: "org_qwen_learning" });
    const authHeaders = { Authorization: `Bearer ${token}` };

    // Test generateWithAmosQwen via mocked Qwen + procedures fetch
    const mockedQwenDraft = await draftCampaignForOrg(
      "org_qwen_learning",
      {
        name: "Qwen4 Proposal Accelerator",
        segment: "proposals_open",
        createdBy: "ai_agent",
        autoDraft: true,
      },
      {
        actor: "agent:qwen-growth",
        authHeaders: { authorization: `Bearer ${token}` },
        qwenBaseUrl: "http://qwen.mock/v1",
        fetch: async (url) => {
          const urlStr = String(url);
          if (urlStr.includes("/api/v1/apps/procedures")) {
            return new Response(
              JSON.stringify({
                procedures: [
                  {
                    id: "b2b_concise_cta",
                    version: 3,
                    guidance: "Lead with concrete 7-day Stripe ROI.",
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
                        subject: "AI Draft: 7-Day Stripe Attribution Plan",
                        bodyPreview:
                          "Following procedure:b2b_concise_cta@3 — here is your custom 7-day CRM rollout.",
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

    assert.equal(mockedQwenDraft.campaign.draftSource, "amos-qwen4");
    assert.equal(
      mockedQwenDraft.campaign.subject,
      "AI Draft: 7-Day Stripe Attribution Plan"
    );
    assert.deepEqual(mockedQwenDraft.campaign.citedProcedures, [
      "procedure:b2b_concise_cta@3",
    ]);
    assert.equal(verifyOperationReceiptV2(mockedQwenDraft.receipt).valid, true);

    // List pending approvals via GET /api/approvals
    const listAprRes = await getApprovals(
      new Request("http://localhost:3000/api/approvals?status=pending", {
        headers: authHeaders,
      })
    );
    assert.equal(listAprRes.status, 200);
    const listApr = await listAprRes.json();
    assert.equal(listApr.count, 1);

    // Human performs Edit before Approve via PATCH /api/approvals
    const approveRes = await patchApprovals(
      jsonRequest(
        "http://localhost:3000/api/approvals",
        "PATCH",
        {
          id: mockedQwenDraft.approval.id,
          decision: "approved",
          approver: "hannah@mercerops.example",
          rationale: "Tightened subject line and added direct booking CTA.",
          editedPayload: {
            subject: "Human Edited: Your 7-Day AMOS CRM Rollout + Booking Link",
            bodyPreview:
              "Hi {{first_name}} — book your 15-min onboarding call here to activate Stripe Connect attribution.",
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
      "AI Draft: 7-Day Stripe Attribution Plan"
    );
    assert.equal(
      approved.approval.payload.subject,
      "Human Edited: Your 7-Day AMOS CRM Rollout + Booking Link"
    );
    assert.equal(approved.campaign.status, "approved_sent");
    assert.equal(approved.campaign.wasEdited, true);
    assert.equal(
      approved.campaign.subject,
      "Human Edited: Your 7-Day AMOS CRM Rollout + Booking Link"
    );

    // Verify episode preference pair
    assert.equal(approved.episode.was_edited, true);
    assert.equal(approved.episode.decision, "approved");
    assert.equal(
      approved.episode.initial_draft.subject,
      "AI Draft: 7-Day Stripe Attribution Plan"
    );
    assert.equal(
      approved.episode.final_output.subject,
      "Human Edited: Your 7-Day AMOS CRM Rollout + Booking Link"
    );
    assert.equal(verifyOperationReceiptV2(approved.receipt).valid, true);

    // Re-approving must return 409
    const dupRes = await patchApprovals(
      jsonRequest(
        "http://localhost:3000/api/approvals",
        "PATCH",
        { id: mockedQwenDraft.approval.id, decision: "approved" },
        authHeaders
      )
    );
    assert.equal(dupRes.status, 409);

    // Also test POST /api/approvals direct creation
    const directAprRes = await postApprovals(
      jsonRequest(
        "http://localhost:3000/api/approvals",
        "POST",
        {
          title: "Custom Domain Warmup Approval",
          summary: "Approve SES domain warmup schedule",
          payload: { domain: "growth.mercerops.example" },
        },
        authHeaders
      )
    );
    assert.equal(directAprRes.status, 201);
    const directApr = await directAprRes.json();
    assert.equal(verifyOperationReceiptV2(directApr.receipt).valid, true);

    // Verify GET /api/receipts returns all canonical SHA-256 receipts
    const rcptRes = await getReceipts(
      new Request("http://localhost:3000/api/receipts", {
        headers: authHeaders,
      })
    );
    assert.equal(rcptRes.status, 200);
    const rcptJson = await rcptRes.json();
    assert.equal(rcptJson.receiptSchema, "amos.receipt.v2");
    assert.ok(rcptJson.receipts.length >= 3);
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
    const infoRes = await getMcp();
    assert.equal(infoRes.status, 200);
    const info = await infoRes.json();
    assert.equal(info.server.name, "amos-crm-funnel");
    assert.equal(info.receipt_schema, "amos.receipt.v2");

    const initRes = await postMcp(
      jsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2024-11-05" },
      })
    );
    assert.equal(initRes.status, 200);
    const initData = await initRes.json();
    assert.equal(initData.result.serverInfo.name, "amos-crm-funnel");

    const listRes = await postMcp(
      jsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/list",
      })
    );
    const listData = await listRes.json();
    const toolNames = listData.result.tools.map((t) => t.name);
    assert.deepEqual(toolNames, [
      "list_leads",
      "upsert_lead",
      "draft_campaign",
      "get_funnel_metrics",
    ]);

    // Read tools work without auth on isolated sandbox fixtures
    const quietRes = await postMcp(
      jsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "list_leads",
          arguments: { segment: "quiet_30d" },
        },
      })
    );
    assert.equal(quietRes.status, 200);
    const quietData = await quietRes.json();
    assert.ok(quietData.result.structuredContent.count >= 2);

    // Unauthenticated write tool -> HTTP 401 fail-closed
    const blockedUpsert = await postMcp(
      jsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "upsert_lead",
          arguments: {
            name: "Blocked",
            email: "blocked@example.com",
            company: "No Auth Co",
            value: 1500,
          },
        },
      })
    );
    assert.equal(blockedUpsert.status, 401);

    // Missing app.access entitlement on write tool -> HTTP 403
    const noEntToken = makeToken({ entitlements: ["none"] });
    const forbiddenWrite = await postMcp(
      jsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 5,
          method: "tools/call",
          params: {
            name: "draft_campaign",
            arguments: {
              name: "Blocked Draft",
              subject: "No entitlement",
              bodyPreview: "Body",
              segment: "all_leads",
            },
          },
        },
        { Authorization: `Bearer ${noEntToken}` }
      )
    );
    assert.equal(forbiddenWrite.status, 403);

    // Valid JWT executes write tools and emits verifiable OperationReceiptV2
    const token = makeToken({ org_id: "org_mcp_crm" });
    const upsertRes = await postMcp(
      jsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 6,
          method: "tools/call",
          params: {
            name: "upsert_lead",
            arguments: {
              name: "Samira Patel",
              email: "samira@beaconstudio.io",
              company: "Beacon Digital Agency",
              value: 3100,
              source: "X/LinkedIn",
              stage: "proposal",
            },
          },
        },
        { Authorization: `Bearer ${token}` }
      )
    );
    assert.equal(upsertRes.status, 200);
    const upsertJson = await upsertRes.json();
    assert.equal(upsertJson.result.isError, false);
    assert.equal(upsertJson.result.structuredContent.created, true);
    assert.equal(
      verifyOperationReceiptV2(upsertJson.result.structuredContent.receipt).valid,
      true
    );

    const draftRes = await postMcp(
      jsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 7,
          method: "tools/call",
          params: {
            name: "draft_campaign",
            arguments: {
              name: "MCP Proposal Follow-up",
              subject: "Checking in on Beacon proposal",
              bodyPreview: "Hi Samira — ready to kick off?",
              segment: "proposals_open",
            },
          },
        },
        { Authorization: `Bearer ${token}` }
      )
    );
    assert.equal(draftRes.status, 200);
    const draftJson = await draftRes.json();
    assert.equal(draftJson.result.isError, false);
    assert.equal(
      draftJson.result.structuredContent.campaign.status,
      "pending_approval"
    );
    assert.equal(
      verifyOperationReceiptV2(draftJson.result.structuredContent.receipt).valid,
      true
    );

    // Explicit X-Amos-Sandbox-Session header succeeds in isolated sandbox mode
    const sandboxMcpRes = await postMcp(
      jsonRequest(
        "http://localhost:3000/api/mcp",
        "POST",
        {
          jsonrpc: "2.0",
          id: 8,
          method: "tools/call",
          params: {
            name: "draft_campaign",
            arguments: {
              name: "Sandbox Header Draft",
              subject: "Sandbox test",
              bodyPreview: "Isolated sandbox preview",
              segment: "quiet_30d",
            },
          },
        },
        { "X-Amos-Sandbox-Session": "sandbox_session_mcp_01" }
      )
    );
    assert.equal(sandboxMcpRes.status, 200);
    const sandboxMcpJson = await sandboxMcpRes.json();
    assert.equal(sandboxMcpJson.result.isError, false);
    assert.equal(sandboxMcpJson.result.structuredContent.demo, true);
    assert.equal(
      sandboxMcpJson.result.structuredContent.orgId,
      "sandbox_sandbox_session_mcp_01"
    );

    // Unknown method returns -32601
    const unknownMethod = await postMcp(
      jsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 99,
        method: "tools/unknown",
      })
    );
    const unknownJson = await unknownMethod.json();
    assert.equal(unknownJson.error.code, -32601);
  });
});

describe("6. Hardened numeric, email, approval-decision and JSON payload validation", () => {
  beforeEach(setupFreshDb);
  afterEach(cleanupTempDir);

  const authHeaders = { Authorization: `Bearer ${makeToken()}` };

  function validLeadBody(overrides = {}) {
    return {
      name: "Harper Boundary",
      email: "harper@boundary.example",
      company: "Boundary Roofing Co",
      value: 1200,
      ...overrides,
    };
  }

  it("POST /api/leads rejects invalid emails and non-finite/negative values with structured 400", async () => {
    for (const badEmail of ["not-an-email", "missing@tld", "a@b", ""]) {
      const res = await postLead(
        jsonRequest(
          "http://localhost:3000/api/leads",
          "POST",
          validLeadBody({ email: badEmail }),
          authHeaders
        )
      );
      assert.equal(res.status, 400, `email=${JSON.stringify(badEmail)}`);
      const body = await res.json();
      assert.match(body.error, /email/);
    }

    for (const badValue of ["abc", -5, "Infinity", "-Infinity"]) {
      const res = await postLead(
        jsonRequest(
          "http://localhost:3000/api/leads",
          "POST",
          validLeadBody({ value: badValue }),
          authHeaders
        )
      );
      assert.equal(res.status, 400, `value=${JSON.stringify(badValue)}`);
      const body = await res.json();
      assert.match(body.error, /value/);
    }

    // Literal NaN / Infinity / -Infinity tokens are invalid per RFC 8259 and
    // must produce a structured 400, not a 500 crash.
    for (const literal of ["NaN", "Infinity", "-Infinity"]) {
      const res = await postLead(
        rawJsonRequest(
          "http://localhost:3000/api/leads",
          "POST",
          JSON.stringify(validLeadBody({ value: literal })).replace(
            `"${literal}"`,
            literal
          ),
          authHeaders
        )
      );
      assert.equal(res.status, 400, `value=${literal}`);
      const body = await res.json();
      assert.ok(typeof body.error === "string" && body.error.length > 0);
    }

    // value = 0 is a valid non-negative boundary
    const zeroRes = await postLead(
      jsonRequest(
        "http://localhost:3000/api/leads",
        "POST",
        validLeadBody({ value: 0 }),
        authHeaders
      )
    );
    assert.equal(zeroRes.status, 201);
  });

  it("PATCH /api/leads rejects non-finite/negative value and non-object payloads with 400", async () => {
    const createRes = await postLead(
      jsonRequest(
        "http://localhost:3000/api/leads",
        "POST",
        validLeadBody(),
        authHeaders
      )
    );
    assert.equal(createRes.status, 201);
    const leadId = (await createRes.json()).lead.id;

    for (const badValue of ["abc", -1, "NaN", "Infinity"]) {
      const res = await patchLead(
        jsonRequest(
          "http://localhost:3000/api/leads",
          "PATCH",
          { id: leadId, value: badValue },
          authHeaders
        )
      );
      assert.equal(res.status, 400, `value=${JSON.stringify(badValue)}`);
      const body = await res.json();
      assert.match(body.error, /value/);
    }

    // Array and null payloads are not plain objects -> 400, never a crash
    const arrRes = await patchLead(
      new Request("http://localhost:3000/api/leads", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify([1, 2, 3]),
      })
    );
    assert.equal(arrRes.status, 400);
    const nullRes = await patchLead(
      new Request("http://localhost:3000/api/leads", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: "null",
      })
    );
    assert.equal(nullRes.status, 400);
  });

  it("strictly validates approval decisions (never 'constructor', never defaults to approved)", async () => {
    const createRes = await postApprovals(
      jsonRequest(
        "http://localhost:3000/api/approvals",
        "POST",
        {
          title: "Boundary Approval",
          summary: "Boundary decision test",
          payload: { amount: 42 },
        },
        authHeaders
      )
    );
    assert.equal(createRes.status, 201);
    const approvalId = (await createRes.json()).approval.id;

    for (const badDecision of [
      "constructor",
      "__proto__",
      "APPROVED",
      "",
      123,
      { value: "approved" },
    ]) {
      const res = await patchApprovals(
        jsonRequest(
          "http://localhost:3000/api/approvals",
          "PATCH",
          { id: approvalId, decision: badDecision },
          authHeaders
        )
      );
      assert.equal(res.status, 400, `decision=${JSON.stringify(badDecision)}`);
      const body = await res.json();
      assert.match(body.error, /decision/i);
    }

    // Missing decision also fails closed with 400
    const missingRes = await patchApprovals(
      jsonRequest(
        "http://localhost:3000/api/approvals",
        "PATCH",
        { id: approvalId },
        authHeaders
      )
    );
    assert.equal(missingRes.status, 400);
  });

  it("campaign PATCH rejects unknown actions with structured 400", async () => {
    const draftRes = await postCampaign(
      jsonRequest(
        "http://localhost:3000/api/campaigns",
        "POST",
        {
          name: "Boundary Campaign",
          subject: "Boundary offer subject",
          bodyPreview: "Boundary offer body",
          segment: "all_leads",
        },
        authHeaders
      )
    );
    assert.equal(draftRes.status, 201);
    const campaignId = (await draftRes.json()).campaign.id;

    for (const badAction of ["approve_all", "constructor", "", 42]) {
      const res = await patchCampaign(
        jsonRequest(
          "http://localhost:3000/api/campaigns",
          "PATCH",
          { id: campaignId, action: badAction },
          authHeaders
        )
      );
      assert.equal(res.status, 400, `action=${JSON.stringify(badAction)}`);
      const body = await res.json();
      assert.match(body.error, /action/i);
    }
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
    const res = await getHealth(new Request("http://localhost:3000/api/health"));
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.equal(body.service, "amos-crm-funnel");
    assert.equal(body.error, "health_check_failed");
  });
});
