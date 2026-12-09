import {
  draftRecoveryNudge,
  getRecoveryMetrics,
  listInvoices,
  markInvoiceRecovered,
  type AgingBucket,
  type NudgeChannel,
  type NudgeTone,
  type RecordStatus,
  type RecoveryMethod,
  type TradeType,
} from "../../../lib/recovery-store.ts";

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const MCP_TOOLS = [
  {
    name: "list_overdue_invoices",
    description:
      "List overdue contractor invoices and stale estimates filtered by aging bucket (15d, 30d, 60d+, stale_estimate), status, or trade.",
    inputSchema: {
      type: "object",
      properties: {
        bucket: {
          type: "string",
          enum: ["15d", "30d", "60d+", "stale_estimate"],
          description: "Filter by aging bucket or stale_estimate.",
        },
        status: {
          type: "string",
          enum: ["overdue", "stale_estimate", "recovered", "active", "all"],
          description: "Filter by lifecycle status (defaults to active).",
        },
        trade: {
          type: "string",
          enum: ["roofing", "hvac", "plumbing", "electrical"],
          description: "Filter by contractor trade.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "draft_recovery_nudge",
    description:
      "Draft an AI-tailored SMS or email recovery reminder for a specific invoice or stale estimate. Always routes to the Owner Approval Queue (never dispatches autonomously) and logs an immutable SHA-256 receipt.",
    inputSchema: {
      type: "object",
      required: ["invoiceId"],
      properties: {
        invoiceId: {
          type: "string",
          description: "Invoice or estimate ID (e.g., INV-4821 or EST-2104).",
        },
        channel: {
          type: "string",
          enum: ["sms", "email"],
          description: "Preferred delivery channel (auto-selected if omitted).",
        },
        tone: {
          type: "string",
          enum: [
            "polite_15d",
            "firm_30d",
            "escalation_60d",
            "estimate_followup",
          ],
          description: "Tone template matching aging bucket.",
        },
        customNote: {
          type: "string",
          description: "Optional shop-specific context appended to draft.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "mark_invoice_recovered",
    description:
      "Mark an overdue invoice or stale estimate as recovered/paid, updating monthly recovered totals, closing pending nudges for that record, and emitting an immutable receipt.",
    inputSchema: {
      type: "object",
      required: ["invoiceId"],
      properties: {
        invoiceId: {
          type: "string",
          description: "Invoice or estimate ID to mark as recovered.",
        },
        recoveryMethod: {
          type: "string",
          enum: [
            "stripe_payment_link",
            "ach_transfer",
            "check",
            "card_on_file",
            "estimate_signed",
          ],
          description: "How payment or estimate approval was received.",
        },
        paymentReference: {
          type: "string",
          description: "Optional Stripe payment intent, ACH, or check reference.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_recovery_metrics",
    description:
      "Get live accounts receivable and estimate recovery KPIs including total overdue dollars, stale estimate pipeline, cash recovered this month, pending owner approvals, and per-bucket totals.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
];

function rpcResult(id: string | number | null, result: unknown): Response {
  return Response.json(
    {
      jsonrpc: "2.0",
      id,
      result,
    },
    { status: 200 }
  );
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
      error: data !== undefined ? { code, message, data } : { code, message },
    },
    { status: httpStatus }
  );
}

export async function GET(): Promise<Response> {
  return Response.json(
    {
      service: "amos-invoice-recovery",
      protocol: "mcp-jsonrpc-2.0",
      protocolVersion: "2024-11-05",
      endpoint: "/api/mcp",
      tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
    },
    { status: 200 }
  );
}

export async function POST(request: Request): Promise<Response> {
  let payload: JsonRpcRequest;
  try {
    payload = (await request.json()) as JsonRpcRequest;
  } catch {
    return rpcError(null, -32700, "Parse error: invalid JSON body.", undefined, 400);
  }

  const id = payload.id ?? null;

  if (
    typeof payload !== "object" ||
    payload === null ||
    payload.jsonrpc !== "2.0" ||
    typeof payload.method !== "string"
  ) {
    return rpcError(
      id,
      -32600,
      "Invalid Request: jsonrpc must be '2.0' and method must be a string.",
      undefined,
      400
    );
  }

  const method = payload.method;
  const params = payload.params ?? {};

  if (method === "initialize") {
    return rpcResult(id, {
      protocolVersion: "2024-11-05",
      capabilities: {
        tools: {
          listChanged: false,
        },
      },
      serverInfo: {
        name: "amos-invoice-recovery",
        version: "1.0.0",
      },
      instructions:
        "Use list_overdue_invoices and get_recovery_metrics to inspect contractor AR. Call draft_recovery_nudge to queue owner-approved reminders — outbound messages are never sent autonomously.",
    });
  }

  if (method === "notifications/initialized" || method === "ping") {
    return rpcResult(id, {});
  }

  if (method === "tools/list") {
    return rpcResult(id, {
      tools: MCP_TOOLS,
    });
  }

  if (method === "tools/call") {
    const toolName = typeof params.name === "string" ? params.name : "";
    const args =
      typeof params.arguments === "object" && params.arguments !== null
        ? (params.arguments as Record<string, unknown>)
        : {};

    if (!toolName) {
      return rpcError(id, -32602, "Invalid params: missing tool name.");
    }

    try {
      if (toolName === "list_overdue_invoices") {
        const bucket =
          typeof args.bucket === "string"
            ? (args.bucket as AgingBucket)
            : "all";
        const status =
          typeof args.status === "string"
            ? (args.status as RecordStatus | "active" | "all")
            : "active";
        const trade =
          typeof args.trade === "string" ? (args.trade as TradeType) : "all";

        const records = listInvoices({ bucket, status, trade });
        const totalCents = records.reduce((sum, r) => sum + r.amountCents, 0);
        const output = {
          count: records.length,
          totalCents,
          totalDollars: Math.round(totalCents / 100),
          invoices: records,
        };

        return rpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
          structuredContent: output,
          isError: false,
        });
      }

      if (toolName === "draft_recovery_nudge") {
        const invoiceId =
          typeof args.invoiceId === "string" ? args.invoiceId.trim() : "";
        if (!invoiceId) {
          return rpcError(
            id,
            -32602,
            "Invalid params: draft_recovery_nudge requires invoiceId."
          );
        }

        const result = draftRecoveryNudge({
          invoiceId,
          channel:
            args.channel === "sms" || args.channel === "email"
              ? (args.channel as NudgeChannel)
              : undefined,
          tone:
            typeof args.tone === "string"
              ? (args.tone as NudgeTone)
              : undefined,
          customNote:
            typeof args.customNote === "string" ? args.customNote : undefined,
          actor: "amos-mcp-agent",
        });

        const output = {
          queuedForOwnerApproval: true,
          autonomousDispatchBlocked: true,
          nudge: result.nudge,
          receipt: result.receipt,
        };

        return rpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
          structuredContent: output,
          isError: false,
        });
      }

      if (toolName === "mark_invoice_recovered") {
        const invoiceId =
          typeof args.invoiceId === "string" ? args.invoiceId.trim() : "";
        if (!invoiceId) {
          return rpcError(
            id,
            -32602,
            "Invalid params: mark_invoice_recovered requires invoiceId."
          );
        }

        const result = markInvoiceRecovered({
          invoiceId,
          recoveryMethod:
            typeof args.recoveryMethod === "string"
              ? (args.recoveryMethod as RecoveryMethod)
              : undefined,
          paymentReference:
            typeof args.paymentReference === "string"
              ? args.paymentReference
              : undefined,
          actor: "amos-mcp-agent",
        });

        const output = {
          recovered: true,
          record: result.record,
          supersededNudges: result.supersededNudges,
          receipt: result.receipt,
          metrics: getRecoveryMetrics(),
        };

        return rpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
          structuredContent: output,
          isError: false,
        });
      }

      if (toolName === "get_recovery_metrics") {
        const metrics = getRecoveryMetrics();
        return rpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(metrics, null, 2) }],
          structuredContent: metrics,
          isError: false,
        });
      }

      return rpcError(id, -32601, `Unknown MCP tool: ${toolName}`);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Tool execution failed.";
      return rpcResult(id, {
        content: [{ type: "text", text: JSON.stringify({ error: message }) }],
        isError: true,
      });
    }
  }

  return rpcError(id, -32601, `Method not found: ${method}`);
}
