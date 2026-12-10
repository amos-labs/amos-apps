import {
  createMcpHandler,
  extractForwardAuthHeaders,
  resolveAmosSession,
  type McpToolContext,
} from "@amos/app-sdk";
import {
  APP_NAME,
  APP_SLUG,
  APP_VERSION,
  dynamicDb,
  ensureAppSchema,
} from "../../../lib/amos.ts";
import {
  computeMondayScorecard,
  getSnapshot,
  queueMessageDraft,
} from "../../../lib/store.ts";
import type {
  Channel,
  OpportunityStatus,
  OpportunityType,
} from "../../../lib/types.ts";

async function resolveMcpReadOrgId(ctx: McpToolContext): Promise<string> {
  await ensureAppSchema();
  if (ctx.identity) {
    return ctx.identity.orgId;
  }
  const hasCookieOrSandboxHeader = Boolean(
    ctx.request.headers.get("cookie") ||
      ctx.request.headers.get("x-amos-sandbox-session")
  );
  if (!hasCookieOrSandboxHeader && process.env.AMOS_DEMO_MODE === "1") {
    return "org_demo_sandbox";
  }
  const session = await resolveAmosSession(ctx.request);
  return session.orgId;
}

const mcpHandler = createMcpHandler({
  appName: APP_NAME,
  appSlug: APP_SLUG,
  version: APP_VERSION,
  endpoint: "/api/mcp",
  db: dynamicDb,
  auth: {
    allowSandboxHeader: true,
    defaultEntitlement: "app.access",
  },
  instructions:
    "Governed AMOS MCP server for Review, Quote & Missed-Call Win-Back Engine. Write tools enqueue outreach drafts into the owner Human Approval Queue (never auto-sending externally) and emit canonical OperationReceipt v2 records.",
  tools: [
    {
      name: "list_winback_candidates",
      description:
        "List completed jobs, 30-day dead quotes, and missed-call leads eligible for review requests, win-back offers, or instant text-back.",
      access: "read",
      scopeClassification: "read_only",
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
            description:
              "Optional minimum age in days (useful for 30+ day dead quotes).",
          },
        },
        additionalProperties: false,
      },
      handler: async (args: Record<string, unknown>, ctx) => {
        const orgId = await resolveMcpReadOrgId(ctx);
        const type =
          typeof args.type === "string"
            ? (args.type as OpportunityType)
            : undefined;
        const status =
          typeof args.status === "string"
            ? (args.status as OpportunityStatus)
            : undefined;
        const location =
          typeof args.location === "string" ? args.location : undefined;
        const minAgeDays =
          typeof args.min_age_days === "number" ? args.min_age_days : undefined;

        const snapshot = await getSnapshot(orgId, {
          type,
          status,
          location,
          minAgeDays,
        });
        return {
          count: snapshot.opportunities.length,
          candidates: snapshot.opportunities,
          pendingApprovalCount: snapshot.scorecard.messagesAwaitingApproval,
        };
      },
    },
    {
      name: "queue_review_request",
      description:
        "Draft a personalized 5-star Google review SMS or email for a completed job and enqueue it in the owner Human Approval Queue. Never auto-sends without owner approval.",
      access: "write",
      scopeClassification: "relay_mutating",
      guardrails: ["owner_approval_required", "no_autonomous_send"],
      inputSchema: {
        type: "object",
        properties: {
          opportunity_id: {
            type: "string",
            description:
              "ID of the completed_job opportunity (e.g., opp_job_101).",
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
            description:
              "Optional custom message text to stage for owner approval.",
          },
        },
        required: ["opportunity_id"],
        additionalProperties: false,
      },
      handler: async (args: Record<string, unknown>, ctx) => {
        await ensureAppSchema();
        const opportunityId =
          typeof args.opportunity_id === "string"
            ? args.opportunity_id.trim()
            : "";
        if (!opportunityId) {
          throw new Error(
            "Invalid params: opportunity_id is required for queue_review_request"
          );
        }
        const identity = ctx.identity!;
        const channel: Channel = args.channel === "email" ? "email" : "sms";
        const queued = await queueMessageDraft(
          {
            orgId: identity.orgId,
            tenantId: identity.tenantId,
            actor: identity.email ?? identity.userId,
            authHeaders: extractForwardAuthHeaders(ctx.request),
          },
          {
            opportunityId,
            channel,
            googleReviewUrl:
              typeof args.google_review_url === "string"
                ? args.google_review_url
                : undefined,
            body:
              typeof args.custom_body === "string"
                ? args.custom_body
                : undefined,
            requestedBy: "amos_mcp",
          }
        );

        return {
          queued: true,
          requiresOwnerApproval: true,
          autonomousDispatchBlocked: true,
          approvalId: queued.approval.id,
          draft: queued.draft,
          messagesAwaitingApproval: queued.scorecard.messagesAwaitingApproval,
        };
      },
    },
    {
      name: "queue_quote_winback",
      description:
        "Draft a personalized 30-day dead-quote win-back SMS or email offer and enqueue it in the owner Human Approval Queue. Never auto-sends without owner approval.",
      access: "write",
      scopeClassification: "relay_mutating",
      guardrails: ["owner_approval_required", "no_autonomous_send"],
      inputSchema: {
        type: "object",
        properties: {
          opportunity_id: {
            type: "string",
            description:
              "ID of the dead_quote opportunity (e.g., opp_quote_201).",
          },
          channel: {
            type: "string",
            enum: ["sms", "email"],
            default: "sms",
            description: "Delivery channel for the drafted win-back message.",
          },
          offer_summary: {
            type: "string",
            description:
              "Incentive or priority-slot offer to include in the win-back copy.",
          },
          custom_body: {
            type: "string",
            description:
              "Optional custom win-back copy to stage for owner approval.",
          },
        },
        required: ["opportunity_id"],
        additionalProperties: false,
      },
      handler: async (args: Record<string, unknown>, ctx) => {
        await ensureAppSchema();
        const opportunityId =
          typeof args.opportunity_id === "string"
            ? args.opportunity_id.trim()
            : "";
        if (!opportunityId) {
          throw new Error(
            "Invalid params: opportunity_id is required for queue_quote_winback"
          );
        }
        const identity = ctx.identity!;
        const channel: Channel = args.channel === "email" ? "email" : "sms";
        const queued = await queueMessageDraft(
          {
            orgId: identity.orgId,
            tenantId: identity.tenantId,
            actor: identity.email ?? identity.userId,
            authHeaders: extractForwardAuthHeaders(ctx.request),
          },
          {
            opportunityId,
            channel,
            offerSummary:
              typeof args.offer_summary === "string"
                ? args.offer_summary
                : undefined,
            body:
              typeof args.custom_body === "string"
                ? args.custom_body
                : undefined,
            requestedBy: "amos_mcp",
          }
        );

        return {
          queued: true,
          requiresOwnerApproval: true,
          autonomousDispatchBlocked: true,
          approvalId: queued.approval.id,
          draft: queued.draft,
          messagesAwaitingApproval: queued.scorecard.messagesAwaitingApproval,
        };
      },
    },
    {
      name: "get_monday_scorecard",
      description:
        "Fetch the live Monday Pipeline Scorecard: reviews requested/won, dead quotes revived ($), missed calls saved, average text-back response speed, and messages awaiting owner approval.",
      access: "read",
      scopeClassification: "read_only",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      handler: async (_args: Record<string, unknown>, ctx) => {
        const orgId = await resolveMcpReadOrgId(ctx);
        return computeMondayScorecard(orgId);
      },
    },
  ],
});

function normalizeSandboxHeaderRequest(request: Request): Request {
  const rawSandbox = request.headers.get("x-amos-sandbox");
  const rawSession = request.headers.get("x-amos-sandbox-session");
  if (
    rawSandbox &&
    rawSandbox !== "0" &&
    rawSandbox.toLowerCase() !== "false" &&
    !rawSession
  ) {
    const headers = new Headers(request.headers);
    const sid = /^[A-Za-z0-9_-]{8,64}$/.test(rawSandbox)
      ? rawSandbox
      : "mcp_sandbox_default";
    headers.set("x-amos-sandbox-session", sid);
    return new Request(request.url, {
      method: request.method,
      headers,
      body: request.body,
      // @ts-expect-error duplex required by Node Request when streaming body
      duplex: "half",
    });
  }
  return request;
}

export async function GET(request?: Request): Promise<Response> {
  return mcpHandler.GET(request);
}

export async function POST(request: Request): Promise<Response> {
  return mcpHandler.POST(normalizeSandboxHeaderRequest(request));
}
