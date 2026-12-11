import crypto from "node:crypto";
import {
  buildAgentCard,
  buildLlmsTxt,
  createAmosDb,
  createApprovalRequest,
  createMcpHandler,
  type AgentCardConfig,
} from "@amos/app-sdk";

export const APP_CONFIG: AgentCardConfig = {
  name: "__APP_NAME__",
  slug: "__APP_SLUG__",
  version: "1.0.0",
  description: "__APP_DESCRIPTION__",
  pricing: {
    currency: "USD",
    billing_provider: "stripe_connect",
    summary: "__PRICE_SUMMARY__",
    checkout_url: "https://marketplace.amoslabs.com/apps/__APP_SLUG__",
  },
  tools: [
    {
      name: "list_items",
      description: "List org-scoped work items tracked by this AMOS app.",
      access: "read",
    },
    {
      name: "create_item",
      description:
        "Create a new org-scoped work item and automatically emit a canonical OperationReceipt v2.",
      access: "write",
    },
    {
      name: "queue_external_action",
      description:
        "Queue an outbound customer action into the Human Approval Queue (syncs to AMOS Portfolio Inbox). Never dispatches externally without human approval.",
      access: "write",
      governance: "human_approval_required",
    },
  ],
};

export interface WorkItem {
  id: string;
  title: string;
  notes: string;
  status: "open" | "pending_approval" | "completed";
  createdBy: string;
  createdAt: string;
}

export const db = createAmosDb({
  applicationName: APP_CONFIG.slug,
});

let schemaReadyPromise: Promise<unknown> | null = null;

export function ensureAppSchema(): Promise<unknown> {
  if (!schemaReadyPromise) {
    schemaReadyPromise = db.ensureSchema().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
}

export const mcpHandler = createMcpHandler({
  appName: APP_CONFIG.name,
  appSlug: APP_CONFIG.slug,
  version: APP_CONFIG.version,
  db,
  auth: {
    requireAuthForReads: false,
    defaultEntitlement: "app.access",
  },
  tools: [
    {
      name: "list_items",
      description: "List org-scoped work items tracked by this AMOS app.",
      access: "read",
      inputSchema: {
        type: "object",
        properties: {
          limit: { type: "number", description: "Max items to return (default 50)." },
        },
        additionalProperties: false,
      },
      handler: async (args, ctx) => {
        await ensureAppSchema();
        const orgId = ctx.identity?.orgId ?? "org_demo_sandbox";
        const limit = typeof args.limit === "number" ? args.limit : 50;
        const items = await db.withOrg(orgId, (tx) =>
          tx.listRecords<WorkItem>("work_items", { limit })
        );
        return {
          orgId,
          storageMode: db.storageMode,
          count: items.length,
          items,
        };
      },
    },
    {
      name: "create_item",
      description:
        "Create a new org-scoped work item and automatically emit a canonical OperationReceipt v2.",
      access: "write",
      scopeClassification: "data_modifying",
      guardrails: ["org_scoped_persistence", "receipt_v2_required"],
      inputSchema: {
        type: "object",
        required: ["title"],
        properties: {
          title: { type: "string", description: "Short title of the work item." },
          notes: { type: "string", description: "Optional operational notes." },
        },
        additionalProperties: false,
      },
      handler: async (args, ctx) => {
        await ensureAppSchema();
        const title = typeof args.title === "string" ? args.title.trim() : "";
        if (!title) {
          throw new Error("create_item requires a non-empty 'title'");
        }
        const identity = ctx.identity!;
        const item: WorkItem = {
          id: `item_${crypto.randomUUID().slice(0, 8)}`,
          title,
          notes: typeof args.notes === "string" ? args.notes.trim() : "",
          status: "open",
          createdBy: identity.email ?? identity.userId,
          createdAt: new Date().toISOString(),
        };
        await db.withOrg(identity.orgId, (tx) => tx.putRecord("work_items", item.id, item));
        return { item };
      },
    },
    {
      name: "queue_external_action",
      description:
        "Queue an outbound customer action into the Human Approval Queue (syncs to AMOS Portfolio Inbox). Never dispatches externally without human approval.",
      access: "write",
      scopeClassification: "data_modifying",
      guardrails: ["human_approval_gate", "no_auto_external_dispatch"],
      inputSchema: {
        type: "object",
        required: ["title", "summary", "actionType"],
        properties: {
          title: { type: "string", description: "Short title shown in AMOS Portfolio Inbox." },
          summary: { type: "string", description: "Human-readable review summary." },
          actionType: { type: "string", description: "Action identifier (e.g. send_email)." },
          targetRef: { type: "string", description: "Optional target record ID." },
          payload: { type: "object", description: "Structured action payload awaiting approval." },
        },
        additionalProperties: false,
      },
      handler: async (args, ctx) => {
        await ensureAppSchema();
        const identity = ctx.identity!;
        const title = typeof args.title === "string" ? args.title.trim() : "";
        const summary = typeof args.summary === "string" ? args.summary.trim() : "";
        const actionType = typeof args.actionType === "string" ? args.actionType.trim() : "";
        if (!title || !summary || !actionType) {
          throw new Error("queue_external_action requires title, summary, and actionType");
        }
        return createApprovalRequest(db, {
          orgId: identity.orgId,
          tenantId: identity.tenantId,
          appSlug: APP_CONFIG.slug,
          title,
          summary,
          actionType,
          requestedBy: identity.email ?? identity.userId,
          targetRef: typeof args.targetRef === "string" ? args.targetRef : undefined,
          payload:
            args.payload && typeof args.payload === "object"
              ? (args.payload as Record<string, unknown>)
              : {},
          guardrails: ["no_auto_external_dispatch"],
        });
      },
    },
  ],
});

export function getAgentCard() {
  return buildAgentCard(APP_CONFIG);
}

export function getLlmsTxt() {
  return buildLlmsTxt(APP_CONFIG);
}
