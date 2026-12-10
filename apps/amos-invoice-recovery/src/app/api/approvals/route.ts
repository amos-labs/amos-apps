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
import {
  approveAndDispatchNudge,
  getStoreSnapshot,
  rejectRecoveryNudge,
} from "../../../lib/recovery-store.ts";

export async function GET(request: Request) {
  try {
    await ensureAppSchema();
    const session = await resolveSessionRequest(request);
    const db = getDb();

    await getStoreSnapshot(session.orgId);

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
      actionType: String(body.actionType ?? "send_email_reminder"),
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
    const id = String(body.id ?? body.nudgeId ?? "");
    const decision =
      body.decision === "denied" || body.decision === "deny" ? "denied" : "approved";
    const rationale = String(body.rationale ?? body.reason ?? "");
    const actor =
      typeof body.approver === "string" && body.approver.trim()
        ? body.approver.trim()
        : session.actor;
    const editedPayload =
      body.editedPayload &&
      typeof body.editedPayload === "object" &&
      !Array.isArray(body.editedPayload)
        ? (body.editedPayload as Record<string, unknown>)
        : undefined;

    if (decision === "approved") {
      const result = await approveAndDispatchNudge({
        orgId: session.orgId,
        nudgeId: id,
        approver: actor,
        rationale,
        editedPayload,
        editedSubject:
          typeof body.editedSubject === "string" ? body.editedSubject : undefined,
        editedBody:
          typeof body.editedBody === "string" ? body.editedBody : undefined,
        authHeaders: session.authHeaders,
      });
      return jsonWithSession(
        {
          ok: true,
          ...(session.demo ? { demo: true } : {}),
          approval: result.approvalRecord,
          nudge: result.nudge,
          receipt: result.operationReceipt,
          feedbackSignal: result.feedbackSignal,
          wasEdited: result.wasEdited,
          forwarded: result.forwarded,
        },
        session
      );
    }

    const result = await rejectRecoveryNudge({
      orgId: session.orgId,
      nudgeId: id,
      approver: actor,
      reason: rationale,
      authHeaders: session.authHeaders,
    });
    return jsonWithSession(
      {
        ok: true,
        ...(session.demo ? { demo: true } : {}),
        approval: result.approvalRecord,
        nudge: result.nudge,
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
