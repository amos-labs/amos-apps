import {
  AmosAuthError,
  jsonWithSession,
  resolveRequestSession,
} from "../../../lib/amos.ts";
import {
  CAMPAIGN_SEGMENTS,
  LEAD_SOURCES,
  LEAD_STAGES,
  getOrgFunnelSnapshot,
  patchLeadForOrg,
  upsertLeadForOrg,
} from "../../../lib/store.ts";
import type {
  CampaignSegment,
  LeadSource,
  LeadStage,
} from "../../../lib/types.ts";

export async function GET(
  request: Request = new Request("http://localhost:3000/api/leads")
): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);
    const url = new URL(request.url);
    const stageParam = url.searchParams.get("stage");
    const sourceParam = url.searchParams.get("source");
    const segmentParam = url.searchParams.get("segment");

    const stage =
      stageParam && LEAD_STAGES.includes(stageParam as LeadStage)
        ? (stageParam as LeadStage)
        : undefined;
    const source =
      sourceParam && LEAD_SOURCES.includes(sourceParam as LeadSource)
        ? (sourceParam as LeadSource)
        : undefined;
    const segment =
      segmentParam && CAMPAIGN_SEGMENTS.includes(segmentParam as CampaignSegment)
        ? (segmentParam as CampaignSegment)
        : undefined;

    const snapshot = await getOrgFunnelSnapshot(session.orgId, {
      stage,
      source,
      segment,
    });

    return jsonWithSession(
      {
        orgId: session.orgId,
        leads: snapshot.leads,
        metrics: snapshot.metrics,
        segments: snapshot.segments,
        receipts: snapshot.receipts,
      },
      session
    );
  } catch (err) {
    if (err instanceof AmosAuthError) {
      return err.toResponse();
    }
    throw err;
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return jsonWithSession(
        { error: "Invalid JSON payload." },
        session,
        { status: 400 }
      );
    }

    const name = typeof body.name === "string" ? body.name.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim() : "";
    const company = typeof body.company === "string" ? body.company.trim() : "";
    const value = Number(body.value ?? 0);

    if (!name || !email || !company) {
      return jsonWithSession(
        { error: "Fields 'name', 'email', and 'company' are required." },
        session,
        { status: 400 }
      );
    }
    if (!Number.isFinite(value) || value < 0) {
      return jsonWithSession(
        { error: "Field 'value' must be a non-negative number." },
        session,
        { status: 400 }
      );
    }

    const stage =
      typeof body.stage === "string" &&
      LEAD_STAGES.includes(body.stage as LeadStage)
        ? (body.stage as LeadStage)
        : "new";
    const source =
      typeof body.source === "string" &&
      LEAD_SOURCES.includes(body.source as LeadSource)
        ? (body.source as LeadSource)
        : "Organic";
    const notes = typeof body.notes === "string" ? body.notes : "";
    const actor =
      typeof body.actor === "string" && body.actor.trim()
        ? body.actor.trim()
        : session.actor;

    const result = await upsertLeadForOrg(
      session.orgId,
      {
        id: typeof body.id === "string" ? body.id : undefined,
        name,
        email,
        company,
        stage,
        value,
        source,
        notes,
      },
      actor
    );

    return jsonWithSession(
      {
        orgId: session.orgId,
        lead: result.lead,
        created: result.created,
        receipt: result.receipt,
        operationReceipt: result.receipt,
        metrics: result.metrics,
        segments: result.segments,
      },
      session,
      { status: result.created ? 201 : 200 }
    );
  } catch (err) {
    if (err instanceof AmosAuthError) {
      return err.toResponse();
    }
    throw err;
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return jsonWithSession(
        { error: "Invalid JSON payload." },
        session,
        { status: 400 }
      );
    }

    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) {
      return jsonWithSession(
        { error: "Field 'id' is required." },
        session,
        { status: 400 }
      );
    }

    const stage =
      typeof body.stage === "string" &&
      LEAD_STAGES.includes(body.stage as LeadStage)
        ? (body.stage as LeadStage)
        : undefined;
    const source =
      typeof body.source === "string" &&
      LEAD_SOURCES.includes(body.source as LeadSource)
        ? (body.source as LeadSource)
        : undefined;
    const advanceStage = Boolean(body.advanceStage);
    const value = body.value !== undefined ? Number(body.value) : undefined;
    const notes = typeof body.notes === "string" ? body.notes : undefined;
    const actor =
      typeof body.actor === "string" && body.actor.trim()
        ? body.actor.trim()
        : session.actor;

    const result = await patchLeadForOrg(
      session.orgId,
      { id, stage, advanceStage, value, source, notes },
      actor
    );

    if (!result) {
      return jsonWithSession(
        { error: `Lead '${id}' not found.` },
        session,
        { status: 404 }
      );
    }

    return jsonWithSession(
      {
        orgId: session.orgId,
        lead: result.lead,
        receipt: result.receipt,
        operationReceipt: result.receipt,
        metrics: result.metrics,
        segments: result.segments,
      },
      session
    );
  } catch (err) {
    if (err instanceof AmosAuthError) {
      return err.toResponse();
    }
    throw err;
  }
}
