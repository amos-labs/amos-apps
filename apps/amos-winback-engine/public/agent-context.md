# Agent Operational Runbook — `amos-winback-engine`

**Service:** Review, Quote & Missed-Call Win-Back Engine (`amos-winback-engine`)  
**Product Shape:** `standalone-app` (Next.js 16 + AMOS Managed Platform + SES/SMS Approval Queue + Stripe Connect + MCP)  
**Ecosystem:** `amos`  
**Pricing:** `$79/mo per location`

---

## 1. Architecture & API Contract

All endpoints return standard JSON (`application/json`).

### `GET /api/health`
Returns service health and identity:
```json
{
  "ok": true,
  "service": "amos-winback-engine",
  "version": "1.0.0",
  "product_shape": "standalone-app",
  "ecosystem": "amos"
}
```

### `GET /api/opportunities`
Optional query parameters:
- `type`: `completed_job` | `dead_quote` | `missed_call`
- `status`: `new` | `drafted` | `sent` | `won` | `skipped`
- `location`: exact business location string
- `min_age_days`: integer (e.g., `30` for 30-day dead quotes)

Returns `{ opportunities, drafts, receipts, scorecard }`.

### `POST /api/opportunities`
Creates a new completed job, dead quote, or missed-call record.
Required fields: `type`, `customerName`, `phone`, `businessLocation`, `serviceType`.
Optional fields: `email`, `amountUsd`, `ageDays`, `responseSpeedSec`, `googleReviewUrl`, `notes`, `autoQueueDraft` (`boolean`), `channel` (`"sms" | "email"`).

### `PATCH /api/opportunities`
Executes governed workflow transitions via `action`:
- `queue_message` (`{ action: "queue_message", opportunityId, channel, body?, subject?, offerSummary?, googleReviewUrl? }`) — stages a draft in `pending_approval`. Never sends externally.
- `approve_send` (`{ action: "approve_send", draftId, editedBody?, actor? }`) — **owner-only** approval gate; dispatches message and writes an immutable `approved_and_sent` receipt.
- `skip_draft` (`{ action: "skip_draft", draftId, actor?, reason? }`) — **owner-only** rejection; writes a `draft_skipped` receipt and sends nothing.
- `mark_won` (`{ action: "mark_won", opportunityId, amountUsd?, reviewRating?, actor? }`) — records a 5-star review won, dead quote revived, or missed call booked and updates the Monday Pipeline Scorecard.

---

## 2. MCP JSON-RPC 2.0 Endpoint (`POST /api/mcp`)

Supports `initialize`, `notifications/initialized`, `ping`, `tools/list`, and `tools/call`.

### Exposed Tools
1. **`list_winback_candidates`**
   - Args: `{ type?: "completed_job"|"dead_quote"|"missed_call", status?: "new"|"drafted"|"sent"|"won"|"skipped", location?: string, min_age_days?: number }`
   - Use to discover actionable candidates each morning.
2. **`queue_review_request`**
   - Args: `{ opportunity_id: string, channel?: "sms"|"email", google_review_url?: string, custom_body?: string }`
   - Stages a personalized Google review draft for owner approval.
3. **`queue_quote_winback`**
   - Args: `{ opportunity_id: string, channel?: "sms"|"email", offer_summary?: string, custom_body?: string }`
   - Stages a 30-day dead-quote win-back offer for owner approval.
4. **`get_monday_scorecard`**
   - Args: `{}`
   - Returns `{ reviewsRequested, reviewsWon, deadQuotesRevivedUsd, deadQuotesRevivedCount, deadQuotesPipelineUsd, missedCallsSaved, missedCallsTotal, avgMissedCallResponseSec, messagesAwaitingApproval, totalApprovedSent, locationCount, generatedAt }`.

---

## 3. Governance & Human Approval Rules

- **Hard Rule #1 — Zero Autonomous Sends:** AI agents and MCP tools may ONLY call `queue_review_request` or `queue_quote_winback` to stage drafts into `pending_approval`. They must NEVER bypass the Approval Queue or auto-dispatch customer SMS/email.
- **Hard Rule #2 — Immutable Receipts:** Every queued draft, owner approval, owner skip, and won outcome writes a timestamped `rcpt_*` entry into the Receipt Log.
- **Hard Rule #3 — Respect Opt-Outs & Skips:** If an owner marks a draft `skipped`, do not re-queue outreach for that opportunity unless the owner explicitly re-opens it.

---

## 4. Billing & Stripe Connect Flow

- Plan: **$79/mo per location** (agencies managing 5–25 local service locations subscribe per active location).
- Checkout CTA in the web UI routes to `NEXT_PUBLIC_STRIPE_CHECKOUT_URL` (defaulting to `https://marketplace.amoslabs.com/apps/amos-winback-engine`).
- Revenue flows through AMOS Marketplace + Stripe Connect for automated per-location metering and agency payout splits.

---

## 5. Daily AI Operating SOP

1. **08:00 Local (Morning Scan):** Call `get_monday_scorecard` and `list_winback_candidates` for `status: "new"`.
2. **Review Requests:** For each `completed_job` completed 1–5 days ago with no pending draft, call `queue_review_request` (SMS preferred, with direct Google review link).
3. **30-Day Dead Quotes:** For each `dead_quote` with `min_age_days: 28` and `status: "new"`, call `queue_quote_winback` with a concrete, margin-safe incentive (e.g., priority install slot or seasonal credit).
4. **Owner Morning Check-In (2 minutes):** Notify the location owner or agency account manager that drafts are waiting in the Human Approval Queue (`/`). The owner reviews, edits if desired, and clicks **Approve & Send** or **Skip**.
5. **Monday Pipeline Review:** Deliver `get_monday_scorecard` metrics in the weekly client/owner digest showing 5-star reviews won, dead quotes revived ($), missed calls saved, and sub-30s response SLA.

---

## 6. Ecosystem References
- AMOS Labs: https://amoslabs.com
- AMOS Marketplace: https://marketplace.amoslabs.com
- AMOS Whitepaper: https://github.com/amos-labs/.github/blob/main/WHITEPAPER.md
