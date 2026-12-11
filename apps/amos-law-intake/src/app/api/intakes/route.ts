import { AmosAuthError } from "@amos/app-sdk";
import {
  jsonWithSession,
  resolveSessionRequest,
} from "../../../lib/amos.ts";
import {
  approveQueuedItem,
  clearConflictWithWaiver,
  createIntake,
  getDashboardSnapshot,
  queueEngagementLetter,
  rejectQueuedItem,
  runConflictCheck,
  transitionIntakeStage,
  type IntakeStage,
  type PracticeArea,
  type Urgency,
} from "../../../lib/store.ts";

const VALID_PRACTICE_AREAS: PracticeArea[] = [
  "Commercial Litigation",
  "Real Estate & Leasing",
  "Estate Planning",
  "Employment Defense",
  "Corporate & Formation",
  "Intellectual Property",
];

const VALID_STAGES: IntakeStage[] = [
  "new",
  "conflict_check",
  "engagement_sent",
  "retained",
  "declined",
];

const VALID_URGENCIES: Urgency[] = ["standard", "high", "urgent"];

const CLIENT_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CLIENT_EMAIL_MAX_LENGTH = 320;

/** True when a value is a plain JSON object (not null, not an array). */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Validate an explicitly supplied retainer amount. Returns 400-shaped error text
 * when the value is present but negative, zero, NaN, or non-finite; null when valid
 * or not supplied at all.
 */
function validateRetainerCents(
  raw: unknown,
  field: "estimatedRetainerCents" | "retainerAmountCents"
): string | null {
  if (raw === undefined) return null;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) {
    return `${field} must be a positive, finite number of cents when supplied.`;
  }
  return null;
}

export async function GET(request: Request) {
  try {
    const session = await resolveSessionRequest(request);
    const url = new URL(request.url);
    const stage = url.searchParams.get("stage");
    const q = url.searchParams.get("q");
    const practiceArea = url.searchParams.get("practiceArea");

    const snapshot = await getDashboardSnapshot(session.orgId, {
      stage,
      q,
      practiceArea,
    });
    return jsonWithSession(
      {
        ok: true,
        ...(session.demo ? { demo: true } : {}),
        ...snapshot,
      },
      session
    );
  } catch (err) {
    if (err instanceof AmosAuthError) return err.toResponse();
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load intakes" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  let session;
  try {
    session = await resolveSessionRequest(request);
  } catch (err) {
    if (err instanceof AmosAuthError) return err.toResponse();
    throw err;
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!isPlainObject(parsed)) {
      return jsonWithSession(
        { ok: false, error: "Invalid JSON request body: expected a JSON object." },
        session,
        { status: 400 }
      );
    }
    body = parsed;
  } catch {
    return jsonWithSession(
      { ok: false, error: "Invalid JSON request body" },
      session,
      { status: 400 }
    );
  }

  const clientName = typeof body.clientName === "string" ? body.clientName.trim() : "";
  const clientEmail = typeof body.clientEmail === "string" ? body.clientEmail.trim() : "";
  const summary = typeof body.summary === "string" ? body.summary.trim() : "";
  const practiceAreaRaw =
    typeof body.practiceArea === "string" ? body.practiceArea.trim() : "";

  if (!clientName || !clientEmail || !summary) {
    return jsonWithSession(
      {
        ok: false,
        error: "clientName, clientEmail, and summary are required fields.",
      },
      session,
      { status: 400 }
    );
  }

  if (clientEmail.length > CLIENT_EMAIL_MAX_LENGTH || !CLIENT_EMAIL_RE.test(clientEmail)) {
    return jsonWithSession(
      { ok: false, error: "clientEmail must be a valid email address." },
      session,
      { status: 400 }
    );
  }

  const retainerValidationError =
    validateRetainerCents(body.estimatedRetainerCents, "estimatedRetainerCents") ??
    validateRetainerCents(body.retainerAmountCents, "retainerAmountCents");
  if (retainerValidationError) {
    return jsonWithSession(
      { ok: false, error: retainerValidationError },
      session,
      { status: 400 }
    );
  }

  const practiceArea: PracticeArea = VALID_PRACTICE_AREAS.includes(
    practiceAreaRaw as PracticeArea
  )
    ? (practiceAreaRaw as PracticeArea)
    : "Commercial Litigation";

  const urgencyRaw = typeof body.urgency === "string" ? body.urgency.trim() : "standard";
  const urgency: Urgency = VALID_URGENCIES.includes(urgencyRaw as Urgency)
    ? (urgencyRaw as Urgency)
    : "standard";

  const estimatedRetainerCents =
    typeof body.estimatedRetainerCents === "number"
      ? body.estimatedRetainerCents
      : undefined;

  const source =
    body.source === "public_portal" ||
    body.source === "referral" ||
    body.source === "phone_intake" ||
    body.source === "mcp_agent" ||
    body.source === "client_portal"
      ? body.source
      : "public_portal";

  const { intake, receipt, operationReceipt } = await createIntake({
    orgId: session.orgId,
    tenantId: session.tenantId,
    actor: session.actor,
    clientName,
    clientEmail,
    clientPhone: typeof body.clientPhone === "string" ? body.clientPhone : undefined,
    companyName: typeof body.companyName === "string" ? body.companyName : undefined,
    practiceArea,
    matterTitle: typeof body.matterTitle === "string" ? body.matterTitle : undefined,
    summary,
    opposingParty: typeof body.opposingParty === "string" ? body.opposingParty : undefined,
    urgency,
    estimatedRetainerCents,
    source,
  });

  return jsonWithSession(
    {
      ok: true,
      ...(session.demo ? { demo: true } : {}),
      intake,
      receipt,
      operationReceipt,
      snapshot: await getDashboardSnapshot(session.orgId),
    },
    session,
    { status: 201 }
  );
}

export async function PATCH(request: Request) {
  let session;
  try {
    session = await resolveSessionRequest(request);
  } catch (err) {
    if (err instanceof AmosAuthError) return err.toResponse();
    throw err;
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!isPlainObject(parsed)) {
      return jsonWithSession(
        { ok: false, error: "Invalid JSON request body: expected a JSON object." },
        session,
        { status: 400 }
      );
    }
    body = parsed;
  } catch {
    return jsonWithSession(
      { ok: false, error: "Invalid JSON request body" },
      session,
      { status: 400 }
    );
  }

  const action = typeof body.action === "string" ? body.action : "";
  const orgId = session.orgId;
  const tenantId = session.tenantId;
  const actorDefault = session.actor;

  try {
    switch (action) {
      case "run_conflict_check": {
        const intakeId = typeof body.intakeId === "string" ? body.intakeId : "";
        if (!intakeId) {
          return jsonWithSession(
            { ok: false, error: "intakeId is required" },
            session,
            { status: 400 }
          );
        }
        const result = await runConflictCheck({
          orgId,
          tenantId,
          intakeId,
          checkedBy: typeof body.checkedBy === "string" ? body.checkedBy : actorDefault,
          opposingPartyOverride:
            typeof body.opposingPartyOverride === "string"
              ? body.opposingPartyOverride
              : undefined,
        });
        return jsonWithSession(
          {
            ok: true,
            ...(session.demo ? { demo: true } : {}),
            ...result,
            snapshot: await getDashboardSnapshot(orgId),
          },
          session
        );
      }

      case "clear_conflict_waiver": {
        const intakeId = typeof body.intakeId === "string" ? body.intakeId : "";
        if (!intakeId) {
          return jsonWithSession(
            { ok: false, error: "intakeId is required" },
            session,
            { status: 400 }
          );
        }
        const result = await clearConflictWithWaiver({
          orgId,
          tenantId,
          intakeId,
          partnerName:
            typeof body.partnerName === "string" ? body.partnerName : actorDefault,
          waiverNotes:
            typeof body.waiverNotes === "string"
              ? body.waiverNotes
              : "Informed written conflict waiver logged by partner.",
        });
        return jsonWithSession(
          {
            ok: true,
            ...(session.demo ? { demo: true } : {}),
            ...result,
            snapshot: await getDashboardSnapshot(orgId),
          },
          session
        );
      }

      case "transition_stage": {
        const intakeId = typeof body.intakeId === "string" ? body.intakeId : "";
        const stage = typeof body.stage === "string" ? body.stage : "";
        if (!intakeId || !VALID_STAGES.includes(stage as IntakeStage)) {
          return jsonWithSession(
            { ok: false, error: "Valid intakeId and stage are required" },
            session,
            { status: 400 }
          );
        }
        const result = await transitionIntakeStage({
          orgId,
          tenantId,
          intakeId,
          stage: stage as IntakeStage,
          actor: typeof body.actor === "string" ? body.actor : actorDefault,
        });
        return jsonWithSession(
          {
            ok: true,
            ...(session.demo ? { demo: true } : {}),
            ...result,
            snapshot: await getDashboardSnapshot(orgId),
          },
          session
        );
      }

      case "queue_engagement_letter": {
        const intakeId = typeof body.intakeId === "string" ? body.intakeId : "";
        const actionType =
          body.actionType === "retainer_followup" || body.actionType === "weekly_digest"
            ? body.actionType
            : "engagement_letter";
        if (!intakeId && actionType !== "weekly_digest") {
          return jsonWithSession(
            { ok: false, error: "intakeId is required" },
            session,
            { status: 400 }
          );
        }
        const retainerValidationError =
          validateRetainerCents(body.retainerAmountCents, "retainerAmountCents");
        if (retainerValidationError) {
          return jsonWithSession(
            { ok: false, error: retainerValidationError },
            session,
            { status: 400 }
          );
        }
        const result = await queueEngagementLetter({
          orgId,
          tenantId,
          intakeId,
          actionType,
          retainerAmountCents:
            typeof body.retainerAmountCents === "number"
              ? body.retainerAmountCents
              : undefined,
          customNotes:
            typeof body.customNotes === "string" ? body.customNotes : undefined,
          draftedBy: typeof body.draftedBy === "string" ? body.draftedBy : actorDefault,
          authHeaders: session.authHeaders,
        });
        return jsonWithSession(
          {
            ok: true,
            ...(session.demo ? { demo: true } : {}),
            ...result,
            snapshot: await getDashboardSnapshot(orgId),
          },
          session
        );
      }

      case "approve_item": {
        const approvalId = typeof body.approvalId === "string" ? body.approvalId : "";
        if (!approvalId) {
          return jsonWithSession(
            { ok: false, error: "approvalId is required" },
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
        const result = await approveQueuedItem({
          orgId,
          approvalId,
          partnerName:
            typeof body.partnerName === "string" ? body.partnerName : actorDefault,
          rationale:
            typeof body.rationale === "string" ? body.rationale : undefined,
          editedPayload,
          editedSubject:
            typeof body.editedSubject === "string" ? body.editedSubject : undefined,
          editedDraftBody:
            typeof body.editedDraftBody === "string" ? body.editedDraftBody : undefined,
          authHeaders: session.authHeaders,
        });
        return jsonWithSession(
          {
            ok: true,
            ...(session.demo ? { demo: true } : {}),
            ...result,
            snapshot: await getDashboardSnapshot(orgId),
          },
          session
        );
      }

      case "reject_item": {
        const approvalId = typeof body.approvalId === "string" ? body.approvalId : "";
        if (!approvalId) {
          return jsonWithSession(
            { ok: false, error: "approvalId is required" },
            session,
            { status: 400 }
          );
        }
        const result = await rejectQueuedItem({
          orgId,
          approvalId,
          partnerName:
            typeof body.partnerName === "string" ? body.partnerName : actorDefault,
          reason: typeof body.reason === "string" ? body.reason : undefined,
          authHeaders: session.authHeaders,
        });
        return jsonWithSession(
          {
            ok: true,
            ...(session.demo ? { demo: true } : {}),
            ...result,
            snapshot: await getDashboardSnapshot(orgId),
          },
          session
        );
      }

      default:
        return jsonWithSession(
          {
            ok: false,
            error: `Unsupported PATCH action: "${action}". Expected one of run_conflict_check, clear_conflict_waiver, transition_stage, queue_engagement_letter, approve_item, reject_item.`,
          },
          session,
          { status: 400 }
        );
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Operation failed";
    return jsonWithSession({ ok: false, error: message }, session, { status: 404 });
  }
}
