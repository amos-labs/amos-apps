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

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return (
    typeof v === "object" && v !== null && !Array.isArray(v) &&
    Object.getPrototypeOf(v) === Object.prototype
  );
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function readJsonBody(
  request: Request
): Promise<Record<string, unknown> | null> {
  const raw = await request.text();
  if (!raw.trim()) {
    return {};
  }
  return parseJsonObject(raw);
}

/** Returns [value, errorMessage]; value is undefined when not provided. */
function validateGoogleReviewUrl(
  value: unknown
): [string | undefined, string | null] {
  if (value === undefined || value === null || value === "") {
    return [undefined, null];
  }
  if (typeof value !== "string") {
    return [undefined, "googleReviewUrl must be a string."];
  }
  const trimmed = value.trim();
  if (!/^https:\/\//i.test(trimmed)) {
    return [undefined, "googleReviewUrl must be an https:// URL."];
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" || !parsed.hostname.includes(".")) {
      return [undefined, "googleReviewUrl must be a valid https:// URL."];
    }
  } catch {
    return [undefined, "googleReviewUrl must be a valid https:// URL."];
  }
  return [trimmed, null];
}

/** Returns [value, errorMessage]; value is undefined when not provided. */
function validateOptionalEmail(
  value: unknown
): [string | undefined, string | null] {
  if (value === undefined || value === null || value === "") {
    return [undefined, null];
  }
  if (typeof value !== "string" || !EMAIL_RE.test(value.trim())) {
    return [undefined, "email must be a valid email address."];
  }
  return [value.trim(), null];
}

/** Returns [value, errorMessage]; value is undefined when not provided. */
function validateAmountUsd(
  value: unknown
): [number | undefined, string | null] {
  if (value === undefined || value === null || value === "") {
    return [undefined, null];
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    return [undefined, "amountUsd must be a finite number greater than 0."];
  }
  return [num, null];
}

function validateAgeDays(value: unknown): [number | undefined, string | null] {
  if (value === undefined || value === null || value === "") {
    return [undefined, null];
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || num > 36500) {
    return [undefined, "ageDays must be a number between 0 and 36500."];
  }
  return [num, null];
}

function validateResponseSpeedSec(
  value: unknown
): [number | undefined, string | null] {
  if (value === undefined || value === null || value === "") {
    return [undefined, null];
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || num > 86400) {
    return [
      undefined,
      "responseSpeedSec must be a number between 0 and 86400.",
    ];
  }
  return [num, null];
}

function validateReviewRating(
  value: unknown
): [number | undefined, string | null] {
  if (value === undefined || value === null || value === "") {
    return [undefined, null];
  }
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1 || num > 5) {
    return [undefined, "reviewRating must be an integer between 1 and 5."];
  }
  return [num, null];
}

function parseLimitParam(
  raw: string | null,
  fallback = 50,
  max = 500
): number {
  if (raw === null || raw.trim() === "") {
    return fallback;
  }
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.min(max, Math.max(1, Math.floor(num)));
}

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

    const limit = parseLimitParam(url.searchParams.get("limit"));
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
        opportunities: snapshot.opportunities.slice(0, limit),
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
    const body = await readJsonBody(request);
    if (body === null) {
      return jsonWithSession(
        { ok: false, error: "Request body must be a JSON object." },
        session,
        { status: 400 }
      );
    }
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

    const [amountUsd, amountError] = validateAmountUsd(body.amountUsd);
    if (amountError) {
      return jsonWithSession(
        { ok: false, error: amountError },
        session,
        { status: 400 }
      );
    }
    const [ageDays, ageDaysError] = validateAgeDays(body.ageDays);
    if (ageDaysError) {
      return jsonWithSession(
        { ok: false, error: ageDaysError },
        session,
        { status: 400 }
      );
    }
    const [responseSpeedSec, responseSpeedError] = validateResponseSpeedSec(
      body.responseSpeedSec
    );
    if (responseSpeedError) {
      return jsonWithSession(
        { ok: false, error: responseSpeedError },
        session,
        { status: 400 }
      );
    }
    const [, reviewRatingError] = validateReviewRating(
      body.reviewRating
    );
    if (reviewRatingError) {
      return jsonWithSession(
        { ok: false, error: reviewRatingError },
        session,
        { status: 400 }
      );
    }
    const [email, emailError] = validateOptionalEmail(body.email);
    if (emailError) {
      return jsonWithSession(
        { ok: false, error: emailError },
        session,
        { status: 400 }
      );
    }
    const [googleReviewUrl, googleReviewUrlError] = validateGoogleReviewUrl(
      body.googleReviewUrl
    );
    if (googleReviewUrlError) {
      return jsonWithSession(
        { ok: false, error: googleReviewUrlError },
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
        email,
        businessLocation,
        serviceType,
        amountUsd: amountUsd ?? 0,
        ageDays,
        responseSpeedSec,
        googleReviewUrl,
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
    const body = await readJsonBody(request);
    if (body === null) {
      return jsonWithSession(
        { ok: false, error: "Request body must be a JSON object." },
        session,
        { status: 400 }
      );
    }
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
      const [reviewUrl, reviewUrlError] = validateGoogleReviewUrl(
        body.googleReviewUrl
      );
      if (reviewUrlError) {
        return jsonWithSession(
          { ok: false, error: reviewUrlError },
          session,
          { status: 400 }
        );
      }
      const result = await queueMessageDraft(opCtx, {
        opportunityId,
        channel,
        body: typeof body.body === "string" ? body.body : undefined,
        subject: typeof body.subject === "string" ? body.subject : undefined,
        offerSummary:
          typeof body.offerSummary === "string"
            ? body.offerSummary
            : undefined,
        googleReviewUrl: reviewUrl,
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
      const [amountUsd, amountError] = validateAmountUsd(body.amountUsd);
      if (amountError) {
        return jsonWithSession(
          { ok: false, error: amountError },
          session,
          { status: 400 }
        );
      }
      const [reviewRating, reviewRatingError] = validateReviewRating(
        body.reviewRating
      );
      if (reviewRatingError) {
        return jsonWithSession(
          { ok: false, error: reviewRatingError },
          session,
          { status: 400 }
        );
      }
      const result = await markOpportunityWon(opCtx, {
        opportunityId,
        amountUsd,
        reviewRating,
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
