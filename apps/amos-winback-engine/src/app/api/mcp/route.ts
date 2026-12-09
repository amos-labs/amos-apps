import {
  computeMondayScorecard,
  getSnapshot,
  queueMessageDraft,
} from "../../../lib/store.ts";
import type { Channel, OpportunityStatus, OpportunityType } from "../../../lib/types.ts";

const MCP_PROTOCOL_VERSION = "2024-11-05";

const MCP_TOOLS = [
  {
    name: "list_winback_candidates",
    description:
      "List completed jobs, 30-day dead quotes, and missed-call leads eligible for review requests, win-back offers, or instant text-back.",
    inputSchema: {
      type: "object",
      properties: {
        type: {
          type: "string",
          enum: ["completed_job", "dead_quote", "missed_call"],
          description: "Filter by opportunity pipeline queue.",
        },
        status: {
          type: "string",
          enum: ["new", "drafted", "sent", "won", "skipped"],
          description: "Optional workflow status filter.",
        },
        location: {
          type: "string",
          description: "Optional business location filter.",
        },
        min_age_days: {
          type: "number",
          description: "Optional minimum age in days (useful for 30+ day dead quotes).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "queue_review_request",
    description:
      "Draft a personalized 5-star Google review SMS or email for a completed job and enqueue it in the owner Human Approval Queue. Never auto-sends without owner approval.",
    inputSchema: {
      type: "object",
      properties: {
        opportunity_id: {
          type: "string",
          description: "ID of the completed_job opportunity (e.g., opp_job_101).",
        },
        channel: {
          type: "string",
          enum: ["sms", "email"],
          default: "sms",
          description: "Delivery channel for the drafted review request.",
        },
        google_review_url: {
          type: "string",
          description: "Optional override for the direct Google review link.",
        },
        custom_body: {
          type: "string",
          description: "Optional custom message text to stage for owner approval.",
        },
      },
      required: ["opportunity_id"],
      additionalProperties: false,
    },
  },
  {
    name: "queue_quote_winback",
    description:
      "Draft a personalized 30-day dead-quote win-back SMS or email offer and enqueue it in the owner Human Approval Queue. Never auto-sends without owner approval.",
    inputSchema: {
      type: "object",
      properties: {
        opportunity_id: {
          type: "string",
          description: "ID of the dead_quote opportunity (e.g., opp_quote_201).",
        },
        channel: {
          type: "string",
          enum: ["sms", "email"],
          default: "sms",
          description: "Delivery channel for the drafted win-back message.",
        },
        offer_summary: {
          type: "string",
          description: "Incentive or priority-slot offer to include in the win-back copy.",
        },
        custom_body: {
          type: "string",
          description: "Optional custom win-back copy to stage for owner approval.",
        },
      },
      required: ["opportunity_id"],
      additionalProperties: false,
    },
  },
  {
    name: "get_monday_scorecard",
    description:
      "Fetch the live Monday Pipeline Scorecard: reviews requested/won, dead quotes revived ($), missed calls saved, average text-back response speed, and messages awaiting owner approval.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
];

function jsonRpcError(
  id: string | number | null,
  code: number,
  message: string,
  status = 200
): Response {
  return Response.json(
    {
      jsonrpc: "2.0",
      id,
      error: { code, message },
    },
    { status }
  );
}

function jsonRpcResult(id: string | number | null, result: unknown): Response {
  return Response.json({
    jsonrpc: "2.0",
    id,
    result,
  });
}

export async function GET(): Promise<Response> {
  return Response.json({
    name: "amos-winback-engine",
    protocol: "mcp-jsonrpc-2.0",
    protocolVersion: MCP_PROTOCOL_VERSION,
    endpoint: "/api/mcp",
    tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
    governance:
      "All customer outreach tools only enqueue drafts into the Human Approval Queue; no external SMS or email fires without explicit owner approval.",
  });
}

export async function POST(request: Request): Promise<Response> {
  let payload: Record<string, unknown>;
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonRpcError(null, -32700, "Parse error: invalid JSON body", 400);
  }

  const id =
    typeof payload.id === "string" || typeof payload.id === "number"
      ? payload.id
      : null;

  if (payload.jsonrpc !== "2.0" || typeof payload.method !== "string") {
    return jsonRpcError(id, -32600, "Invalid Request: expected JSON-RPC 2.0 method", 400);
  }

  const method = payload.method;
  const params =
    payload.params && typeof payload.params === "object"
      ? (payload.params as Record<string, unknown>)
      : {};

  if (method === "initialize") {
    return jsonRpcResult(id, {
      protocolVersion: MCP_PROTOCOL_VERSION,
      serverInfo: {
        name: "amos-winback-engine",
        version: "1.0.0",
      },
      capabilities: {
        tools: {
          listChanged: false,
        },
      },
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
      return jsonRpcError(id, -32602, "Invalid params: missing tool name");
    }

    try {
      if (toolName === "list_winback_candidates") {
        const type =
          typeof args.type === "string" ? (args.type as OpportunityType) : undefined;
        const status =
          typeof args.status === "string"
            ? (args.status as OpportunityStatus)
            : undefined;
        const location = typeof args.location === "string" ? args.location : undefined;
        const minAgeDays =
          typeof args.min_age_days === "number" ? args.min_age_days : undefined;

        const snapshot = getSnapshot({ type, status, location, minAgeDays });
        const data = {
          count: snapshot.opportunities.length,
          candidates: snapshot.opportunities,
          pendingApprovalCount: snapshot.scorecard.messagesAwaitingApproval,
        };
        return jsonRpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
          structuredContent: data,
          isError: false,
        });
      }

      if (toolName === "queue_review_request") {
        const opportunityId =
          typeof args.opportunity_id === "string" ? args.opportunity_id : "";
        if (!opportunityId) {
          return jsonRpcError(
            id,
            -32602,
            "Invalid params: opportunity_id is required for queue_review_request"
          );
        }
        const channel: Channel = args.channel === "email" ? "email" : "sms";
        const queued = queueMessageDraft({
          opportunityId,
          channel,
          googleReviewUrl:
            typeof args.google_review_url === "string"
              ? args.google_review_url
              : undefined,
          body: typeof args.custom_body === "string" ? args.custom_body : undefined,
          requestedBy: "amos_mcp",
        });

        const data = {
          queued: true,
          requiresOwnerApproval: true,
          draft: queued.draft,
          receipt: queued.receipt,
          messagesAwaitingApproval: queued.scorecard.messagesAwaitingApproval,
        };

        return jsonRpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
          structuredContent: data,
          isError: false,
        });
      }

      if (toolName === "queue_quote_winback") {
        const opportunityId =
          typeof args.opportunity_id === "string" ? args.opportunity_id : "";
        if (!opportunityId) {
          return jsonRpcError(
            id,
            -32602,
            "Invalid params: opportunity_id is required for queue_quote_winback"
          );
        }
        const channel: Channel = args.channel === "email" ? "email" : "sms";
        const queued = queueMessageDraft({
          opportunityId,
          channel,
          offerSummary:
            typeof args.offer_summary === "string" ? args.offer_summary : undefined,
          body: typeof args.custom_body === "string" ? args.custom_body : undefined,
          requestedBy: "amos_mcp",
        });

        const data = {
          queued: true,
          requiresOwnerApproval: true,
          draft: queued.draft,
          receipt: queued.receipt,
          messagesAwaitingApproval: queued.scorecard.messagesAwaitingApproval,
        };

        return jsonRpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
          structuredContent: data,
          isError: false,
        });
      }

      if (toolName === "get_monday_scorecard") {
        const scorecard = computeMondayScorecard();
        return jsonRpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(scorecard, null, 2) }],
          structuredContent: scorecard,
          isError: false,
        });
      }

      return jsonRpcError(id, -32601, `Unknown MCP tool: ${toolName}`);
    } catch (error) {
      return jsonRpcError(
        id,
        -32602,
        error instanceof Error ? error.message : "Tool execution failed"
      );
    }
  }

  return jsonRpcError(id, -32601, `Method not found: ${method}`);
}
