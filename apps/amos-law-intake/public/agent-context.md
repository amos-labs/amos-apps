# Agent Operational Runbook — Law Firm Intake & Matter Desk (`amos-law-intake`)

This runbook defines how AI agents (AMOS Autonomous Operators or external MCP clients) safely operate **Law Firm Intake & Matter Desk** on behalf of a solo or small law firm (2–20 attorneys).

---

## 1. Service Identity & Ecosystem Fit

- **Slug:** `amos-law-intake`
- **Product Shape:** `standalone-app`
- **Ecosystem:** `amos` (plugs into AMOS Managed Platform collections, Stripe Connect retainers, and AMOS Marketplace workflow resale)
- **Pricing:** `$149/mo solo · $299/mo small firm (2–20 attorneys)`
- **Marketplace & Billing URL:** `process.env.NEXT_PUBLIC_STRIPE_CHECKOUT_URL || "https://marketplace.amoslabs.com/apps/law-firm-matter-kit"`
- **Ecosystem References:**
  - AMOS Labs: https://amoslabs.com
  - AMOS Marketplace: https://marketplace.amoslabs.com
  - AMOS Whitepaper: https://github.com/amos-labs/.github/blob/main/WHITEPAPER.md

---

## 2. Hard Governance Rails (Bar Ethics & Approval Gates)

1. **Zero Autonomous Outbound Client Communication:**
   - Agents MUST NEVER send engagement letters, legal advice, or retainer follow-up emails directly to prospective clients.
   - All client-facing drafts created by `queue_engagement_letter` enter `status: "pending_approval"` in the **Partner Approval Queue**.
   - Only a human partner clicking **Approve & Send** (`PATCH /api/intakes` with `action: "approve_item"`) releases the communication and advances the intake stage to `engagement_sent`.
2. **Mandatory Conflict-of-Interest Screening:**
   - Every new intake (`stage: "new"`) must run through `run_conflict_check` before drafting an engagement letter.
   - If `status: "potential_conflict"` is returned, the agent MUST halt engagement drafting and escalate to a partner for Model Rule 1.7 / 1.9 screening or written waiver sign-off (`clear_conflict_waiver`).
3. **Immutable Audit Trail (`OperationReceipt`):**
   - Every intake creation, conflict check, waiver, stage change, draft queue, and partner approval emits a timestamped `OperationReceipt` (`RCPT-2026-NNNN`) visible in the **Operation Receipts** tab.

---

## 3. REST API Reference

### `GET /api/health`
Returns service liveness and ecosystem metadata:
```json
{
  "ok": true,
  "service": "amos-law-intake",
  "version": "1.0.0",
  "product_shape": "standalone-app",
  "ecosystem": "amos"
}
```

### `GET /api/intakes`
Query parameters: `?stage=new|conflict_check|engagement_sent|retained|declined`, `?practiceArea=...`, `?q=...`
Returns `{ ok, intakes, approvals, receipts, metrics, weeklyDigest }`.

### `POST /api/intakes`
Creates a prospective client intake (used by `/intake` portal and dashboard modal).
Required body fields: `clientName`, `clientEmail`, `practiceArea`, `summary`.
Optional fields: `companyName`, `clientPhone`, `matterTitle`, `opposingParty`, `urgency` (`standard|high|urgent`), `estimatedRetainerCents`, `source`.

### `PATCH /api/intakes`
Structured workflow mutations via `action`:
- `run_conflict_check`: `{ action: "run_conflict_check", intakeId, checkedBy?, opposingPartyOverride? }`
- `clear_conflict_waiver`: `{ action: "clear_conflict_waiver", intakeId, partnerName, waiverNotes }`
- `transition_stage`: `{ action: "transition_stage", intakeId, stage, actor? }`
- `queue_engagement_letter`: `{ action: "queue_engagement_letter", intakeId, actionType?: "engagement_letter" | "retainer_followup" | "weekly_digest", retainerAmountCents?, customNotes? }`
- `approve_item`: `{ action: "approve_item", approvalId, partnerName }`
- `reject_item`: `{ action: "reject_item", approvalId, partnerName, reason? }`

---

## 4. MCP JSON-RPC 2.0 Endpoint (`POST /api/mcp`)

Supports `initialize`, `notifications/initialized`, `ping`, `tools/list`, and `tools/call`.

### Exposed Tools
1. **`list_intakes`** — Filters: `stage`, `practiceArea`, `query`. Returns live KPI metrics and matching intake records.
2. **`create_intake`** — Required: `clientName`, `clientEmail`, `practiceArea`, `summary`. Optional: `companyName`, `matterTitle`, `opposingParty`, `urgency`, `estimatedRetainerCents`. Logs receipt with `actorType: "mcp_client"`.
3. **`run_conflict_check`** — Required: `intakeId` (ID or Matter Number). Optional: `checkedBy`, `opposingPartyOverride`. Screens opposing party and client against firm registry + active matters, updates intake to `conflict_check` if `new`, and records `conflict_verified` receipt.
4. **`queue_engagement_letter`** — Required: `intakeId`. Optional: `actionType` (`engagement_letter` | `retainer_followup`), `retainerAmountCents`, `customNotes`. Always creates a `pending_approval` item with a pre-bound Stripe Connect retainer link.

---

## 5. Stripe Connect Billing & Retainer Flow

1. **Firm Subscription:** Solo firms ($149/mo) and small firms ($299/mo, 2–20 attorneys) activate via `NEXT_PUBLIC_STRIPE_CHECKOUT_URL` (defaulting to `https://marketplace.amoslabs.com/apps/law-firm-matter-kit`).
2. **Client Trust Retainers:** Every intake automatically receives a matter-scoped Stripe Connect checkout URL (`?matter=MAT-2026-XXXX&retainer_usd=...`) embedded into both the `/intake` confirmation step and partner-approved engagement letters.
3. **Workflow Resale:** Firms that refine practice-specific intake forms, conflict checklists, and engagement templates can publish them on AMOS Marketplace to earn recurring kit revenue from peer firms.

---

## 6. Daily AI Operating SOP

1. **08:00 Local — Morning Intake Sweep:** Call `list_intakes` with `stage: "new"`. Prioritize `urgent` and `high` matters first.
2. **08:05 Local — Automated Conflict Screening:** For each `new` intake, invoke `run_conflict_check`.
   - If `clear`: call `queue_engagement_letter` (`actionType: "engagement_letter"`) so a partner can review and approve during morning triage.
   - If `potential_conflict`: do NOT queue an engagement letter; leave flagged for supervising partner Model Rule 1.9 review.
3. **14:00 Local — Retainer Follow-Up Check:** Call `list_intakes` with `stage: "engagement_sent"`. For matters awaiting retainer >48h, invoke `queue_engagement_letter` with `actionType: "retainer_followup"`.
4. **Friday 16:00 Local — Weekly Open-Matter Digest:** Generate and queue the firm's weekly open-matter digest into the Partner Approval Queue for managing partner distribution.
