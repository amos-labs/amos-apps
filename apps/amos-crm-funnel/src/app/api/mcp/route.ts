import {
  CAMPAIGN_SEGMENTS,
  LEAD_SOURCES,
  LEAD_STAGES,
  addReceipt,
  draftCampaign,
  getFunnelMetrics,
  getSegmentsSummary,
  listLeads,
  upsertLead,
} from "../../../lib/store.ts";
import type {
  CampaignSegment,
  LeadSource,
  LeadStage,
} from "../../../lib/types.ts";

const SERVER_INFO = {
  name: "amos-crm-funnel",
  version: "1.0.0",
};

const MCP_TOOLS = [
  {
    name: "list_leads",
    description:
      "List CRM leads from AMOS CRM & Marketing Funnel with optional filtering by stage, attribution source, or nurture segment.",
    inputSchema: {
      type: "object",
      properties: {
        stage: {
          type: "string",
          enum: LEAD_STAGES,
          description: "Filter leads by pipeline stage.",
        },
        source: {
          type: "string",
          enum: LEAD_SOURCES,
          description: "Filter leads by first-party attribution source.",
        },
        segment: {
          type: "string",
          enum: CAMPAIGN_SEGMENTS,
          description:
            "Filter leads by campaign segment (all_leads, quiet_30d, proposals_open).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "upsert_lead",
    description:
      "Create a new lead or update an existing lead matched by id or email. Automatically logs an AMOS governance audit receipt and links Stripe Connect attribution when moved to 'won'.",
    inputSchema: {
      type: "object",
      required: ["name", "email", "company", "value"],
      properties: {
        id: { type: "string", description: "Optional existing lead ID." },
        name: { type: "string", description: "Contact full name." },
        email: { type: "string", description: "Contact work email address." },
        company: { type: "string", description: "Company or account name." },
        stage: {
          type: "string",
          enum: LEAD_STAGES,
          description: "Pipeline stage (defaults to 'new').",
        },
        value: {
          type: "number",
          minimum: 0,
          description: "Estimated deal or MRR value in USD.",
        },
        source: {
          type: "string",
          enum: LEAD_SOURCES,
          description: "First-party attribution source tag.",
        },
        notes: {
          type: "string",
          description: "Operator or agent notes on deal context.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "draft_campaign",
    description:
      "Draft an email or nurture campaign to a CRM segment (all_leads, quiet_30d, proposals_open). GOVERNANCE RAIL: Every drafted campaign is ALWAYS parked in 'pending_approval' for explicit human approval — AI agents cannot send unapproved blasts.",
    inputSchema: {
      type: "object",
      required: ["name", "subject", "bodyPreview", "segment"],
      properties: {
        name: { type: "string", description: "Internal campaign name." },
        subject: { type: "string", description: "Email subject line." },
        bodyPreview: {
          type: "string",
          description: "Email copy / nurture message body.",
        },
        segment: {
          type: "string",
          enum: CAMPAIGN_SEGMENTS,
          description: "Target lead segment.",
        },
        senderDomain: {
          type: "string",
          description: "Verified SES sending domain (defaults to mail.amoslabs.com).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_funnel_metrics",
    description:
      "Return real-time funnel pipeline value, stage breakdown, first-party Stripe Connect revenue attribution by source, win rate, and pending human approval counts.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
];

function jsonRpcResult(id: unknown, result: unknown): Response {
  return Response.json({
    jsonrpc: "2.0",
    id: id ?? null,
    result,
  });
}

function jsonRpcError(
  id: unknown,
  code: number,
  message: string,
  status = 200
): Response {
  return Response.json(
    {
      jsonrpc: "2.0",
      id: id ?? null,
      error: { code, message },
    },
    { status }
  );
}

function toolContent(payload: unknown, isError = false) {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(payload, null, 2),
      },
    ],
    structuredContent: payload,
    ...(isError ? { isError: true } : {}),
  };
}

export async function GET(): Promise<Response> {
  return Response.json({
    protocol: "model-context-protocol",
    transport: "json-rpc-2.0-http",
    endpoint: "/api/mcp",
    serverInfo: SERVER_INFO,
    tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
  });
}

export async function POST(request: Request): Promise<Response> {
  let rpc: Record<string, unknown>;
  try {
    rpc = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonRpcError(null, -32700, "Parse error: invalid JSON body.", 400);
  }

  if (
    !rpc ||
    typeof rpc !== "object" ||
    rpc.jsonrpc !== "2.0" ||
    typeof rpc.method !== "string"
  ) {
    return jsonRpcError(
      rpc?.id ?? null,
      -32600,
      "Invalid Request: expected JSON-RPC 2.0 object with 'method'.",
      400
    );
  }

  const id = rpc.id ?? null;
  const method = rpc.method;
  const params =
    rpc.params && typeof rpc.params === "object"
      ? (rpc.params as Record<string, unknown>)
      : {};

  if (method === "initialize") {
    return jsonRpcResult(id, {
      protocolVersion: "2024-11-05",
      capabilities: {
        tools: { listChanged: false },
      },
      serverInfo: SERVER_INFO,
    });
  }

  if (method === "notifications/initialized" || method === "ping") {
    return jsonRpcResult(id, {});
  }

  if (method === "tools/list") {
    return jsonRpcResult(id, { tools: MCP_TOOLS });
  }

  if (method === "tools/call") {
    const toolName = typeof params.name === "string" ? params.name : "";
    const args =
      params.arguments && typeof params.arguments === "object"
        ? (params.arguments as Record<string, unknown>)
        : {};

    if (!toolName) {
      return jsonRpcError(
        id,
        -32602,
        "Invalid params: 'name' is required for tools/call."
      );
    }

    if (toolName === "list_leads") {
      const stage =
        typeof args.stage === "string" &&
        LEAD_STAGES.includes(args.stage as LeadStage)
          ? (args.stage as LeadStage)
          : undefined;
      const source =
        typeof args.source === "string" &&
        LEAD_SOURCES.includes(args.source as LeadSource)
          ? (args.source as LeadSource)
          : undefined;
      const segment =
        typeof args.segment === "string" &&
        CAMPAIGN_SEGMENTS.includes(args.segment as CampaignSegment)
          ? (args.segment as CampaignSegment)
          : undefined;

      const leads = listLeads({ stage, source, segment });
      return jsonRpcResult(
        id,
        toolContent({
          count: leads.length,
          filters: { stage: stage ?? null, source: source ?? null, segment: segment ?? null },
          leads,
        })
      );
    }

    if (toolName === "upsert_lead") {
      const name = typeof args.name === "string" ? args.name.trim() : "";
      const email = typeof args.email === "string" ? args.email.trim() : "";
      const company =
        typeof args.company === "string" ? args.company.trim() : "";
      const value = Number(args.value ?? NaN);

      if (!name || !email || !company || !Number.isFinite(value) || value < 0) {
        return jsonRpcError(
          id,
          -32602,
          "Invalid params for upsert_lead: 'name', 'email', 'company', and non-negative 'value' are required."
        );
      }

      const stage =
        typeof args.stage === "string" &&
        LEAD_STAGES.includes(args.stage as LeadStage)
          ? (args.stage as LeadStage)
          : undefined;
      const source =
        typeof args.source === "string" &&
        LEAD_SOURCES.includes(args.source as LeadSource)
          ? (args.source as LeadSource)
          : undefined;
      const notes = typeof args.notes === "string" ? args.notes : undefined;

      const { lead, created, receipt } = upsertLead(
        {
          id: typeof args.id === "string" ? args.id : undefined,
          name,
          email,
          company,
          stage,
          value,
          source,
          notes,
        },
        "mcp:agent"
      );

      return jsonRpcResult(
        id,
        toolContent({
          created,
          lead,
          receipt,
        })
      );
    }

    if (toolName === "draft_campaign") {
      const name = typeof args.name === "string" ? args.name.trim() : "";
      const subject =
        typeof args.subject === "string" ? args.subject.trim() : "";
      const bodyPreview =
        typeof args.bodyPreview === "string" ? args.bodyPreview.trim() : "";
      const segment =
        typeof args.segment === "string" ? args.segment.trim() : "";

      if (
        !name ||
        !subject ||
        !bodyPreview ||
        !CAMPAIGN_SEGMENTS.includes(segment as CampaignSegment)
      ) {
        return jsonRpcError(
          id,
          -32602,
          `Invalid params for draft_campaign: 'name', 'subject', 'bodyPreview', and 'segment' (${CAMPAIGN_SEGMENTS.join(
            " | "
          )}) are required.`
        );
      }

      const { campaign, receipt } = draftCampaign(
        {
          name,
          subject,
          bodyPreview,
          segment: segment as CampaignSegment,
          senderDomain:
            typeof args.senderDomain === "string"
              ? args.senderDomain
              : undefined,
          createdBy: "ai_agent",
        },
        "mcp:agent"
      );

      return jsonRpcResult(
        id,
        toolContent({
          campaign,
          receipt,
          governance_notice:
            "Campaign parked in pending_approval. Explicit human approval in the AMOS Approval Queue is required before SES dispatch.",
        })
      );
    }

    if (toolName === "get_funnel_metrics") {
      const metrics = getFunnelMetrics();
      const segments = getSegmentsSummary();
      addReceipt({
        action: "mcp.tool_called",
        actor: "mcp:agent",
        targetId: "funnel_metrics",
        summary: `MCP client queried funnel metrics ($${metrics.wonMrr.toLocaleString()} MRR, ${metrics.pendingApprovals} pending approvals).`,
        policy: "MCP_READ_AUDIT",
        status: "logged",
      });
      return jsonRpcResult(id, toolContent({ metrics, segments }));
    }

    return jsonRpcError(id, -32601, `Unknown MCP tool '${toolName}'.`);
  }

  return jsonRpcError(id, -32601, `Method '${method}' not found.`);
}
