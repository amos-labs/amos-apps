import {
  createMcpHandler,
  extractForwardAuthHeaders,
  type AmosDb,
  type McpToolContext,
} from "@amos/app-sdk";
import {
  APP_NAME,
  APP_SLUG,
  APP_VERSION,
  getDb,
  resolveRequestSession,
} from "../../../lib/amos.ts";
import {
  CAMPAIGN_SEGMENTS,
  LEAD_SOURCES,
  LEAD_STAGES,
  draftCampaignForOrg,
  getOrgFunnelSnapshot,
  listLeadsForOrg,
  upsertLeadForOrg,
} from "../../../lib/store.ts";
import type {
  CampaignSegment,
  LeadSource,
  LeadStage,
} from "../../../lib/types.ts";

const dynamicDb: AmosDb = {
  get storageMode() {
    return getDb().storageMode;
  },
  get databaseConfigured() {
    return getDb().databaseConfigured;
  },
  get fallbackFilePath() {
    return getDb().fallbackFilePath;
  },
  ensureSchema(customSql?: string) {
    return getDb().ensureSchema(customSql);
  },
  withOrg(orgId, fn) {
    return getDb().withOrg(orgId, fn);
  },
  query(text, params) {
    return getDb().query(text, params);
  },
  health(meta) {
    return getDb().health(meta);
  },
  close() {
    return getDb().close();
  },
};

async function resolveMcpReadOrgId(ctx: McpToolContext): Promise<string> {
  if (ctx.identity) {
    return ctx.identity.orgId;
  }
  const session = await resolveRequestSession(ctx.request);
  return session.orgId;
}

const mcpHandler = createMcpHandler({
  appName: APP_NAME,
  appSlug: APP_SLUG,
  version: APP_VERSION,
  endpoint: "/api/mcp",
  db: dynamicDb,
  auth: {
    defaultEntitlement: "app.access",
    requireAuthForReads: false,
    allowSandboxHeader: true,
  },
  tools: [
    {
      name: "list_leads",
      description:
        "List CRM leads from AMOS CRM & Marketing Funnel with optional filtering by stage, attribution source, or nurture segment.",
      access: "read",
      scopeClassification: "read_only",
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
      async handler(args: Record<string, unknown>, ctx) {
        const orgId = await resolveMcpReadOrgId(ctx);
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

        const leads = await listLeadsForOrg(orgId, { stage, source, segment });
        return {
          orgId,
          count: leads.length,
          filters: {
            stage: stage ?? null,
            source: source ?? null,
            segment: segment ?? null,
          },
          leads,
        };
      },
    },
    {
      name: "upsert_lead",
      description:
        "Create a new lead or update an existing lead matched by id or email. Automatically logs a canonical SHA-256 OperationReceipt v2 and links Stripe Connect attribution when moved to 'won'.",
      access: "write",
      scopeClassification: "data_modifying",
      guardrails: ["CRM_WRITE_AUDIT", "STRIPE_ATTRIBUTION_SYNC"],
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
      async handler(args: Record<string, unknown>, ctx) {
        const orgId = ctx.identity!.orgId;
        const actor = ctx.identity?.email ?? ctx.identity?.userId ?? "mcp:agent";

        const name = typeof args.name === "string" ? args.name.trim() : "";
        const email = typeof args.email === "string" ? args.email.trim() : "";
        const company =
          typeof args.company === "string" ? args.company.trim() : "";
        const value = Number(args.value ?? NaN);

        if (!name || !email || !company || !Number.isFinite(value) || value < 0) {
          throw new Error(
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

        const result = await upsertLeadForOrg(
          orgId,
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
          actor
        );

        return {
          orgId,
          created: result.created,
          lead: result.lead,
          operationReceipt: result.receipt,
        };
      },
    },
    {
      name: "draft_campaign",
      description:
        "Draft an email or nurture campaign to a CRM segment (all_leads, quiet_30d, proposals_open). GOVERNANCE RAIL: Every drafted campaign is ALWAYS parked in 'pending_approval' inside amos_approval_queue for explicit human approval — AI agents cannot send unapproved blasts.",
      access: "write",
      scopeClassification: "relay_mutating",
      guardrails: ["SES_APPROVAL_GATE_V1", "no_unapproved_blasts"],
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
            description:
              "Verified SES sending domain (defaults to mail.amoslabs.com).",
          },
        },
        additionalProperties: false,
      },
      async handler(args: Record<string, unknown>, ctx) {
        const orgId = ctx.identity!.orgId;
        const actor = ctx.identity?.email ?? ctx.identity?.userId ?? "mcp:agent";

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
          throw new Error(
            `Invalid params for draft_campaign: 'name', 'subject', 'bodyPreview', and 'segment' (${CAMPAIGN_SEGMENTS.join(
              " | "
            )}) are required.`
          );
        }

        const result = await draftCampaignForOrg(
          orgId,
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
          {
            actor,
            tenantId: ctx.identity?.tenantId ?? orgId,
            authHeaders: extractForwardAuthHeaders(ctx.request),
          }
        );

        return {
          orgId,
          campaign: result.campaign,
          approval: result.approval,
          queuedForApproval: true,
          autonomousDispatchBlocked: true,
          governance_notice:
            "Campaign parked in pending_approval inside amos_approval_queue. Explicit human approval (with optional Edit-before-Approve) is required before SES dispatch.",
        };
      },
    },
    {
      name: "get_funnel_metrics",
      description:
        "Return real-time funnel pipeline value, stage breakdown, first-party Stripe Connect revenue attribution by source, win rate, and pending human approval counts.",
      access: "read",
      scopeClassification: "read_only",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      async handler(_args, ctx) {
        const orgId = await resolveMcpReadOrgId(ctx);
        const snapshot = await getOrgFunnelSnapshot(orgId);
        return {
          orgId,
          metrics: snapshot.metrics,
          segments: snapshot.segments,
        };
      },
    },
  ],
});

export const GET = mcpHandler.GET;
export const POST = mcpHandler.POST;
