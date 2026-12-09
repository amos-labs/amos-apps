import {
  CAMPAIGN_SEGMENTS,
  LEAD_SOURCES,
  LEAD_STAGES,
  getFunnelMetrics,
  getSegmentsSummary,
  listLeads,
  listReceipts,
  patchLead,
  upsertLead,
} from "../../../lib/store.ts";
import type {
  CampaignSegment,
  LeadSource,
  LeadStage,
} from "../../../lib/types.ts";

export async function GET(request: Request): Promise<Response> {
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

  return Response.json({
    leads: listLeads({ stage, source, segment }),
    metrics: getFunnelMetrics(),
    segments: getSegmentsSummary(),
    receipts: listReceipts(),
  });
}

export async function POST(request: Request): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim() : "";
  const company = typeof body.company === "string" ? body.company.trim() : "";
  const value = Number(body.value ?? 0);

  if (!name || !email || !company) {
    return Response.json(
      { error: "Fields 'name', 'email', and 'company' are required." },
      { status: 400 }
    );
  }
  if (!Number.isFinite(value) || value < 0) {
    return Response.json(
      { error: "Field 'value' must be a non-negative number." },
      { status: 400 }
    );
  }

  const stage =
    typeof body.stage === "string" && LEAD_STAGES.includes(body.stage as LeadStage)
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
      : "human:operator";

  const { lead, created, receipt } = upsertLead(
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

  return Response.json(
    {
      lead,
      created,
      receipt,
      metrics: getFunnelMetrics(),
      segments: getSegmentsSummary(),
    },
    { status: created ? 201 : 200 }
  );
}

export async function PATCH(request: Request): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!id) {
    return Response.json({ error: "Field 'id' is required." }, { status: 400 });
  }

  const stage =
    typeof body.stage === "string" && LEAD_STAGES.includes(body.stage as LeadStage)
      ? (body.stage as LeadStage)
      : undefined;
  const source =
    typeof body.source === "string" &&
    LEAD_SOURCES.includes(body.source as LeadSource)
      ? (body.source as LeadSource)
      : undefined;
  const advanceStage = Boolean(body.advanceStage);
  const value =
    body.value !== undefined ? Number(body.value) : undefined;
  const notes = typeof body.notes === "string" ? body.notes : undefined;
  const actor =
    typeof body.actor === "string" && body.actor.trim()
      ? body.actor.trim()
      : "human:operator";

  const result = patchLead(
    { id, stage, advanceStage, value, source, notes },
    actor
  );

  if (!result) {
    return Response.json(
      { error: `Lead '${id}' not found.` },
      { status: 404 }
    );
  }

  return Response.json({
    lead: result.lead,
    receipt: result.receipt,
    metrics: getFunnelMetrics(),
    segments: getSegmentsSummary(),
  });
}
