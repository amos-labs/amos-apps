import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { GET as getHealth } from "../src/app/api/health/route.ts";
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
import { POST as postMcp } from "../src/app/api/mcp/route.ts";
import { resetStore } from "../src/lib/store.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function jsonRequest(url, method, body) {
  return new Request(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

test("GET /api/health returns 200 ok with service metadata", async () => {
  const res = await getHealth();
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.service, "amos-crm-funnel");
  assert.equal(data.version, "1.0.0");
  assert.equal(data.product_shape, "standalone-app");
  assert.equal(data.ecosystem, "amos");
});

test("Mandatory agent-readable discovery assets and deploy files exist and are valid", () => {
  const agentJsonPath = path.join(ROOT, "public/.well-known/agent.json");
  const llmsTxtPath = path.join(ROOT, "public/llms.txt");
  const agentContextPath = path.join(ROOT, "public/agent-context.md");
  const amosYamlPath = path.join(ROOT, "amos.yaml");
  const dockerfilePath = path.join(ROOT, "Dockerfile");

  for (const p of [
    agentJsonPath,
    llmsTxtPath,
    agentContextPath,
    amosYamlPath,
    dockerfilePath,
  ]) {
    assert.equal(fs.existsSync(p), true, `Expected file to exist: ${p}`);
  }

  const agentCard = JSON.parse(fs.readFileSync(agentJsonPath, "utf8"));
  assert.equal(agentCard.slug, "amos-crm-funnel");
  assert.equal(agentCard.name, "AMOS CRM & Marketing Funnel");
  assert.equal(agentCard.product_shape, "standalone-app");
  assert.equal(agentCard.ecosystem, "amos");
  assert.equal(agentCard.mcp_endpoint, "/api/mcp");
  assert.ok(Array.isArray(agentCard.mcp_tools) && agentCard.mcp_tools.length === 4);
  assert.ok(agentCard.pricing && agentCard.governance_rails && agentCard.auth_contract);
  assert.equal(agentCard.ecosystem_links.amos_home, "https://amoslabs.com");
  assert.equal(
    agentCard.ecosystem_links.amos_marketplace,
    "https://marketplace.amoslabs.com"
  );
  assert.equal(
    agentCard.ecosystem_links.whitepaper,
    "https://github.com/amos-labs/.github/blob/main/WHITEPAPER.md"
  );

  const llmsTxt = fs.readFileSync(llmsTxtPath, "utf8");
  assert.match(llmsTxt, /amos-crm-funnel/);
  assert.match(llmsTxt, /\/api\/mcp/);

  const agentContext = fs.readFileSync(agentContextPath, "utf8");
  assert.match(agentContext, /SES_APPROVAL_GATE_V1/);
  assert.match(agentContext, /draft_campaign/);

  const dockerfile = fs.readFileSync(dockerfilePath, "utf8");
  assert.match(dockerfile, /public\.ecr\.aws\/docker\/library\/node:20-alpine/);
  assert.doesNotMatch(dockerfile, /FROM node:20-alpine/);
  assert.match(dockerfile, /EXPOSE 3000/);

  const amosYaml = fs.readFileSync(amosYamlPath, "utf8");
  assert.match(amosYaml, /name:\s*amos-crm-funnel/);
  assert.match(amosYaml, /path:\s*\/api\/health/);
});

test("Leads REST API supports listing, adding, and stage advancing to won with Stripe attribution", async () => {
  resetStore();

  const initialRes = await getLeads(new Request("http://localhost:3000/api/leads"));
  assert.equal(initialRes.status, 200);
  const initialData = await initialRes.json();
  assert.ok(initialData.leads.length >= 8);
  const initialMrr = initialData.metrics.wonMrr;

  // Create a new lead in proposal stage
  const createRes = await postLead(
    jsonRequest("http://localhost:3000/api/leads", "POST", {
      name: "Avery Quinn",
      email: "avery@quinnroofing.co",
      company: "Quinn Roofing Co",
      value: 2500,
      source: "Referral",
      stage: "proposal",
      notes: "Inbound referral from Mercer Field Services.",
    })
  );
  assert.equal(createRes.status, 201);
  const created = await createRes.json();
  assert.equal(created.lead.company, "Quinn Roofing Co");
  assert.equal(created.lead.stage, "proposal");
  assert.ok(created.receipt.id.startsWith("rcpt_"));

  // One-click stage advance from proposal -> won
  const patchRes = await patchLead(
    jsonRequest("http://localhost:3000/api/leads", "PATCH", {
      id: created.lead.id,
      advanceStage: true,
    })
  );
  assert.equal(patchRes.status, 200);
  const patched = await patchRes.json();
  assert.equal(patched.lead.stage, "won");
  assert.ok(patched.lead.stripeCustomerId?.startsWith("cus_"));
  assert.equal(patched.metrics.wonMrr, initialMrr + 2500);
});

test("Campaign Studio REST API enforces human approval gate and logs immutable send receipt", async () => {
  resetStore();

  // Attempt to pass status: approved_sent — governance rail must force pending_approval
  const draftRes = await postCampaign(
    jsonRequest("http://localhost:3000/api/campaigns", "POST", {
      name: "Q2 Proposal Follow-up",
      subject: "Ready to launch your governed CRM?",
      bodyPreview: "Quick check-in on your open AMOS proposal.",
      segment: "proposals_open",
      status: "approved_sent",
    })
  );
  assert.equal(draftRes.status, 201);
  const drafted = await draftRes.json();
  assert.equal(drafted.campaign.status, "pending_approval");
  assert.equal(drafted.campaign.segment, "proposals_open");
  assert.ok(drafted.campaign.recipientCount >= 1);

  // Explicit human approval
  const approveRes = await patchCampaign(
    jsonRequest("http://localhost:3000/api/campaigns", "PATCH", {
      id: drafted.campaign.id,
      action: "approve",
      approvedBy: "human:rick@amoslabs.com",
    })
  );
  assert.equal(approveRes.status, 200);
  const approved = await approveRes.json();
  assert.equal(approved.campaign.status, "approved_sent");
  assert.equal(approved.campaign.approvedBy, "human:rick@amoslabs.com");
  assert.ok(approved.campaign.receiptId?.startsWith("rcpt_"));
  assert.equal(approved.receipt.action, "campaign.approved_sent");

  // Re-approving an already sent campaign must fail with 409
  const duplicateRes = await patchCampaign(
    jsonRequest("http://localhost:3000/api/campaigns", "PATCH", {
      id: drafted.campaign.id,
      action: "approve",
    })
  );
  assert.equal(duplicateRes.status, 409);

  // Verify GET /api/campaigns returns updated campaign list
  const listRes = await getCampaigns();
  assert.equal(listRes.status, 200);
  const listData = await listRes.json();
  assert.ok(listData.campaigns.some((c) => c.id === drafted.campaign.id && c.status === "approved_sent"));
});

test("MCP JSON-RPC 2.0 endpoint handles initialize, tools/list, tools/call, and errors", async () => {
  resetStore();

  // initialize
  const initRes = await postMcp(
    jsonRequest("http://localhost:3000/api/mcp", "POST", {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {},
    })
  );
  assert.equal(initRes.status, 200);
  const initData = await initRes.json();
  assert.equal(initData.result.serverInfo.name, "amos-crm-funnel");

  // tools/list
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

  // tools/call: list_leads (quiet_30d)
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
  const quietData = await quietRes.json();
  assert.ok(quietData.result.structuredContent.count >= 2);

  // tools/call: upsert_lead
  const upsertRes = await postMcp(
    jsonRequest("http://localhost:3000/api/mcp", "POST", {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "upsert_lead",
        arguments: {
          name: "Samira Patel",
          email: "samira@beaconstudio.io",
          company: "Beacon Digital Agency",
          value: 3100,
          source: "X/LinkedIn",
          stage: "contacted",
          notes: "Captured by AMOS Growth Agent.",
        },
      },
    })
  );
  const upsertData = await upsertRes.json();
  assert.equal(upsertData.result.structuredContent.created, true);
  assert.equal(upsertData.result.structuredContent.lead.company, "Beacon Digital Agency");

  // tools/call: draft_campaign (must park in pending_approval)
  const draftRes = await postMcp(
    jsonRequest("http://localhost:3000/api/mcp", "POST", {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: {
        name: "draft_campaign",
        arguments: {
          name: "MCP Quiet Re-engagement",
          subject: "Checking in from AMOS",
          bodyPreview: "Would love to share our latest Stripe attribution release.",
          segment: "quiet_30d",
        },
      },
    })
  );
  const draftData = await draftRes.json();
  assert.equal(draftData.result.structuredContent.campaign.status, "pending_approval");
  assert.equal(draftData.result.structuredContent.campaign.createdBy, "ai_agent");

  // tools/call: get_funnel_metrics
  const metricsRes = await postMcp(
    jsonRequest("http://localhost:3000/api/mcp", "POST", {
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: {
        name: "get_funnel_metrics",
        arguments: {},
      },
    })
  );
  const metricsData = await metricsRes.json();
  assert.ok(metricsData.result.structuredContent.metrics.wonMrr > 0);
  assert.equal(metricsData.result.structuredContent.metrics.attribution.length, 4);

  // Unknown tool returns JSON-RPC -32601
  const unknownRes = await postMcp(
    jsonRequest("http://localhost:3000/api/mcp", "POST", {
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "send_unapproved_blast", arguments: {} },
    })
  );
  const unknownData = await unknownRes.json();
  assert.equal(unknownData.error.code, -32601);
});
