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

export async function GET(request: Request) {
  const url = new URL(request.url);
  const stage = url.searchParams.get("stage");
  const q = url.searchParams.get("q");
  const practiceArea = url.searchParams.get("practiceArea");

  const snapshot = getDashboardSnapshot({ stage, q, practiceArea });
  return Response.json({
    ok: true,
    ...snapshot,
  });
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json(
      { ok: false, error: "Invalid JSON request body" },
      { status: 400 }
    );
  }

  const clientName = typeof body.clientName === "string" ? body.clientName.trim() : "";
  const clientEmail = typeof body.clientEmail === "string" ? body.clientEmail.trim() : "";
  const summary = typeof body.summary === "string" ? body.summary.trim() : "";
  const practiceAreaRaw =
    typeof body.practiceArea === "string" ? body.practiceArea.trim() : "";

  if (!clientName || !clientEmail || !summary) {
    return Response.json(
      {
        ok: false,
        error: "clientName, clientEmail, and summary are required fields.",
      },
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

  const { intake, receipt } = createIntake({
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
    source:
      body.source === "referral" ||
      body.source === "phone_intake" ||
      body.source === "mcp_agent"
        ? body.source
        : "client_portal",
  });

  return Response.json(
    {
      ok: true,
      intake,
      receipt,
      snapshot: getDashboardSnapshot(),
    },
    { status: 201 }
  );
}

export async function PATCH(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json(
      { ok: false, error: "Invalid JSON request body" },
      { status: 400 }
    );
  }

  const action = typeof body.action === "string" ? body.action : "";

  try {
    switch (action) {
      case "run_conflict_check": {
        const intakeId = typeof body.intakeId === "string" ? body.intakeId : "";
        if (!intakeId) {
          return Response.json(
            { ok: false, error: "intakeId is required" },
            { status: 400 }
          );
        }
        const result = runConflictCheck({
          intakeId,
          checkedBy: typeof body.checkedBy === "string" ? body.checkedBy : undefined,
          opposingPartyOverride:
            typeof body.opposingPartyOverride === "string"
              ? body.opposingPartyOverride
              : undefined,
        });
        return Response.json({
          ok: true,
          ...result,
          snapshot: getDashboardSnapshot(),
        });
      }

      case "clear_conflict_waiver": {
        const intakeId = typeof body.intakeId === "string" ? body.intakeId : "";
        if (!intakeId) {
          return Response.json(
            { ok: false, error: "intakeId is required" },
            { status: 400 }
          );
        }
        const result = clearConflictWithWaiver({
          intakeId,
          partnerName:
            typeof body.partnerName === "string" ? body.partnerName : "David Sterling, Esq.",
          waiverNotes:
            typeof body.waiverNotes === "string"
              ? body.waiverNotes
              : "Informed written conflict waiver logged by partner.",
        });
        return Response.json({
          ok: true,
          ...result,
          snapshot: getDashboardSnapshot(),
        });
      }

      case "transition_stage": {
        const intakeId = typeof body.intakeId === "string" ? body.intakeId : "";
        const stage = typeof body.stage === "string" ? body.stage : "";
        if (!intakeId || !VALID_STAGES.includes(stage as IntakeStage)) {
          return Response.json(
            { ok: false, error: "Valid intakeId and stage are required" },
            { status: 400 }
          );
        }
        const result = transitionIntakeStage({
          intakeId,
          stage: stage as IntakeStage,
          actor: typeof body.actor === "string" ? body.actor : undefined,
        });
        return Response.json({
          ok: true,
          ...result,
          snapshot: getDashboardSnapshot(),
        });
      }

      case "queue_engagement_letter": {
        const intakeId = typeof body.intakeId === "string" ? body.intakeId : "";
        const actionType =
          body.actionType === "retainer_followup" || body.actionType === "weekly_digest"
            ? body.actionType
            : "engagement_letter";
        if (!intakeId && actionType !== "weekly_digest") {
          return Response.json(
            { ok: false, error: "intakeId is required" },
            { status: 400 }
          );
        }
        const result = queueEngagementLetter({
          intakeId,
          actionType,
          retainerAmountCents:
            typeof body.retainerAmountCents === "number"
              ? body.retainerAmountCents
              : undefined,
          customNotes:
            typeof body.customNotes === "string" ? body.customNotes : undefined,
          draftedBy: typeof body.draftedBy === "string" ? body.draftedBy : undefined,
        });
        return Response.json({
          ok: true,
          ...result,
          snapshot: getDashboardSnapshot(),
        });
      }

      case "approve_item": {
        const approvalId = typeof body.approvalId === "string" ? body.approvalId : "";
        if (!approvalId) {
          return Response.json(
            { ok: false, error: "approvalId is required" },
            { status: 400 }
          );
        }
        const result = approveQueuedItem({
          approvalId,
          partnerName:
            typeof body.partnerName === "string" ? body.partnerName : undefined,
        });
        return Response.json({
          ok: true,
          ...result,
          snapshot: getDashboardSnapshot(),
        });
      }

      case "reject_item": {
        const approvalId = typeof body.approvalId === "string" ? body.approvalId : "";
        if (!approvalId) {
          return Response.json(
            { ok: false, error: "approvalId is required" },
            { status: 400 }
          );
        }
        const result = rejectQueuedItem({
          approvalId,
          partnerName:
            typeof body.partnerName === "string" ? body.partnerName : undefined,
          reason: typeof body.reason === "string" ? body.reason : undefined,
        });
        return Response.json({
          ok: true,
          ...result,
          snapshot: getDashboardSnapshot(),
        });
      }

      default:
        return Response.json(
          {
            ok: false,
            error: `Unsupported PATCH action: "${action}". Expected one of run_conflict_check, clear_conflict_waiver, transition_stage, queue_engagement_letter, approve_item, reject_item.`,
          },
          { status: 400 }
        );
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Operation failed";
    return Response.json({ ok: false, error: message }, { status: 404 });
  }
}
