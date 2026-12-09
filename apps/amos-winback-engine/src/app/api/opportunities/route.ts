import {
  approveAndSendDraft,
  createOpportunity,
  getSnapshot,
  markOpportunityWon,
  queueMessageDraft,
  skipDraft,
} from "../../../lib/store.ts";
import type { Channel, OpportunityStatus, OpportunityType } from "../../../lib/types.ts";

const VALID_TYPES: OpportunityType[] = ["completed_job", "dead_quote", "missed_call"];
const VALID_STATUSES: OpportunityStatus[] = ["new", "drafted", "sent", "won", "skipped"];

export async function GET(request: Request): Promise<Response> {
  try {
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
      minAgeParam !== null && minAgeParam !== "" ? Number(minAgeParam) : undefined;

    const snapshot = getSnapshot({
      type,
      status,
      location: locationParam || undefined,
      minAgeDays,
    });

    return Response.json(snapshot);
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Failed to load opportunities" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const type = body.type as OpportunityType;
    const customerName = typeof body.customerName === "string" ? body.customerName.trim() : "";
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    const businessLocation =
      typeof body.businessLocation === "string" ? body.businessLocation.trim() : "";
    const serviceType = typeof body.serviceType === "string" ? body.serviceType.trim() : "";

    if (!VALID_TYPES.includes(type)) {
      return Response.json(
        { error: "Invalid type. Expected completed_job, dead_quote, or missed_call." },
        { status: 400 }
      );
    }
    if (!customerName || !phone || !businessLocation || !serviceType) {
      return Response.json(
        { error: "customerName, phone, businessLocation, and serviceType are required." },
        { status: 400 }
      );
    }

    const result = createOpportunity({
      type,
      customerName,
      phone,
      email: typeof body.email === "string" ? body.email : undefined,
      businessLocation,
      serviceType,
      amountUsd: Number(body.amountUsd ?? 0),
      ageDays: body.ageDays !== undefined ? Number(body.ageDays) : undefined,
      responseSpeedSec:
        body.responseSpeedSec !== undefined ? Number(body.responseSpeedSec) : undefined,
      googleReviewUrl:
        typeof body.googleReviewUrl === "string" ? body.googleReviewUrl : undefined,
      notes: typeof body.notes === "string" ? body.notes : undefined,
      autoQueueDraft: Boolean(body.autoQueueDraft),
      channel: body.channel === "email" ? "email" : "sms",
    });

    return Response.json(result, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Failed to create opportunity" },
      { status: 400 }
    );
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action : "";

    if (action === "queue_message") {
      const opportunityId =
        typeof body.opportunityId === "string" ? body.opportunityId : "";
      if (!opportunityId) {
        return Response.json({ error: "opportunityId is required" }, { status: 400 });
      }
      const channel: Channel = body.channel === "email" ? "email" : "sms";
      const result = queueMessageDraft({
        opportunityId,
        channel,
        body: typeof body.body === "string" ? body.body : undefined,
        subject: typeof body.subject === "string" ? body.subject : undefined,
        offerSummary: typeof body.offerSummary === "string" ? body.offerSummary : undefined,
        googleReviewUrl:
          typeof body.googleReviewUrl === "string" ? body.googleReviewUrl : undefined,
        requestedBy: body.requestedBy === "amos_mcp" ? "amos_mcp" : "operator_ui",
      });
      return Response.json(result);
    }

    if (action === "approve_send") {
      const draftId = typeof body.draftId === "string" ? body.draftId : "";
      if (!draftId) {
        return Response.json({ error: "draftId is required" }, { status: 400 });
      }
      const result = approveAndSendDraft({
        draftId,
        editedBody: typeof body.editedBody === "string" ? body.editedBody : undefined,
        actor: typeof body.actor === "string" ? body.actor : undefined,
      });
      return Response.json(result);
    }

    if (action === "skip_draft") {
      const draftId = typeof body.draftId === "string" ? body.draftId : "";
      if (!draftId) {
        return Response.json({ error: "draftId is required" }, { status: 400 });
      }
      const result = skipDraft({
        draftId,
        actor: typeof body.actor === "string" ? body.actor : undefined,
        reason: typeof body.reason === "string" ? body.reason : undefined,
      });
      return Response.json(result);
    }

    if (action === "mark_won") {
      const opportunityId =
        typeof body.opportunityId === "string" ? body.opportunityId : "";
      if (!opportunityId) {
        return Response.json({ error: "opportunityId is required" }, { status: 400 });
      }
      const result = markOpportunityWon({
        opportunityId,
        amountUsd: body.amountUsd !== undefined ? Number(body.amountUsd) : undefined,
        reviewRating: body.reviewRating !== undefined ? Number(body.reviewRating) : undefined,
        actor: typeof body.actor === "string" ? body.actor : undefined,
      });
      return Response.json(result);
    }

    return Response.json(
      {
        error:
          "Invalid action. Expected queue_message, approve_send, skip_draft, or mark_won.",
      },
      { status: 400 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to process update";
    const status = message.includes("not found") ? 404 : 400;
    return Response.json({ error: message }, { status });
  }
}
