import {
  AmosAuthError,
  jsonWithSession,
  resolveRequestSession,
} from "../../../lib/amos.ts";
import {
  approveAndSendDraft,
  createOpportunity,
  getSnapshot,
  markOpportunityWon,
  queueMessageDraft,
  skipDraft,
} from "../../../lib/store.ts";
import type {
  Channel,
  OpportunityStatus,
  OpportunityType,
} from "../../../lib/types.ts";

const VALID_TYPES: OpportunityType[] = [
  "completed_job",
  "dead_quote",
  "missed_call",
];
const VALID_STATUSES: OpportunityStatus[] = [
  "new",
  "drafted",
  "sent",
  "won",
  "skipped",
];

export async function GET(request: Request): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);
    const url = new URL(request.url);
    const typeParam = url.searchParams.get("type");
    const statusParam = url.searchParams.get("status");
    const locationParam = url.searchParams.get("location");
    const minAgeParam = url.searchParams.get("min_age_days");

    const type =
      typeParam && VALID_TYPES.includes(typeParam as OpportunityType)
        ? (typeParam as OpportunityType)
        : undefined;
    const status =
      statusParam && VALID_STATUSES.includes(statusParam as OpportunityStatus)
        ? (statusParam as OpportunityStatus)
        : undefined;
    const minAgeDays =
      minAgeParam !== null && minAgeParam !== ""
        ? Number(minAgeParam)
        : undefined;

    const snapshot = await getSnapshot(session.orgId, {
      type,
      status,
      location: locationParam || undefined,
      minAgeDays,
    });

    return jsonWithSession(
      {
        ok: true,
        ...snapshot,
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
          error instanceof Error
            ? error.message
            : "Failed to load opportunities",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);
    const body = (await request.json()) as Record<string, unknown>;
    const type = body.type as OpportunityType;
    const customerName =
      typeof body.customerName === "string" ? body.customerName.trim() : "";
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    const businessLocation =
      typeof body.businessLocation === "string"
        ? body.businessLocation.trim()
        : "";
    const serviceType =
      typeof body.serviceType === "string" ? body.serviceType.trim() : "";

    if (!VALID_TYPES.includes(type)) {
      return jsonWithSession(
        {
          ok: false,
          error:
            "Invalid type. Expected completed_job, dead_quote, or missed_call.",
        },
        session,
        { status: 400 }
      );
    }
    if (!customerName || !phone || !businessLocation || !serviceType) {
      return jsonWithSession(
        {
          ok: false,
          error:
            "customerName, phone, businessLocation, and serviceType are required.",
        },
        session,
        { status: 400 }
      );
    }

    const result = await createOpportunity(
      {
        orgId: session.orgId,
        tenantId: session.tenantId,
        actor: session.actor,
        authHeaders: session.authHeaders,
      },
      {
        type,
        customerName,
        phone,
        email: typeof body.email === "string" ? body.email : undefined,
        businessLocation,
        serviceType,
        amountUsd: Number(body.amountUsd ?? 0),
        ageDays: body.ageDays !== undefined ? Number(body.ageDays) : undefined,
        responseSpeedSec:
          body.responseSpeedSec !== undefined
            ? Number(body.responseSpeedSec)
            : undefined,
        googleReviewUrl:
          typeof body.googleReviewUrl === "string"
            ? body.googleReviewUrl
            : undefined,
        notes: typeof body.notes === "string" ? body.notes : undefined,
        autoQueueDraft: Boolean(body.autoQueueDraft),
        channel: body.channel === "email" ? "email" : "sms",
      }
    );

    return jsonWithSession({ ok: true, ...result }, session, { status: 201 });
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
            : "Failed to create opportunity",
      },
      { status: 400 }
    );
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);
    const body = (await request.json()) as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action : "";
    const opCtx = {
      orgId: session.orgId,
      tenantId: session.tenantId,
      actor: session.actor,
      authHeaders: session.authHeaders,
    };

    if (action === "queue_message") {
      const opportunityId =
        typeof body.opportunityId === "string" ? body.opportunityId : "";
      if (!opportunityId) {
        return jsonWithSession(
          { ok: false, error: "opportunityId is required" },
          session,
          { status: 400 }
        );
      }
      const channel: Channel = body.channel === "email" ? "email" : "sms";
      const result = await queueMessageDraft(opCtx, {
        opportunityId,
        channel,
        body: typeof body.body === "string" ? body.body : undefined,
        subject: typeof body.subject === "string" ? body.subject : undefined,
        offerSummary:
          typeof body.offerSummary === "string"
            ? body.offerSummary
            : undefined,
        googleReviewUrl:
          typeof body.googleReviewUrl === "string"
            ? body.googleReviewUrl
            : undefined,
        requestedBy:
          body.requestedBy === "amos_mcp" ? "amos_mcp" : "operator_ui",
      });
      return jsonWithSession({ ok: true, ...result }, session);
    }

    if (action === "approve_send") {
      const draftId = typeof body.draftId === "string" ? body.draftId : "";
      if (!draftId) {
        return jsonWithSession(
          { ok: false, error: "draftId is required" },
          session,
          { status: 400 }
        );
      }
      const editedPayload =
        body.editedPayload &&
        typeof body.editedPayload === "object" &&
        !Array.isArray(body.editedPayload)
          ? (body.editedPayload as Record<string, unknown>)
          : undefined;
      const result = await approveAndSendDraft(opCtx, {
        draftId,
        editedBody:
          typeof body.editedBody === "string" ? body.editedBody : undefined,
        editedSubject:
          typeof body.editedSubject === "string"
            ? body.editedSubject
            : undefined,
        editedOfferSummary:
          typeof body.editedOfferSummary === "string"
            ? body.editedOfferSummary
            : undefined,
        editedPayload,
        actor: typeof body.actor === "string" ? body.actor : undefined,
        rationale:
          typeof body.rationale === "string" ? body.rationale : undefined,
      });
      return jsonWithSession({ ok: true, ...result }, session);
    }

    if (action === "skip_draft") {
      const draftId = typeof body.draftId === "string" ? body.draftId : "";
      if (!draftId) {
        return jsonWithSession(
          { ok: false, error: "draftId is required" },
          session,
          { status: 400 }
        );
      }
      const result = await skipDraft(opCtx, {
        draftId,
        actor: typeof body.actor === "string" ? body.actor : undefined,
        reason: typeof body.reason === "string" ? body.reason : undefined,
      });
      return jsonWithSession({ ok: true, ...result }, session);
    }

    if (action === "mark_won") {
      const opportunityId =
        typeof body.opportunityId === "string" ? body.opportunityId : "";
      if (!opportunityId) {
        return jsonWithSession(
          { ok: false, error: "opportunityId is required" },
          session,
          { status: 400 }
        );
      }
      const result = await markOpportunityWon(opCtx, {
        opportunityId,
        amountUsd:
          body.amountUsd !== undefined ? Number(body.amountUsd) : undefined,
        reviewRating:
          body.reviewRating !== undefined
            ? Number(body.reviewRating)
            : undefined,
        actor: typeof body.actor === "string" ? body.actor : undefined,
      });
      return jsonWithSession({ ok: true, ...result }, session);
    }

    return jsonWithSession(
      {
        ok: false,
        error:
          "Invalid action. Expected queue_message, approve_send, skip_draft, or mark_won.",
      },
      session,
      { status: 400 }
    );
  } catch (error) {
    if (error instanceof AmosAuthError) {
      return error.toResponse();
    }
    const message =
      error instanceof Error ? error.message : "Failed to process update";
    const status = message.toLowerCase().includes("not found") ? 404 : 400;
    return Response.json({ ok: false, error: message }, { status });
  }
}
