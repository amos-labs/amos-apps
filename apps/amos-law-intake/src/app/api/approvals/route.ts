import {
  AmosAuthError,
  createApprovalRequest,
  listApprovalRequests,
  type ApprovalStatus,
} from "@amos/app-sdk";
import {
  APP_CONFIG,
  ensureAppSchema,
  getDb,
  jsonWithSession,
  resolveSessionRequest,
} from "../../../lib/amos.ts";
import { approveQueuedItem, rejectQueuedItem } from "../../../lib/store.ts";

export async function GET(request: Request) {
  try {
    await ensureAppSchema();
    const session = await resolveSessionRequest(request);
    const db = getDb();

    const url = new URL(request.url);
    const statusParam = url.searchParams.get("status") as ApprovalStatus | null;
    const approvals = await listApprovalRequests(db, session.orgId, {
      status: statusParam ?? undefined,
    });

    return jsonWithSession(
      {
        ok: true,
        orgId: session.orgId,
        storageMode: db.storageMode,
        ...(session.demo ? { demo: true } : {}),
        approvals,
      },
      session
    );
  } catch (err) {
    if (err instanceof AmosAuthError) return err.toResponse();
    return Response.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to list approvals",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    await ensureAppSchema();
    const session = await resolveSessionRequest(request);
    const db = getDb();

    const body = (await request.json()) as Record<string, unknown>;
    const result = await createApprovalRequest(db, {
      orgId: session.orgId,
      tenantId: session.tenantId,
      appSlug: APP_CONFIG.slug,
      title: String(body.title ?? ""),
      summary: String(body.summary ?? ""),
      actionType: String(body.actionType ?? "engagement_letter"),
      requestedBy: session.actor,
      targetRef: typeof body.targetRef === "string" ? body.targetRef : undefined,
      payload:
        body.payload && typeof body.payload === "object"
          ? (body.payload as Record<string, unknown>)
          : {},
    });

    return jsonWithSession(
      {
        ok: true,
        ...(session.demo ? { demo: true } : {}),
        ...result,
      },
      session,
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof AmosAuthError) return err.toResponse();
    return Response.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to create approval",
      },
      { status: 400 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    await ensureAppSchema();
    const session = await resolveSessionRequest(request);

    const body = (await request.json()) as Record<string, unknown>;
    const id = String(body.id ?? body.approvalId ?? "");
    const decision =
      body.decision === "denied" || body.decision === "deny" ? "denied" : "approved";
    const rationale = String(body.rationale ?? body.reason ?? "");
    const actor =
      typeof body.partnerName === "string" && body.partnerName.trim()
        ? body.partnerName.trim()
        : session.actor;
    const editedPayload =
      body.editedPayload &&
      typeof body.editedPayload === "object" &&
      !Array.isArray(body.editedPayload)
        ? (body.editedPayload as Record<string, unknown>)
        : undefined;

    if (decision === "approved") {
      const result = await approveQueuedItem({
        orgId: session.orgId,
        approvalId: id,
        partnerName: actor,
        rationale,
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
          approval: result.approvalRecord,
          displayApproval: result.approval,
          intake: result.intake,
          receipt: result.operationReceipt,
          feedbackSignal: result.feedbackSignal,
          wasEdited: result.wasEdited,
          forwarded: result.forwarded,
        },
        session
      );
    }

    const result = await rejectQueuedItem({
      orgId: session.orgId,
      approvalId: id,
      partnerName: actor,
      reason: rationale,
      authHeaders: session.authHeaders,
    });
    return jsonWithSession(
      {
        ok: true,
        ...(session.demo ? { demo: true } : {}),
        approval: result.approvalRecord,
        displayApproval: result.approval,
        receipt: result.operationReceipt,
        feedbackSignal: result.feedbackSignal,
        forwarded: result.forwarded,
      },
      session
    );
  } catch (err) {
    if (err instanceof AmosAuthError) return err.toResponse();
    return Response.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to resolve approval",
      },
      { status: 400 }
    );
  }
}
