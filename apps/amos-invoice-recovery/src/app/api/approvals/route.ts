import {
  AmosAuthError,
  createApprovalRequest,
  listApprovalRequests,
  type ApprovalStatus,
} from "@amos/app-sdk";
import {
  APP_CONFIG,
  ensureAppSchema,
  getDb,
  jsonWithSession,
  resolveSessionRequest,
} from "../../../lib/amos.ts";
import {
  approveAndDispatchNudge,
  getStoreSnapshot,
  rejectRecoveryNudge,
} from "../../../lib/recovery-store.ts";

const VALID_APPROVAL_STATUSES: readonly string[] = [
  "pending",
  "approved",
  "denied",
  "expired",
  "cancelled",
];

const DEFAULT_LIST_LIMIT = 50;
const MAX_LIST_LIMIT = 500;

/** True when a value is a plain JSON object (not null, not an array). */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Strictly parse an approval decision from `decision ?? action`.
 * Accepts approved/approve => "approved" and denied/deny/reject/rejected => "denied",
 * case-insensitively. Returns null for missing or unrecognized values so callers
 * can reject with HTTP 400 — unknown decisions are NEVER defaulted to approval.
 */
function parseApprovalDecision(body: Record<string, unknown>): "approved" | "denied" | null {
  const raw = body.decision ?? body.action;
  const value = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (value === "approved" || value === "approve") return "approved";
  if (value === "denied" || value === "deny" || value === "reject" || value === "rejected") {
    return "denied";
  }
  return null;
}

/** Parse ?limit= safely, clamping NaN, negative, and huge values into [1, 500]. */
function parseListLimit(raw: string | null): number {
  if (raw === null) return DEFAULT_LIST_LIMIT;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_LIST_LIMIT;
  return Math.min(Math.max(Math.trunc(parsed), 1), MAX_LIST_LIMIT);
}

export async function GET(request: Request) {
  try {
    await ensureAppSchema();
    const session = await resolveSessionRequest(request);
    const db = getDb();

    await getStoreSnapshot(session.orgId);

    const url = new URL(request.url);
    const statusParam = url.searchParams.get("status");
    if (statusParam !== null && !VALID_APPROVAL_STATUSES.includes(statusParam)) {
      return Response.json(
        {
          ok: false,
          error: `Invalid status '${statusParam}'. Expected one of: ${VALID_APPROVAL_STATUSES.join(", ")}.`,
        },
        { status: 400 }
      );
    }
    const limit = parseListLimit(url.searchParams.get("limit"));
    const approvals = await listApprovalRequests(db, session.orgId, {
      status: (statusParam ?? undefined) as ApprovalStatus | undefined,
      limit,
    });

    return jsonWithSession(
      {
        ok: true,
        orgId: session.orgId,
        storageMode: db.storageMode,
        ...(session.demo ? { demo: true } : {}),
        approvals,
      },
      session
    );
  } catch (err) {
    if (err instanceof AmosAuthError) return err.toResponse();
    return Response.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to list approvals",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    await ensureAppSchema();
    const session = await resolveSessionRequest(request);
    const db = getDb();

    let parsedBody: unknown;
    try {
      parsedBody = await request.json();
    } catch {
      return Response.json(
        { ok: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }
    if (!isPlainObject(parsedBody)) {
      return Response.json(
        { ok: false, error: "Invalid JSON request body: expected a JSON object." },
        { status: 400 }
      );
    }
    const body = parsedBody;
    const result = await createApprovalRequest(db, {
      orgId: session.orgId,
      tenantId: session.tenantId,
      appSlug: APP_CONFIG.slug,
      title: String(body.title ?? ""),
      summary: String(body.summary ?? ""),
      actionType: String(body.actionType ?? "send_email_reminder"),
      requestedBy: session.actor,
      targetRef: typeof body.targetRef === "string" ? body.targetRef : undefined,
      payload:
        body.payload && typeof body.payload === "object"
          ? (body.payload as Record<string, unknown>)
          : {},
    });

    return jsonWithSession(
      {
        ok: true,
        ...(session.demo ? { demo: true } : {}),
        ...result,
      },
      session,
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof AmosAuthError) return err.toResponse();
    return Response.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to create approval",
      },
      { status: 400 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    await ensureAppSchema();
    const session = await resolveSessionRequest(request);

    let parsedBody: unknown;
    try {
      parsedBody = await request.json();
    } catch {
      return Response.json(
        { ok: false, error: "Invalid JSON request body" },
        { status: 400 }
      );
    }
    if (!isPlainObject(parsedBody)) {
      return Response.json(
        { ok: false, error: "Invalid JSON request body: expected a JSON object." },
        { status: 400 }
      );
    }
    const body = parsedBody;
    const id = String(body.id ?? body.nudgeId ?? "");
    const decision = parseApprovalDecision(body);
    if (!decision) {
      return Response.json(
        {
          ok: false,
          error:
            "A valid decision is required: 'approved'/'approve' or 'denied'/'deny'/'reject'/'rejected'.",
        },
        { status: 400 }
      );
    }
    const rationale = String(body.rationale ?? body.reason ?? "");
    const actor =
      typeof body.approver === "string" && body.approver.trim()
        ? body.approver.trim()
        : session.actor;
    const editedPayload =
      body.editedPayload &&
      typeof body.editedPayload === "object" &&
      !Array.isArray(body.editedPayload)
        ? (body.editedPayload as Record<string, unknown>)
        : undefined;

    if (decision === "approved") {
      const result = await approveAndDispatchNudge({
        orgId: session.orgId,
        nudgeId: id,
        approver: actor,
        rationale,
        editedPayload,
        editedSubject:
          typeof body.editedSubject === "string" ? body.editedSubject : undefined,
        editedBody:
          typeof body.editedBody === "string" ? body.editedBody : undefined,
        authHeaders: session.authHeaders,
      });
      return jsonWithSession(
        {
          ok: true,
          ...(session.demo ? { demo: true } : {}),
          approval: result.approvalRecord,
          nudge: result.nudge,
          receipt: result.operationReceipt,
          feedbackSignal: result.feedbackSignal,
          wasEdited: result.wasEdited,
          forwarded: result.forwarded,
        },
        session
      );
    }

    const result = await rejectRecoveryNudge({
      orgId: session.orgId,
      nudgeId: id,
      approver: actor,
      reason: rationale,
      authHeaders: session.authHeaders,
    });
    return jsonWithSession(
      {
        ok: true,
        ...(session.demo ? { demo: true } : {}),
        approval: result.approvalRecord,
        nudge: result.nudge,
        receipt: result.operationReceipt,
        feedbackSignal: result.feedbackSignal,
        forwarded: result.forwarded,
      },
      session
    );
  } catch (err) {
    if (err instanceof AmosAuthError) return err.toResponse();
    return Response.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to resolve approval",
      },
      { status: 400 }
    );
  }
}
