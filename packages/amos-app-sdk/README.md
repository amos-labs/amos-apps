# `@amos/app-sdk`

The reusable **Build Primitives SDK** for AMOS micro-businesses, third-party builder apps, and autonomous agent-built apps.

Minimal, auditable dependencies (**only `pg`** at runtime; JWT/JWKS crypto uses Node's built-in `node:crypto`), dual **ESM + CommonJS** exports, full TypeScript types, and zero magic fallbacks.

---

## What You Get Out of the Box

| Module | Primitive | What It Solves |
|---|---|---|
| `db.ts` | `createAmosDb` | Real PostgreSQL `pg.Pool` + idempotent `FORCE ROW LEVEL SECURITY` bootstrap (`ensureSchema`) + transaction-scoped `withOrg(orgId, fn)` (`set_config('app.current_org_id', $1, true)`). Falls back cleanly to a durable atomic JSON/NDJSON store when `DATABASE_URL` is unset, and truthfully reports `storageMode: "postgres" \| "file-dev"` in `/api/health`. |
| `auth.ts` | `verifyAmosRequest`, `requireEntitlement`, `requireScopes` | Verifies `X-Amos-Identity` or `Authorization: Bearer <jwt>` via remote **JWKS** (`RS256`/`ES256`/`EdDSA`, TTL-cached with key-rotation refresh) or **HS256** shared secret (`AMOS_APP_SHARED_SECRET`). Fails closed with HTTP `401`/`403` by default. Explicit preview sandbox opt-in via `AMOS_DEMO_MODE=1` (always tagged `demo: true`, never silent). |
| `receipts.ts` | `createOperationReceiptV2`, `verifyOperationReceiptV2`, `persistAndEmitReceipt` | Canonical **AMOS `OperationReceipt` v2** (`receipt_version: "2"`, deterministic SHA-256 `receipt_hash`, `inputs_digest`, `outputs_digest`, derived verdict, `ScopeClassification`). Stored in Postgres `amos_operation_receipts` and fail-safely forwarded to `AMOS_PLATFORM_URL`. |
| `approvals.ts` | `createApprovalRequest`, `resolveApprovalRequest` | Unified **Portfolio Inbox Approvals**. Persists pending approvals in `amos_approval_queue`, syncs natively to AMOS Desktop, Terminal `/inbox sync`, and iPhone Companion via `AMOS_PLATFORM_URL`, and emits canonical `OperationReceipt` v2 + structured feedback signals on approve/deny. |
| `mcp.ts` | `createMcpHandler`, `buildAgentCard`, `buildLlmsTxt` | Standard **JSON-RPC 2.0 MCP** (`initialize`, `tools/list`, `tools/call`) with fail-closed auth/entitlement/scope enforcement on writes, automatic `OperationReceipt` v2 emission on every write tool call, and compliant `/.well-known/agent.json` + `/llms.txt` generators. |

---

## Create & Deploy a Multi-Tenant AMOS App in 5 Minutes

Whether you're on **Omarchy**, building as an AMOS customer, or running an autonomous coding agent:

### 1. Build the SDK (once per checkout)

```bash
cd packages/amos-app-sdk
npm install
npm run build
npm test
```

### 2. Scaffold a new governed AMOS app

```bash
node scripts/init-app.mjs amos-field-dispatch \
  --name "Field Service Dispatch Desk" \
  --description "Governed dispatch, ETA updates, and work-order approvals for field teams." \
  --price "$99/mo per branch"
```

This creates `apps/amos-field-dispatch` with:
- `src/lib/amos.ts` — org-scoped DB + MCP tools + approval queue
- `src/app/api/health/route.ts` — truthful `storageMode: "postgres" | "file-dev"` probe
- `src/app/api/mcp/route.ts` — authenticated JSON-RPC 2.0 MCP server
- `src/app/api/approvals/route.ts` — human approval queue synced with AMOS Portfolio Inbox
- `src/app/api/receipts/route.ts` — verifiable `OperationReceipt` v2 ledger
- `public/.well-known/agent.json` & `public/llms.txt` — machine-readable Agent Card & orientation sheet
- `amos.yaml` & `Dockerfile` — ready for one-call `core:deploy` from the monorepo root

### 3. Run & Verify Locally (Zero-Config `file-dev` Mode)

```bash
cd apps/amos-field-dispatch
npm install
npm test

# Optional: start local dev server with explicit sandbox mode
AMOS_DEMO_MODE=1 npm run dev
```

Check truthful health output:

```bash
curl -s http://localhost:3000/api/health
# {"ok":true,"service":"amos-field-dispatch","storageMode":"file-dev","databaseConfigured":false,"demoMode":true,"receiptSchema":"amos.receipt.v2",...}
```

### 4. Deploy to Production with PostgreSQL FORCE RLS

Configure production environment variables in AMOS Managed Platform (never set `AMOS_DEMO_MODE=1` in production):

```env
DATABASE_URL=postgres://...
AMOS_JWKS_URL=https://app.amoslabs.com/.well-known/amos-app-auth/jwks.json
AMOS_APP_SHARED_SECRET=<service-to-service-hs256-secret>
AMOS_PLATFORM_URL=https://app.amoslabs.com
AMOS_PLATFORM_API_KEY=<platform-api-key>
```

Deploy from the monorepo root using `apps/amos-field-dispatch/amos.yaml` and `apps/amos-field-dispatch/Dockerfile`.

---

## Quick API Reference

### 1. Tenant-Scoped Persistence (`db.ts`)

```ts
import { createAmosDb } from "@amos/app-sdk";

const db = createAmosDb(); // Uses DATABASE_URL if set, else durable file-dev store
await db.ensureSchema(`
  CREATE TABLE IF NOT EXISTS invoices (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL,
    amount_cents INTEGER NOT NULL
  );
  ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
  ALTER TABLE invoices FORCE ROW LEVEL SECURITY;
`);

const rows = await db.withOrg(identity.orgId, async (ctx) => {
  // Inside BEGIN ... SELECT set_config('app.current_org_id', $1, true) ... COMMIT
  if (ctx.storageMode === "postgres") {
    const res = await ctx.query("SELECT * FROM invoices");
    return res.rows;
  }
  return ctx.listRecords("invoices");
});
```

### 2. Auth & Entitlement Gate (`auth.ts`)

```ts
import { AmosAuthError, requireEntitlement, verifyAmosRequest } from "@amos/app-sdk";

export async function POST(request: Request) {
  try {
    const identity = await verifyAmosRequest(request);
    const { demo } = requireEntitlement(identity, "app.access");
    return Response.json({ ok: true, orgId: identity.orgId, demo });
  } catch (err) {
    if (err instanceof AmosAuthError) return err.toResponse(); // HTTP 401 or 403
    throw err;
  }
}
```

### 3. Canonical `OperationReceipt` v2 (`receipts.ts`)

```ts
import { createOperationReceiptV2, persistAndEmitReceipt, verifyOperationReceiptV2 } from "@amos/app-sdk";

const receipt = createOperationReceiptV2({
  orgId: identity.orgId,
  actor: identity.email ?? identity.userId,
  operation: "invoice.reminder.queued",
  intent: {
    summary: "Queue overdue invoice reminder for owner approval",
    self_modifying: false,
    scope_classification: "data_modifying",
  },
  guardrails: ["human_approval_gate", "postgres_force_rls"],
  validation: [{ id: "queued", status: "passed", detail: "Approval apr_123 created" }],
  inputs: { invoiceId: "INV-104" },
  outputs: { approvalId: "apr_123" },
});

verifyOperationReceiptV2(receipt); // { valid: true, errors: [] }
await persistAndEmitReceipt(db, receipt); // Stores in Postgres + fail-safe webhook to AMOS Platform
```

### 4. Unified Portfolio Inbox Approvals (`approvals.ts`)

```ts
import { createApprovalRequest, resolveApprovalRequest } from "@amos/app-sdk";

const { approval } = await createApprovalRequest(db, {
  orgId: identity.orgId,
  appSlug: "amos-field-dispatch",
  title: "Send $1,250 Estimate to Acme HVAC",
  summary: "Draft estimate PDF + Stripe deposit link awaiting dispatch approval.",
  actionType: "send_estimate_email",
  requestedBy: "dispatch-agent",
  payload: { to: "ops@acmehvac.example", amountCents: 125000 },
});

// Later, when approved by a human via Web, AMOS Desktop, Terminal /inbox sync, or iPhone Companion:
const { receipt, feedbackSignal } = await resolveApprovalRequest(
  db,
  approval.id,
  "approved",
  "owner@acmehvac.example",
  "Pricing confirmed; send to customer.",
  { orgId: identity.orgId }
);
```

### 5. Authenticated MCP Server + Discovery (`mcp.ts`)

```ts
import { buildAgentCard, buildLlmsTxt, createMcpHandler } from "@amos/app-sdk";

export const { GET, POST } = createMcpHandler({
  appName: "Field Service Dispatch Desk",
  appSlug: "amos-field-dispatch",
  version: "1.0.0",
  db,
  tools: [
    {
      name: "list_jobs",
      description: "List scheduled dispatch jobs",
      access: "read",
      inputSchema: { type: "object", properties: {} },
      handler: async (_args, ctx) => ({ jobs: [] }),
    },
    {
      name: "schedule_job",
      description: "Schedule a new dispatch job (authenticated + automatic OperationReceipt v2)",
      access: "write",
      requiredEntitlement: "app.access",
      inputSchema: { type: "object", required: ["customer"], properties: { customer: { type: "string" } } },
      handler: async (args) => ({ scheduled: true, customer: args.customer }),
    },
  ],
});
```

---

## Security Guarantees

1. **Fail-Closed by Default:** Unauthenticated write requests always return HTTP `401`; missing entitlements or scopes always return HTTP `403`.
2. **No Silent Production Demo Mode:** `AMOS_DEMO_MODE=1` is strictly opt-in, only applies when no token is sent (invalid/expired tokens ALWAYS get `401`), and explicitly tags responses with `demo: true`.
3. **Truthful Health Probes:** `/api/health` always reports `storageMode: "postgres" | "file-dev"` and `databaseConfigured: boolean` so production can never silently run on local file storage.
4. **Algorithm Confusion Protection:** Rejects `alg: "none"`, separates symmetric `HS256` from asymmetric JWKS keys, uses `crypto.timingSafeEqual` for HMAC comparison, and enforces `exp`/`nbf`.
5. **Independent Receipt Verification:** Every `OperationReceipt` v2 can be verified offline with `verifyOperationReceiptV2(receipt)` — deterministic canonical JSON + SHA-256 `receipt_hash` + derived verdict.
