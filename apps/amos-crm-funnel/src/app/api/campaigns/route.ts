import {
  CAMPAIGN_SEGMENTS,
  draftCampaign,
  getFunnelMetrics,
  getSegmentsSummary,
  listCampaigns,
  listReceipts,
  reviewCampaign,
} from "../../../lib/store.ts";
import type { CampaignSegment } from "../../../lib/types.ts";

export async function GET(): Promise<Response> {
  return Response.json({
    campaigns: listCampaigns(),
    segments: getSegmentsSummary(),
    metrics: getFunnelMetrics(),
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
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const bodyPreview =
    typeof body.bodyPreview === "string" ? body.bodyPreview.trim() : "";
  const segmentRaw =
    typeof body.segment === "string" ? body.segment.trim() : "";

  if (!name || !subject || !bodyPreview) {
    return Response.json(
      { error: "Fields 'name', 'subject', and 'bodyPreview' are required." },
      { status: 400 }
    );
  }

  if (!CAMPAIGN_SEGMENTS.includes(segmentRaw as CampaignSegment)) {
    return Response.json(
      {
        error: `Field 'segment' must be one of: ${CAMPAIGN_SEGMENTS.join(", ")}.`,
      },
      { status: 400 }
    );
  }

  const createdBy =
    body.createdBy === "ai_agent" ? "ai_agent" : "human_operator";
  const senderDomain =
    typeof body.senderDomain === "string" ? body.senderDomain : undefined;
  const actor =
    typeof body.actor === "string" && body.actor.trim()
      ? body.actor.trim()
      : undefined;

  const { campaign, receipt } = draftCampaign(
    {
      name,
      subject,
      bodyPreview,
      segment: segmentRaw as CampaignSegment,
      senderDomain,
      createdBy,
    },
    actor
  );

  return Response.json(
    {
      campaign,
      receipt,
      metrics: getFunnelMetrics(),
      segments: getSegmentsSummary(),
    },
    { status: 201 }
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
  const action =
    body.action === "approve" || body.action === "reject" ? body.action : null;

  if (!id || !action) {
    return Response.json(
      { error: "Fields 'id' and 'action' ('approve' | 'reject') are required." },
      { status: 400 }
    );
  }

  const approvedBy =
    typeof body.approvedBy === "string" && body.approvedBy.trim()
      ? body.approvedBy.trim()
      : "human:operator";

  const result = reviewCampaign({ id, action, approvedBy });
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: result.code });
  }

  return Response.json({
    campaign: result.campaign,
    receipt: result.receipt,
    metrics: getFunnelMetrics(),
  });
}
