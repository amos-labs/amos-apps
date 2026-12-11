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

export const APP_SLUG = "amos-ceu-concierge";
export const APP_NAME = "CEU & License Renewal Concierge";
export const APP_VERSION = "1.0.0";
export const PRODUCT_SHAPE = "standalone-app";
export const ECOSYSTEM = "amos";
export const DEMO_ORG_ID = "org_demo_sandbox";
export const DEFAULT_STRIPE_CHECKOUT_URL =
  "https://buy.stripe.com/28EcN55Y83lx4tZ8Mp5os03";

export const APP_CONFIG: AgentCardConfig = {
  name: APP_NAME,
  slug: APP_SLUG,
  version: APP_VERSION,
  description:
    "AI-operated continuing education (CE/CPE/CEU) gap tracker, mandatory state ethics monitor, Qwen4-assisted staff renewal reminder queue with Edit-before-Approve learning episodes, and printable audit-ready renewal binder generator backed by PostgreSQL FORCE RLS and canonical SHA-256 OperationReceipt v2 audit logs.",
  productShape: PRODUCT_SHAPE,
  targetBuyer:
    "Regulated professionals and compliance admins across Nursing (RN/NP), CPA firms, Real Estate brokerages, Insurance agencies, EMS, and Licensed Trade contractors.",
  mcpEndpoint: "/api/mcp",
  jwksUrl: DEFAULT_AMOS_JWKS_URL,
  requiredEntitlement: "app.access",
  pricing: {
    currency: "USD",
    billing_provider: "stripe_connect",
    summary:
      "$29/mo Individual Professional · $149/mo Firm / Clinic Compliance (up to 25 licenses)",
    checkout_url: DEFAULT_STRIPE_CHECKOUT_URL,
    plans: [
      {
        id: "individual",
        name: "Individual Professional",
        price_monthly_usd: 29,
        seats: "1 professional across unlimited state licenses",
        features: [
          "Unlimited CE/CPE certificate verification & real-time gap calculation",
          "Mandatory state ethics & specialty topic tracking",
          "Printable & exportable JSON/Markdown audit-ready renewal binders",
          "Canonical SHA-256 OperationReceipt v2 compliance ledger",
        ],
      },
      {
        id: "firm_clinic",
        name: "Firm / Clinic Compliance",
        price_monthly_usd: 149,
        seats: "Up to 25 licensed staff",
        features: [
          "Everything in Individual Professional",
          "Multi-staff credential matrix with PostgreSQL FORCE RLS tenant isolation",
          "AMOS Qwen4 staff renewal reminder drafting with Edit-before-Approve & Portfolio Inbox sync",
          "Authenticated JSON-RPC 2.0 MCP automation",
        ],
      },
    ],
  },
  capabilities: [
    "multi_state_ceu_gap_calculation",
    "mandatory_ethics_and_specialty_topic_tracking",
    "certificate_verification_and_credit_logging",
    "audit_ready_renewal_binder_generation",
    "qwen4_renewal_reminder_drafting",
    "human_approval_queue_edit_before_approve",
    "amos_receipt_v2",
    "postgres_force_rls",
    "isolated_public_sandbox",
    "mcp_jsonrpc_2_0",
  ],
  tools: [
    {
      name: "list_licenses",
      description:
        "List tracked professional licenses with real-time CEU completion hours, mandatory specialty/ethics gaps, days until expiration, and compliance status (compliant, at_risk, overdue).",
      access: "read",
      governance: "read_only",
    },
    {
      name: "calculate_ce_gap",
      description:
        "Compute detailed continuing-education hour deficits, missing mandatory ethics/specialty topics, late-penalty risks, and recommended remediation courses for a specific license.",
      access: "read",
      governance: "read_only",
    },
    {
      name: "log_completed_credit",
      description:
        "Record a verified continuing education certificate for a license, automatically recalculating remaining CE hours, mandatory topic satisfaction, audit readiness, and emitting a canonical SHA-256 OperationReceipt v2.",
      access: "write",
      governance: "authenticated_receipted_write",
    },
    {
      name: "generate_renewal_binder",
      description:
        "Generate an audit-ready license renewal binder with verified certificate ledger, mandatory topic checklist, attestation status, canonical SHA-256 OperationReceipt v2 integrity hash, and exportable Markdown or JSON.",
      access: "write",
      governance: "authenticated_receipted_write",
    },
  ],
  governanceRails: {
    auth_policy:
      "Authenticated requests carrying X-Amos-Identity or Authorization: Bearer <jwt> are strictly verified via JWKS or HS256 and require active 'app.access' entitlement (failing closed with HTTP 401/403). Unauthenticated browser visitors receive an isolated per-session sandbox cookie (amos_sandbox_sid) with bounded LRU+TTL memory.",
    approval_policy:
      "STAFF_EMAIL_APPROVAL_GATE: Outbound staff renewal reminders and lapse escalations always enter pending_approval inside amos_approval_queue and sync to AMOS Portfolio Inbox. Reviewers may Edit before Approve, emitting (initial_draft, final_output) learning episodes to AMOS.",
    audit_policy:
      "Every state-mutating operation emits a canonical OperationReceipt v2 (amos.receipt.v2) with deterministic SHA-256 receipt_hash.",
  },
  entrypoints: {
    dashboard: "/",
    health: "/api/health",
    licenses_api: "/api/licenses",
    credits_api: "/api/licenses/credits",
    binder_api: "/api/licenses/binder?licenseId=<id>",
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
    sandboxActor: "sandbox-compliance-admin@amoslabs.preview",
  });
}

export function getAgentCard(): Record<string, unknown> {
  return buildAgentCard(APP_CONFIG);
}

export function getLlmsTxt(): string {
  return buildLlmsTxt(APP_CONFIG);
}
