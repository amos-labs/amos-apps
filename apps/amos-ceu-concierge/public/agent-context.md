# Agent Operational Runbook — `amos-ceu-concierge`

## 1. Mission & Product Shape
- **Service:** `amos-ceu-concierge` ("CEU & License Renewal Concierge")
- **Product Shape:** `standalone-app` (clones Nuvola's compliance/CEU gap loop into non-law-enforcement regulated professions)
- **Ecosystem:** AMOS Labs (`amos`)
- **Primary Outcome:** Zero missed state license renewals, zero surprise ethics/specialty audit failures, and instant audit-ready renewal binders for clinics, brokerages, CPA firms, insurance agencies, and trade contractors.

---

## 2. REST API Surface

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Service liveness & metadata (`{ ok: true, service: "amos-ceu-concierge", version: "1.0.0", ... }`) |
| `GET` | `/api/licenses` | Returns `{ ok, licenses, summary, approvals, receipts }`. Supports `?profession=` and `?status=`. |
| `POST` | `/api/licenses` | Enrolls a new professional license with required CE hours and mandatory ethics/specialty topics. |
| `POST` | `/api/licenses/credits` | Logs a verified CE certificate (`licenseId`, `title`, `provider`, `hours`, `topicTags`, etc.) and recalculates gap/readiness live. |
| `PATCH` | `/api/licenses` | Supports structured governance actions: `log_credit`, `queue_reminder`, `approve_reminder`, `reject_reminder`. |
| `GET` | `/api/licenses/binder?licenseId=<id>` | Generates and returns a structured JSON + Markdown audit-ready renewal binder with integrity receipt hash. |
| `POST` | `/api/mcp` | JSON-RPC 2.0 Model Context Protocol endpoint (`initialize`, `tools/list`, `tools/call`). |

---

## 3. MCP Tool Schemas (`POST /api/mcp`)

### `list_licenses`
- **Input:** `{ profession?: "All"|"Nursing"|"CPA"|"Real Estate"|"Insurance"|"Trades", status?: "all"|"compliant"|"at_risk"|"overdue", expiringWithinDays?: number }`
- **Output:** `{ count, licenses }` sorted by days until expiration ascending.

### `calculate_ce_gap`
- **Input:** `{ licenseId: string }`
- **Output:** Detailed breakdown of `requiredTotalHours`, `completedTotalHours`, `remainingTotalHours`, `totalMandatoryGapHours`, `effectiveMissingHours`, `topicGaps[]`, `recommendedCourses[]`, `renewalFeeUsd`, and `latePenaltyNote`.

### `log_completed_credit`
- **Input:** `{ licenseId: string, title: string, provider: string, hours: number, accreditor?: string, certificateNumber?: string, completedDate?: string, topicTags?: string[] }`
- **Output:** Updated `license` metrics, newly created `credit`, refreshed `summary`, and audit `receipt`.

### `generate_renewal_binder`
- **Input:** `{ licenseId: string, format?: "json" | "markdown" }`
- **Output:** Complete `RenewalBinder` containing `binderId`, `integrityHash`, `attestationStatus` (`AUDIT_READY` or `ACTION_REQUIRED`), full certificate ledger, mandatory topic checklist, and `markdown` packet.

---

## 4. AMOS Human Approval Rules & Governance Rails
1. **Autonomous Actions (No Human Gate Required):**
   - Running `list_licenses` and `calculate_ce_gap` on schedule.
   - Recording verified CE certificates when valid certificate metadata (`title`, `provider`, `hours`, `certificateNumber`) is provided.
   - Generating renewal binders (`generate_renewal_binder`).
   - Drafting reminder emails into the Human Approval Queue (`PATCH /api/licenses` with `{ action: "queue_reminder", licenseId }`).
2. **Human-Gated Actions (Approval Queue Required):**
   - Dispatching ANY external renewal reminder or lapse escalation email to staff (`PATCH /api/licenses` with `{ action: "approve_reminder", approvalId }`).
   - Filing attestations or paying state board renewal fees.
3. **Immutable Receipt Requirement:**
   - Every logged credit, added license, generated binder, queued draft, and approval decision MUST record a hashed receipt (`rcpt_*`) with actor and timestamp.

---

## 5. Billing & Stripe Connect Flow
- **Plans:** `$29/mo` Individual · `$149/mo` Firm/Clinic (up to 25 licenses).
- **Checkout Link:** Configured via `NEXT_PUBLIC_STRIPE_CHECKOUT_URL` (falls back to `https://marketplace.amoslabs.com/apps/amos-ceu-concierge`).
- **Revenue Routing:** AMOS Managed Platform + Stripe Connect routes subscription revenue directly to the micro-business operator account while recording platform fee splits automatically.

---

## 6. Daily AI Concierge Operating SOP
1. **07:00 UTC — Portfolio Gap Sweep:** Call `list_licenses` with `expiringWithinDays: 60`.
2. **07:05 UTC — Deficit Diagnosis:** For every license with `status !== "compliant"`, call `calculate_ce_gap` to identify exact missing mandatory ethics/specialty topics.
3. **07:10 UTC — Reminder Drafting:** For licenses expiring in <= 30 days or `overdue` without an open pending approval, queue a draft reminder via `PATCH /api/licenses` (`action: "queue_reminder"`). Never send directly without human sign-off.
4. **On Certificate Receipt:** Extract course title, provider, accreditor, certificate number, hours, and matching mandatory topic tags, then invoke `log_completed_credit`.
5. **On Reaching `auditReady: true`:** Invoke `generate_renewal_binder` so the compliance admin can print or export the board-ready packet immediately.
