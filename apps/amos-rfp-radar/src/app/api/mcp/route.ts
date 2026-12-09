import {
  addSolicitation,
  collectNoticeEvidence,
  getWorkspaceState,
  queueGoNoGoBrief,
  type Jurisdiction,
} from "../../../lib/store.ts";

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const MCP_TOOLS = [
  {
    name: "list_rfp_opportunities",
    description:
      "List tracked federal, state, municipal, county, and regional RFP opportunities with NAICS codes, fit scores, amendment alerts, evidence readiness, and current workspace KPIs. Mirrors AMOS rfp_opportunity_monitor telemetry.",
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
  },
  {
    name: "track_rfp_notice",
    description:
      "Register a new SAM.gov, state, municipal, or county RFP solicitation into the radar board for deterministic amendment monitoring and evidence collection.",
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
          description: "Issuing government agency or municipal department.",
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
          description: "Portal name (e.g., SAM.gov, BidNet Direct, MFMP).",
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
          description: "Small business, HUBZone, M/WBE, or Full & Open.",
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
  },
  {
    name: "collect_notice_evidence",
    description:
      "Run the deterministic AMOS rfp_evidence_monitor template on a tracked RFP to ingest pending/missing SOW, PWS, pricing, and Q&A addendum packets with SHA-256 digests and extracted compliance highlights.",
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
  },
  {
    name: "queue_go_nogo_brief",
    description:
      "Run the AMOS rfp_research_dispatch template to synthesize a structured Go/No-Go capture brief. GOVERNANCE RAIL: Always parks the brief in status 'pending_approval' for human principal sign-off; never commits bid resources or submits externally.",
    inputSchema: {
      type: "object",
      required: ["rfp_id"],
      properties: {
        rfp_id: {
          type: "string",
          description: "Tracked RFP ID to synthesize into a Go/No-Go brief.",
        },
        proposed_capture_lead: {
          type: "string",
          description: "Suggested capture lead for the pursuit.",
        },
        custom_notes: {
          type: "string",
          description: "Optional capture strategy notes from calling agent.",
        },
      },
      additionalProperties: false,
    },
  },
];

function rpcResult(id: string | number | null, result: unknown): Response {
  return Response.json({
    jsonrpc: "2.0",
    id,
    result,
  });
}

function rpcError(
  id: string | number | null,
  code: number,
  message: string,
  data?: unknown,
  httpStatus = 200
): Response {
  return Response.json(
    {
      jsonrpc: "2.0",
      id,
      error: {
        code,
        message,
        ...(data !== undefined ? { data } : {}),
      },
    },
    { status: httpStatus }
  );
}

export async function GET(): Promise<Response> {
  return Response.json({
    protocol: "mcp-jsonrpc-2.0",
    service: "amos-rfp-radar",
    version: "1.0.0",
    endpoint: "/api/mcp",
    supported_methods: ["initialize", "ping", "tools/list", "tools/call"],
    tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
    governance: {
      approval_required_tools: ["queue_go_nogo_brief"],
      autonomous_external_bid_submission: false,
    },
  });
}

export async function POST(request: Request): Promise<Response> {
  let payload: JsonRpcRequest;
  try {
    payload = (await request.json()) as JsonRpcRequest;
  } catch {
    return rpcError(null, -32700, "Parse error: invalid JSON body.", undefined, 400);
  }

  const id = payload.id ?? null;

  if (payload.jsonrpc !== "2.0" || typeof payload.method !== "string") {
    return rpcError(
      id,
      -32600,
      "Invalid Request: expected JSON-RPC 2.0 envelope with method.",
      undefined,
      400
    );
  }

  switch (payload.method) {
    case "initialize":
      return rpcResult(id, {
        protocolVersion: "2024-11-05",
        capabilities: {
          tools: { listChanged: false },
        },
        serverInfo: {
          name: "amos-rfp-radar",
          version: "1.0.0",
        },
      });

    case "notifications/initialized":
      return rpcResult(id, { acknowledged: true });

    case "ping":
      return rpcResult(id, { ok: true, timestamp: new Date().toISOString() });

    case "tools/list":
      return rpcResult(id, { tools: MCP_TOOLS });

    case "tools/call": {
      const params = payload.params;
      if (!params || typeof params.name !== "string") {
        return rpcError(
          id,
          -32602,
          "Invalid params: tools/call requires params.name."
        );
      }

      const toolName = params.name;
      const args =
        params.arguments && typeof params.arguments === "object"
          ? (params.arguments as Record<string, unknown>)
          : {};

      try {
        if (toolName === "list_rfp_opportunities") {
          const state = getWorkspaceState({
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
          const structured = {
            count: state.rfps.length,
            kpis: state.kpis,
            opportunities: state.rfps,
          };
          return rpcResult(id, {
            content: [{ type: "text", text: JSON.stringify(structured, null, 2) }],
            structuredContent: structured,
            isError: false,
          });
        }

        if (toolName === "track_rfp_notice") {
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

          const created = addSolicitation({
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
            actor: "mcp-agent",
          });

          return rpcResult(id, {
            content: [{ type: "text", text: JSON.stringify(created, null, 2) }],
            structuredContent: created,
            isError: false,
          });
        }

        if (toolName === "collect_notice_evidence") {
          const rfpId = typeof args.rfp_id === "string" ? args.rfp_id : "";
          if (!rfpId) {
            return rpcError(
              id,
              -32602,
              "Invalid params: collect_notice_evidence requires string rfp_id."
            );
          }
          const result = collectNoticeEvidence(rfpId, "mcp-evidence-agent");
          return rpcResult(id, {
            content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
            structuredContent: result,
            isError: false,
          });
        }

        if (toolName === "queue_go_nogo_brief") {
          const rfpId = typeof args.rfp_id === "string" ? args.rfp_id : "";
          if (!rfpId) {
            return rpcError(
              id,
              -32602,
              "Invalid params: queue_go_nogo_brief requires string rfp_id."
            );
          }
          const result = queueGoNoGoBrief(rfpId, {
            proposedCaptureLead:
              typeof args.proposed_capture_lead === "string"
                ? args.proposed_capture_lead
                : undefined,
            customNotes:
              typeof args.custom_notes === "string"
                ? args.custom_notes
                : undefined,
            actor: "mcp-research-agent",
          });
          const structured = {
            ...result,
            governance_notice:
              "Brief parked in pending_approval. Principal human approval via AMOS RFP Radar Desk is strictly required before bid dispatch.",
          };
          return rpcResult(id, {
            content: [
              { type: "text", text: JSON.stringify(structured, null, 2) },
            ],
            structuredContent: structured,
            isError: false,
          });
        }

        return rpcError(id, -32601, `Unknown MCP tool: ${toolName}`);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Tool execution failed.";
        return rpcError(id, -32602, message);
      }
    }

    default:
      return rpcError(id, -32601, `Method not found: ${payload.method}`);
  }
}
