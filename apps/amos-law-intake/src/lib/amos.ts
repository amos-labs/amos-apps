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
import {
  APP_NAME,
  APP_SLUG,
  APP_VERSION,
  DEFAULT_STRIPE_CHECKOUT_URL,
  PRODUCT_SHAPE,
} from "./config.ts";

export const DEMO_ORG_ID = "org_demo_sandbox";

export const APP_CONFIG: AgentCardConfig = {
  name: APP_NAME,
  slug: APP_SLUG,
  version: APP_VERSION,
  description:
    "Standalone AMOS micro-business for solo and small law firms (2–20 attorneys) providing governed client intake triage, automated conflict-of-interest screening with canonical OperationReceipt v2 audit logs, partner-approved engagement letters & conflict waivers synced to AMOS Portfolio Inbox, Stripe Connect retainer links, and weekly open-matter digests.",
  productShape: PRODUCT_SHAPE,
  targetBuyer:
    "Solo practitioners and small law firms (2–20 attorneys) needing Bar-compliant client intake triage, conflict-check prep, and governed engagement/retainer follow-up.",
  mcpEndpoint: "/api/mcp",
  requiredEntitlement: "app.access",
  pricing: {
    currency: "USD",
    billing_provider: "stripe_connect",
    summary: "$149/mo solo · $299/mo small firm (2–20 attorneys)",
    checkout_url: DEFAULT_STRIPE_CHECKOUT_URL,
    plans: [
      {
        id: "solo",
        name: "Solo Attorney",
        price_monthly_usd: 149,
        seats: "1 attorney",
        features: [
          "Branded public intake portal (/intake)",
          "Automated conflict-check screening & canonical OperationReceipt v2 ledger",
          "Partner-approved engagement letters, conflict waivers & Stripe retainer links",
          "Weekly open-matter digest & authenticated MCP server access",
        ],
      },
      {
        id: "small-firm",
        name: "Small Firm",
        price_monthly_usd: 299,
        seats: "2–20 attorneys",
        features: [
          "Everything in Solo Attorney",
          "Multi-partner approval queues synced to AMOS Portfolio Inbox",
          "PostgreSQL FORCE RLS multi-tenant firm isolation & conflict registry",
          "AMOS Marketplace workflow packaging & resale to peer firms",
        ],
      },
    ],
  },
  capabilities: [
    "client_intake_triage",
    "public_client_intake_portal",
    "conflict_of_interest_screening",
    "partner_approval_queue",
    "engagement_letter_drafting",
    "stripe_connect_retainer_links",
    "amos_receipt_v2",
    "postgres_force_rls",
    "portfolio_inbox_sync",
    "weekly_open_matter_digest",
    "mcp_jsonrpc_2_0",
  ],
  tools: [
    {
      name: "list_intakes",
      description:
        "List prospective client intakes on the firm triage board with live KPI metrics and optional stage/practiceArea/query filters.",
      access: "read",
      governance: "read_only",
    },
    {
      name: "create_intake",
      description:
        "Create a new prospective client intake record on the firm triage board and emit a canonical OperationReceipt v2.",
      access: "write",
      governance: "authenticated_receipted_write",
    },
    {
      name: "run_conflict_check",
      description:
        "Execute a conflict-of-interest check against existing clients, opposing parties, and former matters, issuing a canonical OperationReceipt v2 and queueing a conflict waiver approval when conflicts are flagged.",
      access: "write",
      governance: "conflict_verified",
    },
    {
      name: "queue_engagement_letter",
      description:
        "Draft an engagement letter or retainer follow-up with a Stripe Connect retainer link and place it into pending_approval for mandatory human partner approval via AMOS Portfolio Inbox. Never sends externally without partner sign-off.",
      access: "write",
      governance: "partner_approval_required",
    },
  ],
  governanceRails: {
    auth_policy:
      "Authenticated requests (X-Amos-Identity or Authorization: Bearer JWT with active 'app.access' entitlement) scope all reads and writes strictly to that firm's org_id via PostgreSQL FORCE RLS. Unauthenticated browser visitors receive an isolated per-session HttpOnly sandbox cookie (amos_sandbox_sid, bounded 250-session LRU, 2h TTL). MCP write tools (/api/mcp) strictly require valid JWT/Bearer auth unless explicit X-Amos-Sandbox header or AMOS_DEMO_MODE=1 is passed.",
    external_email_policy:
      "NEVER auto-send engagement letters, retainer follow-ups, conflict waivers, or digests externally. All outbound client communications MUST enter pending_approval in amos_approval_queue and require explicit human partner Approve & Send.",
    conflict_check_policy:
      "All adversarial matters MUST undergo conflict screening against active clients, former matters, and opposing parties before engagement dispatch. Flagged conflicts queue a partner conflict_override approval and require documented Model Rule 1.9 waiver clearance.",
    audit_policy:
      "Every state-mutating action persists a canonical AMOS OperationReceipt v2 (amos.receipt.v2) with deterministic SHA-256 receipt_hash inside PostgreSQL FORCE RLS storage.",
  },
  entrypoints: {
    dashboard: "/",
    public_intake_portal: "/intake",
    health: "/api/health",
    intakes_api: "/api/intakes",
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
    marketplace_kit: DEFAULT_STRIPE_CHECKOUT_URL,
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

/**
 * Resolve org context for read-only UI/API requests:
 * - When credentials are provided (X-Amos-Identity or Authorization), strictly verify JWT + app.access entitlement.
 * - When no credentials are provided, allow read-only preview of the seeded demo sandbox org so the public UI renders cleanly.
 */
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
    sandboxActor: "David Sterling, Esq. (Sandbox)",
  });
}

export { jsonWithSession };

export function getAgentCard(): Record<string, unknown> {
  return buildAgentCard(APP_CONFIG);
}

export function getLlmsTxt(): string {
  return buildLlmsTxt(APP_CONFIG);
}
