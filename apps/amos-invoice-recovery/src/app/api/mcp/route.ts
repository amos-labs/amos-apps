import { createMcpHandler, type AmosDb, type McpHandler } from "@amos/app-sdk";
import { APP_CONFIG, DEMO_ORG_ID, ensureAppSchema, getDb } from "../../../lib/amos.ts";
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

let cachedDb: AmosDb | null = null;
let cachedHandler: McpHandler | null = null;

function getMcpHandler(): McpHandler {
  const db = getDb();
  if (cachedHandler && cachedDb === db) {
    return cachedHandler;
  }

  cachedDb = db;
  cachedHandler = createMcpHandler({
    appName: APP_CONFIG.name,
    appSlug: APP_CONFIG.slug,
    version: APP_CONFIG.version,
    db,
    instructions:
      "Use list_overdue_invoices and get_recovery_metrics to inspect contractor AR. Call draft_recovery_nudge to queue owner-approved reminders synced to AMOS Portfolio Inbox — outbound messages are never sent autonomously. Write tools require verified AMOS identity + 'app.access' entitlement and automatically emit canonical OperationReceipt v2 records.",
    auth: {
      requireAuthForReads: false,
      defaultEntitlement: "app.access",
      allowSandboxHeader: true,
    },
    tools: [
      {
        name: "list_overdue_invoices",
        description:
          "List overdue contractor invoices and stale estimates filtered by aging bucket (15d, 30d, 60d+, stale_estimate), status, or trade.",
        access: "read",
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
        handler: async (args, ctx) => {
          await ensureAppSchema();
          const orgId = ctx.identity?.orgId ?? DEMO_ORG_ID;
          const bucket =
            typeof args.bucket === "string" ? (args.bucket as AgingBucket) : "all";
          const status =
            typeof args.status === "string"
              ? (args.status as RecordStatus | "active" | "all")
              : "active";
          const trade =
            typeof args.trade === "string" ? (args.trade as TradeType) : "all";

          const records = await listInvoices(orgId, { bucket, status, trade });
          const totalCents = records.reduce((sum, r) => sum + r.amountCents, 0);
          return {
            orgId,
            storageMode: db.storageMode,
            count: records.length,
            totalCents,
            totalDollars: Math.round(totalCents / 100),
            invoices: records,
          };
        },
      },
      {
        name: "draft_recovery_nudge",
        description:
          "Draft an AI-tailored SMS or email recovery reminder for a specific invoice or stale estimate. Always routes to the Owner Approval Queue and AMOS Portfolio Inbox (never dispatches autonomously) and logs a canonical OperationReceipt v2.",
        access: "write",
        requiredEntitlement: "app.access",
        scopeClassification: "data_modifying",
        guardrails: ["owner_approval_gate", "no_auto_external_dispatch"],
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
        handler: async (args, ctx) => {
          await ensureAppSchema();
          const identity = ctx.identity!;
          const invoiceId =
            typeof args.invoiceId === "string" ? args.invoiceId.trim() : "";
          if (!invoiceId) {
            throw new Error("draft_recovery_nudge requires invoiceId.");
          }

          const result = await draftRecoveryNudge({
            orgId: identity.orgId,
            tenantId: identity.tenantId,
            invoiceId,
            channel:
              args.channel === "sms" || args.channel === "email"
                ? (args.channel as NudgeChannel)
                : undefined,
            tone:
              typeof args.tone === "string" ? (args.tone as NudgeTone) : undefined,
            customNote:
              typeof args.customNote === "string" ? args.customNote : undefined,
            actor: identity.email ?? identity.userId,
          });

          return {
            queuedForOwnerApproval: true,
            autonomousDispatchBlocked: true,
            nudge: result.nudge,
            approvalRecord: result.approvalRecord,
            approvalReceipt: result.operationReceipt,
            forwarded: result.forwarded,
          };
        },
      },
      {
        name: "mark_invoice_recovered",
        description:
          "Mark an overdue invoice or stale estimate as recovered/paid, updating monthly recovered totals, closing pending nudges for that record, and emitting a canonical OperationReceipt v2.",
        access: "write",
        requiredEntitlement: "app.access",
        scopeClassification: "data_modifying",
        guardrails: ["org_scoped_persistence", "auto_supersede_pending_nudges"],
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
        handler: async (args, ctx) => {
          await ensureAppSchema();
          const identity = ctx.identity!;
          const invoiceId =
            typeof args.invoiceId === "string" ? args.invoiceId.trim() : "";
          if (!invoiceId) {
            throw new Error("mark_invoice_recovered requires invoiceId.");
          }

          const result = await markInvoiceRecovered({
            orgId: identity.orgId,
            tenantId: identity.tenantId,
            invoiceId,
            recoveryMethod:
              typeof args.recoveryMethod === "string"
                ? (args.recoveryMethod as RecoveryMethod)
                : undefined,
            paymentReference:
              typeof args.paymentReference === "string"
                ? args.paymentReference
                : undefined,
            actor: identity.email ?? identity.userId,
          });

          return {
            recovered: true,
            record: result.record,
            supersededNudges: result.supersededNudges,
            domainReceipt: result.operationReceipt,
            metrics: await getRecoveryMetrics(identity.orgId),
          };
        },
      },
      {
        name: "get_recovery_metrics",
        description:
          "Get live accounts receivable and estimate recovery KPIs including total overdue dollars, stale estimate pipeline, cash recovered this month, pending owner approvals, and per-bucket totals.",
        access: "read",
        inputSchema: {
          type: "object",
          properties: {},
          additionalProperties: false,
        },
        handler: async (_args, ctx) => {
          await ensureAppSchema();
          const orgId = ctx.identity?.orgId ?? DEMO_ORG_ID;
          return getRecoveryMetrics(orgId);
        },
      },
    ],
  });

  return cachedHandler;
}

export async function GET(request?: Request): Promise<Response> {
  return getMcpHandler().GET(request);
}

export async function POST(request: Request): Promise<Response> {
  return getMcpHandler().POST(request);
}
