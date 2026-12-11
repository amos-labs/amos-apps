import {
  createApprovalRequest,
  type ApprovalDecisionInput,
  type ApprovalStatus,
} from "@amos/app-sdk";
import {
  APP_SLUG,
  AmosAuthError,
  getDb,
  internalErrorResponse,
  jsonWithSession,
  resolveRequestSession,
} from "../../../lib/amos.ts";
import {
  isPlainJsonObject,
  parseApprovalDecision,
} from "../../../lib/validation.ts";
import {
  approvalRecordToItem,
  ensureOrgSeeded,
  listApprovalRecordsForOrg,
  queueReminderApprovalForOrg,
  resolveReminderApprovalForOrg,
} from "../../../lib/store.ts";

const VALID_STATUSES: ApprovalStatus[] = [
  "pending",
  "approved",
  "denied",
  "expired",
  "cancelled",
];

export async function GET(
  request: Request = new Request("http://localhost:3000/api/approvals")
): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);
    const url = new URL(request.url);
    const statusRaw = url.searchParams.get("status");
    const status =
      statusRaw && VALID_STATUSES.includes(statusRaw as ApprovalStatus)
        ? (statusRaw as ApprovalStatus)
        : undefined;
    const limitRaw = Number(url.searchParams.get("limit") ?? 50);
    const limit =
      Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 200) : 50;

    const approvals = await listApprovalRecordsForOrg(session.orgId, {
      status,
      limit,
    });

    return jsonWithSession(
      {
        ok: true,
        orgId: session.orgId,
        count: approvals.length,
        approvals,
        items: approvals.map(approvalRecordToItem),
      },
      session
    );
  } catch (err) {
    if (err instanceof AmosAuthError) {
      return err.toResponse();
    }
    return internalErrorResponse(err, "Could not list approval records.");
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);
    await ensureOrgSeeded(session.orgId);

    let body: Record<string, unknown>;
    try {
      const parsed: unknown = await request.json();
      if (!isPlainJsonObject(parsed)) {
        return jsonWithSession(
          { ok: false, error: "Invalid JSON payload." },
          session,
          { status: 400 }
        );
      }
      body = parsed;
    } catch {
      return jsonWithSession(
        { ok: false, error: "Invalid JSON payload." },
        session,
        { status: 400 }
      );
    }

    // Convenience path: queue Qwen4/fallback renewal reminder for a licenseId
    if (typeof body.licenseId === "string" && body.licenseId.trim() && !body.title) {
      const queued = await queueReminderApprovalForOrg(
        session.orgId,
        body.licenseId.trim(),
        {
          actor: session.actor,
          tenantId: session.tenantId,
          authHeaders: session.authHeaders,
        }
      );
      if (!queued) {
        return jsonWithSession(
          { ok: false, error: "License not found." },
          session,
          { status: 404 }
        );
      }
      return jsonWithSession(
        {
          ok: true,
          orgId: session.orgId,
          approval: queued.approvalRecord,
          approvalItem: queued.approval,
          summary: queued.summary,
          receipt: queued.receipt,
        },
        session,
        { status: 201 }
      );
    }

    const title = typeof body.title === "string" ? body.title.trim() : "";
    const summary =
      typeof body.summary === "string" && body.summary.trim()
        ? body.summary.trim()
        : title;
    const actionType =
      typeof body.actionType === "string" && body.actionType.trim()
        ? body.actionType.trim()
        : "renewal_reminder_email";

    if (!title) {
      return jsonWithSession(
        { ok: false, error: "Field 'title' (or 'licenseId') is required." },
        session,
        { status: 400 }
      );
    }

    const requestedBy =
      typeof body.requestedBy === "string" && body.requestedBy.trim()
        ? body.requestedBy.trim()
        : session.actor;
    const targetRef =
      typeof body.targetRef === "string" ? body.targetRef.trim() : undefined;
    const payload =
      body.payload && typeof body.payload === "object" && !Array.isArray(body.payload)
        ? (body.payload as Record<string, unknown>)
        : {};
    const guardrails = Array.isArray(body.guardrails)
      ? body.guardrails.filter((g): g is string => typeof g === "string")
      : ["STAFF_EMAIL_APPROVAL_GATE"];

    const created = await createApprovalRequest(getDb(), {
      orgId: session.orgId,
      tenantId: session.tenantId,
      appSlug: APP_SLUG,
      title,
      summary,
      actionType,
      scopeClassification: "relay_mutating",
      requestedBy,
      targetRef,
      payload,
      guardrails,
    });

    return jsonWithSession(
      {
        ok: true,
        orgId: session.orgId,
        approval: created.approval,
        approvalItem: approvalRecordToItem(created.approval),
        receipt: created.receipt,
      },
      session,
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof AmosAuthError) {
      return err.toResponse();
    }
    return internalErrorResponse(err, "Could not create approval request.");
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);

    let body: Record<string, unknown>;
    try {
      const parsed: unknown = await request.json();
      if (!isPlainJsonObject(parsed)) {
        return jsonWithSession(
          { ok: false, error: "Invalid JSON payload." },
          session,
          { status: 400 }
        );
      }
      body = parsed;
    } catch {
      return jsonWithSession(
        { ok: false, error: "Invalid JSON payload." },
        session,
        { status: 400 }
      );
    }

    const id =
      typeof body.id === "string" && body.id.trim()
        ? body.id.trim()
        : typeof body.approvalId === "string" && body.approvalId.trim()
          ? body.approvalId.trim()
          : "";
    const rawDecision = body.decision ?? body.action;
    const decision: ApprovalDecisionInput | null = parseApprovalDecision(
      rawDecision
    );

    if (!id || !decision) {
      return jsonWithSession(
        {
          ok: false,
          error:
            "Fields 'id' and 'decision' ('approved' | 'denied') are required.",
        },
        session,
        { status: 400 }
      );
    }

    const actor =
      (typeof body.approver === "string" && body.approver.trim()) ||
      (typeof body.actor === "string" && body.actor.trim()) ||
      (typeof body.decidedBy === "string" && body.decidedBy.trim()) ||
      session.actor;
    const rationale =
      typeof body.rationale === "string" ? body.rationale.trim() : "";

    const editedPayload =
      body.editedPayload &&
      typeof body.editedPayload === "object" &&
      !Array.isArray(body.editedPayload)
        ? (body.editedPayload as Record<string, unknown>)
        : undefined;

    const result = await resolveReminderApprovalForOrg(
      session.orgId,
      {
        id,
        decision,
        actor,
        rationale,
        editedPayload,
      },
      {
        authHeaders: session.authHeaders,
      }
    );

    if (!result.ok) {
      return jsonWithSession(
        { ok: false, error: result.error },
        session,
        { status: result.code }
      );
    }

    return jsonWithSession(
      {
        ok: true,
        orgId: session.orgId,
        approval: result.resolved.approval,
        approvalItem: result.approvalItem,
        summary: result.summary,
        receipt: result.resolved.receipt,
        feedbackSignal: result.resolved.feedbackSignal,
        episode: result.resolved.episode,
        wasEdited: result.resolved.wasEdited,
      },
      session
    );
  } catch (err) {
    if (err instanceof AmosAuthError) {
      return err.toResponse();
    }
    return internalErrorResponse(err, "Could not resolve approval decision.");
  }
}
