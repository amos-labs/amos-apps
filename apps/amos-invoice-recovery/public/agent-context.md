# Agent Operational Context — Estimate & Invoice Recovery Desk (`amos-invoice-recovery`)

This runbook equips AMOS agents and external AI operators to inspect receivables, draft compliant recovery nudges, record collected payments, and stay strictly inside human-approval governance rails.

---

## 1. Service Identity & Endpoints

| Surface | Path | Method | Purpose |
| --- | --- | --- | --- |
| Web App | `/` | `GET` | Interactive Contractor Recovery Desk UI, ROI Calculator, Owner Approval Queue & Receipt Log |
| Health | `/api/health` | `GET` | Liveness probe returning `{ ok: true, service: "amos-invoice-recovery", version: "1.0.0", product_shape: "standalone-app", ecosystem: "amos" }` |
| Invoices & Queue | `/api/invoices` | `GET` | Fetch full snapshot (`metrics`, `invoices`, `nudges`, `receipts`) with optional `?bucket=&status=&trade=&search=` |
| Create Record | `/api/invoices` | `POST` | Add a new overdue invoice or stale estimate |
| Workflow Actions | `/api/invoices` | `PATCH` | Execute `draft_nudge`, `edit_nudge`, `approve_nudge`, `reject_nudge`, or `mark_paid` |
| MCP Endpoint | `/api/mcp` | `POST` | JSON-RPC 2.0 server supporting `initialize`, `tools/list`, `tools/call`, and `ping` |
| Agent Card | `/.well-known/agent.json` | `GET` | Machine-readable capability and governance manifest |

---

## 2. REST API Reference

### `POST /api/invoices`
Creates a new overdue invoice or stale estimate and logs an immutable receipt.

```json
{
  "customerName": "Timberline Commercial Park",
  "contactName": "Rachel Diaz",
  "contactEmail": "rdiaz@timberlinepark.com",
  "contactPhone": "+1-512-555-0194",
  "trade": "roofing",
  "jobTitle": "TPO Parapet Cap & Drain Scupper Retrofit",
  "amountDollars": 14250,
  "daysAging": 32,
  "recordType": "invoice"
}
```

### `PATCH /api/invoices`
Supports five explicit action types:
1. `draft_nudge`: `{ "action": "draft_nudge", "invoiceId": "INV-4821", "channel": "email", "tone": "escalation_60d", "customNote": "Offer 2-installment ACH option" }`
2. `edit_nudge`: `{ "action": "edit_nudge", "nudgeId": "NDG-...", "subject": "...", "body": "...", "channel": "sms" }`
3. `approve_nudge`: `{ "action": "approve_nudge", "nudgeId": "NDG-...", "approver": "Shop Owner" }`
4. `reject_nudge`: `{ "action": "reject_nudge", "nudgeId": "NDG-...", "reason": "Customer already promised check Friday", "approver": "Shop Owner" }`
5. `mark_paid`: `{ "action": "mark_paid", "invoiceId": "INV-4874", "recoveryMethod": "stripe_payment_link", "paymentReference": "ch_3Q9x..." }`

---

## 3. MCP JSON-RPC 2.0 Tool Schemas (`POST /api/mcp`)

### `initialize`
```json
{ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2024-11-05", "clientInfo": { "name": "amos-operator", "version": "1.0.0" } } }
```

### `tools/list`
Returns the 4 domain tools:

1. **`list_overdue_invoices`**
   - Input schema:
     - `bucket` (optional enum): `"15d" | "30d" | "60d+" | "stale_estimate"`
     - `status` (optional enum): `"overdue" | "stale_estimate" | "recovered"`
     - `trade` (optional enum): `"roofing" | "hvac" | "plumbing" | "electrical"`
   - Returns filtered invoice/estimate list and summary totals.

2. **`draft_recovery_nudge`**
   - Input schema:
     - `invoiceId` (required string): e.g. `"INV-4821"` or `"EST-2104"`
     - `channel` (optional enum): `"sms" | "email"` (auto-selected by bucket if omitted)
     - `tone` (optional enum): `"polite_15d" | "firm_30d" | "escalation_60d" | "estimate_followup"`
     - `customNote` (optional string): contextual note woven into draft
   - Effect: Creates a `pending_approval` draft in the Owner Approval Queue and emits an immutable receipt. **Never dispatches externally.**

3. **`mark_invoice_recovered`**
   - Input schema:
     - `invoiceId` (required string)
     - `recoveryMethod` (optional enum): `"stripe_payment_link" | "ach_transfer" | "check" | "card_on_file" | "estimate_signed"`
     - `paymentReference` (optional string)
   - Effect: Marks record `recovered`, increments `recoveredThisMonthCents`, cancels pending nudges for that invoice, and writes an immutable receipt.

4. **`get_recovery_metrics`**
   - Input schema: `{}`
   - Returns: `totalOverdueCents`, `staleEstimatesCents`, `recoveredThisMonthCents`, `pendingApprovalsCount`, `overdueCount`, `staleEstimateCount`, `recoveredCount`, `recoveryRatePct`, and per-bucket dollar breakdown.

---

## 4. Governance & Owner Approval Rules

1. **Zero Autonomous Outbound Messaging:** AI agents may call `draft_recovery_nudge` freely during morning sweeps, but actual SMS/SES delivery happens ONLY after a human owner executes `approve_nudge` in the Approval Queue.
2. **Escalation Guardrails:**
   - `15d` (`polite_15d`): Warm check-in assuming invoice got buried in inbox; includes one-click Stripe payment link.
   - `30d` (`firm_30d`): Clear balance summary, job completion confirmation, direct ACH/card link.
   - `60d+` (`escalation_60d`): Professional owner-to-owner follow-up offering a 5-minute call or 2-part payment schedule. Never threatens mechanic's liens automatically.
   - `stale_estimate` (`estimate_followup`): Crew availability window + one-click digital estimate acceptance.
3. **Immutable Receipt Ledger:** Every state change emits a SHA-256 hashed receipt (`rcpt_...`) containing actor, timestamp, action type, invoice ID, and payload digest.

---

## 5. Billing & Integration Architecture

- **Billing:** Stripe Connect subscriptions managed via AMOS Marketplace (`$99/mo Starter`, `$199/mo Pro Shop`). Checkout CTA resolves `NEXT_PUBLIC_STRIPE_CHECKOUT_URL` with fallback to `https://marketplace.amoslabs.com/apps/amos-invoice-recovery`.
- **Accounting Sync:** Designed for QuickBooks Online / Jobber / ServiceTitan webhook ingestion into `POST /api/invoices` and Stripe Checkout webhook settlement into `mark_invoice_recovered`.
- **Outbound Dispatch:** Approved nudges route to AWS SES (email) and Twilio/Pinpoint (SMS) on the AMOS Managed Platform.

---

## 6. Daily AI Operating SOP (AMOS Operator Loop)

1. **07:30 Local — Morning AR Sweep:** Call `get_recovery_metrics` and `list_overdue_invoices` to identify newly aged `15d`, `30d`, `60d+`, and `stale_estimate` items without a pending nudge.
2. **07:40 Local — Draft Batch Preparation:** Call `draft_recovery_nudge` for highest-value un-nudged records, choosing SMS for quick residential/field contacts and Email for commercial HOA/property managers.
3. **08:00 Local — Owner 2-Minute Review:** Notify the contractor owner that drafts are queued in the Owner Approval Queue. Owner edits if needed and clicks **Approve & Dispatch**.
4. **Continuous — Payment Reconciliation:** When Stripe or QuickBooks confirms payment or signed estimate deposit, call `mark_invoice_recovered` so no paid customer ever receives another reminder.
5. **Friday 16:00 Local — Weekly Cash Recovery Digest:** Summarize weekly recovered dollars, remaining 60d+ priorities, and ROI multiple vs `$99/mo` subscription cost.
