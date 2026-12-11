import crypto from "node:crypto";
import type { AmosDb, StorageMode } from "./db.js";
import { isSandboxOrgId } from "./sandbox.js";

export type ScopeClassification =
  | "read_only"
  | "data_modifying"
  | "relay_mutating"
  | "infrastructure_touching"
  | "self_modifying";

export type ValidationCheckStatus = "passed" | "failed" | "skipped";

export interface ReceiptValidationCheck {
  id: string;
  status: ValidationCheckStatus;
  detail: string;
}

export interface ReceiptIntent {
  summary: string;
  self_modifying: boolean;
  scope_classification: ScopeClassification;
}

export type DerivedReceiptVerdict = "verified" | "failed";

export interface OperationReceiptV2 {
  receipt_version: "2";
  receipt_id: string;
  receipt_hash: string;
  tenant_id: string;
  org_id: string;
  actor: string;
  operation: string;
  intent: ReceiptIntent;
  guardrails: string[];
  validation: ReceiptValidationCheck[];
  derived_verdict: DerivedReceiptVerdict;
  inputs_digest: string;
  outputs_digest: string;
  result_summary?: string;
  metadata?: Record<string, unknown>;
  created_at: string;
}

export interface CreateOperationReceiptV2Input {
  receiptId?: string;
  tenantId?: string;
  orgId: string;
  actor: string;
  operation: string;
  intent: {
    summary: string;
    self_modifying?: boolean;
    scope_classification?: ScopeClassification;
  };
  guardrails?: string[];
  validation?: ReceiptValidationCheck[];
  inputs?: unknown;
  outputs?: unknown;
  inputsDigest?: string;
  outputsDigest?: string;
  resultSummary?: string;
  metadata?: Record<string, unknown>;
  createdAt?: string;
}

export interface PersistReceiptOptions {
  /** Base URL of AMOS Platform for receipt/episode forwarding. Defaults to process.env.AMOS_PLATFORM_URL. */
  platformUrl?: string;
  /** API key for AMOS Platform forwarding. Defaults to process.env.AMOS_PLATFORM_API_KEY. */
  platformApiKey?: string;
  /** Webhook path appended to platformUrl (default "/api/v1/receipts"). */
  webhookPath?: string;
  /** Request timeout in ms for webhook forwarding (default 4000). */
  timeoutMs?: number;
  /** If true, wait for webhook forwarding before resolving (default true, still fail-safe). If false, fire-and-forget. */
  awaitForward?: boolean;
  /** Custom fetch implementation for tests. */
  fetch?: typeof globalThis.fetch;
}

export interface PersistReceiptResult {
  stored: true;
  storageMode: StorageMode;
  forwarded: boolean;
  forwardStatus?: number;
  forwardError?: string;
  receipt: OperationReceiptV2;
}

export const RECEIPT_SCHEMA_ID = "amos.receipt.v2" as const;

const VALID_SCOPES = new Set<ScopeClassification>([
  "read_only",
  "data_modifying",
  "relay_mutating",
  "infrastructure_touching",
  "self_modifying",
]);

/**
 * Deterministic canonical JSON serialization with recursively sorted object keys.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) {
    return "null";
  }
  if (typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error("canonicalJson cannot serialize non-finite number");
    }
    return JSON.stringify(value);
  }
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (value instanceof Date) {
    return JSON.stringify(value.toISOString());
  }
  if (Array.isArray(value)) {
    return "[" + value.map((item) => canonicalJson(item)).join(",") + "]";
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((k) => record[k] !== undefined)
      .sort();
    return (
      "{" +
      keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(record[k])}`).join(",") +
      "}"
    );
  }
  return JSON.stringify(String(value));
}

/**
 * Compute a deterministic SHA-256 hex digest over any JSON-serializable value.
 */
export function sha256Canonical(value: unknown): string {
  return crypto.createHash("sha256").update(canonicalJson(value), "utf8").digest("hex");
}

/**
 * Derive the canonical verdict from validation checks.
 * Per AMOS Open Receipt Standard: a receipt is `verified` iff no check has status `failed`
 * (`skipped` checks remain visible but do not fail the receipt).
 */
export function deriveReceiptVerdict(validation: ReceiptValidationCheck[]): DerivedReceiptVerdict {
  for (const check of validation) {
    if (check.status === "failed") {
      return "failed";
    }
  }
  return "verified";
}

/**
 * Compute the canonical deterministic SHA-256 `receipt_hash` for an OperationReceipt v2
 * (excluding `receipt_hash` itself).
 */
export function computeReceiptHash(
  receiptWithoutHash: Omit<OperationReceiptV2, "receipt_hash">
): string {
  return sha256Canonical(receiptWithoutHash);
}

/**
 * Create a canonical AMOS `OperationReceipt` v2 with deterministic digests,
 * derived verdict, and deterministic SHA-256 `receipt_hash`.
 */
export function createOperationReceiptV2(
  input: CreateOperationReceiptV2Input
): OperationReceiptV2 {
  if (!input.orgId || input.orgId.trim().length === 0) {
    throw new Error("OperationReceipt v2 requires a non-empty orgId");
  }
  if (!input.actor || input.actor.trim().length === 0) {
    throw new Error("OperationReceipt v2 requires a non-empty actor");
  }
  if (!input.operation || input.operation.trim().length === 0) {
    throw new Error("OperationReceipt v2 requires a non-empty operation");
  }
  if (!input.intent?.summary || input.intent.summary.trim().length === 0) {
    throw new Error("OperationReceipt v2 requires intent.summary");
  }

  const scope: ScopeClassification = input.intent.scope_classification ?? "data_modifying";
  if (!VALID_SCOPES.has(scope)) {
    throw new Error(`Invalid scope_classification '${scope}'`);
  }

  const orgId = input.orgId.trim();
  const tenantId = (input.tenantId ?? orgId).trim();
  const receiptId = input.receiptId ?? `rcpt_${crypto.randomUUID().replace(/-/g, "")}`;
  const createdAt = input.createdAt ?? new Date().toISOString();

  const validation: ReceiptValidationCheck[] = (input.validation ?? []).map((check) => ({
    id: check.id,
    status: check.status,
    detail: check.detail,
  }));

  const derivedVerdict = deriveReceiptVerdict(validation);
  const inputsDigest =
    input.inputsDigest ?? `sha256:${sha256Canonical(input.inputs ?? null)}`;
  const outputsDigest =
    input.outputsDigest ?? `sha256:${sha256Canonical(input.outputs ?? null)}`;

  const guardrails = Array.from(
    new Set((input.guardrails ?? []).filter((g) => typeof g === "string" && g.trim().length > 0))
  );

  const body: Omit<OperationReceiptV2, "receipt_hash"> = {
    receipt_version: "2",
    receipt_id: receiptId,
    tenant_id: tenantId,
    org_id: orgId,
    actor: input.actor.trim(),
    operation: input.operation.trim(),
    intent: {
      summary: input.intent.summary.trim(),
      self_modifying: Boolean(input.intent.self_modifying ?? scope === "self_modifying"),
      scope_classification: scope,
    },
    guardrails,
    validation,
    derived_verdict: derivedVerdict,
    inputs_digest: inputsDigest,
    outputs_digest: outputsDigest,
    ...(input.resultSummary !== undefined ? { result_summary: input.resultSummary } : {}),
    ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
    created_at: createdAt,
  };

  const receiptHash = computeReceiptHash(body);

  return {
    ...body,
    receipt_hash: receiptHash,
  };
}

/**
 * Independently verify an `OperationReceipt` v2 object without requiring AMOS platform access.
 */
export function verifyOperationReceiptV2(receipt: OperationReceiptV2): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) {
    return {
      valid: false,
      errors: ["Receipt must be a non-null object"],
    };
  }

  if (
    typeof receipt.inputs_digest !== "string" ||
    !/^sha256:[0-9a-f]{64}$/.test(receipt.inputs_digest)
  ) {
    errors.push(
      "receipt.inputs_digest must be 'sha256:' followed by 64 lowercase hex characters"
    );
  }
  if (
    typeof receipt.outputs_digest !== "string" ||
    !/^sha256:[0-9a-f]{64}$/.test(receipt.outputs_digest)
  ) {
    errors.push(
      "receipt.outputs_digest must be 'sha256:' followed by 64 lowercase hex characters"
    );
  }

  if (!Array.isArray(receipt.validation)) {
    errors.push("receipt.validation must be an array of validation checks");
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  if (receipt.receipt_version !== "2") {
    errors.push(`Expected receipt_version '2', got '${String(receipt.receipt_version)}'`);
  }
  if (!receipt.receipt_id) errors.push("Missing receipt_id");
  if (!receipt.org_id) errors.push("Missing org_id");
  if (!receipt.tenant_id) errors.push("Missing tenant_id");
  if (!receipt.actor) errors.push("Missing actor");
  if (!receipt.operation) errors.push("Missing operation");
  if (!receipt.intent || !VALID_SCOPES.has(receipt.intent.scope_classification)) {
    errors.push("Invalid or missing intent.scope_classification");
  }

  const expectedVerdict = deriveReceiptVerdict(receipt.validation ?? []);
  if (receipt.derived_verdict !== expectedVerdict) {
    errors.push(
      `Verdict mismatch: receipt declares '${receipt.derived_verdict}' but validation derives '${expectedVerdict}'`
    );
  }

  const { receipt_hash, ...rest } = receipt;
  const expectedHash = computeReceiptHash(rest);
  if (receipt_hash !== expectedHash) {
    errors.push(
      `Receipt hash mismatch: expected '${expectedHash}', got '${receipt_hash}'`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

async function forwardReceiptWebhook(
  receipt: OperationReceiptV2,
  platformUrl: string,
  platformApiKey: string,
  webhookPath: string,
  timeoutMs: number,
  fetchImpl: typeof globalThis.fetch
): Promise<{ forwarded: boolean; forwardStatus?: number; forwardError?: string }> {
  const url = `${platformUrl.replace(/\/+$/, "")}/${webhookPath.replace(/^\/+/, "")}`;
  const bodyStr = JSON.stringify({
    schema: RECEIPT_SCHEMA_ID,
    receipt,
  });

  const signature = crypto
    .createHmac("sha256", platformApiKey)
    .update(bodyStr, "utf8")
    .digest("hex");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${platformApiKey}`,
        "X-Amos-Org-Id": receipt.org_id,
        "X-Amos-Receipt-Id": receipt.receipt_id,
        "X-Amos-Receipt-Hash": receipt.receipt_hash,
        "X-Amos-Receipt-Signature": `sha256=${signature}`,
      },
      body: bodyStr,
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        forwarded: false,
        forwardStatus: res.status,
        forwardError: `AMOS Platform receipt webhook responded with HTTP ${res.status}`,
      };
    }

    return {
      forwarded: true,
      forwardStatus: res.status,
    };
  } catch (err) {
    return {
      forwarded: false,
      forwardError: err instanceof Error ? err.message : "Failed to forward receipt webhook",
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Persist a canonical `OperationReceipt` v2 in the org-scoped database
 * (`amos_operation_receipts` table in PostgreSQL or durable JSON + NDJSON trace in `file-dev`)
 * and optionally forward it to `AMOS_PLATFORM_URL` (non-blocking fail-safe).
 */
export async function persistAndEmitReceipt(
  db: AmosDb,
  receipt: OperationReceiptV2,
  opts: PersistReceiptOptions = {}
): Promise<PersistReceiptResult> {
  await db.withOrg(receipt.org_id, async (ctx) => {
    if (ctx.storageMode === "postgres") {
      await ctx.query(
        `INSERT INTO amos_operation_receipts (
           receipt_id,
           receipt_version,
           receipt_hash,
           tenant_id,
           org_id,
           actor,
           operation,
           scope_classification,
           derived_verdict,
           inputs_digest,
           outputs_digest,
           payload,
           created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13)
         ON CONFLICT (receipt_id) DO NOTHING`,
        [
          receipt.receipt_id,
          receipt.receipt_version,
          receipt.receipt_hash,
          receipt.tenant_id,
          receipt.org_id,
          receipt.actor,
          receipt.operation,
          receipt.intent.scope_classification,
          receipt.derived_verdict,
          receipt.inputs_digest,
          receipt.outputs_digest,
          JSON.stringify(receipt),
          receipt.created_at,
        ]
      );
    } else {
      await ctx.putRecord("amos_operation_receipts", receipt.receipt_id, receipt);
      await ctx.appendNdjson("operation-receipts", receipt);
    }
  });

  const platformUrl = opts.platformUrl ?? process.env.AMOS_PLATFORM_URL;
  const platformApiKey = opts.platformApiKey ?? process.env.AMOS_PLATFORM_API_KEY;

  if (!platformUrl || !platformApiKey || (isSandboxOrgId(receipt.org_id) && !opts.platformUrl)) {
    return {
      stored: true,
      storageMode: db.storageMode,
      forwarded: false,
      receipt,
    };
  }

  const webhookPath = opts.webhookPath ?? "/api/v1/receipts";
  const timeoutMs = opts.timeoutMs ?? 4000;
  const fetchImpl = opts.fetch ?? globalThis.fetch;

  const forwardPromise = forwardReceiptWebhook(
    receipt,
    platformUrl,
    platformApiKey,
    webhookPath,
    timeoutMs,
    fetchImpl
  );

  if (opts.awaitForward === false) {
    forwardPromise.catch(() => undefined);
    return {
      stored: true,
      storageMode: db.storageMode,
      forwarded: false,
      receipt,
    };
  }

  const forwardResult = await forwardPromise;
  return {
    stored: true,
    storageMode: db.storageMode,
    ...forwardResult,
    receipt,
  };
}

/**
 * List org-scoped persisted `OperationReceipt` v2 entries (newest first).
 */
export async function listReceipts(
  db: AmosDb,
  orgId: string,
  opts: { limit?: number; offset?: number; operation?: string } = {}
): Promise<OperationReceiptV2[]> {
  const rawLimit = opts.limit;
  const limit =
    Number.isFinite(rawLimit) && (rawLimit as number) > 0
      ? Math.min(500, Math.floor(rawLimit as number))
      : 50;
  const rawOffset = opts.offset;
  const offset =
    Number.isFinite(rawOffset) && (rawOffset as number) > 0
      ? Math.floor(rawOffset as number)
      : 0;

  return db.withOrg(orgId, async (ctx) => {
    if (ctx.storageMode === "postgres") {
      if (opts.operation) {
        const res = await ctx.query<{ payload: OperationReceiptV2 }>(
          `SELECT payload FROM amos_operation_receipts
           WHERE org_id = $1 AND operation = $2
           ORDER BY created_at DESC
           LIMIT $3 OFFSET $4`,
          [orgId, opts.operation, limit, offset]
        );
        return res.rows.map((r) => r.payload);
      }
      const res = await ctx.query<{ payload: OperationReceiptV2 }>(
        `SELECT payload FROM amos_operation_receipts
         WHERE org_id = $1
         ORDER BY created_at DESC
         LIMIT $2 OFFSET $3`,
        [orgId, limit, offset]
      );
      return res.rows.map((r) => r.payload);
    }

    const all = await ctx.listRecords<OperationReceiptV2>("amos_operation_receipts", {
      limit: 1000,
      offset: 0,
    });
    const filtered = opts.operation
      ? all.filter((r) => r.operation === opts.operation)
      : all;
    filtered.sort((a, b) => b.created_at.localeCompare(a.created_at));
    return filtered.slice(offset, offset + limit);
  });
}
