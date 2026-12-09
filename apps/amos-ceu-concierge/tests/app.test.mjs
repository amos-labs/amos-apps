import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { GET as healthGet } from "../src/app/api/health/route.ts";
import {
  GET as licensesGet,
  POST as licensesPost,
  PATCH as licensesPatch,
} from "../src/app/api/licenses/route.ts";
import { POST as creditsPost } from "../src/app/api/licenses/credits/route.ts";
import { GET as binderGet } from "../src/app/api/licenses/binder/route.ts";
import { POST as mcpPost } from "../src/app/api/mcp/route.ts";
import { resetStore } from "../src/lib/store.ts";

const ROOT = path.resolve(import.meta.dirname, "..");

function makeJsonRequest(url, method, body) {
  return new Request(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe("amos-ceu-concierge health & agent discovery", () => {
  it("GET /api/health returns 200 ok with service metadata", async () => {
    const res = await healthGet();
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.service, "amos-ceu-concierge");
    assert.equal(data.version, "1.0.0");
    assert.equal(data.product_shape, "standalone-app");
    assert.equal(data.ecosystem, "amos");
  });

  it("public/.well-known/agent.json is valid JSON with required keys and ecosystem links", () => {
    const filePath = path.join(ROOT, "public", ".well-known", "agent.json");
    assert.equal(fs.existsSync(filePath), true, "agent.json must exist");
    const card = JSON.parse(fs.readFileSync(filePath, "utf8"));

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
      assert.ok(card[key] !== undefined, `agent.json missing required key: ${key}`);
    }

    assert.equal(card.slug, "amos-ceu-concierge");
    assert.equal(card.mcp_endpoint, "/api/mcp");
    assert.equal(card.mcp_tools.length, 4);
    assert.equal(card.ecosystem_links.amos_home, "https://amoslabs.com");
    assert.equal(card.ecosystem_links.amos_marketplace, "https://marketplace.amoslabs.com");
    assert.equal(
      card.ecosystem_links.amos_whitepaper,
      "https://github.com/amos-labs/.github/blob/main/WHITEPAPER.md"
    );
  });

  it("public/llms.txt and public/agent-context.md exist and document endpoints & governance", () => {
    const llmsPath = path.join(ROOT, "public", "llms.txt");
    const ctxPath = path.join(ROOT, "public", "agent-context.md");
    assert.equal(fs.existsSync(llmsPath), true, "llms.txt must exist");
    assert.equal(fs.existsSync(ctxPath), true, "agent-context.md must exist");

    const llms = fs.readFileSync(llmsPath, "utf8");
    const ctx = fs.readFileSync(ctxPath, "utf8");

    assert.match(llms, /amos-ceu-concierge/);
    assert.match(llms, /\/api\/mcp/);
    assert.match(llms, /list_licenses/);
    assert.match(ctx, /calculate_ce_gap/);
    assert.match(ctx, /log_completed_credit/);
    assert.match(ctx, /generate_renewal_binder/);
    assert.match(ctx, /Stripe Connect/i);
  });
});

describe("amos-ceu-concierge REST compliance workflows", () => {
  beforeEach(() => {
    resetStore();
  });

  it("GET /api/licenses returns pre-seeded multi-state licenses, KPIs, approvals, and receipts", async () => {
    const res = await licensesGet(new Request("http://localhost:3000/api/licenses"));
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.ok(data.licenses.length >= 7);
    assert.ok(data.summary.trackedLicenses >= 7);
    assert.ok(data.summary.totalMissingCeHours > 0);
    assert.ok(data.approvals.length >= 3);
    assert.ok(data.receipts.length >= 4);
  });

  it("POST /api/licenses/credits recalculates CEU gaps and flips status to compliant", async () => {
    // Priya Patel (lic-il-ins-005) has 21/24 hours and needs 3h Illinois Insurance Ethics
    const creditRes = await creditsPost(
      makeJsonRequest("http://localhost:3000/api/licenses/credits", "POST", {
        licenseId: "lic-il-ins-005",
        title: "Illinois Producer Ethics Live Webinar",
        provider: "WebCE",
        accreditor: "IDOI",
        certificateNumber: "IDOI-ETH-2026-991",
        hours: 3,
        topicTags: ["il-ins-ethics"],
      })
    );
    assert.equal(creditRes.status, 201);
    const payload = await creditRes.json();
    assert.equal(payload.ok, true);
    assert.equal(payload.license.completedTotalHours, 24);
    assert.equal(payload.license.effectiveMissingHours, 0);
    assert.equal(payload.license.status, "compliant");
    assert.equal(payload.license.auditReady, true);
    assert.ok(payload.receipt.receiptHash.startsWith("rcpt_"));
  });

  it("POST /api/licenses enrolls a new license and PATCH approves a queued reminder", async () => {
    const addRes = await licensesPost(
      makeJsonRequest("http://localhost:3000/api/licenses", "POST", {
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
        mandatoryTopics: [
          { topic: "Nursing Jurisprudence & Ethics", requiredHours: 2 },
        ],
      })
    );
    assert.equal(addRes.status, 201);
    const created = await addRes.json();
    assert.equal(created.ok, true);
    assert.equal(created.license.licenseNumber, "TX-RN-774921");
    assert.equal(created.license.effectiveMissingHours, 20);

    // Approve pending reminder apr-001
    const patchRes = await licensesPatch(
      makeJsonRequest("http://localhost:3000/api/licenses", "PATCH", {
        action: "approve_reminder",
        approvalId: "apr-001",
        decidedBy: "Clinic Director",
      })
    );
    assert.equal(patchRes.status, 200);
    const decided = await patchRes.json();
    assert.equal(decided.ok, true);
    assert.equal(decided.approval.status, "approved_sent");
    assert.equal(decided.approval.decidedBy, "Clinic Director");
  });

  it("GET /api/licenses/binder returns audit-ready binder with Markdown & integrity hash", async () => {
    const res = await binderGet(
      new Request("http://localhost:3000/api/licenses/binder?licenseId=lic-ca-cpa-002")
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.binder.auditReady, true);
    assert.equal(data.binder.attestationStatus, "AUDIT_READY");
    assert.match(data.binder.markdown, /Marcus Chen, CPA/);
    assert.ok(data.binder.integrityHash.startsWith("rcpt_"));
  });
});

describe("amos-ceu-concierge MCP JSON-RPC 2.0 endpoint", () => {
  beforeEach(() => {
    resetStore();
  });

  it("handles initialize and tools/list with all 4 domain tools", async () => {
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
  });

  it("executes all 4 MCP tools via tools/call and returns clean JSON-RPC errors on unknown method", async () => {
    // 1. list_licenses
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

    // 2. calculate_ce_gap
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
    assert.equal(gapPayload.result.structuredContent.status, "at_risk");

    // 3. log_completed_credit
    const logCall = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 12,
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
      })
    );
    const logPayload = await logCall.json();
    assert.equal(logPayload.result.structuredContent.license.effectiveMissingHours, 0);
    assert.equal(logPayload.result.structuredContent.license.auditReady, true);

    // 4. generate_renewal_binder
    const binderCall = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 13,
        method: "tools/call",
        params: {
          name: "generate_renewal_binder",
          arguments: { licenseId: "lic-tx-rn-001", format: "markdown" },
        },
      })
    );
    const binderPayload = await binderCall.json();
    assert.equal(binderPayload.result.structuredContent.auditReady, true);
    assert.match(binderPayload.result.content[0].text, /AUDIT READY — COMPLIANT/);

    // 5. Unknown method returns -32601
    const errCall = await mcpPost(
      makeJsonRequest("http://localhost:3000/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 14,
        method: "nonexistent/method",
      })
    );
    const errPayload = await errCall.json();
    assert.equal(errPayload.error.code, -32601);
  });
});
