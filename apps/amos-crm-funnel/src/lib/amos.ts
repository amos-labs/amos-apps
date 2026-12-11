import {
  AmosAuthError,
  DEFAULT_AMOS_JWKS_URL,
  buildAgentCard,
  buildLlmsTxt,
  createAmosDb,
  jsonWithSession,
  resolveAmosSession,
  type AgentCardConfig,
  type AmosDb,
  type RequestLike,
  type ResolvedAmosSession,
} from "@amos/app-sdk";

export { AmosAuthError, jsonWithSession, resolveAmosSession };
export type { AmosDb, ResolvedAmosSession };

/**
 * Structured JSON error response for unexpected (non-auth) exceptions.
 * Never re-throws raw exceptions to the caller.
 */
export function internalErrorResponse(
  error: unknown,
  fallbackMessage = "Internal server error."
): Response {
  const message =
    error instanceof Error && error.message ? error.message : fallbackMessage;
  return Response.json({ ok: false, error: message }, { status: 500 });
}

export const APP_SLUG = "amos-crm-funnel";
export const APP_NAME = "AMOS CRM & Marketing Funnel";
export const APP_VERSION = "1.0.0";
export const PRODUCT_SHAPE = "standalone-app";
export const ECOSYSTEM = "amos";
export const DEMO_ORG_ID = "org_demo_sandbox";
export const DEFAULT_STRIPE_CHECKOUT_URL =
  "https://buy.stripe.com/9B63cvaeocW7bWr9Qt5os02";

export const APP_CONFIG: AgentCardConfig = {
  name: APP_NAME,
  slug: APP_SLUG,
  version: APP_VERSION,
  description:
    "Standalone AI-operated CRM, human-approved SES campaign studio with Edit-before-Approve learning episodes, and first-party Stripe Connect revenue attribution workspace backed by PostgreSQL FORCE RLS and canonical SHA-256 OperationReceipt v2 audit logs.",
  productShape: PRODUCT_SHAPE,
  targetBuyer:
    "Owner-run SMBs, agencies, and AMOS micro-business operators seeking fast governed CRM, email nurture campaigns, and first-party Stripe revenue attribution without bloated legacy SaaS.",
  mcpEndpoint: "/api/mcp",
  jwksUrl: DEFAULT_AMOS_JWKS_URL,
  requiredEntitlement: "app.access",
  pricing: {
    currency: "USD",
    billing_provider: "stripe_connect",
    summary: "Included with AMOS · $79/mo standalone commercial license",
    checkout_url: DEFAULT_STRIPE_CHECKOUT_URL,
    plans: [
      {
        id: "standalone",
        name: "Standalone Commercial License",
        price_monthly_usd: 79,
        seats: "Unlimited contacts, pipelines & governed SES segments",
        features: [
          "4-stage Kanban CRM with one-click stage advancement & first-party source attribution",
          "AMOS Qwen4 SES campaign drafting with mandatory Human Approval Queue & Edit-before-Approve",
          "PostgreSQL FORCE RLS multi-tenant org isolation + isolated per-visitor public sandbox",
          "Canonical SHA-256 OperationReceipt v2 ledger & authenticated JSON-RPC 2.0 MCP server",
        ],
      },
    ],
  },
  capabilities: [
    "pipeline_kanban_crm",
    "one_click_stage_advancement",
    "qwen4_ses_campaign_drafting",
    "human_approval_gate_edit_before_approve",
    "first_party_stripe_connect_attribution",
    "amos_receipt_v2",
    "postgres_force_rls",
    "isolated_public_sandbox",
    "mcp_jsonrpc_2_0",
  ],
  tools: [
    {
      name: "list_leads",
      description:
        "List CRM leads from AMOS CRM & Marketing Funnel with optional filtering by stage, attribution source, or nurture segment.",
      access: "read",
      governance: "read_only",
    },
    {
      name: "upsert_lead",
      description:
        "Create a new lead or update an existing lead matched by id or email. Emits a canonical SHA-256 OperationReceipt v2 and links Stripe Connect attribution when moved to 'won'.",
      access: "write",
      governance: "authenticated_receipted_write",
    },
    {
      name: "draft_campaign",
      description:
        "Draft an email or nurture campaign to a CRM segment (all_leads, quiet_30d, proposals_open) via AMOS Qwen4 with deterministic fallback. Always parks in pending_approval inside amos_approval_queue for explicit human review or Edit-before-Approve.",
      access: "write",
      governance: "human_approval_required",
    },
    {
      name: "get_funnel_metrics",
      description:
        "Return real-time funnel pipeline value, stage breakdown, first-party Stripe Connect revenue attribution by source, win rate, and pending human approval counts.",
      access: "read",
      governance: "read_only",
    },
  ],
  governanceRails: {
    auth_policy:
      "Authenticated requests carrying X-Amos-Identity or Authorization: Bearer <jwt> are strictly verified via JWKS or HS256 and require active 'app.access' entitlement (failing closed with HTTP 401/403). Unauthenticated browser visitors receive an isolated per-session sandbox cookie (amos_sandbox_sid) with bounded LRU+TTL memory.",
    approval_policy:
      "SES_APPROVAL_GATE_V1: Every outbound campaign enters pending_approval in amos_approval_queue and syncs to AMOS Portfolio Inbox. Reviewers may Edit before Approve, emitting (initial_draft, final_output) learning episodes to AMOS.",
    audit_policy:
      "Every state-mutating operation emits a canonical OperationReceipt v2 (amos.receipt.v2) with deterministic SHA-256 receipt_hash.",
  },
  entrypoints: {
    dashboard: "/",
    health: "/api/health",
    leads_api: "/api/leads",
    campaigns_api: "/api/campaigns",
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
    stripe_checkout: DEFAULT_STRIPE_CHECKOUT_URL,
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

export async function resolveRequestSession(
  request: RequestLike
): Promise<ResolvedAmosSession> {
  return resolveAmosSession(request, {
    requiredEntitlement: "app.access",
    sandboxActor: "sandbox-operator@amoslabs.preview",
  });
}

export function getAgentCard(): Record<string, unknown> {
  return buildAgentCard(APP_CONFIG);
}

export function getLlmsTxt(): string {
  return buildLlmsTxt(APP_CONFIG);
}
