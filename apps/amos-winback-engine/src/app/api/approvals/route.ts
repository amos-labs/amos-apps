import {
  createApprovalRequest,
  listApprovalRequests,
  type ApprovalDecisionInput,
  type ApprovalStatus,
} from "@amos/app-sdk";
import {
  APP_SLUG,
  AmosAuthError,
  getDb,
  jsonWithSession,
  parseLimitParam,
  readJsonBody,
  resolveRequestSession,
  validateGoogleReviewUrl,
} from "../../../lib/amos.ts";
import {
  ensureOrgInitialized,
  queueMessageDraft,
  resolveWinbackDraftDecision,
} from "../../../lib/store.ts";
import type { Channel } from "../../../lib/types.ts";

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
    const limit = parseLimitParam(url.searchParams.get("limit"));
    const status =
      statusParam && VALID_STATUSES.includes(statusParam as ApprovalStatus)
        ? (statusParam as ApprovalStatus)
        : undefined;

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
    const body = await readJsonBody(request);
    if (body === null) {
      return jsonWithSession(
        { ok: false, error: "Request body must be a JSON object." },
        session,
        { status: 400 }
      );
    }

    if (typeof body.opportunityId === "string" && body.opportunityId.trim()) {
      const reviewUrl = validateGoogleReviewUrl(body.googleReviewUrl);
      if (reviewUrl instanceof Error) {
        return jsonWithSession(
          { ok: false, error: reviewUrl.message },
          session,
          { status: 400 }
        );
      }
      const channel: Channel = body.channel === "email" ? "email" : "sms";
      const queued = await queueMessageDraft(
        {
          orgId: session.orgId,
          tenantId: session.tenantId,
          actor: session.actor,
          authHeaders: session.authHeaders,
        },
        {
          opportunityId: body.opportunityId.trim(),
          channel,
          body: typeof body.body === "string" ? body.body : undefined,
          subject: typeof body.subject === "string" ? body.subject : undefined,
          offerSummary:
            typeof body.offerSummary === "string"
              ? body.offerSummary
              : undefined,
          googleReviewUrl: reviewUrl,
        }
      );
      return jsonWithSession(
        {
          ok: true,
          approval: queued.approval,
          draft: queued.draft,
          receipt: queued.operationReceipt,
          operationReceipt: queued.operationReceipt,
          scorecard: queued.scorecard,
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
        : "outreach_dispatch";

    if (!title || !summary) {
      return jsonWithSession(
        {
          ok: false,
          error: "Provide opportunityId or both title and summary.",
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
      scopeClassification: "relay_mutating",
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

    const body = await readJsonBody(request);
    if (body === null) {
      return jsonWithSession(
        { ok: false, error: "Request body must be a JSON object." },
        session,
        { status: 400 }
      );
    }
    const id =
      typeof body.id === "string"
        ? body.id.trim()
        : typeof body.approvalId === "string"
          ? body.approvalId.trim()
          : typeof body.draftId === "string"
            ? body.draftId.trim()
            : "";

    if (!id) {
      return jsonWithSession(
        { ok: false, error: "Approval id (or draftId) is required." },
        session,
        { status: 400 }
      );
    }

    const rawDecisionInput =
      typeof body.decision === "string" ? body.decision.trim() : "";
    let decision: ApprovalDecisionInput;
    switch (rawDecisionInput) {
      case "approved":
      case "approve":
        decision = "approved";
        break;
      case "denied":
      case "deny":
        decision = "denied";
        break;
      default:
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
          : session.actor;
    const rationale =
      typeof body.rationale === "string"
        ? body.rationale
        : typeof body.reason === "string"
          ? body.reason
          : "";

    const editedPayload =
      body.editedPayload &&
      typeof body.editedPayload === "object" &&
      !Array.isArray(body.editedPayload)
        ? (body.editedPayload as Record<string, unknown>)
        : undefined;

    const resolved = await resolveWinbackDraftDecision(
      {
        orgId: session.orgId,
        tenantId: session.tenantId,
        actor: session.actor,
        authHeaders: session.authHeaders,
      },
      {
        draftId: id,
        decision,
        actor,
        rationale,
        editedPayload,
        editedBody:
          typeof body.editedBody === "string" ? body.editedBody : undefined,
        editedSubject:
          typeof body.editedSubject === "string"
            ? body.editedSubject
            : undefined,
      }
    );

    return jsonWithSession(
      {
        ok: true,
        approval: resolved.approval,
        receipt: resolved.operationReceipt,
        operationReceipt: resolved.operationReceipt,
        receiptLogEntry: resolved.receipt,
        draft: resolved.draft,
        opportunity: resolved.opportunity,
        feedbackSignal: resolved.feedbackSignal,
        episode: resolved.episode,
        wasEdited: resolved.wasEdited,
        scorecard: resolved.scorecard,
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
