import {
  AmosAuthError,
  internalErrorResponse,
  jsonWithSession,
  resolveRequestSession,
} from "../../../lib/amos.ts";
import {
  isPlainJsonObject,
  parseApprovalDecision,
} from "../../../lib/validation.ts";
import {
  CAMPAIGN_SEGMENTS,
  draftCampaignForOrg,
  getOrgFunnelSnapshot,
  resolveCampaignOrApprovalForOrg,
} from "../../../lib/store.ts";
import type { CampaignSegment } from "../../../lib/types.ts";

export async function GET(
  request: Request = new Request("http://localhost:3000/api/campaigns")
): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);
    const snapshot = await getOrgFunnelSnapshot(session.orgId);

    return jsonWithSession(
      {
        orgId: session.orgId,
        campaigns: snapshot.campaigns,
        segments: snapshot.segments,
        metrics: snapshot.metrics,
        receipts: snapshot.receipts,
      },
      session
    );
  } catch (err) {
    if (err instanceof AmosAuthError) {
      return err.toResponse();
    }
    return internalErrorResponse(err, "Could not load campaigns.");
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);

    let body: Record<string, unknown>;
    try {
      const parsed: unknown = await request.json();
      if (!isPlainJsonObject(parsed)) {
        return jsonWithSession(
          { error: "Invalid JSON payload." },
          session,
          { status: 400 }
        );
      }
      body = parsed;
    } catch {
      return jsonWithSession(
        { error: "Invalid JSON payload." },
        session,
        { status: 400 }
      );
    }

    const name = typeof body.name === "string" ? body.name.trim() : "";
    const subject = typeof body.subject === "string" ? body.subject.trim() : "";
    const bodyPreview =
      typeof body.bodyPreview === "string" ? body.bodyPreview.trim() : "";
    const segmentRaw =
      typeof body.segment === "string" ? body.segment.trim() : "";
    const autoDraft = Boolean(body.autoDraft);

    if (!name || (!autoDraft && (!subject || !bodyPreview))) {
      return jsonWithSession(
        {
          error:
            "Fields 'name', 'subject', and 'bodyPreview' are required (unless 'autoDraft: true' is set).",
        },
        session,
        { status: 400 }
      );
    }

    if (!CAMPAIGN_SEGMENTS.includes(segmentRaw as CampaignSegment)) {
      return jsonWithSession(
        {
          error: `Field 'segment' must be one of: ${CAMPAIGN_SEGMENTS.join(", ")}.`,
        },
        session,
        { status: 400 }
      );
    }

    const createdBy =
      body.createdBy === "ai_agent" || autoDraft ? "ai_agent" : "human_operator";
    const senderDomain =
      typeof body.senderDomain === "string" ? body.senderDomain : undefined;
    const actor =
      typeof body.actor === "string" && body.actor.trim()
        ? body.actor.trim()
        : session.actor;

    const result = await draftCampaignForOrg(
      session.orgId,
      {
        name,
        subject,
        bodyPreview,
        segment: segmentRaw as CampaignSegment,
        senderDomain,
        createdBy,
        autoDraft,
      },
      {
        actor,
        tenantId: session.tenantId,
        authHeaders: session.authHeaders,
      }
    );

    return jsonWithSession(
      {
        orgId: session.orgId,
        campaign: result.campaign,
        approval: result.approval,
        receipt: result.receipt,
        operationReceipt: result.receipt,
        metrics: result.metrics,
        segments: result.segments,
      },
      session,
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof AmosAuthError) {
      return err.toResponse();
    }
    return internalErrorResponse(
      err,
      "Could not draft campaign. Verify the JSON payload and field formats."
    );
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
          { error: "Invalid JSON payload." },
          session,
          { status: 400 }
        );
      }
      body = parsed;
    } catch {
      return jsonWithSession(
        { error: "Invalid JSON payload." },
        session,
        { status: 400 }
      );
    }

    const id = typeof body.id === "string" ? body.id.trim() : "";
    const action =
      body.action === "approve"
        ? "approve"
        : body.action === "reject"
          ? "reject"
          : parseApprovalDecision(body.decision) === "approved"
            ? "approve"
            : parseApprovalDecision(body.decision) === "denied"
              ? "reject"
              : null;

    if (!id || !action) {
      return jsonWithSession(
        {
          error:
            "Fields 'id' and 'action' ('approve' | 'reject') are required.",
        },
        session,
        { status: 400 }
      );
    }

    const approvedBy =
      typeof body.approvedBy === "string" && body.approvedBy.trim()
        ? body.approvedBy.trim()
        : session.actor;
    const rationale =
      typeof body.rationale === "string" ? body.rationale.trim() : "";

    const rawEditedPayload =
      body.editedPayload &&
      typeof body.editedPayload === "object" &&
      !Array.isArray(body.editedPayload)
        ? (body.editedPayload as Record<string, unknown>)
        : typeof body.subject === "string" ||
            typeof body.bodyPreview === "string"
          ? {
              ...(typeof body.subject === "string"
                ? { subject: body.subject.trim() }
                : {}),
              ...(typeof body.bodyPreview === "string"
                ? { bodyPreview: body.bodyPreview.trim() }
                : {}),
            }
          : undefined;

    const result = await resolveCampaignOrApprovalForOrg(
      session.orgId,
      {
        id,
        decision: action === "approve" ? "approved" : "denied",
        actor: approvedBy,
        rationale,
        editedPayload: rawEditedPayload,
      },
      {
        authHeaders: session.authHeaders,
      }
    );

    if (!result.ok) {
      return jsonWithSession(
        { error: result.error },
        session,
        { status: result.code }
      );
    }

    return jsonWithSession(
      {
        orgId: session.orgId,
        campaign: result.campaign,
        approval: result.resolved.approval,
        receipt: result.resolved.receipt,
        operationReceipt: result.resolved.receipt,
        feedbackSignal: result.resolved.feedbackSignal,
        episode: result.resolved.episode,
        wasEdited: result.resolved.wasEdited,
        metrics: result.metrics,
      },
      session
    );
  } catch (err) {
    if (err instanceof AmosAuthError) {
      return err.toResponse();
    }
    return internalErrorResponse(
      err,
      "Could not resolve campaign. Verify the JSON payload and field formats."
    );
  }
}
