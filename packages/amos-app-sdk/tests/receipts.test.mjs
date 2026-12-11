import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  canonicalJson,
  createAmosDb,
  createOperationReceiptV2,
  deriveReceiptVerdict,
  listReceipts,
  persistAndEmitReceipt,
  verifyOperationReceiptV2,
} from "../dist/esm/index.js";

test("createOperationReceiptV2 produces canonical schema and deterministic SHA-256 hashes", () => {
  const createdAt = "2026-12-09T23:45:00.000Z";
  const r1 = createOperationReceiptV2({
    receiptId: "rcpt_deterministic_001",
    orgId: "org_acme",
    tenantId: "tenant_acme",
    actor: "agent@amoslabs.com",
    operation: "invoice.queue_reminder",
    intent: {
      summary: "Queue invoice reminder for human approval",
      self_modifying: false,
      scope_classification: "data_modifying",
    },
    guardrails: ["human_approval_gate", "postgres_force_rls"],
    validation: [
      { id: "schema_valid", status: "passed", detail: "Validated input payload" },
      { id: "optional_enrichment", status: "skipped", detail: "No CRM link configured" },
    ],
    inputs: { b: 2, a: 1, nested: { z: true, y: "ok" } },
    outputs: { status: "queued", id: "apr_123" },
    createdAt,
  });

  // Same inputs with reversed object key order must yield identical digests and receipt_hash
  const r2 = createOperationReceiptV2({
    receiptId: "rcpt_deterministic_001",
    orgId: "org_acme",
    tenantId: "tenant_acme",
    actor: "agent@amoslabs.com",
    operation: "invoice.queue_reminder",
    intent: {
      summary: "Queue invoice reminder for human approval",
      self_modifying: false,
      scope_classification: "data_modifying",
    },
    guardrails: ["human_approval_gate", "postgres_force_rls"],
    validation: [
      { id: "schema_valid", status: "passed", detail: "Validated input payload" },
      { id: "optional_enrichment", status: "skipped", detail: "No CRM link configured" },
    ],
    inputs: { nested: { y: "ok", z: true }, a: 1, b: 2 },
    outputs: { id: "apr_123", status: "queued" },
    createdAt,
  });

  assert.equal(r1.receipt_version, "2");
  assert.equal(r1.derived_verdict, "verified");
  assert.equal(r1.inputs_digest, r2.inputs_digest);
  assert.equal(r1.outputs_digest, r2.outputs_digest);
  assert.equal(r1.receipt_hash, r2.receipt_hash);
  assert.match(r1.receipt_hash, /^[a-f0-9]{64}$/);
  assert.equal(canonicalJson({ b: 1, a: 2 }), '{"a":2,"b":1}');

  const verification = verifyOperationReceiptV2(r1);
  assert.equal(verification.valid, true);
  assert.deepEqual(verification.errors, []);
});

test("deriveReceiptVerdict fails when any validation check fails and verify detects tampering", () => {
  assert.equal(
    deriveReceiptVerdict([
      { id: "c1", status: "passed", detail: "ok" },
      { id: "c2", status: "skipped", detail: "not applicable" },
    ]),
    "verified"
  );

  assert.equal(
    deriveReceiptVerdict([
      { id: "c1", status: "passed", detail: "ok" },
      { id: "c2", status: "failed", detail: "policy violation" },
    ]),
    "failed"
  );

  const failedReceipt = createOperationReceiptV2({
    orgId: "org_acme",
    actor: "bot",
    operation: "policy.check",
    intent: { summary: "Check policy", scope_classification: "read_only" },
    validation: [{ id: "guardrail", status: "failed", detail: "blocked" }],
  });

  assert.equal(failedReceipt.derived_verdict, "failed");
  assert.equal(verifyOperationReceiptV2(failedReceipt).valid, true);

  // Tamper with derived_verdict
  const tampered = { ...failedReceipt, derived_verdict: "verified" };
  const tamperedCheck = verifyOperationReceiptV2(tampered);
  assert.equal(tamperedCheck.valid, false);
  assert.ok(tamperedCheck.errors.some((e) => e.includes("Verdict mismatch")));
  assert.ok(tamperedCheck.errors.some((e) => e.includes("Receipt hash mismatch")));
});

test("persistAndEmitReceipt stores in file-dev + NDJSON and forwards signed webhook fail-safely", async () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "amos-sdk-receipts-"));
  try {
    const db = createAmosDb({ fallbackFilePath: path.join(tmpDir, "store.json") });
    await db.ensureSchema();

    const receipt = createOperationReceiptV2({
      orgId: "org_alpha",
      actor: "rick@amoslabs.com",
      operation: "matter.create",
      intent: { summary: "Create legal matter", scope_classification: "data_modifying" },
      guardrails: ["tenant_isolation"],
      validation: [{ id: "write_ok", status: "passed", detail: "1 row inserted" }],
      inputs: { title: "Acme v. Globex" },
      outputs: { matterId: "mat_1" },
    });

    const forwardedCalls = [];
    const mockFetch = async (url, init) => {
      forwardedCalls.push({ url, init });
      return new Response(JSON.stringify({ accepted: true }), { status: 202 });
    };

    const res = await persistAndEmitReceipt(db, receipt, {
      platformUrl: "https://platform.amoslabs.test",
      platformApiKey: "amos_test_api_key",
      fetch: mockFetch,
    });

    assert.equal(res.stored, true);
    assert.equal(res.storageMode, "file-dev");
    assert.equal(res.forwarded, true);
    assert.equal(res.forwardStatus, 202);
    assert.equal(forwardedCalls.length, 1);
    assert.equal(forwardedCalls[0].url, "https://platform.amoslabs.test/api/v1/receipts");
    assert.match(
      forwardedCalls[0].init.headers["X-Amos-Receipt-Signature"],
      /^sha256=[a-f0-9]{64}$/
    );

    const listed = await listReceipts(db, "org_alpha");
    assert.equal(listed.length, 1);
    assert.equal(listed[0].receipt_hash, receipt.receipt_hash);

    // Verify NDJSON trace log written
    const ndjson = readFileSync(path.join(tmpDir, "operation-receipts.ndjson"), "utf8").trim();
    const parsedLine = JSON.parse(ndjson);
    assert.equal(parsedLine.receipt_id, receipt.receipt_id);

    // Non-blocking fail-safe when webhook endpoint errors out
    const r2 = createOperationReceiptV2({
      orgId: "org_alpha",
      actor: "rick@amoslabs.com",
      operation: "matter.update",
      intent: { summary: "Update matter", scope_classification: "data_modifying" },
    });

    const failRes = await persistAndEmitReceipt(db, r2, {
      platformUrl: "https://platform.amoslabs.test",
      platformApiKey: "amos_test_api_key",
      fetch: async () => {
        throw new Error("ECONNREFUSED");
      },
    });

    assert.equal(failRes.stored, true);
    assert.equal(failRes.forwarded, false);
    assert.match(failRes.forwardError, /ECONNREFUSED/);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("persistAndEmitReceipt persists canonically in PostgreSQL mode with org-scoped transaction", async () => {
  const queries = [];
  const mockClient = {
    async query(text, params) {
      queries.push({ text, params });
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
  const receipt = createOperationReceiptV2({
    orgId: "org_pg_42",
    actor: "agent_01",
    operation: "lead.create",
    intent: { summary: "Create CRM lead", scope_classification: "data_modifying" },
    validation: [{ id: "inserted", status: "passed", detail: "1 row" }],
  });

  const result = await persistAndEmitReceipt(db, receipt);
  assert.equal(result.stored, true);
  assert.equal(result.storageMode, "postgres");
  assert.equal(queries[0].text, "BEGIN");
  assert.equal(queries[1].text, "SELECT set_config('app.current_org_id', $1, true)");
  assert.deepEqual(queries[1].params, ["org_pg_42"]);
  assert.match(queries[2].text, /INSERT INTO amos_operation_receipts/);
  assert.equal(queries[2].params[0], receipt.receipt_id);
  assert.equal(queries[2].params[2], receipt.receipt_hash);
  assert.equal(queries[3].text, "COMMIT");
});

test("canonicalJson rejects non-finite numbers and verifyOperationReceiptV2 guards malformed input", () => {
  // canonicalJson throws a typed error instead of emitting invalid JSON
  assert.throws(() => canonicalJson({ amount: Number.POSITIVE_INFINITY }), /non-finite number/);
  assert.throws(() => canonicalJson({ amount: Number.NaN }), /non-finite number/);
  assert.throws(() => canonicalJson([1, Number.NEGATIVE_INFINITY]), /non-finite number/);
  assert.throws(() => canonicalJson(Number.NaN), /non-finite number/);
  // Finite numbers still serialize normally.
  assert.equal(canonicalJson({ a: 1, b: 2.5 }), '{"a":1,"b":2.5}');

  const sample = createOperationReceiptV2({
    receiptId: "rcpt_guard_001",
    orgId: "org_guard",
    actor: "agent",
    operation: "policy.check",
    intent: { summary: "Check policy", scope_classification: "read_only" },
    validation: [{ id: "g1", status: "passed", detail: "ok" }],
  });

  // verifyOperationReceiptV2 must not throw TypeError on null / non-object / bad validation
  const nullResult = verifyOperationReceiptV2(null);
  assert.equal(nullResult.valid, false);
  assert.ok(Array.isArray(nullResult.errors) && nullResult.errors.length > 0);

  const arrResult = verifyOperationReceiptV2(["not", "a", "receipt"]);
  assert.equal(arrResult.valid, false);
  assert.ok(Array.isArray(arrResult.errors));

  const validationNull = verifyOperationReceiptV2({ ...sample, validation: null });
  assert.equal(validationNull.valid, false);
  assert.ok(validationNull.errors.some((e) => /validation/i.test(e)));

  const validationBad = verifyOperationReceiptV2({ ...sample, validation: { id: "x" } });
  assert.equal(validationBad.valid, false);
  assert.ok(validationBad.errors.some((e) => /validation/i.test(e)));

  // Digests must match /^sha256:[0-9a-f]{64}$/
  const badIn = verifyOperationReceiptV2({ ...sample, inputs_digest: "sha256:XYZ" });
  assert.equal(badIn.valid, false);
  assert.ok(badIn.errors.some((e) => /inputs_digest/i.test(e)));

  const badOut = verifyOperationReceiptV2({ ...sample, outputs_digest: "md5:abc" });
  assert.equal(badOut.valid, false);
  assert.ok(badOut.errors.some((e) => /outputs_digest/i.test(e)));

  // The untouched sample still verifies.
  assert.equal(verifyOperationReceiptV2(sample).valid, true);
});

test("listReceipts falls back to safe defaults when limit/offset are NaN", async () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "amos-sdk-receipts-nan-"));
  try {
    const db = createAmosDb({ fallbackFilePath: path.join(tmpDir, "store.json") });
    await db.ensureSchema();

    const listNaN = await listReceipts(db, "org_receipt_nan", { limit: Number.NaN, offset: Number.NaN });
    const listDefault = await listReceipts(db, "org_receipt_nan", {});
    assert.ok(Array.isArray(listNaN));
    assert.deepEqual(
      listNaN.map((r) => r.receipt_id).sort(),
      listDefault.map((r) => r.receipt_id).sort()
    );
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
