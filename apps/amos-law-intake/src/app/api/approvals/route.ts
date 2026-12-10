import {
  AmosAuthError,
  createApprovalRequest,
  listApprovalRequests,
  type ApprovalStatus,
} from "@amos/app-sdk";
import {
  APP_CONFIG,
  authenticateWriteRequest,
  ensureAppSchema,
  getDb,
} from "../../../lib/amos.ts";
import { approveQueuedItem, rejectQueuedItem } from "../../../lib/store.ts";

export async function GET(request: Request) {
  try {
    await ensureAppSchema();
    const { identity, demo } = await authenticateWriteRequest(request);
    const db = getDb();

    const url = new URL(request.url);
    const statusParam = url.searchParams.get("status") as ApprovalStatus | null;
    const approvals = await listApprovalRequests(db, identity.orgId, {
      status: statusParam ?? undefined,
    });

    return Response.json({
      ok: true,
      orgId: identity.orgId,
      storageMode: db.storageMode,
      ...(demo ? { demo: true } : {}),
      approvals,
    });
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
    const { identity, demo } = await authenticateWriteRequest(request);
    const db = getDb();

    const body = (await request.json()) as Record<string, unknown>;
    const result = await createApprovalRequest(db, {
      orgId: identity.orgId,
      tenantId: identity.tenantId,
      appSlug: APP_CONFIG.slug,
      title: String(body.title ?? ""),
      summary: String(body.summary ?? ""),
      actionType: String(body.actionType ?? "engagement_letter"),
      requestedBy: identity.email ?? identity.userId,
      targetRef: typeof body.targetRef === "string" ? body.targetRef : undefined,
      payload:
        body.payload && typeof body.payload === "object"
          ? (body.payload as Record<string, unknown>)
          : {},
    });

    return Response.json(
      {
        ok: true,
        ...(demo ? { demo: true } : {}),
        ...result,
      },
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
    const { identity, demo } = await authenticateWriteRequest(request);

    const body = (await request.json()) as Record<string, unknown>;
    const id = String(body.id ?? body.approvalId ?? "");
    const decision =
      body.decision === "denied" || body.decision === "deny" ? "denied" : "approved";
    const rationale = String(body.rationale ?? body.reason ?? "");
    const actor =
      typeof body.partnerName === "string" && body.partnerName.trim()
        ? body.partnerName.trim()
        : identity.email ?? identity.userId;

    if (decision === "approved") {
      const result = await approveQueuedItem({
        orgId: identity.orgId,
        approvalId: id,
        partnerName: actor,
        rationale,
      });
      return Response.json({
        ok: true,
        ...(demo ? { demo: true } : {}),
        approval: result.approvalRecord,
        displayApproval: result.approval,
        intake: result.intake,
        receipt: result.operationReceipt,
        feedbackSignal: result.feedbackSignal,
        forwarded: result.forwarded,
      });
    }

    const result = await rejectQueuedItem({
      orgId: identity.orgId,
      approvalId: id,
      partnerName: actor,
      reason: rationale,
    });
    return Response.json({
      ok: true,
      ...(demo ? { demo: true } : {}),
      approval: result.approvalRecord,
      displayApproval: result.approval,
      receipt: result.operationReceipt,
      feedbackSignal: result.feedbackSignal,
      forwarded: result.forwarded,
    });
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
