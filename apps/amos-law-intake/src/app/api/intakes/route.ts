import { AmosAuthError } from "@amos/app-sdk";
import {
  authenticateWriteRequest,
  resolveReadRequest,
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

export async function GET(request: Request) {
  try {
    const readCtx = await resolveReadRequest(request);
    const url = new URL(request.url);
    const stage = url.searchParams.get("stage");
    const q = url.searchParams.get("q");
    const practiceArea = url.searchParams.get("practiceArea");

    const snapshot = await getDashboardSnapshot(readCtx.orgId, {
      stage,
      q,
      practiceArea,
    });
    return Response.json({
      ok: true,
      ...(readCtx.demo ? { demo: true } : {}),
      ...(readCtx.readOnlyPreview ? { readOnlyPreview: true } : {}),
      ...snapshot,
    });
  } catch (err) {
    if (err instanceof AmosAuthError) return err.toResponse();
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load intakes" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  let identity;
  let demo = false;
  try {
    const auth = await authenticateWriteRequest(request);
    identity = auth.identity;
    demo = auth.demo;
  } catch (err) {
    if (err instanceof AmosAuthError) return err.toResponse();
    throw err;
  }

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

  const { intake, receipt, operationReceipt } = await createIntake({
    orgId: identity.orgId,
    tenantId: identity.tenantId,
    actor: identity.email ?? identity.userId,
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
      ...(demo ? { demo: true } : {}),
      intake,
      receipt,
      operationReceipt,
      snapshot: await getDashboardSnapshot(identity.orgId),
    },
    { status: 201 }
  );
}

export async function PATCH(request: Request) {
  let identity;
  let demo = false;
  try {
    const auth = await authenticateWriteRequest(request);
    identity = auth.identity;
    demo = auth.demo;
  } catch (err) {
    if (err instanceof AmosAuthError) return err.toResponse();
    throw err;
  }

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
  const orgId = identity.orgId;
  const tenantId = identity.tenantId;
  const actorDefault = identity.email ?? identity.userId;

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
        return Response.json({
          ok: true,
          ...(demo ? { demo: true } : {}),
          ...result,
          snapshot: await getDashboardSnapshot(orgId),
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
        return Response.json({
          ok: true,
          ...(demo ? { demo: true } : {}),
          ...result,
          snapshot: await getDashboardSnapshot(orgId),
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
        const result = await transitionIntakeStage({
          orgId,
          tenantId,
          intakeId,
          stage: stage as IntakeStage,
          actor: typeof body.actor === "string" ? body.actor : actorDefault,
        });
        return Response.json({
          ok: true,
          ...(demo ? { demo: true } : {}),
          ...result,
          snapshot: await getDashboardSnapshot(orgId),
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
        });
        return Response.json({
          ok: true,
          ...(demo ? { demo: true } : {}),
          ...result,
          snapshot: await getDashboardSnapshot(orgId),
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
        const result = await approveQueuedItem({
          orgId,
          approvalId,
          partnerName:
            typeof body.partnerName === "string" ? body.partnerName : actorDefault,
          rationale:
            typeof body.rationale === "string" ? body.rationale : undefined,
        });
        return Response.json({
          ok: true,
          ...(demo ? { demo: true } : {}),
          ...result,
          snapshot: await getDashboardSnapshot(orgId),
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
        const result = await rejectQueuedItem({
          orgId,
          approvalId,
          partnerName:
            typeof body.partnerName === "string" ? body.partnerName : actorDefault,
          reason: typeof body.reason === "string" ? body.reason : undefined,
        });
        return Response.json({
          ok: true,
          ...(demo ? { demo: true } : {}),
          ...result,
          snapshot: await getDashboardSnapshot(orgId),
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
