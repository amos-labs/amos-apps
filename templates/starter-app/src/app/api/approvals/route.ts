import {
  AmosAuthError,
  createApprovalRequest,
  listApprovalRequests,
  requireEntitlement,
  resolveApprovalRequest,
  verifyAmosRequest,
  type ApprovalStatus,
} from "@amos/app-sdk";
import { APP_CONFIG, db, ensureAppSchema } from "../../../lib/amos.ts";

function isJsonObject(
  v: unknown
): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

async function parseJsonObject(request: Request): Promise<Record<string, unknown>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new Response(
      JSON.stringify({ ok: false, error: "Request body must be valid JSON" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }
  if (!isJsonObject(raw)) {
    throw new Response(
      JSON.stringify({ ok: false, error: "Request body must be a JSON object" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }
  return raw;
}

export async function GET(request: Request) {
  try {
    await ensureAppSchema();
    const identity = await verifyAmosRequest(request);
    const ent = requireEntitlement(identity, "app.access");

    const url = new URL(request.url);
    const statusParam = url.searchParams.get("status") as ApprovalStatus | null;
    const approvals = await listApprovalRequests(db, identity.orgId, {
      status: statusParam ?? undefined,
    });

    return Response.json({
      ok: true,
      orgId: identity.orgId,
      storageMode: db.storageMode,
      ...(ent.demo ? { demo: true } : {}),
      approvals,
    });
  } catch (err) {
    if (err instanceof AmosAuthError) return err.toResponse();
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to list approvals" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    await ensureAppSchema();
    const identity = await verifyAmosRequest(request);
    const ent = requireEntitlement(identity, "app.access");

    const body = await parseJsonObject(request);
    const result = await createApprovalRequest(db, {
      orgId: identity.orgId,
      tenantId: identity.tenantId,
      appSlug: APP_CONFIG.slug,
      title: String(body.title ?? ""),
      summary: String(body.summary ?? ""),
      actionType: String(body.actionType ?? ""),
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
        ...(ent.demo ? { demo: true } : {}),
        ...result,
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof Response) return err;
    if (err instanceof AmosAuthError) return err.toResponse();
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to create approval" },
      { status: 400 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    await ensureAppSchema();
    const identity = await verifyAmosRequest(request);
    const ent = requireEntitlement(identity, "app.access");

    const body = await parseJsonObject(request);
    const id = String(body.id ?? "");
    let decision: "approved" | "denied";
    switch (body.decision) {
      case "approve":
      case "approved":
        decision = "approved";
        break;
      case "deny":
      case "denied":
      case "reject":
      case "rejected":
        decision = "denied";
        break;
      default:
        return Response.json(
          { ok: false, error: "decision must be one of: approve, approved, deny, denied, reject, rejected" },
          { status: 400 }
        );
    }
    const rationale = String(body.rationale ?? "");

    const result = await resolveApprovalRequest(
      db,
      id,
      decision,
      identity.email ?? identity.userId,
      rationale,
      { orgId: identity.orgId }
    );

    return Response.json({
      ok: true,
      ...(ent.demo ? { demo: true } : {}),
      ...result,
    });
  } catch (err) {
    if (err instanceof Response) return err;
    if (err instanceof AmosAuthError) return err.toResponse();
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to resolve approval" },
      { status: 400 }
    );
  }
}
