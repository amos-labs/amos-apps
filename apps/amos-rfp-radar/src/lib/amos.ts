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
  type ResolvedAmosSession,
} from "@amos/app-sdk";

export const APP_SLUG = "amos-rfp-radar";
export const APP_NAME = "RFP Opportunity Radar & Bid-Prep Desk";
export const APP_VERSION = "1.0.0";
export const PRODUCT_SHAPE = "standalone-app";
export const ECOSYSTEM = "amos";
export const DEFAULT_STRIPE_CHECKOUT_URL =
  "https://buy.stripe.com/4gM14ngCMbS32lRbYB5os05";

export const AMOS_TEMPLATES = [
  "rfp_opportunity_monitor",
  "rfp_amendment_monitor",
  "rfp_evidence_monitor",
  "rfp_research_dispatch",
] as const;

export const APP_CONFIG: AgentCardConfig = {
  name: APP_NAME,
  slug: APP_SLUG,
  version: APP_VERSION,
  description:
    "AI-operated visual RFP opportunity radar, amendment delta monitor, SOW/PWS evidence packet desk, and human-gated Go/No-Go bid dispatch workspace built on AMOS Managed Platform's 11 rfp_research MCP tools and 4 deterministic automation templates (rfp_opportunity_monitor, rfp_amendment_monitor, rfp_evidence_monitor, rfp_research_dispatch) with Edit-before-Approve preference learning and canonical OperationReceipt v2 audit logs.",
  productShape: PRODUCT_SHAPE,
  targetBuyer:
    "GovCon prime & sub contractors, commercial roofing & construction contractors, public-sector law firms, digital agencies, and public safety training academies",
  mcpEndpoint: "/api/mcp",
  jwksUrl: DEFAULT_AMOS_JWKS_URL,
  requiredEntitlement: "app.access",
  pricing: {
    currency: "USD",
    billing_provider: "stripe_connect",
    summary: "$199/mo Growth · $399/mo GovCon & Enterprise (Stripe Connect via AMOS Marketplace)",
    checkout_url: DEFAULT_STRIPE_CHECKOUT_URL,
    plans: [
      {
        id: "growth",
        name: "Growth",
        price_monthly_usd: 199,
        seats: "Up to 40 active NAICS / municipal monitors",
        features: [
          "Up to 40 active NAICS / state / municipal RFP monitors",
          "Deterministic amendment delta alerts (rfp_amendment_monitor)",
          "Automated SOW/PWS evidence packet SHA-256 hashing",
          "Principal Edit-before-Approve Go/No-Go queue & OperationReceipt v2 ledger",
        ],
      },
      {
        id: "govcon-enterprise",
        name: "GovCon & Enterprise",
        price_monthly_usd: 399,
        seats: "Unlimited feeds & multi-principal capture desk",
        features: [
          "Unlimited SAM.gov, state, county & cooperative feeds",
          "Full 11-tool AMOS Managed Platform rfp_research MCP bridge",
          "PostgreSQL FORCE RLS multi-tenant isolation & Portfolio Inbox sync",
          "Dedicated custom NAICS scoring profiles & capture team seats",
        ],
      },
    ],
  },
  capabilities: [
    "sam_gov_and_municipal_rfp_tracking",
    "naics_fit_scoring",
    "amendment_delta_detection",
    "sow_pws_evidence_collection_and_hashing",
    "go_nogo_capture_brief_synthesis",
    "human_principal_approval_queue",
    "edit_before_approve_preference_learning",
    "amos_receipt_v2",
    "postgres_force_rls",
    "mcp_jsonrpc_2_0",
  ],
  tools: [
    {
      name: "list_rfp_opportunities",
      description:
        "List tracked federal, state, municipal, county, and regional RFP opportunities with NAICS codes, fit scores, amendment alerts, evidence readiness, and current workspace KPIs.",
      access: "read",
      governance: "read_only",
    },
    {
      name: "track_rfp_notice",
      description:
        "Register a new SAM.gov, state, municipal, or county RFP solicitation into the radar board for deterministic amendment monitoring and evidence collection.",
      access: "write",
      governance: "authenticated_receipted_write",
    },
    {
      name: "collect_notice_evidence",
      description:
        "Run the deterministic AMOS rfp_evidence_monitor template on a tracked RFP to ingest pending/missing SOW, PWS, pricing, and Q&A addendum packets with SHA-256 digests.",
      access: "write",
      governance: "authenticated_receipted_write",
    },
    {
      name: "queue_go_nogo_brief",
      description:
        "Run the AMOS rfp_research_dispatch template to synthesize a structured Go/No-Go capture brief and park it in pending_approval for human principal sign-off.",
      access: "write",
      governance: "principal_approval_required",
    },
  ],
  governanceRails: {
    auth_policy:
      "Public visitors receive an isolated per-session sandbox (amos_sandbox_sid HttpOnly cookie, bounded 250-session LRU, 2h TTL). Signed-in requests carrying X-Amos-Identity or Authorization: Bearer JWTs are verified against AMOS JWKS or HS256 secret with active 'app.access' entitlement and isolated via PostgreSQL FORCE RLS. MCP write tools fail closed (HTTP 401/403) unless authenticated or explicitly invoked with X-Amos-Sandbox-Session / AMOS_DEMO_MODE=1.",
    approval_policy:
      "Zero autonomous external bid submissions or capture resource commitments. Every Go/No-Go brief enters amos_approval_queue (status: pending) supporting principal Edit-before-Approve preference learning.",
    audit_policy:
      "Every state-mutating operation persists a canonical AMOS OperationReceipt v2 (amos.receipt.v2) with deterministic SHA-256 receipt_hash.",
  },
  entrypoints: {
    dashboard: "/",
    health: "/api/health",
    rfps_api: "/api/rfps",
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

export const dynamicDb: AmosDb = {
  get storageMode() {
    return getDb().storageMode;
  },
  get databaseConfigured() {
    return getDb().databaseConfigured;
  },
  get fallbackFilePath() {
    return getDb().fallbackFilePath;
  },
  ensureSchema(customSql?: string) {
    return getDb().ensureSchema(customSql);
  },
  withOrg<T>(orgId: string, fn: Parameters<AmosDb["withOrg"]>[1]): Promise<T> {
    return getDb().withOrg(orgId, fn) as Promise<T>;
  },
  query(text: string, params?: unknown[]) {
    return getDb().query(text, params);
  },
  health(meta) {
    return getDb().health(meta);
  },
  close() {
    return getDb().close();
  },
};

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
  request: Request
): Promise<ResolvedAmosSession> {
  await ensureAppSchema();
  return resolveAmosSession(request, {
    requiredEntitlement: "app.access",
    sandboxActor: "Managing Principal (Sandbox)",
  });
}

export function getAgentCard(): Record<string, unknown> {
  return buildAgentCard(APP_CONFIG);
}

export function getLlmsTxt(): string {
  return buildLlmsTxt(APP_CONFIG);
}

export { AmosAuthError, jsonWithSession, resolveAmosSession };
