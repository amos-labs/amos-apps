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
  addSolicitation,
  collectNoticeEvidence,
  getWorkspaceState,
  queueGoNoGoBrief,
  type Jurisdiction,
} from "../../../lib/store.ts";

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
    "Governed AMOS MCP server for RFP Opportunity Radar & Bid-Prep Desk. Write tools require valid AMOS identity + active entitlement (or explicit sandbox header), emit canonical OperationReceipt v2 records, and always park Go/No-Go briefs in pending_approval.",
  tools: [
    {
      name: "list_rfp_opportunities",
      description:
        "List tracked federal, state, municipal, county, and regional RFP opportunities with NAICS codes, fit scores, amendment alerts, evidence readiness, and current workspace KPIs. Mirrors AMOS rfp_opportunity_monitor telemetry.",
      access: "read",
      scopeClassification: "read_only",
      inputSchema: {
        type: "object",
        properties: {
          jurisdiction: {
            type: "string",
            enum: ["all", "federal", "state", "municipal", "county", "regional"],
            description: "Optional jurisdiction filter.",
          },
          min_fit_score: {
            type: "number",
            minimum: 0,
            maximum: 100,
            description: "Optional minimum fit score threshold (0-100).",
          },
          stage: {
            type: "string",
            enum: [
              "all",
              "discovered",
              "monitoring",
              "evidence_ready",
              "brief_pending_approval",
              "bid_dispatched",
              "archived_no_go",
            ],
            description: "Optional capture stage filter.",
          },
          only_with_amendments: {
            type: "boolean",
            description:
              "When true, returns only solicitations with unreviewed amendments.",
          },
        },
        additionalProperties: false,
      },
      handler: async (args: Record<string, unknown>, ctx) => {
        const orgId = await resolveMcpReadOrgId(ctx);
        const state = await getWorkspaceState(orgId, {
          jurisdiction:
            typeof args.jurisdiction === "string"
              ? args.jurisdiction
              : undefined,
          minFit:
            typeof args.min_fit_score === "number"
              ? args.min_fit_score
              : undefined,
          stage: typeof args.stage === "string" ? args.stage : undefined,
          onlyAmendments: args.only_with_amendments === true,
        });
        return {
          count: state.rfps.length,
          kpis: state.kpis,
          opportunities: state.rfps,
        };
      },
    },
    {
      name: "track_rfp_notice",
      description:
        "Register a new SAM.gov, state, municipal, or county RFP solicitation into the radar board for deterministic amendment monitoring and evidence collection.",
      access: "write",
      scopeClassification: "data_modifying",
      guardrails: ["deterministic_rfp_tracking"],
      inputSchema: {
        type: "object",
        required: ["title", "agency", "naics_code", "estimated_value_usd"],
        properties: {
          title: {
            type: "string",
            description: "Official solicitation title.",
          },
          agency: {
            type: "string",
            description:
              "Issuing government agency or municipal department.",
          },
          notice_id: {
            type: "string",
            description: "Portal solicitation / notice identifier.",
          },
          jurisdiction: {
            type: "string",
            enum: ["federal", "state", "municipal", "county", "regional"],
            description: "Government tier.",
          },
          source_portal: {
            type: "string",
            description:
              "Portal name (e.g., SAM.gov, BidNet Direct, MFMP).",
          },
          naics_code: {
            type: "string",
            description: "6-digit NAICS code.",
          },
          naics_label: {
            type: "string",
            description: "Human-readable NAICS description.",
          },
          set_aside: {
            type: "string",
            description:
              "Small business, HUBZone, M/WBE, or Full & Open.",
          },
          estimated_value_usd: {
            type: "number",
            minimum: 1,
            description: "Estimated contract ceiling value in USD.",
          },
          fit_score: {
            type: "number",
            minimum: 0,
            maximum: 100,
            description: "Capability fit score (0-100).",
          },
          response_deadline: {
            type: "string",
            description: "ISO-8601 response deadline date string.",
          },
          summary: {
            type: "string",
            description: "Concise solicitation scope overview.",
          },
        },
        additionalProperties: false,
      },
      handler: async (args: Record<string, unknown>, ctx) => {
        await ensureAppSchema();
        const identity = ctx.identity!;
        const validJurisdictions: Jurisdiction[] = [
          "federal",
          "state",
          "municipal",
          "county",
          "regional",
        ];
        const jRaw =
          typeof args.jurisdiction === "string" ? args.jurisdiction : "federal";
        const jurisdiction = validJurisdictions.includes(jRaw as Jurisdiction)
          ? (jRaw as Jurisdiction)
          : "federal";

        const created = await addSolicitation(
          {
            orgId: identity.orgId,
            tenantId: identity.tenantId,
            actor: identity.email ?? identity.userId,
            authHeaders: extractForwardAuthHeaders(ctx.request),
          },
          {
            title: String(args.title ?? ""),
            agency: String(args.agency ?? ""),
            noticeId:
              typeof args.notice_id === "string" ? args.notice_id : undefined,
            jurisdiction,
            sourcePortal:
              typeof args.source_portal === "string"
                ? args.source_portal
                : undefined,
            naicsCode: String(args.naics_code ?? ""),
            naicsLabel:
              typeof args.naics_label === "string"
                ? args.naics_label
                : undefined,
            setAside:
              typeof args.set_aside === "string" ? args.set_aside : undefined,
            estimatedValueUsd: Number(args.estimated_value_usd),
            fitScore:
              typeof args.fit_score === "number" ? args.fit_score : undefined,
            responseDeadline:
              typeof args.response_deadline === "string"
                ? args.response_deadline
                : undefined,
            summary:
              typeof args.summary === "string" ? args.summary : undefined,
            actor: identity.email ?? identity.userId,
          }
        );

        return {
          rfp: created.rfp,
          kpis: created.kpis,
          receiptLog: created.receipt,
        };
      },
    },
    {
      name: "collect_notice_evidence",
      description:
        "Run the deterministic AMOS rfp_evidence_monitor template on a tracked RFP to ingest pending/missing SOW, PWS, pricing, and Q&A addendum packets with SHA-256 digests and extracted compliance highlights.",
      access: "write",
      scopeClassification: "data_modifying",
      guardrails: ["sha256_evidence_digest"],
      inputSchema: {
        type: "object",
        required: ["rfp_id"],
        properties: {
          rfp_id: {
            type: "string",
            description: "Tracked RFP ID (e.g., RFP-MUN-0881).",
          },
        },
        additionalProperties: false,
      },
      handler: async (args: Record<string, unknown>, ctx) => {
        await ensureAppSchema();
        const rfpId =
          typeof args.rfp_id === "string" ? args.rfp_id.trim() : "";
        if (!rfpId) {
          throw new Error(
            "Invalid params: collect_notice_evidence requires string rfp_id."
          );
        }
        const identity = ctx.identity!;
        const result = await collectNoticeEvidence(
          {
            orgId: identity.orgId,
            tenantId: identity.tenantId,
            actor: identity.email ?? identity.userId,
            authHeaders: extractForwardAuthHeaders(ctx.request),
          },
          rfpId,
          identity.email ?? identity.userId
        );
        return {
          rfp: result.rfp,
          collectedFiles: result.collectedFiles,
          kpis: result.kpis,
          receiptLog: result.receipt,
        };
      },
    },
    {
      name: "queue_go_nogo_brief",
      description:
        "Run the AMOS rfp_research_dispatch template to synthesize a structured Go/No-Go capture brief. GOVERNANCE RAIL: Always parks the brief in status 'pending_approval' for human principal sign-off; never commits bid resources or submits externally.",
      access: "write",
      scopeClassification: "data_modifying",
      guardrails: ["principal_approval_gate", "no_autonomous_bid_submission"],
      inputSchema: {
        type: "object",
        required: ["rfp_id"],
        properties: {
          rfp_id: {
            type: "string",
            description:
              "Tracked RFP ID to synthesize into a Go/No-Go brief.",
          },
          proposed_capture_lead: {
            type: "string",
            description: "Suggested capture lead for the pursuit.",
          },
          custom_notes: {
            type: "string",
            description:
              "Optional capture strategy notes from calling agent.",
          },
        },
        additionalProperties: false,
      },
      handler: async (args: Record<string, unknown>, ctx) => {
        await ensureAppSchema();
        const rfpId =
          typeof args.rfp_id === "string" ? args.rfp_id.trim() : "";
        if (!rfpId) {
          throw new Error(
            "Invalid params: queue_go_nogo_brief requires string rfp_id."
          );
        }
        const identity = ctx.identity!;
        const result = await queueGoNoGoBrief(
          {
            orgId: identity.orgId,
            tenantId: identity.tenantId,
            actor: identity.email ?? identity.userId,
            authHeaders: extractForwardAuthHeaders(ctx.request),
          },
          rfpId,
          {
            proposedCaptureLead:
              typeof args.proposed_capture_lead === "string"
                ? args.proposed_capture_lead
                : undefined,
            customNotes:
              typeof args.custom_notes === "string"
                ? args.custom_notes
                : undefined,
            actor: identity.email ?? identity.userId,
          }
        );

        return {
          brief: result.brief,
          approvalId: result.approval.id,
          rfp: result.rfp,
          kpis: result.kpis,
          receiptLog: result.receipt,
          governance_notice:
            "Brief parked in pending_approval. Principal human approval via AMOS RFP Radar Desk is strictly required before bid dispatch.",
        };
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
