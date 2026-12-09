import {
  calculateCeGap,
  generateRenewalBinder,
  listLicenses,
  logCompletedCredit,
} from "../../../lib/store.ts";

const MCP_SERVER_INFO = {
  name: "amos-ceu-concierge",
  version: "1.0.0",
};

const MCP_TOOLS = [
  {
    name: "list_licenses",
    description:
      "List tracked professional licenses with real-time CEU completion hours, mandatory specialty/ethics gaps, days until expiration, and compliance status (compliant, at_risk, overdue).",
    inputSchema: {
      type: "object",
      properties: {
        profession: {
          type: "string",
          enum: ["All", "Nursing", "CPA", "Real Estate", "Insurance", "Trades"],
          description: "Optional profession category filter.",
        },
        status: {
          type: "string",
          enum: ["all", "compliant", "at_risk", "overdue"],
          description: "Optional compliance status filter.",
        },
        expiringWithinDays: {
          type: "number",
          description: "Optional threshold returning licenses expiring on or before N days.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "calculate_ce_gap",
    description:
      "Compute detailed continuing-education hour deficits, missing mandatory ethics/specialty topics, late-penalty risks, and recommended remediation courses for a specific license.",
    inputSchema: {
      type: "object",
      required: ["licenseId"],
      properties: {
        licenseId: {
          type: "string",
          description: "Unique license identifier (e.g., lic-tx-rn-001).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "log_completed_credit",
    description:
      "Record a verified continuing education certificate for a license, automatically recalculating remaining CE hours, mandatory topic satisfaction, audit readiness, and receipt log.",
    inputSchema: {
      type: "object",
      required: ["licenseId", "title", "provider", "hours"],
      properties: {
        licenseId: {
          type: "string",
          description: "Target license identifier.",
        },
        title: {
          type: "string",
          description: "Completed course or seminar title.",
        },
        provider: {
          type: "string",
          description: "Continuing education provider organization.",
        },
        hours: {
          type: "number",
          description: "Number of accredited CE/CPE hours earned (must be > 0).",
        },
        accreditor: {
          type: "string",
          description: "Accrediting body (e.g., ANCC, NASBA, FREC, TDLR, IDOI).",
        },
        certificateNumber: {
          type: "string",
          description: "Certificate verification or serial number.",
        },
        completedDate: {
          type: "string",
          description: "ISO date (YYYY-MM-DD) the course was completed.",
        },
        topicTags: {
          type: "array",
          items: { type: "string" },
          description:
            "Topic IDs or names satisfied by this certificate (e.g., tx-nursing-jurisprudence, tx-human-trafficking).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "generate_renewal_binder",
    description:
      "Generate an audit-ready license renewal binder with verified certificate ledger, mandatory topic checklist, attestation status, integrity receipt hash, and exportable Markdown or JSON.",
    inputSchema: {
      type: "object",
      required: ["licenseId"],
      properties: {
        licenseId: {
          type: "string",
          description: "License identifier for which to build the renewal binder.",
        },
        format: {
          type: "string",
          enum: ["json", "markdown"],
          description: "Preferred output format (defaults to json).",
        },
      },
      additionalProperties: false,
    },
  },
];

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

function rpcSuccess(id: string | number | null | undefined, result: unknown) {
  return Response.json({
    jsonrpc: "2.0",
    id: id ?? null,
    result,
  });
}

function rpcError(
  id: string | number | null | undefined,
  code: number,
  message: string,
  status = 200
) {
  return Response.json(
    {
      jsonrpc: "2.0",
      id: id ?? null,
      error: { code, message },
    },
    { status }
  );
}

export async function GET() {
  return Response.json({
    ok: true,
    protocol: "MCP JSON-RPC 2.0",
    endpoint: "/api/mcp",
    server: MCP_SERVER_INFO,
    tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
    agentCard: "/.well-known/agent.json",
  });
}

export async function POST(request: Request) {
  let payload: JsonRpcRequest;
  try {
    payload = (await request.json()) as JsonRpcRequest;
  } catch {
    return rpcError(null, -32700, "Parse error: invalid JSON payload", 400);
  }

  if (!payload || payload.jsonrpc !== "2.0" || typeof payload.method !== "string") {
    return rpcError(payload?.id ?? null, -32600, "Invalid Request: expected JSON-RPC 2.0 object", 400);
  }

  const { id, method, params = {} } = payload;

  if (method === "initialize") {
    return rpcSuccess(id, {
      protocolVersion: "2025-03-26",
      capabilities: {
        tools: { listChanged: false },
      },
      serverInfo: MCP_SERVER_INFO,
    });
  }

  if (method === "notifications/initialized" || method === "ping") {
    return rpcSuccess(id, { ok: true });
  }

  if (method === "tools/list") {
    return rpcSuccess(id, { tools: MCP_TOOLS });
  }

  if (method === "tools/call") {
    const toolName = typeof params.name === "string" ? params.name : "";
    const args =
      params.arguments && typeof params.arguments === "object"
        ? (params.arguments as Record<string, unknown>)
        : {};

    if (!toolName) {
      return rpcError(id, -32602, "Invalid params: tools/call requires params.name");
    }

    if (toolName === "list_licenses") {
      const licenses = listLicenses({
        profession: typeof args.profession === "string" ? args.profession : undefined,
        status: typeof args.status === "string" ? args.status : undefined,
        expiringWithinDays:
          typeof args.expiringWithinDays === "number" ? args.expiringWithinDays : undefined,
      });

      return rpcSuccess(id, {
        content: [
          {
            type: "text",
            text: JSON.stringify({ count: licenses.length, licenses }, null, 2),
          },
        ],
        structuredContent: { count: licenses.length, licenses },
      });
    }

    if (toolName === "calculate_ce_gap") {
      const licenseId = typeof args.licenseId === "string" ? args.licenseId : "";
      if (!licenseId) {
        return rpcError(id, -32602, "Invalid params: calculate_ce_gap requires licenseId");
      }
      const gap = calculateCeGap(licenseId);
      if (!gap) {
        return rpcError(id, -32602, `License not found: ${licenseId}`);
      }
      return rpcSuccess(id, {
        content: [{ type: "text", text: JSON.stringify(gap, null, 2) }],
        structuredContent: gap,
      });
    }

    if (toolName === "log_completed_credit") {
      const licenseId = typeof args.licenseId === "string" ? args.licenseId : "";
      const title = typeof args.title === "string" ? args.title : "";
      const provider = typeof args.provider === "string" ? args.provider : "";
      const hours = typeof args.hours === "number" ? args.hours : Number(args.hours);

      if (!licenseId || !title || !provider || !Number.isFinite(hours) || hours <= 0) {
        return rpcError(
          id,
          -32602,
          "Invalid params: log_completed_credit requires licenseId, title, provider, and positive hours"
        );
      }

      const result = logCompletedCredit(
        licenseId,
        {
          title,
          provider,
          hours,
          accreditor: typeof args.accreditor === "string" ? args.accreditor : undefined,
          certificateNumber:
            typeof args.certificateNumber === "string" ? args.certificateNumber : undefined,
          completedDate: typeof args.completedDate === "string" ? args.completedDate : undefined,
          topicTags: Array.isArray(args.topicTags)
            ? args.topicTags.filter((t): t is string => typeof t === "string")
            : [],
        },
        "MCP Tool: log_completed_credit"
      );

      if (!result) {
        return rpcError(id, -32602, `License not found: ${licenseId}`);
      }

      return rpcSuccess(id, {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        structuredContent: result,
      });
    }

    if (toolName === "generate_renewal_binder") {
      const licenseId = typeof args.licenseId === "string" ? args.licenseId : "";
      const format = args.format === "markdown" ? "markdown" : "json";
      if (!licenseId) {
        return rpcError(id, -32602, "Invalid params: generate_renewal_binder requires licenseId");
      }

      const binder = generateRenewalBinder(licenseId, "MCP Tool: generate_renewal_binder");
      if (!binder) {
        return rpcError(id, -32602, `License not found: ${licenseId}`);
      }

      return rpcSuccess(id, {
        content: [
          {
            type: "text",
            text: format === "markdown" ? binder.markdown : JSON.stringify(binder, null, 2),
          },
        ],
        structuredContent: binder,
      });
    }

    return rpcError(id, -32601, `Unknown tool: ${toolName}`);
  }

  return rpcError(id, -32601, `Method not found: ${method}`);
}
