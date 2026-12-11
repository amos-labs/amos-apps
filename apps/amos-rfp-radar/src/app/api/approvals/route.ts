import {
  createApprovalRequest,
  listApprovalRequests,
  type ApprovalStatus,
} from "@amos/app-sdk";
import {
  APP_SLUG,
  AmosAuthError,
  getDb,
  jsonWithSession,
  resolveRequestSession,
} from "../../../lib/amos.ts";
import {
  decideGoNoGoBrief,
  ensureOrgInitialized,
  getWorkspaceState,
  queueGoNoGoBrief,
} from "../../../lib/store.ts";

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return (
    typeof v === "object" && v !== null && !Array.isArray(v) &&
    Object.getPrototypeOf(v) === Object.prototype
  );
}

async function readJsonBody(
  request: Request
): Promise<Record<string, unknown> | null> {
  const raw = await request.text();
  if (!raw.trim()) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  return isPlainObject(parsed) ? parsed : null;
}

function parseLimitParam(raw: string | null, max = 500): number {
  if (raw === null || raw.trim() === "") return 50;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return Math.min(Math.floor(parsed), max);
}

function mapDecision(
  rawDecision: string
): "approved" | "denied" | "archive" | null {
  switch (rawDecision) {
    case "approved":
    case "approve":
      return "approved";
    case "denied":
    case "deny":
      return "denied";
    case "archive":
      return "archive";
    default:
      return null;
  }
}

const VALID_STATUSES: ApprovalStatus[] = [
  "pending",
  "approved",
  "denied",
  "expired",
  "cancelled",
];

export async function GET(request: Request): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);
    await ensureOrgInitialized(session.orgId, session.tenantId);

    const url = new URL(request.url);
    const statusParam = url.searchParams.get("status");
    const limitParam = url.searchParams.get("limit");
    const status =
      statusParam && VALID_STATUSES.includes(statusParam as ApprovalStatus)
        ? (statusParam as ApprovalStatus)
        : undefined;
    const limit = parseLimitParam(limitParam);

    const approvals = await listApprovalRequests(getDb(), session.orgId, {
      status,
      limit,
    });

    return jsonWithSession(
      {
        ok: true,
        orgId: session.orgId,
        count: approvals.length,
        approvals,
      },
      session
    );
  } catch (error) {
    if (error instanceof AmosAuthError) {
      return error.toResponse();
    }
    return Response.json(
      {
        ok: false,
        error:
          error instanceof Error ? error.message : "Failed to load approvals",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);
    await ensureOrgInitialized(session.orgId, session.tenantId);
    const rawBody = await readJsonBody(request);
    if (!rawBody) {
      return jsonWithSession(
        { ok: false, error: "Request body must be a JSON object." },
        session,
        { status: 400 }
      );
    }
    const body = rawBody;

    if (typeof body.rfpId === "string" && body.rfpId.trim()) {
      const queued = await queueGoNoGoBrief(
        {
          orgId: session.orgId,
          tenantId: session.tenantId,
          actor: session.actor,
          authHeaders: session.authHeaders,
        },
        body.rfpId.trim(),
        {
          proposedCaptureLead:
            typeof body.proposedCaptureLead === "string"
              ? body.proposedCaptureLead
              : undefined,
          customNotes:
            typeof body.customNotes === "string" ? body.customNotes : undefined,
        }
      );
      return jsonWithSession(
        {
          ok: true,
          approval: queued.approval,
          brief: queued.brief,
          rfp: queued.rfp,
          receipt: queued.operationReceipt,
          operationReceipt: queued.operationReceipt,
          kpis: queued.kpis,
        },
        session,
        { status: 201 }
      );
    }

    const title = typeof body.title === "string" ? body.title.trim() : "";
    const summary = typeof body.summary === "string" ? body.summary.trim() : "";
    const actionType =
      typeof body.actionType === "string"
        ? body.actionType.trim()
        : "go_nogo_brief";

    if (!title || !summary) {
      return jsonWithSession(
        {
          ok: false,
          error: "Provide rfpId or both title and summary.",
        },
        session,
        { status: 400 }
      );
    }

    const created = await createApprovalRequest(getDb(), {
      orgId: session.orgId,
      tenantId: session.tenantId,
      appSlug: APP_SLUG,
      title,
      summary,
      actionType,
      scopeClassification: "data_modifying",
      requestedBy:
        typeof body.requestedBy === "string" && body.requestedBy.trim()
          ? body.requestedBy.trim()
          : session.actor,
      targetRef:
        typeof body.targetRef === "string" ? body.targetRef : undefined,
      payload:
        body.payload &&
        typeof body.payload === "object" &&
        !Array.isArray(body.payload)
          ? (body.payload as Record<string, unknown>)
          : {},
    });

    return jsonWithSession(
      {
        ok: true,
        approval: created.approval,
        receipt: created.receipt,
        operationReceipt: created.receipt,
      },
      session,
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof AmosAuthError) {
      return error.toResponse();
    }
    return Response.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to create approval request",
      },
      { status: 400 }
    );
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);
    await ensureOrgInitialized(session.orgId, session.tenantId);

    const rawBody = await readJsonBody(request);
    if (!rawBody) {
      return jsonWithSession(
        { ok: false, error: "Request body must be a JSON object." },
        session,
        { status: 400 }
      );
    }
    const body = rawBody;
    const id =
      typeof body.id === "string"
        ? body.id.trim()
        : typeof body.approvalId === "string"
          ? body.approvalId.trim()
          : typeof body.briefId === "string"
            ? body.briefId.trim()
            : "";

    if (!id) {
      return jsonWithSession(
        { ok: false, error: "Approval id (or briefId) is required." },
        session,
        { status: 400 }
      );
    }

    const rawDecision =
      typeof body.decision === "string" ? body.decision.trim() : "";
    const mappedDecision = mapDecision(rawDecision);
    if (mappedDecision === null) {
      return jsonWithSession(
        {
          ok: false,
          error: "decision must be 'approved' or 'denied'.",
        },
        session,
        { status: 400 }
      );
    }

    const actor =
      typeof body.actor === "string" && body.actor.trim()
        ? body.actor.trim()
        : typeof body.approver === "string" && body.approver.trim()
          ? body.approver.trim()
          : typeof body.decidedBy === "string" && body.decidedBy.trim()
            ? body.decidedBy.trim()
            : session.actor;

    const rationale =
      typeof body.rationale === "string"
        ? body.rationale
        : typeof body.decisionNote === "string"
          ? body.decisionNote
          : "";

    const editedPayload =
      body.editedPayload &&
      typeof body.editedPayload === "object" &&
      !Array.isArray(body.editedPayload)
        ? (body.editedPayload as Record<string, unknown>)
        : undefined;

    const resolved = await decideGoNoGoBrief(
      {
        orgId: session.orgId,
        tenantId: session.tenantId,
        actor: session.actor,
        authHeaders: session.authHeaders,
      },
      id,
      mappedDecision,
      {
        decidedBy: actor,
        decisionNote: rationale,
        editedPayload,
      }
    );

    const workspace = await getWorkspaceState(session.orgId);

    return jsonWithSession(
      {
        ok: true,
        approval: resolved.approval,
        receipt: resolved.operationReceipt,
        operationReceipt: resolved.operationReceipt,
        receiptLogEntry: resolved.receipt,
        brief: resolved.brief,
        rfp: resolved.rfp,
        feedbackSignal: resolved.feedbackSignal,
        episode: resolved.episode,
        wasEdited: resolved.wasEdited,
        kpis: resolved.kpis,
        workspace: { ...workspace, mode: session.mode },
      },
      session
    );
  } catch (error) {
    if (error instanceof AmosAuthError) {
      return error.toResponse();
    }
    const message =
      error instanceof Error ? error.message : "Failed to resolve approval";
    const status = message.toLowerCase().includes("not found") ? 404 : 400;
    return Response.json({ ok: false, error: message }, { status });
  }
}
