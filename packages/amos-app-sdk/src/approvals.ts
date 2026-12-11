import crypto from "node:crypto";
import type { RequestLike } from "./auth.js";
import type { AmosDb } from "./db.js";
import {
  emitAppEpisode,
  extractCitedProcedures,
  type AmosAppEpisodePayload,
  type EmitAppEpisodeResult,
} from "./learning.js";
import {
  createOperationReceiptV2,
  persistAndEmitReceipt,
  sha256Canonical,
  type OperationReceiptV2,
  type PersistReceiptOptions,
  type ScopeClassification,
} from "./receipts.js";
import { isSandboxOrgId, type ForwardedAuthHeaders } from "./sandbox.js";

export type ApprovalStatus = "pending" | "approved" | "denied" | "expired" | "cancelled";
export type ApprovalDecisionInput = "approved" | "denied" | "approve" | "deny";
export type ApprovalDecision = "approved" | "denied";

export interface ApprovalRequestRecord {
  id: string;
  org_id: string;
  tenant_id: string;
  app_slug: string;
  title: string;
  summary: string;
  action_type: string;
  scope_classification: ScopeClassification;
  requested_by: string;
  target_ref: string | null;
  payload: Record<string, unknown>;
  payload_digest: string;
  initial_payload: Record<string, unknown>;
  initial_payload_digest: string;
  was_edited: boolean;
  cited_procedures: string[];
  guardrails: string[];
  status: ApprovalStatus;
  decision_actor: string | null;
  decision_rationale: string | null;
  decision_at: string | null;
  receipt_id: string | null;
  platform_inbox_id: string | null;
  created_at: string;
  updated_at: string;
  expires_at: string | null;
}

export interface CreateApprovalRequestInput {
  id?: string;
  orgId: string;
  tenantId?: string;
  appSlug: string;
  title: string;
  summary: string;
  actionType: string;
  scopeClassification?: ScopeClassification;
  requestedBy: string;
  targetRef?: string;
  payload?: Record<string, unknown>;
  citedProcedures?: string[];
  guardrails?: string[];
  expiresAt?: string;
}

export interface ApprovalPlatformOptions {
  /** Base URL of AMOS Platform for Portfolio Inbox sync. Defaults to process.env.AMOS_PLATFORM_URL. */
  platformUrl?: string;
  /** API key for AMOS Platform sync. Defaults to process.env.AMOS_PLATFORM_API_KEY. */
  platformApiKey?: string;
  /** Inbox creation path (default "/api/v1/inbox/approvals"). */
  inboxPath?: string;
  /** Request timeout in ms (default 4000). */
  timeoutMs?: number;
  /** Custom fetch implementation for tests. */
  fetch?: typeof globalThis.fetch;
  /** Options forwarded to persistAndEmitReceipt. */
  receiptOptions?: PersistReceiptOptions;
}

export interface CreateApprovalResult {
  approval: ApprovalRequestRecord;
  receipt: OperationReceiptV2;
  forwarded: boolean;
  forwardStatus?: number;
  forwardError?: string;
}

export interface ApprovalFeedbackSignal {
  signal_id: string;
  signal_type: "human_approval_decision";
  approval_id: string;
  org_id: string;
  tenant_id: string;
  app_slug: string;
  action_type: string;
  decision: ApprovalDecision;
  actor: string;
  rationale: string;
  payload_digest: string;
  initial_payload_digest: string;
  was_edited: boolean;
  receipt_id: string;
  receipt_hash: string;
  created_at: string;
}

export interface ResolveApprovalOptions extends ApprovalPlatformOptions {
  /** Required in PostgreSQL FORCE RLS mode to set transaction-local `app.current_org_id`. */
  orgId?: string;
  /** Optional human-edited payload before approval (preserves initial_payload + computes wasEdited). */
  editedPayload?: Record<string, unknown>;
  /** Optional episode_key override for Organism learning episode emission. */
  episodeKey?: string;
  /** Optional task_family override for Organism learning episode emission. */
  taskFamily?: string;
  /** Optional objective override for Organism learning episode emission. */
  objective?: string;
  /** Optional explicit cited procedure IDs (`procedure:<id>@<version>`). */
  citedProcedures?: string[];
  /** Optional incoming HTTP request to forward `Authorization` / `X-Amos-Identity` to `/api/v1/apps/episodes`. */
  request?: RequestLike | null;
  /** Optional pre-extracted auth headers to forward to `/api/v1/apps/episodes`. */
  authHeaders?: ForwardedAuthHeaders;
  /** Await episode POST completion (default false = non-blocking fire-and-forget). */
  awaitEpisode?: boolean;
}

export interface ResolveApprovalResult {
  approval: ApprovalRequestRecord;
  receipt: OperationReceiptV2;
  feedbackSignal: ApprovalFeedbackSignal;
  episode: AmosAppEpisodePayload;
  episodeResult?: EmitAppEpisodeResult;
  wasEdited: boolean;
  forwarded: boolean;
  forwardStatus?: number;
  forwardError?: string;
}

function normalizeDecision(decision: ApprovalDecisionInput): ApprovalDecision {
  if (decision === "approved" || decision === "approve") return "approved";
  if (decision === "denied" || decision === "deny") return "denied";
  throw new Error(
    `Invalid approval decision '${String(decision)}'. Expected 'approved' or 'denied'.`
  );
}

async function postToPortfolioInbox(
  url: string,
  apiKey: string,
  orgId: string,
  body: Record<string, unknown>,
  timeoutMs: number,
  fetchImpl: typeof globalThis.fetch
): Promise<{
  forwarded: boolean;
  forwardStatus?: number;
  forwardError?: string;
  responseBody?: Record<string, unknown>;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "X-Amos-Org-Id": orgId,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        forwarded: false,
        forwardStatus: res.status,
        forwardError: `AMOS Portfolio Inbox responded with HTTP ${res.status}`,
      };
    }

    let responseBody: Record<string, unknown> | undefined;
    try {
      responseBody = (await res.json()) as Record<string, unknown>;
    } catch {
      // Response may be 204 or empty body.
    }

    return {
      forwarded: true,
      forwardStatus: res.status,
      responseBody,
    };
  } catch (err) {
    return {
      forwarded: false,
      forwardError: err instanceof Error ? err.message : "Failed to reach AMOS Portfolio Inbox",
    };
  } finally {
    clearTimeout(timer);
  }
}

function rowToApprovalRecord(row: Record<string, unknown>): ApprovalRequestRecord {
  const toIso = (v: unknown): string | null => {
    if (!v) return null;
    if (v instanceof Date) return v.toISOString();
    return String(v);
  };

  const payload =
    row.payload && typeof row.payload === "object"
      ? (row.payload as Record<string, unknown>)
      : {};
  const initialPayload =
    row.initial_payload && typeof row.initial_payload === "object"
      ? (row.initial_payload as Record<string, unknown>)
      : payload;
  const initialPayloadDigest = row.initial_payload_digest
    ? String(row.initial_payload_digest).replace(/^sha256:/, "")
    : sha256Canonical(initialPayload);

  return {
    id: String(row.id),
    org_id: String(row.org_id),
    tenant_id: String(row.tenant_id),
    app_slug: String(row.app_slug),
    title: String(row.title),
    summary: String(row.summary),
    action_type: String(row.action_type),
    scope_classification: String(row.scope_classification) as ScopeClassification,
    requested_by: String(row.requested_by),
    target_ref: row.target_ref ? String(row.target_ref) : null,
    payload,
    payload_digest: String(row.payload_digest),
    initial_payload: initialPayload,
    initial_payload_digest: initialPayloadDigest,
    was_edited: Boolean(row.was_edited ?? false),
    cited_procedures: Array.isArray(row.cited_procedures)
      ? row.cited_procedures.map((c) => String(c))
      : [],
    guardrails: Array.isArray(row.guardrails)
      ? row.guardrails.map((g) => String(g))
      : [],
    status: String(row.status) as ApprovalStatus,
    decision_actor: row.decision_actor ? String(row.decision_actor) : null,
    decision_rationale: row.decision_rationale ? String(row.decision_rationale) : null,
    decision_at: toIso(row.decision_at),
    receipt_id: row.receipt_id ? String(row.receipt_id) : null,
    platform_inbox_id: row.platform_inbox_id ? String(row.platform_inbox_id) : null,
    created_at: toIso(row.created_at) ?? new Date().toISOString(),
    updated_at: toIso(row.updated_at) ?? new Date().toISOString(),
    expires_at: toIso(row.expires_at),
  };
}

/**
 * Create a human-in-the-loop approval request in `amos_approval_queue` (PostgreSQL FORCE RLS
 * or durable `file-dev` store), emit a canonical `OperationReceipt` v2, and forward to the
 * AMOS Platform Portfolio Inbox when `AMOS_PLATFORM_URL` + `AMOS_PLATFORM_API_KEY` are configured.
 */
export async function createApprovalRequest(
  db: AmosDb,
  req: CreateApprovalRequestInput,
  opts: ApprovalPlatformOptions = {}
): Promise<CreateApprovalResult> {
  if (!req.orgId?.trim()) throw new Error("createApprovalRequest requires orgId");
  if (!req.appSlug?.trim()) throw new Error("createApprovalRequest requires appSlug");
  if (!req.title?.trim()) throw new Error("createApprovalRequest requires title");
  if (!req.summary?.trim()) throw new Error("createApprovalRequest requires summary");
  if (!req.actionType?.trim()) throw new Error("createApprovalRequest requires actionType");
  if (!req.requestedBy?.trim()) throw new Error("createApprovalRequest requires requestedBy");

  const now = new Date().toISOString();
  const orgId = req.orgId.trim();
  const tenantId = (req.tenantId ?? orgId).trim();
  const id = req.id ?? `apr_${crypto.randomUUID().replace(/-/g, "")}`;
  const payload = structuredClone(req.payload ?? {});
  const initialPayloadDigest = sha256Canonical(payload);
  const payloadDigest = `sha256:${initialPayloadDigest}`;
  const citedProcedures = Array.from(
    new Set([...(req.citedProcedures ?? []), ...extractCitedProcedures(payload)])
  );
  const scope: ScopeClassification = req.scopeClassification ?? "data_modifying";
  const guardrails = Array.from(
    new Set(["human_approval_gate", ...(req.guardrails ?? [])])
  );

  const receipt = createOperationReceiptV2({
    orgId,
    tenantId,
    actor: req.requestedBy.trim(),
    operation: "approval.requested",
    intent: {
      summary: `Queued approval '${req.title.trim()}' (${req.actionType.trim()}) for human review`,
      self_modifying: scope === "self_modifying",
      scope_classification: scope,
    },
    guardrails,
    validation: [
      {
        id: "approval_gate_enforced",
        status: "passed",
        detail: `Action '${req.actionType.trim()}' parked in pending approval queue (${id})`,
      },
      {
        id: "payload_digest_recorded",
        status: "passed",
        detail: payloadDigest,
      },
    ],
    inputs: {
      app_slug: req.appSlug.trim(),
      action_type: req.actionType.trim(),
      target_ref: req.targetRef ?? null,
      payload,
    },
    outputs: {
      approval_id: id,
      status: "pending",
      payload_digest: payloadDigest,
    },
    resultSummary: `Approval ${id} queued (pending human review)`,
    createdAt: now,
  });

  const record: ApprovalRequestRecord = {
    id,
    org_id: orgId,
    tenant_id: tenantId,
    app_slug: req.appSlug.trim(),
    title: req.title.trim(),
    summary: req.summary.trim(),
    action_type: req.actionType.trim(),
    scope_classification: scope,
    requested_by: req.requestedBy.trim(),
    target_ref: req.targetRef?.trim() ?? null,
    payload,
    payload_digest: payloadDigest,
    initial_payload: structuredClone(payload),
    initial_payload_digest: initialPayloadDigest,
    was_edited: false,
    cited_procedures: citedProcedures,
    guardrails,
    status: "pending",
    decision_actor: null,
    decision_rationale: null,
    decision_at: null,
    receipt_id: receipt.receipt_id,
    platform_inbox_id: null,
    created_at: now,
    updated_at: now,
    expires_at: req.expiresAt ?? null,
  };

  await db.withOrg(orgId, async (ctx) => {
    if (ctx.storageMode === "postgres") {
      await ctx.query(
        `INSERT INTO amos_approval_queue (
           id, org_id, tenant_id, app_slug, title, summary, action_type,
           scope_classification, requested_by, target_ref, payload, payload_digest,
           guardrails, status, receipt_id, created_at, updated_at, expires_at,
           initial_payload, initial_payload_digest, was_edited, cited_procedures
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7,
           $8, $9, $10, $11::jsonb, $12,
           $13::jsonb, $14, $15, $16, $17, $18,
           $19::jsonb, $20, $21, $22::jsonb
         )`,
        [
          record.id,
          record.org_id,
          record.tenant_id,
          record.app_slug,
          record.title,
          record.summary,
          record.action_type,
          record.scope_classification,
          record.requested_by,
          record.target_ref,
          JSON.stringify(record.payload),
          record.payload_digest,
          JSON.stringify(record.guardrails),
          record.status,
          record.receipt_id,
          record.created_at,
          record.updated_at,
          record.expires_at,
          JSON.stringify(record.initial_payload),
          record.initial_payload_digest,
          record.was_edited,
          JSON.stringify(record.cited_procedures),
        ]
      );
    } else {
      await ctx.putRecord("amos_approval_queue", record.id, record);
    }
  });

  await persistAndEmitReceipt(db, receipt, {
    platformUrl: opts.platformUrl,
    platformApiKey: opts.platformApiKey,
    fetch: opts.fetch,
    ...(opts.receiptOptions ?? {}),
  });

  const platformUrl = opts.platformUrl ?? process.env.AMOS_PLATFORM_URL;
  const platformApiKey = opts.platformApiKey ?? process.env.AMOS_PLATFORM_API_KEY;

  if (!platformUrl || !platformApiKey || (isSandboxOrgId(orgId) && !opts.platformUrl)) {
    return {
      approval: record,
      receipt,
      forwarded: false,
    };
  }

  const inboxPath = opts.inboxPath ?? "/api/v1/inbox/approvals";
  const url = `${platformUrl.replace(/\/+$/, "")}/${inboxPath.replace(/^\/+/, "")}`;
  const forwardRes = await postToPortfolioInbox(
    url,
    platformApiKey,
    orgId,
    {
      approval: record,
      receipt,
    },
    opts.timeoutMs ?? 4000,
    opts.fetch ?? globalThis.fetch
  );

  const inboxId =
    typeof forwardRes.responseBody?.inbox_id === "string"
      ? forwardRes.responseBody.inbox_id
      : typeof forwardRes.responseBody?.id === "string"
        ? forwardRes.responseBody.id
        : null;

  if (inboxId) {
    record.platform_inbox_id = inboxId;
    await db.withOrg(orgId, async (ctx) => {
      if (ctx.storageMode === "postgres") {
        await ctx.query(
          `UPDATE amos_approval_queue SET platform_inbox_id = $1, updated_at = NOW()
           WHERE id = $2 AND org_id = $3`,
          [inboxId, record.id, orgId]
        );
      } else {
        await ctx.putRecord("amos_approval_queue", record.id, record);
      }
    });
  }

  return {
    approval: record,
    receipt,
    forwarded: forwardRes.forwarded,
    forwardStatus: forwardRes.forwardStatus,
    forwardError: forwardRes.forwardError,
  };
}

/**
 * Resolve a pending human approval request (`approved` or `denied`),
 * emit a canonical `OperationReceipt` v2 + structured `ApprovalFeedbackSignal`,
 * and optionally sync the decision back to AMOS Platform Portfolio Inbox.
 */
export async function resolveApprovalRequest(
  db: AmosDb,
  id: string,
  decisionInput: ApprovalDecisionInput,
  actor: string,
  rationale: string,
  opts: ResolveApprovalOptions = {}
): Promise<ResolveApprovalResult> {
  if (!id?.trim()) throw new Error("resolveApprovalRequest requires approval id");
  if (!actor?.trim()) throw new Error("resolveApprovalRequest requires actor");

  const decision = normalizeDecision(decisionInput);
  const cleanId = id.trim();
  const cleanActor = actor.trim();
  const cleanRationale = (rationale ?? "").trim();

  const orgId = opts.orgId?.trim();
  if (!orgId) {
    throw new Error(
      "resolveApprovalRequest requires opts.orgId to enforce tenant isolation (PostgreSQL FORCE RLS)"
    );
  }

  const now = new Date().toISOString();

  const existing = await db.withOrg(orgId, async (ctx) => {
    if (ctx.storageMode === "postgres") {
      const res = await ctx.query<Record<string, unknown>>(
        `SELECT * FROM amos_approval_queue WHERE id = $1 AND org_id = $2`,
        [cleanId, orgId]
      );
      return res.rows.length > 0 ? rowToApprovalRecord(res.rows[0]) : null;
    }
    return ctx.getRecord<ApprovalRequestRecord>("amos_approval_queue", cleanId);
  });

  if (!existing) {
    throw new Error(`Approval request '${cleanId}' not found for org '${orgId}'`);
  }

  if (existing.status !== "pending") {
    throw new Error(
      `Approval request '${cleanId}' is already resolved with status '${existing.status}'`
    );
  }

  if (existing.expires_at && Date.parse(existing.expires_at) <= Date.now()) {
    throw new Error("Approval request has expired");
  }

  const initialDraft = structuredClone(existing.initial_payload ?? existing.payload ?? {});
  const initialPayloadDigest = existing.initial_payload_digest
    ? existing.initial_payload_digest.replace(/^sha256:/, "")
    : sha256Canonical(initialDraft);
  const finalPayload =
    opts.editedPayload != null
      ? structuredClone(opts.editedPayload)
      : structuredClone(existing.payload ?? {});
  const finalRawDigest = sha256Canonical(finalPayload);
  const finalPayloadDigest = `sha256:${finalRawDigest}`;
  const wasEdited =
    opts.editedPayload != null && sha256Canonical(opts.editedPayload) !== initialPayloadDigest;
  const citedProcedures = Array.from(
    new Set([
      ...(existing.cited_procedures ?? []),
      ...(opts.citedProcedures ?? []),
      ...extractCitedProcedures(initialDraft, finalPayload),
    ])
  );

  const receipt = createOperationReceiptV2({
    orgId: existing.org_id,
    tenantId: existing.tenant_id,
    actor: cleanActor,
    operation: decision === "approved" ? "approval.approved" : "approval.denied",
    intent: {
      summary: `Human reviewer ${cleanActor} ${decision}${wasEdited ? " (edited)" : ""} '${existing.title}' (${existing.action_type})`,
      self_modifying: existing.scope_classification === "self_modifying",
      scope_classification: existing.scope_classification,
    },
    guardrails: Array.from(
      new Set([
        ...existing.guardrails,
        "human_decision_recorded",
        ...(wasEdited ? ["human_edit_diff_recorded"] : []),
      ])
    ),
    validation: [
      {
        id: "approval_exists_and_pending",
        status: "passed",
        detail: `Verified approval ${existing.id} transitioned from pending -> ${decision}`,
      },
      {
        id: "human_decision_recorded",
        status: "passed",
        detail: `actor=${cleanActor}; decision=${decision}; was_edited=${String(wasEdited)}; rationale=${cleanRationale || "(none)"}`,
      },
      {
        id: "payload_integrity_preserved",
        status: "passed",
        detail: wasEdited
          ? `initial=sha256:${initialPayloadDigest}; final=${finalPayloadDigest}`
          : finalPayloadDigest,
      },
    ],
    inputs: {
      approval_id: existing.id,
      decision,
      actor: cleanActor,
      rationale: cleanRationale,
      initial_payload_digest: `sha256:${initialPayloadDigest}`,
      final_payload_digest: finalPayloadDigest,
      was_edited: wasEdited,
    },
    outputs: {
      approval_id: existing.id,
      status: decision,
      decision_actor: cleanActor,
      decision_at: now,
      was_edited: wasEdited,
    },
    resultSummary: `Approval ${existing.id} ${decision}${wasEdited ? " with edits" : ""} by ${cleanActor}`,
    metadata: {
      app_slug: existing.app_slug,
      action_type: existing.action_type,
      target_ref: existing.target_ref,
      was_edited: wasEdited,
    },
    createdAt: now,
  });

  const updated: ApprovalRequestRecord = {
    ...existing,
    payload: finalPayload,
    payload_digest: finalPayloadDigest,
    initial_payload: initialDraft,
    initial_payload_digest: initialPayloadDigest,
    was_edited: wasEdited,
    cited_procedures: citedProcedures,
    status: decision,
    decision_actor: cleanActor,
    decision_rationale: cleanRationale,
    decision_at: now,
    receipt_id: receipt.receipt_id,
    updated_at: now,
  };

  const feedbackSignal: ApprovalFeedbackSignal = {
    signal_id: `sig_${crypto.randomUUID().replace(/-/g, "")}`,
    signal_type: "human_approval_decision",
    approval_id: updated.id,
    org_id: updated.org_id,
    tenant_id: updated.tenant_id,
    app_slug: updated.app_slug,
    action_type: updated.action_type,
    decision,
    actor: cleanActor,
    rationale: cleanRationale,
    payload_digest: updated.payload_digest,
    initial_payload_digest: `sha256:${initialPayloadDigest}`,
    was_edited: wasEdited,
    receipt_id: receipt.receipt_id,
    receipt_hash: receipt.receipt_hash,
    created_at: now,
  };

  await db.withOrg(orgId, async (ctx) => {
    if (ctx.storageMode === "postgres") {
      const updateRes = await ctx.query<{ rowCount: number | null }>(
        `UPDATE amos_approval_queue
         SET status = $1,
             decision_actor = $2,
             decision_rationale = $3,
             decision_at = $4,
             receipt_id = $5,
             updated_at = $6,
             payload = $9::jsonb,
             payload_digest = $10,
             was_edited = $11,
             cited_procedures = $12::jsonb
         WHERE id = $7 AND org_id = $8 AND status = 'pending'`,
        [
          updated.status,
          updated.decision_actor,
          updated.decision_rationale,
          updated.decision_at,
          updated.receipt_id,
          updated.updated_at,
          updated.id,
          orgId,
          JSON.stringify(updated.payload),
          updated.payload_digest,
          updated.was_edited,
          JSON.stringify(updated.cited_procedures),
        ]
      );
      if ((updateRes.rowCount ?? 0) === 0) {
        throw new Error("Approval request was already resolved");
      }
    } else {
      await ctx.putRecord("amos_approval_queue", updated.id, updated);
      await ctx.appendNdjson("approval-feedback-signals", feedbackSignal);
    }
  });

  await persistAndEmitReceipt(db, receipt, {
    platformUrl: opts.platformUrl,
    platformApiKey: opts.platformApiKey,
    fetch: opts.fetch,
    ...(opts.receiptOptions ?? {}),
  });

  const episode: AmosAppEpisodePayload = {
    app_slug: updated.app_slug,
    episode_key: opts.episodeKey ?? `${updated.app_slug}:${updated.id}`,
    task_family: opts.taskFamily ?? `${updated.app_slug}.${updated.action_type}`,
    objective: opts.objective ?? updated.title,
    initial_draft: initialDraft,
    final_output: finalPayload,
    was_edited: wasEdited,
    decision,
    rationale: cleanRationale,
    verified_outcome: decision === "approved" ? "pass" : "fail",
    cited_procedures: citedProcedures,
    receipt_hash: receipt.receipt_hash,
  };

  let episodeResult: EmitAppEpisodeResult | undefined;
  const shouldEmitEpisode = !isSandboxOrgId(orgId) || Boolean(opts.fetch);
  if (shouldEmitEpisode) {
    const episodePromise = emitAppEpisode(episode, {
      platformUrl: opts.platformUrl,
      platformApiKey: opts.platformApiKey,
      orgId,
      authHeaders: opts.authHeaders,
      request: opts.request,
      timeoutMs: opts.timeoutMs,
      fetch: opts.fetch,
    });
    if (opts.awaitEpisode) {
      episodeResult = await episodePromise;
    } else {
      episodePromise.catch(() => undefined);
    }
  }

  const platformUrl = opts.platformUrl ?? process.env.AMOS_PLATFORM_URL;
  const platformApiKey = opts.platformApiKey ?? process.env.AMOS_PLATFORM_API_KEY;

  if (!platformUrl || !platformApiKey || (isSandboxOrgId(orgId) && !opts.platformUrl)) {
    return {
      approval: updated,
      receipt,
      feedbackSignal,
      episode,
      ...(episodeResult ? { episodeResult } : {}),
      wasEdited,
      forwarded: false,
    };
  }

  const inboxPath = opts.inboxPath ?? "/api/v1/inbox/approvals";
  const url = `${platformUrl.replace(/\/+$/, "")}/${inboxPath.replace(/^\/+/, "")}/${encodeURIComponent(updated.id)}/resolve`;
  const forwardRes = await postToPortfolioInbox(
    url,
    platformApiKey,
    orgId,
    {
      approval: updated,
      receipt,
      feedback_signal: feedbackSignal,
      episode,
    },
    opts.timeoutMs ?? 4000,
    opts.fetch ?? globalThis.fetch
  );

  return {
    approval: updated,
    receipt,
    feedbackSignal,
    episode,
    ...(episodeResult ? { episodeResult } : {}),
    wasEdited,
    forwarded: forwardRes.forwarded,
    forwardStatus: forwardRes.forwardStatus,
    forwardError: forwardRes.forwardError,
  };
}

/**
 * Retrieve a single org-scoped approval request by id.
 */
export async function getApprovalRequest(
  db: AmosDb,
  orgId: string,
  id: string
): Promise<ApprovalRequestRecord | null> {
  return db.withOrg(orgId, async (ctx) => {
    if (ctx.storageMode === "postgres") {
      const res = await ctx.query<Record<string, unknown>>(
        `SELECT * FROM amos_approval_queue WHERE id = $1 AND org_id = $2`,
        [id, orgId]
      );
      return res.rows.length > 0 ? rowToApprovalRecord(res.rows[0]) : null;
    }
    return ctx.getRecord<ApprovalRequestRecord>("amos_approval_queue", id);
  });
}

/**
 * List org-scoped approval requests, optionally filtered by status.
 */
export async function listApprovalRequests(
  db: AmosDb,
  orgId: string,
  opts: { status?: ApprovalStatus; limit?: number; offset?: number } = {}
): Promise<ApprovalRequestRecord[]> {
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
      if (opts.status) {
        const res = await ctx.query<Record<string, unknown>>(
          `SELECT * FROM amos_approval_queue
           WHERE org_id = $1 AND status = $2
           ORDER BY created_at DESC
           LIMIT $3 OFFSET $4`,
          [orgId, opts.status, limit, offset]
        );
        return res.rows.map(rowToApprovalRecord);
      }
      const res = await ctx.query<Record<string, unknown>>(
        `SELECT * FROM amos_approval_queue
         WHERE org_id = $1
         ORDER BY created_at DESC
         LIMIT $2 OFFSET $3`,
        [orgId, limit, offset]
      );
      return res.rows.map(rowToApprovalRecord);
    }

    const all = await ctx.listRecords<ApprovalRequestRecord>("amos_approval_queue", {
      limit: 1000,
      offset: 0,
    });
    const filtered = opts.status ? all.filter((a) => a.status === opts.status) : all;
    filtered.sort((a, b) => b.created_at.localeCompare(a.created_at));
    return filtered.slice(offset, offset + limit);
  });
}
