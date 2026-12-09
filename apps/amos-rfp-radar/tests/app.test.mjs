import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { describe, it, beforeEach } from "node:test";

import { GET as healthGet } from "../src/app/api/health/route.ts";
import {
  GET as rfpsGet,
  POST as rfpsPost,
  PATCH as rfpsPatch,
} from "../src/app/api/rfps/route.ts";
import {
  GET as mcpGet,
  POST as mcpPost,
} from "../src/app/api/mcp/route.ts";
import { resetStore } from "../src/lib/store.ts";

const ROOT = path.resolve(process.cwd());

describe("amos-rfp-radar — Health, Discovery & Infra", () => {
  it("GET /api/health returns 200 with required AMOS service metadata", async () => {
    const res = await healthGet();
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.service, "amos-rfp-radar");
    assert.equal(body.version, "1.0.0");
    assert.equal(body.product_shape, "standalone-app");
    assert.equal(body.ecosystem, "amos");
    assert.deepEqual(body.amos_templates, [
      "rfp_opportunity_monitor",
      "rfp_amendment_monitor",
      "rfp_evidence_monitor",
      "rfp_research_dispatch",
    ]);
  });

  it("public/.well-known/agent.json is valid JSON with required fields and 4 AMOS templates", () => {
    const agentPath = path.join(ROOT, "public/.well-known/agent.json");
    assert.ok(existsSync(agentPath), "agent.json must exist");
    const agent = JSON.parse(readFileSync(agentPath, "utf8"));

    for (const key of [
      "name",
      "slug",
      "description",
      "version",
      "product_shape",
      "ecosystem",
      "pricing",
      "capabilities",
      "mcp_endpoint",
      "mcp_tools",
      "auth_contract",
      "governance_rails",
      "entrypoints",
      "ecosystem_links",
    ]) {
      assert.ok(agent[key] !== undefined, `agent.json missing key: ${key}`);
    }

    assert.equal(agent.slug, "amos-rfp-radar");
    assert.equal(agent.mcp_endpoint, "/api/mcp");

    const templateNames = agent.amos_platform_alignment.automation_templates.map(
      (t) => t.name
    );
    assert.deepEqual(templateNames, [
      "rfp_opportunity_monitor",
      "rfp_amendment_monitor",
      "rfp_evidence_monitor",
      "rfp_research_dispatch",
    ]);

    assert.equal(agent.ecosystem_links.amos_labs, "https://amoslabs.com");
    assert.equal(
      agent.ecosystem_links.amos_marketplace,
      "https://marketplace.amoslabs.com"
    );
    assert.match(agent.ecosystem_links.amos_whitepaper, /WHITEPAPER\.md$/);
  });

  it("public/llms.txt, public/agent-context.md, amos.yaml, and ECR Dockerfile exist and are valid", () => {
    const llmsPath = path.join(ROOT, "public/llms.txt");
    const ctxPath = path.join(ROOT, "public/agent-context.md");
    const yamlPath = path.join(ROOT, "amos.yaml");
    const dockerPath = path.join(ROOT, "Dockerfile");

    assert.ok(existsSync(llmsPath), "llms.txt must exist");
    assert.ok(existsSync(ctxPath), "agent-context.md must exist");
    assert.ok(existsSync(yamlPath), "amos.yaml must exist");
    assert.ok(existsSync(dockerPath), "Dockerfile must exist");

    const llms = readFileSync(llmsPath, "utf8");
    const ctx = readFileSync(ctxPath, "utf8");
    const amosYaml = readFileSync(yamlPath, "utf8");
    const dockerfile = readFileSync(dockerPath, "utf8");

    assert.match(llms, /amos-rfp-radar/);
    assert.match(llms, /rfp_opportunity_monitor/);
    assert.match(ctx, /queue_go_nogo_brief/);
    assert.match(ctx, /pending_approval/);
    assert.match(amosYaml, /name:\s*amos-rfp-radar/);
    assert.match(amosYaml, /path:\s*\/api\/health/);
    assert.match(
      dockerfile,
      /FROM public\.ecr\.aws\/docker\/library\/node:20-alpine/
    );
    assert.doesNotMatch(dockerfile, /^FROM node:20-alpine/m);
  });
});

describe("amos-rfp-radar — MCP JSON-RPC 2.0 Endpoint", () => {
  beforeEach(() => {
    resetStore();
  });

  it("GET /api/mcp returns discovery metadata", async () => {
    const res = await mcpGet();
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.protocol, "mcp-jsonrpc-2.0");
    assert.equal(data.tools.length, 4);
  });

  it("handles initialize and tools/list with the 4 required tools", async () => {
    const initRes = await mcpPost(
      new Request("http://localhost/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {},
        }),
      })
    );
    const initBody = await initRes.json();
    assert.equal(initBody.jsonrpc, "2.0");
    assert.equal(initBody.id, 1);
    assert.equal(initBody.result.serverInfo.name, "amos-rfp-radar");

    const listRes = await mcpPost(
      new Request("http://localhost/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/list",
        }),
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
  });

  it("executes all 4 MCP tools and enforces pending_approval governance on queue_go_nogo_brief", async () => {
    // 1. list_rfp_opportunities
    const listCall = await mcpPost(
      new Request("http://localhost/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 10,
          method: "tools/call",
          params: {
            name: "list_rfp_opportunities",
            arguments: { min_fit_score: 85 },
          },
        }),
      })
    );
    const listData = await listCall.json();
    assert.equal(listData.result.isError, false);
    assert.ok(listData.result.structuredContent.count >= 3);

    // 2. track_rfp_notice
    const trackCall = await mcpPost(
      new Request("http://localhost/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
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
        }),
      })
    );
    const trackData = await trackCall.json();
    assert.equal(trackData.result.isError, false);
    const newRfpId = trackData.result.structuredContent.rfp.id;
    assert.ok(newRfpId.startsWith("RFP-TRK-"));

    // 3. collect_notice_evidence
    const evCall = await mcpPost(
      new Request("http://localhost/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 12,
          method: "tools/call",
          params: {
            name: "collect_notice_evidence",
            arguments: { rfp_id: newRfpId },
          },
        }),
      })
    );
    const evData = await evCall.json();
    assert.equal(evData.result.isError, false);
    assert.equal(evData.result.structuredContent.collectedFiles.length, 3);
    assert.equal(evData.result.structuredContent.rfp.stage, "evidence_ready");

    // 4. queue_go_nogo_brief -> MUST park in pending_approval
    const briefCall = await mcpPost(
      new Request("http://localhost/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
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
        }),
      })
    );
    const briefData = await briefCall.json();
    assert.equal(briefData.result.isError, false);
    assert.equal(
      briefData.result.structuredContent.brief.status,
      "pending_approval"
    );
    assert.equal(
      briefData.result.structuredContent.receipt.governanceStatus,
      "queued_for_approval"
    );
  });

  it("returns clean JSON-RPC error codes for invalid methods and malformed JSON", async () => {
    const unknownRes = await mcpPost(
      new Request("http://localhost/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 99,
          method: "nonexistent/method",
        }),
      })
    );
    const unknownBody = await unknownRes.json();
    assert.equal(unknownBody.error.code, -32601);

    const badJsonRes = await mcpPost(
      new Request("http://localhost/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{not-json",
      })
    );
    assert.equal(badJsonRes.status, 400);
    const badJsonBody = await badJsonRes.json();
    assert.equal(badJsonBody.error.code, -32700);
  });
});

describe("amos-rfp-radar — Core REST Workflow & Human Approval Gate", () => {
  beforeEach(() => {
    resetStore();
  });

  it("GET /api/rfps returns 5 pre-seeded solicitations and KPIs", async () => {
    const res = await rfpsGet(new Request("http://localhost/api/rfps"));
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.rfps.length, 5);
    assert.equal(data.kpis.activeMatchedRfps, 5);
    assert.equal(data.kpis.briefsAwaitingApproval, 2);
    assert.ok(data.kpis.estimatedPipelineValueUsd > 9_000_000);
  });

  it("POST /api/rfps adds a solicitation and PATCH executes deterministic templates + principal approve/archive", async () => {
    // Add solicitation
    const postRes = await rfpsPost(
      new Request("http://localhost/api/rfps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Municipal Fleet Electrification & Depot Roofing",
          agency: "City of Phoenix — Public Works",
          jurisdiction: "municipal",
          naicsCode: "238160",
          estimatedValueUsd: 2900000,
          fitScore: 90,
        }),
      })
    );
    assert.equal(postRes.status, 201);
    const created = await postRes.json();
    const rfpId = created.rfp.id;
    assert.equal(created.kpis.activeMatchedRfps, 6);

    // Recheck amendments
    const recheckRes = await rfpsPatch(
      new Request("http://localhost/api/rfps", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "recheck_rfp_notices",
          rfpId,
        }),
      })
    );
    const recheckData = await recheckRes.json();
    assert.equal(recheckData.ok, true);
    assert.equal(recheckData.rfp.hasUnreviewedAmendment, true);

    // Queue Go/No-Go brief
    const queueRes = await rfpsPatch(
      new Request("http://localhost/api/rfps", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "dispatch_rfp_research",
          rfpId,
        }),
      })
    );
    const queueData = await queueRes.json();
    assert.equal(queueData.ok, true);
    assert.equal(queueData.brief.status, "pending_approval");
    const briefId = queueData.brief.id;

    // Principal approves bid dispatch -> emits immutable OperationReceipt
    const approveRes = await rfpsPatch(
      new Request("http://localhost/api/rfps", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "approve_brief",
          briefId,
          decidedBy: "Managing Partner",
          decisionNote: "Proceed with full capture team.",
        }),
      })
    );
    const approveData = await approveRes.json();
    assert.equal(approveData.ok, true);
    assert.equal(approveData.brief.status, "approved_dispatched");
    assert.equal(approveData.rfp.stage, "bid_dispatched");
    assert.equal(approveData.receipt.governanceStatus, "human_approved");
    assert.match(approveData.receipt.checksum, /^sha256-/);

    // Principal archives another seeded pending brief as No-Go
    const archiveRes = await rfpsPatch(
      new Request("http://localhost/api/rfps", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "archive_brief",
          briefId: "BRIEF-2026-102",
          decidedBy: "Managing Partner",
          decisionNote: "Insufficient local bar capacity this quarter.",
        }),
      })
    );
    const archiveData = await archiveRes.json();
    assert.equal(archiveData.ok, true);
    assert.equal(archiveData.brief.status, "archived_no_go");
    assert.equal(archiveData.rfp.stage, "archived_no_go");
    assert.equal(
      archiveData.receipt.governanceStatus,
      "human_rejected_archived"
    );
  });
});
