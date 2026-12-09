import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { GET as healthGet } from "../src/app/api/health/route.ts";
import {
  GET as intakesGet,
  PATCH as intakesPatch,
  POST as intakesPost,
} from "../src/app/api/intakes/route.ts";
import { GET as mcpGet, POST as mcpPost } from "../src/app/api/mcp/route.ts";
import { resetStore } from "../src/lib/store.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function makeJsonRequest(url, method, body) {
  return new Request(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe("amos-law-intake health & deployment contracts", () => {
  it("GET /api/health returns 200 with service metadata", async () => {
    const res = await healthGet();
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.service, "amos-law-intake");
    assert.equal(data.version, "1.0.0");
    assert.equal(data.product_shape, "standalone-app");
    assert.equal(data.ecosystem, "amos");
  });

  it("verifies all mandatory agent-readable & AMOS deployment files", () => {
    const agentJsonPath = path.join(ROOT, "public", ".well-known", "agent.json");
    const llmsTxtPath = path.join(ROOT, "public", "llms.txt");
    const agentContextPath = path.join(ROOT, "public", "agent-context.md");
    const amosYamlPath = path.join(ROOT, "amos.yaml");
    const dockerfilePath = path.join(ROOT, "Dockerfile");
    const readmePath = path.join(ROOT, "README.md");

    for (const filePath of [
      agentJsonPath,
      llmsTxtPath,
      agentContextPath,
      amosYamlPath,
      dockerfilePath,
      readmePath,
    ]) {
      assert.ok(fs.existsSync(filePath), `Missing required file: ${filePath}`);
    }

    const agentCard = JSON.parse(fs.readFileSync(agentJsonPath, "utf8"));
    const requiredKeys = [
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
    ];
    for (const key of requiredKeys) {
      assert.ok(key in agentCard, `agent.json missing key: ${key}`);
    }
    assert.equal(agentCard.slug, "amos-law-intake");
    assert.equal(agentCard.mcp_endpoint, "/api/mcp");
    assert.equal(agentCard.ecosystem_links.amos_labs, "https://amoslabs.com");
    assert.equal(
      agentCard.ecosystem_links.amos_marketplace,
      "https://marketplace.amoslabs.com"
    );
    assert.match(agentCard.ecosystem_links.amos_whitepaper, /WHITEPAPER\.md$/);

    const llmsTxt = fs.readFileSync(llmsTxtPath, "utf8");
    assert.match(llmsTxt, /amos-law-intake/);
    assert.match(llmsTxt, /\/api\/mcp/);
    assert.match(llmsTxt, /pending_approval/);

    const agentContext = fs.readFileSync(agentContextPath, "utf8");
    assert.match(agentContext, /run_conflict_check/);
    assert.match(agentContext, /queue_engagement_letter/);
    assert.match(agentContext, /OperationReceipt/);

    const dockerfile = fs.readFileSync(dockerfilePath, "utf8");
    assert.match(dockerfile, /public\.ecr\.aws\/docker\/library\/node:20-alpine/);
    assert.doesNotMatch(dockerfile, /^FROM node:20-alpine/m);
    assert.match(dockerfile, /CMD \["node", "server\.js"\]/);

    const amosYaml = fs.readFileSync(amosYamlPath, "utf8");
    assert.match(amosYaml, /name:\s*amos-law-intake/);
    assert.match(amosYaml, /path:\s*\/api\/health/);
  });
});

describe("REST /api/intakes end-to-end governed legal workflow", () => {
  beforeEach(() => {
    resetStore();
  });

  it("lists seeded intakes, metrics, approvals, and receipts", async () => {
    const res = await intakesGet(new Request("http://localhost:3000/api/intakes"));
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.ok(data.intakes.length >= 6);
    assert.ok(data.metrics.activeIntakes >= 4);
    assert.ok(data.metrics.awaitingPartnerApproval >= 2);
    assert.ok(data.receipts.length >= 4);
  });

  it("creates intake, runs conflict check, queues engagement letter, and approves with OperationReceipt", async () => {
    // 1. Create new prospective client intake (as if via /intake portal)
    const createRes = await intakesPost(
      makeJsonRequest("http://localhost:3000/api/intakes", "POST", {
        clientName: "Jordan Ellis",
        clientEmail: "jellis@meridianbiolabs.com",
        companyName: "Meridian BioLabs LLC",
        practiceArea: "Commercial Litigation",
        opposingParty: "Pacific Coast Development Corp",
        urgency: "urgent",
        summary: "Disputed laboratory build-out milestone withholding of $145,000.",
      })
    );
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.ok, true);
    assert.equal(created.intake.stage, "new");
    assert.match(created.intake.matterNumber, /^MAT-2026-/);
    assert.match(created.receipt.id, /^RCPT-2026-/);

    const intakeId = created.intake.id;

    // 2. Run conflict check -> should flag Pacific Coast Development Corp (existing client in registry)
    const conflictRes = await intakesPatch(
      makeJsonRequest("http://localhost:3000/api/intakes", "PATCH", {
        action: "run_conflict_check",
        intakeId,
        checkedBy: "Elena Vance, Esq.",
      })
    );
    assert.equal(conflictRes.status, 200);
    const conflictData = await conflictRes.json();
    assert.equal(conflictData.conflictCheck.status, "potential_conflict");
    assert.ok(conflictData.conflictCheck.matches.length >= 1);
    assert.equal(conflictData.intake.stage, "conflict_check");

    // 3. Partner logs written waiver clearance
    const waiverRes = await intakesPatch(
      makeJsonRequest("http://localhost:3000/api/intakes", "PATCH", {
        action: "clear_conflict_waiver",
        intakeId,
        partnerName: "David Sterling, Esq.",
        waiverNotes: "Informed written conflict waiver signed by both parties.",
      })
    );
    assert.equal(waiverRes.status, 200);
    const waiverData = await waiverRes.json();
    assert.equal(waiverData.intake.conflictCheck.status, "cleared_with_waiver");

    // 4. Queue engagement letter -> MUST enter pending_approval (never auto-send)
    const queueRes = await intakesPatch(
      makeJsonRequest("http://localhost:3000/api/intakes", "PATCH", {
        action: "queue_engagement_letter",
        intakeId,
      })
    );
    assert.equal(queueRes.status, 200);
    const queueData = await queueRes.json();
    assert.equal(queueData.approval.status, "pending_approval");
    assert.match(queueData.approval.stripeRetainerUrl, /matter=MAT-2026-/);

    // 5. Partner clicks Approve & Send -> updates status, advances stage, writes partner_approved receipt
    const approveRes = await intakesPatch(
      makeJsonRequest("http://localhost:3000/api/intakes", "PATCH", {
        action: "approve_item",
        approvalId: queueData.approval.id,
        partnerName: "David Sterling, Esq.",
      })
    );
    assert.equal(approveRes.status, 200);
    const approveData = await approveRes.json();
    assert.equal(approveData.approval.status, "approved_sent");
    assert.equal(approveData.intake.stage, "engagement_sent");
    assert.equal(approveData.receipt.governanceGate, "partner_approved");
  });
});

describe("MCP JSON-RPC 2.0 endpoint (/api/mcp)", () => {
  beforeEach(() => {
    resetStore();
  });

  it("handles GET discovery, initialize, and tools/list with all 4 tools", async () => {
    const getRes = await mcpGet();
    assert.equal(getRes.status, 200);
    const meta = await getRes.json();
    assert.equal(meta.server.name, "amos-law-intake");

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
  });

  it("executes all 4 MCP tools cleanly and enforces pending_approval gate", async () => {
    // list_intakes
    const listCall = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: { name: "list_intakes", arguments: { stage: "new" } },
      })
    );
    const listPayload = await listCall.json();
    assert.equal(listPayload.result.isError, false);
    assert.ok(listPayload.result.structuredContent.count >= 2);

    // create_intake
    const createCall = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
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
      })
    );
    const createPayload = await createCall.json();
    assert.equal(createPayload.result.isError, false);
    const newIntakeId = createPayload.result.structuredContent.intake.id;

    // run_conflict_check
    const checkCall = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 12,
        method: "tools/call",
        params: {
          name: "run_conflict_check",
          arguments: { intakeId: newIntakeId },
        },
      })
    );
    const checkPayload = await checkCall.json();
    assert.equal(checkPayload.result.isError, false);
    assert.equal(checkPayload.result.structuredContent.conflictCheck.status, "clear");

    // queue_engagement_letter -> MUST queue into pending_approval
    const queueCall = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 13,
        method: "tools/call",
        params: {
          name: "queue_engagement_letter",
          arguments: { intakeId: newIntakeId },
        },
      })
    );
    const queuePayload = await queueCall.json();
    assert.equal(queuePayload.result.isError, false);
    assert.equal(
      queuePayload.result.structuredContent.approval.status,
      "pending_approval"
    );

    // Unknown method returns -32601
    const errCall = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 14,
        method: "unknown/method",
      })
    );
    const errJson = await errCall.json();
    assert.equal(errJson.error.code, -32601);
  });
});
