# AMOS CRM & Marketing Funnel — Agent Operational Runbook (`agent-context.md`)

**Service:** `amos-crm-funnel` (`v1.0.0`)  
**Product Shape:** `standalone-app` (replaces retired SSR `/crm` and `/marketing` routes from `amos-managed-platform`)  
**Ecosystem:** `amos`  
**License:** Included with AMOS · $79/mo standalone commercial license

---

## 1. Architecture & Integrations

AMOS CRM & Marketing Funnel runs as a standalone Next.js 16 web service exposing both an operator UI (`/`) and machine-readable APIs:

- **AMOS Collections:** Stores pipeline leads, stage transitions, and segment queries (`all_leads`, `quiet_30d`, `proposals_open`).
- **SES Sending Domains:** Dispatches approved nurture sequences through verified domains (default `mail.amoslabs.com`) only after human approval.
- **Stripe Connect Attribution:** Reconciles `won` pipeline deals with Stripe customer records (`cus_...`) and computes real-time source-attributed MRR across `Organic`, `X/LinkedIn`, `Referral`, and `Direct`.
- **Governance Receipt Log:** Every consequential action emits an immutable receipt (`rcpt_...`) tagged with policy ID (`SES_APPROVAL_GATE_V1`, `STRIPE_ATTRIBUTION_SYNC`, `CRM_WRITE_AUDIT`).

---

## 2. REST API Endpoints

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Health probe returning `{ ok: true, service: "amos-crm-funnel", version: "1.0.0", ... }` |
| `GET` | `/api/leads` | List leads (optional `?stage=`, `?source=`, `?segment=`), metrics, segments, and receipts |
| `POST` | `/api/leads` | Create or upsert a lead (`name`, `email`, `company`, `value`, `source`, `stage`, `notes`) |
| `PATCH` | `/api/leads` | Update a lead by `id` (`advanceStage: true` or explicit `stage`, `value`, `source`, `notes`) |
| `GET` | `/api/campaigns` | List campaigns, live segment counts, metrics, and receipts |
| `POST` | `/api/campaigns` | Draft a campaign (`name`, `subject`, `bodyPreview`, `segment`) — **always** enters `pending_approval` |
| `PATCH` | `/api/campaigns` | Human review gate: `{ id, action: "approve" \| "reject", approvedBy }` |
| `GET` | `/api/receipts` | Retrieve recent governance audit receipts |
| `POST` | `/api/mcp` | JSON-RPC 2.0 MCP endpoint (`initialize`, `tools/list`, `tools/call`) |

---

## 3. MCP Tool Schemas (`POST /api/mcp`)

### `list_leads`
- **Input:** `{ stage?: "new" | "contacted" | "proposal" | "won", source?: "Organic" | "X/LinkedIn" | "Referral" | "Direct", segment?: "all_leads" | "quiet_30d" | "proposals_open" }`
- **Behavior:** Returns matching leads with count and active filter summary.

### `upsert_lead`
- **Input:** `{ id?: string, name: string, email: string, company: string, value: number, stage?: LeadStage, source?: LeadSource, notes?: string }`
- **Behavior:** Matches existing lead by `id` or `email` (case-insensitive) or creates a new lead. When stage becomes `won`, links a Stripe Connect customer ID and logs `STRIPE_ATTRIBUTION_SYNC`.

### `draft_campaign`
- **Input:** `{ name: string, subject: string, bodyPreview: string, segment: "all_leads" | "quiet_30d" | "proposals_open", senderDomain?: string }`
- **Behavior:** Computes live recipient count and **always** parks the campaign with `status: "pending_approval"` and `createdBy: "ai_agent"`. Returns a `governance_notice` reminding the agent that human approval is mandatory.

### `get_funnel_metrics`
- **Input:** `{}`
- **Behavior:** Returns open pipeline value, won Stripe MRR, win rate, stage breakdown, first-party source attribution table, pending approvals count, and live segment sizes.

---

## 4. Governance & Approval Rules (`SES_APPROVAL_GATE_V1`)

1. **Zero Unapproved Blasts:** AI agents may inspect leads, enrich notes, upsert inbound contacts, and draft targeted campaigns — but **cannot** approve or send campaigns.
2. **Mandatory Human Sign-Off:** Every campaign drafted via UI, REST, or MCP enters `pending_approval`. An explicit human click on **Approve & Send (Log Receipt)** in the Campaign Studio transitions the campaign to `approved_sent` and records an immutable SES send receipt.
3. **No Re-Execution:** Once a campaign is `approved_sent` or `rejected`, `PATCH /api/campaigns` rejects subsequent mutations with HTTP `409 Conflict`.

---

## 5. Billing & Stripe Connect Flow

- **Included with AMOS:** Active AMOS workspace operators use `amos-crm-funnel` as a bundled standalone app with zero per-seat CRM tax.
- **Standalone Commercial License ($79/mo):** External SMBs and agencies subscribe via Stripe Connect checkout (`NEXT_PUBLIC_STRIPE_CHECKOUT_URL`, defaulting to `https://marketplace.amoslabs.com/apps/amos-crm-marketing`).
- **Revenue Attribution:** Won deals automatically link `stripeCustomerId` and roll up into first-party channel MRR without third-party tracking cookies.

---

## 6. Daily AI Operating SOP

1. **08:00 UTC — Funnel Snapshot:** Call `get_funnel_metrics` to inspect open pipeline, win rate, and `quiet_30d` / `proposals_open` counts.
2. **08:15 UTC — Pipeline Hygiene:** Call `list_leads` for `quiet_30d` and `proposals_open`. Enrich any newly captured inbound contacts via `upsert_lead` with verified source tags.
3. **08:30 UTC — Governed Drafts:** If `quiet_30d` >= 2 or `proposals_open` >= 1 and no matching draft is pending, call `draft_campaign` with concise, value-led copy. Confirm `status === "pending_approval"`.
4. **09:00 UTC — Human Review Window:** Notify the human operator of pending drafts in the Approval Queue. Never attempt to bypass `SES_APPROVAL_GATE_V1`.
5. **17:00 UTC — Attribution Reconciliation:** Re-run `get_funnel_metrics` after human deal updates to report daily Stripe Connect MRR by acquisition channel.

---

## 7. Ecosystem Links

- AMOS Labs: https://amoslabs.com
- AMOS Marketplace: https://marketplace.amoslabs.com
- Whitepaper: https://github.com/amos-labs/.github/blob/main/WHITEPAPER.md
