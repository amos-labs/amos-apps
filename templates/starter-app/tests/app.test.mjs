import test from "node:test";
import assert from "node:assert/strict";
import { signAmosHs256Token, verifyOperationReceiptV2 } from "@amos/app-sdk";
import { GET as healthGet } from "../src/app/api/health/route.ts";
import { POST as mcpPost } from "../src/app/api/mcp/route.ts";
import { PATCH as approvalsPatch } from "../src/app/api/approvals/route.ts";

test("starter app health, fail-closed MCP write, receipt v2, and approval flow", async () => {
  process.env.AMOS_APP_SHARED_SECRET = "starter-test-secret";
  delete process.env.AMOS_DEMO_MODE;

  const healthRes = await healthGet();
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.ok, true);
  assert.equal(health.storageMode, "file-dev");
  assert.equal(health.receiptSchema, "amos.receipt.v2");

  // Unauthenticated MCP write fails closed with 401
  const unauthRes = await mcpPost(
    new Request("https://starter.test/api/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "create_item", arguments: { title: "Blocked item" } },
      }),
    })
  );
  assert.equal(unauthRes.status, 401);

  const token = signAmosHs256Token(
    {
      org_id: "org_starter_test",
      sub: "user_founder",
      email: "founder@starter.test",
      entitlements: ["app.access"],
    },
    process.env.AMOS_APP_SHARED_SECRET
  );

  // Authenticated MCP write emits verified OperationReceipt v2
  const writeRes = await mcpPost(
    new Request("https://starter.test/api/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Amos-Identity": token,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "queue_external_action",
          arguments: {
            title: "Send Proposal",
            summary: "Send customer proposal PDF",
            actionType: "send_proposal",
          },
        },
      }),
    })
  );
  assert.equal(writeRes.status, 200);
  const writeJson = await writeRes.json();
  assert.equal(writeJson.result.isError, false);
  const approvalId = writeJson.result.structuredContent.approval.id;
  assert.equal(verifyOperationReceiptV2(writeJson.result.structuredContent.receipt).valid, true);

  // Resolve approval via PATCH /api/approvals
  const approveRes = await approvalsPatch(
    new Request("https://starter.test/api/approvals", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        id: approvalId,
        decision: "approved",
        rationale: "Verified pricing and scope.",
      }),
    })
  );
  assert.equal(approveRes.status, 200);
  const approveJson = await approveRes.json();
  assert.equal(approveJson.approval.status, "approved");
  assert.equal(verifyOperationReceiptV2(approveJson.receipt).valid, true);
});
