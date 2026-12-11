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

export const APP_SLUG = "amos-winback-engine";
export const APP_NAME = "Review, Quote & Missed-Call Win-Back Engine";
export const APP_VERSION = "1.0.0";
export const PRODUCT_SHAPE = "standalone-app";
export const ECOSYSTEM = "amos";
export const DEFAULT_STRIPE_CHECKOUT_URL =
  "https://buy.stripe.com/3cIbJ1dqA7BNf8D1jX5os04";

export const APP_CONFIG: AgentCardConfig = {
  name: APP_NAME,
  slug: APP_SLUG,
  version: APP_VERSION,
  description:
    "AI-operated local-service growth engine for roofing, dental, HVAC, medspas, home services, and multi-location agencies. Converts completed jobs into 5-star Google reviews, revives 30-day dead quotes, and rescues missed calls with instant text-back — gated by an owner Edit-before-Approve queue synced to AMOS Portfolio Inbox and canonical OperationReceipt v2 records inside PostgreSQL FORCE RLS storage.",
  productShape: PRODUCT_SHAPE,
  targetBuyer:
    "Local service businesses (roofing, dental, HVAC, medspas, home services) and multi-location marketing agencies",
  mcpEndpoint: "/api/mcp",
  jwksUrl: DEFAULT_AMOS_JWKS_URL,
  requiredEntitlement: "app.access",
  pricing: {
    currency: "USD",
    billing_provider: "stripe_connect",
    summary: "$79/mo per location (Stripe Connect via AMOS Marketplace)",
    checkout_url: DEFAULT_STRIPE_CHECKOUT_URL,
    plans: [
      {
        id: "per_location",
        name: "Per-Location Growth Plan",
        price_monthly_usd: 79,
        seats: "Per active business location",
        features: [
          "Completed job -> 5-star Google review SMS & email sequences",
          "30-day dead quote win-back offers & Monday Pipeline Scorecard",
          "Sub-30s missed-call instant text-back rescue queue",
          "Owner Edit-before-Approve gate & canonical OperationReceipt v2 ledger",
        ],
      },
    ],
  },
  capabilities: [
    "monday_pipeline_scorecard",
    "completed_job_google_review_drafting",
    "thirty_day_dead_quote_winback_sequences",
    "missed_call_instant_text_back_log",
    "owner_human_approval_queue",
    "edit_before_approve_preference_learning",
    "amos_receipt_v2",
    "postgres_force_rls",
    "mcp_jsonrpc_2_0",
  ],
  tools: [
    {
      name: "list_winback_candidates",
      description:
        "List completed jobs, 30-day dead quotes, and missed-call leads eligible for review requests, win-back offers, or instant text-back.",
      access: "read",
      governance: "read_only",
    },
    {
      name: "queue_review_request",
      description:
        "Draft a personalized 5-star Google review SMS or email for a completed job and enqueue it in the owner Human Approval Queue. Never auto-sends without owner approval.",
      access: "write",
      governance: "owner_approval_required",
    },
    {
      name: "queue_quote_winback",
      description:
        "Draft a personalized 30-day dead-quote win-back SMS or email offer and enqueue it in the owner Human Approval Queue. Never auto-sends without owner approval.",
      access: "write",
      governance: "owner_approval_required",
    },
    {
      name: "get_monday_scorecard",
      description:
        "Fetch the live Monday Pipeline Scorecard: reviews requested/won, dead quotes revived ($), missed calls saved, average text-back response speed, and messages awaiting owner approval.",
      access: "read",
      governance: "read_only",
    },
  ],
  governanceRails: {
    auth_policy:
      "Public visitors automatically receive an isolated per-session sandbox (amos_sandbox_sid HttpOnly cookie, bounded 250-session LRU, 2h TTL). Signed-in requests carrying X-Amos-Identity or Authorization: Bearer JWTs are verified against AMOS JWKS or HS256 secret with active 'app.access' entitlement and isolated via PostgreSQL FORCE RLS. MCP write tools fail closed (HTTP 401/403) unless authenticated or explicitly invoked with X-Amos-Sandbox-Session / AMOS_DEMO_MODE=1.",
    approval_policy:
      "Zero autonomous customer SMS/email dispatch. Every review request, 30-day dead-quote win-back offer, and missed-call text-back parks in amos_approval_queue (status: pending) supporting inline Edit-before-Approve preference learning.",
    audit_policy:
      "Every state-mutating operation persists a canonical AMOS OperationReceipt v2 (amos.receipt.v2) with deterministic SHA-256 receipt_hash.",
  },
  entrypoints: {
    dashboard: "/",
    health: "/api/health",
    opportunities_api: "/api/opportunities",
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
    sandboxActor: "Location Owner (Sandbox)",
  });
}

export function getAgentCard(): Record<string, unknown> {
  return buildAgentCard(APP_CONFIG);
}

export function getLlmsTxt(): string {
  return buildLlmsTxt(APP_CONFIG);
}

export { AmosAuthError, jsonWithSession, resolveAmosSession };

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 200;

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Parse and validate a JSON request body. Returns null when the body is not
 * parseable JSON or is not a plain object (null, arrays, scalars).
 */
export async function readJsonBody(
  request: Request
): Promise<Record<string, unknown> | null> {
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    return null;
  }
  return isPlainObject(parsed) ? parsed : null;
}

/**
 * Clamp a ?limit= query param against NaN/negative/excessive values.
 */
export function parseLimitParam(raw: string | null): number {
  if (raw === null || raw.trim() === "") {
    return DEFAULT_LIMIT;
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    return DEFAULT_LIMIT;
  }
  return Math.min(MAX_LIMIT, Math.max(1, Math.floor(value)));
}

const GOOGLE_REVIEW_URL_RE = /^https:\/\/[^\s]+$/i;

/**
 * Validate an optional googleReviewUrl. Returns undefined when not provided,
 * the trimmed https URL when valid, or an error message when invalid.
 * Rejects javascript:, data:, http://, and malformed URLs.
 */
export function validateGoogleReviewUrl(
  value: unknown
): string | undefined | Error {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== "string") {
    return new Error("googleReviewUrl must be a string.");
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  if (!GOOGLE_REVIEW_URL_RE.test(trimmed)) {
    return new Error("googleReviewUrl must be a valid https:// URL.");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return new Error("googleReviewUrl must be a valid https:// URL.");
  }
  if (parsed.protocol !== "https:" || !parsed.hostname.includes(".")) {
    return new Error("googleReviewUrl must be a valid https:// URL.");
  }
  return trimmed;
}

const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

/**
 * Validate an optional email. Returns undefined when not provided, the
 * trimmed email when valid, or an error message when invalid.
 */
export function validateOptionalEmail(
  value: unknown
): string | undefined | Error {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== "string") {
    return new Error("email must be a string.");
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  if (trimmed.length > 320 || !EMAIL_RE.test(trimmed)) {
    return new Error("email must be a valid email address.");
  }
  return trimmed;
}

/**
 * Validate an optional amountUsd: must be a finite number > 0.
 */
export function validateAmountUsd(
  value: unknown
): [number | undefined, Error | null] {
  if (value === undefined || value === null) {
    return [undefined, null];
  }
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return [
      undefined,
      new Error("amountUsd must be a finite number greater than 0."),
    ];
  }
  return [value, null];
}

/**
 * Validate an optional ageDays: must be a finite integer 0..36500.
 */
export function validateAgeDays(
  value: unknown
): [number | undefined, Error | null] {
  if (value === undefined || value === null) {
    return [undefined, null];
  }
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > 36500
  ) {
    return [
      undefined,
      new Error("ageDays must be an integer between 0 and 36500."),
    ];
  }
  return [value, null];
}

/**
 * Validate an optional responseSpeedSec: must be a finite number 0..86400.
 */
export function validateResponseSpeedSec(
  value: unknown
): [number | undefined, Error | null] {
  if (value === undefined || value === null) {
    return [undefined, null];
  }
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 86400
  ) {
    return [
      undefined,
      new Error("responseSpeedSec must be a finite number between 0 and 86400."),
    ];
  }
  return [value, null];
}

/**
 * Validate an optional reviewRating: must be a finite integer 1..5.
 */
export function validateReviewRating(
  value: unknown
): [number | undefined, Error | null] {
  if (value === undefined || value === null) {
    return [undefined, null];
  }
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > 5
  ) {
    return [
      undefined,
      new Error("reviewRating must be an integer from 1 to 5."),
    ];
  }
  return [value, null];
}
