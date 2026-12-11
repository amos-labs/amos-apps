import {
  buildAgentCard,
  buildLlmsTxt,
  createAmosDb,
  jsonWithSession,
  requireEntitlement,
  resolveAmosSession,
  verifyAmosRequest,
  type AgentCardConfig,
  type AmosDb,
  type AmosIdentity,
  type ResolvedAmosSession,
} from "@amos/app-sdk";

export const APP_SLUG = "amos-invoice-recovery";
export const APP_NAME = "Estimate & Invoice Recovery Desk";
export const APP_VERSION = "1.0.0";
export const PRODUCT_SHAPE = "standalone-app";
export const ECOSYSTEM = "amos";
export const DEMO_ORG_ID = "org_demo_sandbox";
export const DEFAULT_STRIPE_CHECKOUT_URL =
  "https://buy.stripe.com/4gM7sL86g8FR9Oj1jX5os01";

export const APP_CONFIG: AgentCardConfig = {
  name: APP_NAME,
  slug: APP_SLUG,
  version: APP_VERSION,
  description:
    "AI-operated accounts receivable and stale estimate recovery desk for roofing, HVAC, plumbing, electrical, and field-service contractors. Drafts tailored 15/30/60-day SMS and email nudges with hosted payment links, enforces mandatory owner approval synced to AMOS Portfolio Inbox, and persists canonical OperationReceipt v2 records inside PostgreSQL FORCE RLS storage.",
  productShape: PRODUCT_SHAPE,
  targetBuyer:
    "Roofing, HVAC, plumbing, electrical, and field-service contractors with $15k–$80k sitting in unclosed estimates and 15/30/60-day overdue invoices",
  mcpEndpoint: "/api/mcp",
  requiredEntitlement: "app.access",
  pricing: {
    currency: "USD",
    billing_provider: "stripe_connect",
    summary: "$99/mo Starter · $199/mo Pro Shop (Stripe Connect via AMOS Marketplace)",
    checkout_url: DEFAULT_STRIPE_CHECKOUT_URL,
    plans: [
      {
        id: "starter",
        name: "Starter",
        price_monthly_usd: 99,
        seats: "Up to 150 active invoices & estimates",
        features: [
          "Aging buckets (15d, 30d, 60d+) & stale estimate recovery",
          "Owner-approved SMS & email nudges synced to AMOS Portfolio Inbox",
          "Canonical OperationReceipt v2 SHA-256 ledger",
          "QuickBooks/Stripe hosted payment link workflow",
        ],
      },
      {
        id: "pro_shop",
        name: "Pro Shop",
        price_monthly_usd: 199,
        seats: "Unlimited invoices & multi-branch routing",
        features: [
          "Everything in Starter",
          "PostgreSQL FORCE RLS multi-tenant shop isolation",
          "Authenticated MCP agent automation & custom tone templates",
          "Priority SES/SMS deliverability & ROI analytics",
        ],
      },
    ],
  },
  capabilities: [
    "aging_receivables_tracking",
    "stale_estimate_recovery",
    "ai_nudge_drafting",
    "human_in_the_loop_owner_approval",
    "portfolio_inbox_sync",
    "amos_receipt_v2",
    "postgres_force_rls",
    "recovery_roi_modeling",
    "mcp_jsonrpc_2_0",
  ],
  tools: [
    {
      name: "list_overdue_invoices",
      description:
        "List overdue contractor invoices and stale estimates filtered by aging bucket (15d, 30d, 60d+, stale_estimate), status, or trade.",
      access: "read",
      governance: "read_only",
    },
    {
      name: "draft_recovery_nudge",
      description:
        "Draft a tailored SMS or email recovery reminder for a specific invoice or stale estimate. Always routes to the Owner Approval Queue and AMOS Portfolio Inbox (never dispatches autonomously) and emits canonical OperationReceipt v2.",
      access: "write",
      governance: "owner_approval_required",
    },
    {
      name: "mark_invoice_recovered",
      description:
        "Mark an overdue invoice or stale estimate as paid/recovered with payment reference and recovery method, superseding open nudges and emitting a canonical OperationReceipt v2.",
      access: "write",
      governance: "authenticated_receipted_write",
    },
    {
      name: "get_recovery_metrics",
      description:
        "Return live KPI summary including total overdue dollars, stale estimate pipeline, recovered cash this month, pending approvals, bucket breakdown, and recovery rate.",
      access: "read",
      governance: "read_only",
    },
  ],
  governanceRails: {
    auth_policy:
      "Authenticated requests (X-Amos-Identity or Authorization: Bearer JWT with active 'app.access' entitlement) scope all reads and writes strictly to that contractor shop's org_id via PostgreSQL FORCE RLS. Unauthenticated browser visitors receive an isolated per-session HttpOnly sandbox cookie (amos_sandbox_sid, bounded 250-session LRU, 2h TTL). MCP write tools (/api/mcp) strictly require valid JWT/Bearer auth unless explicit X-Amos-Sandbox header or AMOS_DEMO_MODE=1 is passed.",
    approval_policy:
      "Zero autonomous customer SMS/email dispatch. Every 15d/30d reminder, stale estimate follow-up, and 60d+ payment escalation enters amos_approval_queue (status: pending) and syncs to AMOS Portfolio Inbox until explicitly approved by the shop owner.",
    audit_policy:
      "Every state-mutating action persists a canonical AMOS OperationReceipt v2 (amos.receipt.v2) with deterministic SHA-256 receipt_hash inside PostgreSQL FORCE RLS storage.",
  },
  entrypoints: {
    dashboard: "/",
    health: "/api/health",
    invoices_api: "/api/invoices",
    approvals_api: "/api/approvals",
    receipts_api: "/api/receipts",
    mcp: "/api/mcp",
    agent_card: "/.well-known/agent.json",
    llms_txt: "/llms.txt",
    agent_context: "/agent-context.md",
  },
  ecosystemLinks: {
    amos_labs: "https://amoslabs.com",
    amos_marketplace: "https://marketplace.amoslabs.com",
    amos_whitepaper: "https://github.com/amos-labs/.github/blob/main/WHITEPAPER.md",
  },
};

let dbInstance: AmosDb | null = null;
let schemaReadyPromise: Promise<unknown> | null = null;

export function getDb(): AmosDb {
  if (!dbInstance) {
    dbInstance = createAmosDb({
      applicationName: APP_SLUG,
    });
  }
  return dbInstance;
}

export function setDbForTesting(customDb: AmosDb | null): void {
  dbInstance = customDb;
  schemaReadyPromise = null;
}

export function ensureAppSchema(): Promise<unknown> {
  const db = getDb();
  if (!schemaReadyPromise) {
    schemaReadyPromise = db.ensureSchema().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
}

export interface VerifiedWriteContext {
  identity: AmosIdentity;
  demo: boolean;
}

export async function authenticateWriteRequest(
  request: Request
): Promise<VerifiedWriteContext> {
  const identity = await verifyAmosRequest(request);
  const ent = requireEntitlement(identity, "app.access");
  return {
    identity,
    demo: ent.demo,
  };
}

export interface ReadRequestContext {
  identity: AmosIdentity | null;
  orgId: string;
  demo: boolean;
  readOnlyPreview: boolean;
}

export async function resolveReadRequest(
  request: Request
): Promise<ReadRequestContext> {
  const hasAuth = Boolean(
    request.headers.get("x-amos-identity") || request.headers.get("authorization")
  );

  if (hasAuth) {
    const identity = await verifyAmosRequest(request);
    const ent = requireEntitlement(identity, "app.access");
    return {
      identity,
      orgId: identity.orgId,
      demo: ent.demo,
      readOnlyPreview: false,
    };
  }

  const demoWriteEnabled = process.env.AMOS_DEMO_MODE === "1";
  return {
    identity: null,
    orgId: DEMO_ORG_ID,
    demo: true,
    readOnlyPreview: !demoWriteEnabled,
  };
}

export async function resolveSessionRequest(
  request: Request
): Promise<ResolvedAmosSession> {
  return resolveAmosSession(request, {
    requiredEntitlement: "app.access",
    sandboxActor: "Shop Owner (Sandbox)",
  });
}

export { jsonWithSession };

export function getAgentCard(): Record<string, unknown> {
  return buildAgentCard(APP_CONFIG);
}

export function getLlmsTxt(): string {
  return buildLlmsTxt(APP_CONFIG);
}
