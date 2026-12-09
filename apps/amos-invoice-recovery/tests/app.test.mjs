import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { GET as healthGet } from "../src/app/api/health/route.ts";
import {
  GET as invoicesGet,
  POST as invoicesPost,
  PATCH as invoicesPatch,
} from "../src/app/api/invoices/route.ts";
import {
  GET as mcpGet,
  POST as mcpPost,
} from "../src/app/api/mcp/route.ts";
import { resetRecoveryStore } from "../src/lib/recovery-store.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

describe("amos-invoice-recovery health & deployment artifacts", () => {
  it("GET /api/health returns 200 with ok: true and service slug", async () => {
    const res = await healthGet();
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.service, "amos-invoice-recovery");
    assert.equal(body.product_shape, "standalone-app");
    assert.equal(body.ecosystem, "amos");
    assert.equal(body.version, "1.0.0");
  });

  it("verifies mandatory agent-readable files and deployment manifests", async () => {
    const agentJsonRaw = await readFile(
      path.join(ROOT, "public/.well-known/agent.json"),
      "utf8"
    );
    const agentCard = JSON.parse(agentJsonRaw);

    assert.equal(agentCard.slug, "amos-invoice-recovery");
    assert.equal(agentCard.name, "Estimate & Invoice Recovery Desk");
    assert.equal(agentCard.product_shape, "standalone-app");
    assert.equal(agentCard.ecosystem, "amos");
    assert.equal(agentCard.mcp_endpoint, "/api/mcp");
    assert.ok(Array.isArray(agentCard.mcp_tools) && agentCard.mcp_tools.length === 4);
    assert.equal(agentCard.governance_rails.autonomous_customer_dispatch, false);
    assert.equal(agentCard.governance_rails.mandatory_human_approval_queue, true);
    assert.equal(agentCard.ecosystem_links.amos_home, "https://amoslabs.com");
    assert.equal(
      agentCard.ecosystem_links.amos_marketplace,
      "https://marketplace.amoslabs.com"
    );
    assert.ok(agentCard.ecosystem_links.amos_whitepaper.includes("WHITEPAPER.md"));

    const llmsTxt = await readFile(path.join(ROOT, "public/llms.txt"), "utf8");
    assert.ok(llmsTxt.includes("amos-invoice-recovery"));
    assert.ok(llmsTxt.includes("/api/mcp"));
    assert.ok(llmsTxt.includes("$99/mo"));

    const agentContext = await readFile(
      path.join(ROOT, "public/agent-context.md"),
      "utf8"
    );
    assert.ok(agentContext.includes("list_overdue_invoices"));
    assert.ok(agentContext.includes("draft_recovery_nudge"));
    assert.ok(agentContext.includes("mark_invoice_recovered"));
    assert.ok(agentContext.includes("get_recovery_metrics"));

    const dockerfile = await readFile(path.join(ROOT, "Dockerfile"), "utf8");
    assert.ok(dockerfile.includes("public.ecr.aws/docker/library/node:20-alpine"));
    assert.ok(!/FROM\s+node:20-alpine/.test(dockerfile));
    assert.ok(dockerfile.includes('CMD ["node", "server.js"]'));

    const amosYaml = await readFile(path.join(ROOT, "amos.yaml"), "utf8");
    assert.ok(amosYaml.includes("name: amos-invoice-recovery"));
    assert.ok(amosYaml.includes("path: /api/health"));
  });
});

describe("MCP JSON-RPC 2.0 endpoint (/api/mcp)", () => {
  beforeEach(() => {
    resetRecoveryStore();
  });

  it("handles GET discovery and POST initialize + tools/list", async () => {
    const infoRes = await mcpGet();
    assert.equal(infoRes.status, 200);
    const info = await infoRes.json();
    assert.equal(info.service, "amos-invoice-recovery");
    assert.equal(info.tools.length, 4);

    const initRes = await mcpPost(
      new Request("http://localhost:3000/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: { protocolVersion: "2024-11-05" },
        }),
      })
    );
    assert.equal(initRes.status, 200);
    const initJson = await initRes.json();
    assert.equal(initJson.id, 1);
    assert.equal(initJson.result.serverInfo.name, "amos-invoice-recovery");

    const listRes = await mcpPost(
      new Request("http://localhost:3000/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/list",
        }),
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
  });

  it("executes all 4 MCP domain tools and returns clean JSON-RPC errors on invalid calls", async () => {
    // 1. get_recovery_metrics
    const metricsRes = await mcpPost(
      new Request("http://localhost:3000/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 10,
          method: "tools/call",
          params: { name: "get_recovery_metrics", arguments: {} },
        }),
      })
    );
    const metricsJson = await metricsRes.json();
    assert.equal(metricsJson.result.isError, false);
    const initialRecovered = metricsJson.result.structuredContent.recoveredThisMonthCents;
    assert.ok(initialRecovered > 0);
    assert.ok(metricsJson.result.structuredContent.totalOverdueCents > 0);

    // 2. list_overdue_invoices filtered to 60d+
    const list60Res = await mcpPost(
      new Request("http://localhost:3000/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 11,
          method: "tools/call",
          params: {
            name: "list_overdue_invoices",
            arguments: { bucket: "60d+" },
          },
        }),
      })
    );
    const list60Json = await list60Res.json();
    assert.equal(list60Json.result.structuredContent.count, 1);
    assert.equal(list60Json.result.structuredContent.invoices[0].id, "INV-4821");

    // 3. draft_recovery_nudge (must queue for owner approval, never auto-dispatch)
    const draftRes = await mcpPost(
      new Request("http://localhost:3000/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 12,
          method: "tools/call",
          params: {
            name: "draft_recovery_nudge",
            arguments: {
              invoiceId: "EST-2104",
              channel: "email",
              customNote: "Crew available Thursday morning.",
            },
          },
        }),
      })
    );
    const draftJson = await draftRes.json();
    assert.equal(draftJson.result.isError, false);
    assert.equal(draftJson.result.structuredContent.queuedForOwnerApproval, true);
    assert.equal(draftJson.result.structuredContent.autonomousDispatchBlocked, true);
    assert.equal(draftJson.result.structuredContent.nudge.status, "pending_approval");
    assert.ok(draftJson.result.structuredContent.receipt.hash.startsWith("rcpt_"));

    // 4. mark_invoice_recovered
    const recoverRes = await mcpPost(
      new Request("http://localhost:3000/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 13,
          method: "tools/call",
          params: {
            name: "mark_invoice_recovered",
            arguments: {
              invoiceId: "INV-4874",
              recoveryMethod: "stripe_payment_link",
              paymentReference: "pi_test_4874",
            },
          },
        }),
      })
    );
    const recoverJson = await recoverRes.json();
    assert.equal(recoverJson.result.isError, false);
    assert.equal(recoverJson.result.structuredContent.record.status, "recovered");
    assert.equal(
      recoverJson.result.structuredContent.metrics.recoveredThisMonthCents,
      initialRecovered + 1845000
    );

    // 5. Unknown method returns -32601
    const unknownRes = await mcpPost(
      new Request("http://localhost:3000/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 99,
          method: "tools/does_not_exist",
        }),
      })
    );
    const unknownJson = await unknownRes.json();
    assert.equal(unknownJson.error.code, -32601);
  });
});

describe("Invoices & Approval Queue REST API (/api/invoices)", () => {
  beforeEach(() => {
    resetRecoveryStore();
  });

  it("supports full lifecycle: GET -> POST -> draft -> edit -> approve/dispatch -> mark_paid", async () => {
    const initialRes = await invoicesGet(
      new Request("http://localhost:3000/api/invoices")
    );
    assert.equal(initialRes.status, 200);
    const initial = await initialRes.json();
    assert.ok(initial.invoices.length >= 8);
    assert.ok(initial.metrics.pendingApprovalsCount >= 3);

    // Create new overdue invoice
    const createRes = await invoicesPost(
      new Request("http://localhost:3000/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: "Redwood Storage Units",
          contactName: "Brenda Cole",
          contactEmail: "bcole@redwoodstorage.com",
          contactPhone: "+1-512-555-0190",
          trade: "roofing",
          jobTitle: "Metal Roof Ridge Cap & Skylight Reseal",
          amountDollars: 9200,
          daysAging: 36,
          recordType: "invoice",
        }),
      })
    );
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.record.bucket, "30d");
    assert.equal(created.record.amountCents, 920000);
    assert.ok(created.receipt.hash.startsWith("rcpt_"));

    // Draft nudge for newly created invoice
    const draftRes = await invoicesPatch(
      new Request("http://localhost:3000/api/invoices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "draft_nudge",
          invoiceId: created.record.id,
        }),
      })
    );
    assert.equal(draftRes.status, 200);
    const drafted = await draftRes.json();
    assert.equal(drafted.nudge.status, "pending_approval");

    // Edit draft
    const editRes = await invoicesPatch(
      new Request("http://localhost:3000/api/invoices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "edit_nudge",
          nudgeId: drafted.nudge.id,
          subject: "Updated Roof Invoice Reminder",
          body: "Hi Brenda, sharing your direct payment link for the ridge cap job.",
        }),
      })
    );
    assert.equal(editRes.status, 200);
    const edited = await editRes.json();
    assert.equal(edited.nudge.subject, "Updated Roof Invoice Reminder");

    // Approve & Dispatch
    const approveRes = await invoicesPatch(
      new Request("http://localhost:3000/api/invoices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "approve_nudge",
          nudgeId: drafted.nudge.id,
          approver: "Rick (Owner)",
        }),
      })
    );
    assert.equal(approveRes.status, 200);
    const approved = await approveRes.json();
    assert.equal(approved.nudge.status, "dispatched");
    assert.ok(approved.nudge.receiptHash.startsWith("rcpt_"));

    // Mark Paid
    const paidRes = await invoicesPatch(
      new Request("http://localhost:3000/api/invoices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "mark_paid",
          invoiceId: created.record.id,
          recoveryMethod: "ach_transfer",
        }),
      })
    );
    assert.equal(paidRes.status, 200);
    const paid = await paidRes.json();
    assert.equal(paid.record.status, "recovered");
    assert.equal(
      paid.snapshot.metrics.recoveredThisMonthCents,
      initial.metrics.recoveredThisMonthCents + 920000
    );
  });
});
