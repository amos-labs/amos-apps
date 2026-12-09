import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createAmosDb,
  createApprovalRequest,
  getApprovalRequest,
  listApprovalRequests,
  listReceipts,
  resolveApprovalRequest,
  verifyOperationReceiptV2,
} from "../dist/esm/index.js";

test("approval lifecycle: create -> forward to Portfolio Inbox -> approve -> receipt v2 + feedback signal", async () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "amos-sdk-approvals-"));
  try {
    const db = createAmosDb({ fallbackFilePath: path.join(tmpDir, "store.json") });
    await db.ensureSchema();

    const webhookCalls = [];
    const mockFetch = async (url, init) => {
      webhookCalls.push({ url, body: JSON.parse(init.body), headers: init.headers });
      if (url.endsWith("/api/v1/inbox/approvals")) {
        return new Response(JSON.stringify({ inbox_id: "inbox_item_777" }), { status: 201 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    const created = await createApprovalRequest(
      db,
      {
        orgId: "org_law_01",
        appSlug: "amos-law-intake",
        title: "Send Engagement Letter — Acme Corp",
        summary: "Draft engagement letter + $5,000 Stripe retainer link",
        actionType: "send_engagement_letter",
        scopeClassification: "data_modifying",
        requestedBy: "mcp-legal-ops-agent",
        targetRef: "MAT-2026-0101",
        payload: { to: "ceo@acme.test", retainerCents: 500000 },
        guardrails: ["no_auto_external_email", "conflict_check_passed"],
      },
      {
        platformUrl: "https://platform.amoslabs.test",
        platformApiKey: "amos_key_123",
        fetch: mockFetch,
      }
    );

    assert.equal(created.approval.status, "pending");
    assert.equal(created.approval.platform_inbox_id, "inbox_item_777");
    assert.equal(created.forwarded, true);
    assert.equal(verifyOperationReceiptV2(created.receipt).valid, true);
    assert.equal(created.receipt.operation, "approval.requested");

    // Cross-org isolation: org_other cannot read or resolve org_law_01's approval
    const crossOrg = await getApprovalRequest(db, "org_other", created.approval.id);
    assert.equal(crossOrg, null);
    await assert.rejects(
      () =>
        resolveApprovalRequest(
          db,
          created.approval.id,
          "approved",
          "attacker",
          "trying",
          { orgId: "org_other" }
        ),
      /not found/
    );

    // Approve cleanly
    const resolved = await resolveApprovalRequest(
      db,
      created.approval.id,
      "approved",
      "partner@firm.test",
      "Conflict check clean; retainer terms approved.",
      {
        orgId: "org_law_01",
        platformUrl: "https://platform.amoslabs.test",
        platformApiKey: "amos_key_123",
        fetch: mockFetch,
      }
    );

    assert.equal(resolved.approval.status, "approved");
    assert.equal(resolved.approval.decision_actor, "partner@firm.test");
    assert.equal(resolved.approval.decision_rationale, "Conflict check clean; retainer terms approved.");
    assert.equal(resolved.receipt.operation, "approval.approved");
    assert.equal(resolved.receipt.derived_verdict, "verified");
    assert.equal(verifyOperationReceiptV2(resolved.receipt).valid, true);
    assert.equal(resolved.feedbackSignal.signal_type, "human_approval_decision");
    assert.equal(resolved.feedbackSignal.decision, "approved");
    assert.equal(resolved.feedbackSignal.receipt_hash, resolved.receipt.receipt_hash);
    assert.equal(resolved.forwarded, true);

    // Double resolution must be blocked
    await assert.rejects(
      () =>
        resolveApprovalRequest(
          db,
          created.approval.id,
          "denied",
          "partner@firm.test",
          "Second attempt",
          { orgId: "org_law_01" }
        ),
      /already resolved/
    );

    // Receipts ledger should contain both approval.requested and approval.approved
    const receipts = await listReceipts(db, "org_law_01");
    assert.equal(receipts.length, 2);
    assert.ok(receipts.some((r) => r.operation === "approval.requested"));
    assert.ok(receipts.some((r) => r.operation === "approval.approved"));
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("approval deny flow records denied status, receipt, and feedback signal", async () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "amos-sdk-approvals-deny-"));
  try {
    const db = createAmosDb({ fallbackFilePath: path.join(tmpDir, "store.json") });
    await db.ensureSchema();

    const { approval } = await createApprovalRequest(db, {
      orgId: "org_shop_1",
      appSlug: "amos-invoice-recovery",
      title: "Send Final Demand Notice",
      summary: "Escalation email for INV-402",
      actionType: "send_final_demand",
      requestedBy: "collections-agent",
      payload: { invoiceId: "INV-402", amountCents: 185000 },
    });

    const pending = await listApprovalRequests(db, "org_shop_1", { status: "pending" });
    assert.equal(pending.length, 1);

    const denied = await resolveApprovalRequest(
      db,
      approval.id,
      "deny",
      "owner@shop.test",
      "Customer already called and paid by check.",
      { orgId: "org_shop_1" }
    );

    assert.equal(denied.approval.status, "denied");
    assert.equal(denied.receipt.operation, "approval.denied");
    assert.equal(denied.feedbackSignal.decision, "denied");
    assert.equal(verifyOperationReceiptV2(denied.receipt).valid, true);

    const remainingPending = await listApprovalRequests(db, "org_shop_1", { status: "pending" });
    assert.equal(remainingPending.length, 0);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("approvals work in PostgreSQL mode with org-scoped FORCE RLS transactions", async () => {
  const queries = [];
  let storedRow = null;

  const mockClient = {
    async query(text, params) {
      queries.push({ text, params });
      if (text.includes("INSERT INTO amos_approval_queue")) {
        storedRow = {
          id: params[0],
          org_id: params[1],
          tenant_id: params[2],
          app_slug: params[3],
          title: params[4],
          summary: params[5],
          action_type: params[6],
          scope_classification: params[7],
          requested_by: params[8],
          target_ref: params[9],
          payload: JSON.parse(params[10]),
          payload_digest: params[11],
          guardrails: JSON.parse(params[12]),
          status: params[13],
          receipt_id: params[14],
          created_at: params[15],
          updated_at: params[16],
          expires_at: params[17],
        };
      }
      if (text.includes("SELECT * FROM amos_approval_queue WHERE id = $1")) {
        return { rows: storedRow ? [storedRow] : [], rowCount: storedRow ? 1 : 0 };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {},
  };

  const mockPool = {
    async connect() {
      return mockClient;
    },
    async query(text, params) {
      queries.push({ text, params });
      return { rows: [], rowCount: 1 };
    },
    async end() {},
  };

  const db = createAmosDb({ pool: mockPool });
  const created = await createApprovalRequest(db, {
    orgId: "org_pg_99",
    appSlug: "amos-starter",
    title: "Send Quote",
    summary: "Send $2,500 quote",
    actionType: "send_quote",
    requestedBy: "quote-agent",
  });

  const resolved = await resolveApprovalRequest(
    db,
    created.approval.id,
    "approved",
    "owner@pg.test",
    "Approved in PG",
    { orgId: "org_pg_99" }
  );

  assert.equal(resolved.approval.status, "approved");
  assert.ok(queries.some((q) => q.text.includes("INSERT INTO amos_approval_queue")));
  assert.ok(queries.some((q) => q.text.includes("UPDATE amos_approval_queue")));
  assert.ok(queries.some((q) => q.text.includes("INSERT INTO amos_operation_receipts")));
  assert.ok(
    queries.some(
      (q) =>
        q.text === "SELECT set_config('app.current_org_id', $1, true)" &&
        q.params?.[0] === "org_pg_99"
    )
  );
});
