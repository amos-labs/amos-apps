import { APP_NAME, APP_SLUG, APP_VERSION } from "../../../lib/config.ts";
import {
  createIntake,
  getDashboardSnapshot,
  queueEngagementLetter,
  runConflictCheck,
  type PracticeArea,
  type Urgency,
} from "../../../lib/store.ts";

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const MCP_TOOLS = [
  {
    name: "list_intakes",
    description:
      "List client legal intakes on the Law Firm Intake & Matter Desk triage board with live KPI metrics and optional stage/practiceArea filters.",
    inputSchema: {
      type: "object",
      properties: {
        stage: {
          type: "string",
          enum: ["all", "new", "conflict_check", "engagement_sent", "retained", "declined"],
          description: "Optional intake pipeline stage filter.",
        },
        practiceArea: {
          type: "string",
          description: "Optional practice area filter.",
        },
        query: {
          type: "string",
          description: "Optional keyword search across client, opposing party, or matter title.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "create_intake",
    description:
      "Create a new prospective client intake record on the firm triage board and log an OperationReceipt.",
    inputSchema: {
      type: "object",
      required: ["clientName", "clientEmail", "practiceArea", "summary"],
      properties: {
        clientName: { type: "string", description: "Prospective client full name." },
        clientEmail: { type: "string", description: "Prospective client email address." },
        companyName: { type: "string", description: "Optional business or organization name." },
        practiceArea: {
          type: "string",
          enum: [
            "Commercial Litigation",
            "Real Estate & Leasing",
            "Estate Planning",
            "Employment Defense",
            "Corporate & Formation",
            "Intellectual Property",
          ],
          description: "Legal practice area for attorney routing.",
        },
        matterTitle: { type: "string", description: "Short descriptive matter title." },
        opposingParty: {
          type: "string",
          description: "Named opposing party or adverse entity for Bar conflict screening.",
        },
        urgency: {
          type: "string",
          enum: ["standard", "high", "urgent"],
          description: "Matter urgency level.",
        },
        summary: { type: "string", description: "Concise legal matter summary." },
        estimatedRetainerCents: {
          type: "number",
          description: "Optional initial retainer estimate in USD cents (e.g. 500000 = $5,000).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "run_conflict_check",
    description:
      "Execute an automated conflict-of-interest check for an intake against the firm's existing clients, former matters, and adverse parties, recording a timestamped receipt.",
    inputSchema: {
      type: "object",
      required: ["intakeId"],
      properties: {
        intakeId: {
          type: "string",
          description: "Intake ID (e.g. int-101) or Matter Number (e.g. MAT-2026-0101).",
        },
        checkedBy: {
          type: "string",
          description: "Name of attorney or agent initiating the conflict check.",
        },
        opposingPartyOverride: {
          type: "string",
          description: "Optional updated opposing party string to screen.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "queue_engagement_letter",
    description:
      "Draft an engagement letter and Stripe Connect retainer link for a matter and place it into the mandatory Partner Approval Queue (pending_approval). NEVER sends external email without explicit human partner approval.",
    inputSchema: {
      type: "object",
      required: ["intakeId"],
      properties: {
        intakeId: {
          type: "string",
          description: "Intake ID (e.g. int-103) or Matter Number (e.g. MAT-2026-0103).",
        },
        actionType: {
          type: "string",
          enum: ["engagement_letter", "retainer_followup"],
          description: "Type of client communication draft to queue for partner approval.",
        },
        retainerAmountCents: {
          type: "number",
          description: "Optional retainer amount override in USD cents.",
        },
        customNotes: {
          type: "string",
          description: "Optional custom scope clauses or attorney instructions.",
        },
      },
      additionalProperties: false,
    },
  },
];

function jsonRpcResult(id: string | number | null, result: unknown) {
  return Response.json({
    jsonrpc: "2.0",
    id,
    result,
  });
}

function jsonRpcError(
  id: string | number | null,
  code: number,
  message: string,
  status = 200
) {
  return Response.json(
    {
      jsonrpc: "2.0",
      id,
      error: {
        code,
        message,
      },
    },
    { status }
  );
}

export async function GET() {
  return Response.json({
    ok: true,
    protocol: "mcp-jsonrpc-2.0",
    server: {
      name: APP_SLUG,
      displayName: APP_NAME,
      version: APP_VERSION,
    },
    endpoint: "/api/mcp",
    tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
  });
}

export async function POST(request: Request) {
  let payload: JsonRpcRequest;
  try {
    payload = (await request.json()) as JsonRpcRequest;
  } catch {
    return jsonRpcError(null, -32700, "Parse error: invalid JSON body", 400);
  }

  const id = payload.id ?? null;

  if (payload.jsonrpc !== "2.0" || typeof payload.method !== "string") {
    return jsonRpcError(
      id,
      -32600,
      "Invalid Request: jsonrpc must be '2.0' and method must be a string",
      400
    );
  }

  switch (payload.method) {
    case "initialize": {
      return jsonRpcResult(id, {
        protocolVersion: "2024-11-05",
        capabilities: {
          tools: { listChanged: false },
        },
        serverInfo: {
          name: APP_SLUG,
          version: APP_VERSION,
        },
        instructions:
          "Governed Law Firm Intake & Matter Desk MCP Server. External client communications (engagement letters & retainer follow-ups) MUST be queued via queue_engagement_letter into pending_approval for human partner sign-off.",
      });
    }

    case "notifications/initialized": {
      return jsonRpcResult(id, {});
    }

    case "ping": {
      return jsonRpcResult(id, { ok: true, timestamp: new Date().toISOString() });
    }

    case "tools/list": {
      return jsonRpcResult(id, {
        tools: MCP_TOOLS,
      });
    }

    case "tools/call": {
      const params = payload.params ?? {};
      const toolName = typeof params.name === "string" ? params.name : "";
      const args =
        params.arguments && typeof params.arguments === "object"
          ? (params.arguments as Record<string, unknown>)
          : {};

      if (!toolName) {
        return jsonRpcError(id, -32602, "Invalid params: tools/call requires 'name'");
      }

      try {
        if (toolName === "list_intakes") {
          const snapshot = getDashboardSnapshot({
            stage: typeof args.stage === "string" ? args.stage : null,
            practiceArea:
              typeof args.practiceArea === "string" ? args.practiceArea : null,
            q: typeof args.query === "string" ? args.query : null,
          });
          const structured = {
            metrics: snapshot.metrics,
            count: snapshot.intakes.length,
            intakes: snapshot.intakes,
          };
          return jsonRpcResult(id, {
            content: [{ type: "text", text: JSON.stringify(structured, null, 2) }],
            structuredContent: structured,
            isError: false,
          });
        }

        if (toolName === "create_intake") {
          const clientName =
            typeof args.clientName === "string" ? args.clientName.trim() : "";
          const clientEmail =
            typeof args.clientEmail === "string" ? args.clientEmail.trim() : "";
          const summary = typeof args.summary === "string" ? args.summary.trim() : "";
          const practiceArea =
            typeof args.practiceArea === "string"
              ? (args.practiceArea.trim() as PracticeArea)
              : ("Commercial Litigation" as PracticeArea);

          if (!clientName || !clientEmail || !summary) {
            return jsonRpcError(
              id,
              -32602,
              "Invalid params: create_intake requires clientName, clientEmail, and summary"
            );
          }

          const { intake, receipt } = createIntake({
            clientName,
            clientEmail,
            companyName:
              typeof args.companyName === "string" ? args.companyName : undefined,
            practiceArea,
            matterTitle:
              typeof args.matterTitle === "string" ? args.matterTitle : undefined,
            opposingParty:
              typeof args.opposingParty === "string" ? args.opposingParty : undefined,
            urgency:
              args.urgency === "urgent" ||
              args.urgency === "high" ||
              args.urgency === "standard"
                ? (args.urgency as Urgency)
                : "standard",
            summary,
            estimatedRetainerCents:
              typeof args.estimatedRetainerCents === "number"
                ? args.estimatedRetainerCents
                : undefined,
            source: "mcp_agent",
          });

          const structured = { intake, receipt };
          return jsonRpcResult(id, {
            content: [{ type: "text", text: JSON.stringify(structured, null, 2) }],
            structuredContent: structured,
            isError: false,
          });
        }

        if (toolName === "run_conflict_check") {
          const intakeId =
            typeof args.intakeId === "string" ? args.intakeId.trim() : "";
          if (!intakeId) {
            return jsonRpcError(
              id,
              -32602,
              "Invalid params: run_conflict_check requires intakeId"
            );
          }
          const result = runConflictCheck({
            intakeId,
            checkedBy:
              typeof args.checkedBy === "string"
                ? args.checkedBy
                : "AMOS MCP Conflict Agent",
            actorType: "mcp_client",
            opposingPartyOverride:
              typeof args.opposingPartyOverride === "string"
                ? args.opposingPartyOverride
                : undefined,
          });
          return jsonRpcResult(id, {
            content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
            structuredContent: result,
            isError: false,
          });
        }

        if (toolName === "queue_engagement_letter") {
          const intakeId =
            typeof args.intakeId === "string" ? args.intakeId.trim() : "";
          if (!intakeId) {
            return jsonRpcError(
              id,
              -32602,
              "Invalid params: queue_engagement_letter requires intakeId"
            );
          }
          const actionType =
            args.actionType === "retainer_followup"
              ? "retainer_followup"
              : "engagement_letter";
          const result = queueEngagementLetter({
            intakeId,
            actionType,
            retainerAmountCents:
              typeof args.retainerAmountCents === "number"
                ? args.retainerAmountCents
                : undefined,
            customNotes:
              typeof args.customNotes === "string" ? args.customNotes : undefined,
            draftedBy: "AMOS MCP Legal Ops Agent",
            actorType: "mcp_client",
          });

          const structured = {
            governanceNotice:
              "Queued into mandatory Partner Approval Queue (status: pending_approval). External dispatch is blocked until a human partner clicks Approve & Send.",
            ...result,
          };

          return jsonRpcResult(id, {
            content: [{ type: "text", text: JSON.stringify(structured, null, 2) }],
            structuredContent: structured,
            isError: false,
          });
        }

        return jsonRpcError(id, -32602, `Unknown tool: ${toolName}`);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Tool execution failed";
        return jsonRpcResult(id, {
          content: [{ type: "text", text: JSON.stringify({ error: message }) }],
          isError: true,
        });
      }
    }

    default:
      return jsonRpcError(id, -32601, `Method not found: ${payload.method}`);
  }
}
