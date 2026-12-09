# AMOS RFP Radar (`amos-rfp-radar`) — Agent Operational Runbook

## 1. Service Overview
- **Slug:** `amos-rfp-radar`
- **Name:** RFP Opportunity Radar & Bid-Prep Desk
- **Product Shape:** `standalone-app`
- **Ecosystem:** `amos`
- **Pricing:** `$199/mo growth · $399/mo GovCon & enterprise` (Stripe Connect checkout wired to `NEXT_PUBLIC_STRIPE_CHECKOUT_URL` with fallback `https://marketplace.amoslabs.com/apps/amos-rfp-radar`)
- **Platform Architecture:** Visual bid board and principal approval console layered on top of AMOS Managed Platform's 11 live `rfp_research` MCP tools and 4 deterministic automation templates:
  1. `rfp_opportunity_monitor` → action `poll_rfp_search`
  2. `rfp_amendment_monitor` → action `recheck_rfp_notices`
  3. `rfp_evidence_monitor` → action `collect_rfp_notice_evidence`
  4. `rfp_research_dispatch` → action `dispatch_rfp_research`

---

## 2. REST API Reference

### `GET /api/health`
Returns liveness and platform metadata:
```json
{
  "ok": true,
  "service": "amos-rfp-radar",
  "version": "1.0.0",
  "product_shape": "standalone-app",
  "ecosystem": "amos"
}
```

### `GET /api/rfps`
Returns current workspace state (`rfps`, `briefs`, `receipts`, `templates`, `kpis`).
Optional query params:
- `jurisdiction`: `federal | state | municipal | county | regional | all`
- `stage`: `discovered | monitoring | evidence_ready | brief_pending_approval | bid_dispatched | archived_no_go | all`
- `minFit`: integer `0..100`
- `onlyAmendments`: `true | false`
- `search`: free-text match across title, agency, NAICS, notice ID

### `POST /api/rfps`
Tracks a new solicitation and emits an `OperationReceipt`.
Required JSON fields:
- `title` (string)
- `agency` (string)
- `naicsCode` (string)
- `estimatedValueUsd` (positive number)

Optional JSON fields: `noticeId`, `jurisdiction`, `sourcePortal`, `naicsLabel`, `setAside`, `fitScore`, `responseDeadline`, `summary`, `actor`.

### `PATCH /api/rfps`
Executes deterministic template actions or principal approval decisions:
- `{ "action": "poll_rfp_search" }` — executes `rfp_opportunity_monitor`
- `{ "action": "recheck_rfp_notices", "rfpId": "RFP-..." }` — executes `rfp_amendment_monitor`
- `{ "action": "collect_rfp_notice_evidence", "rfpId": "RFP-..." }` — executes `rfp_evidence_monitor`
- `{ "action": "dispatch_rfp_research", "rfpId": "RFP-..." }` — executes `rfp_research_dispatch` (ALWAYS parks brief in `pending_approval`)
- `{ "action": "acknowledge_amendment", "rfpId": "RFP-...", "amendmentId": "AMD-..." }` — principal acknowledges amendment delta
- `{ "action": "approve_brief", "briefId": "BRIEF-...", "decidedBy": "...", "decisionNote": "..." }` — principal approves Bid Dispatch and emits immutable receipt
- `{ "action": "archive_brief", "briefId": "BRIEF-...", "decidedBy": "...", "decisionNote": "..." }` — principal archives as No-Go and emits immutable receipt

---

## 3. MCP JSON-RPC 2.0 Endpoint (`POST /api/mcp`)

Supported JSON-RPC methods: `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`.

### Exposed MCP Tools
1. **`list_rfp_opportunities`**
   - Read-only listing of tracked solicitations and workspace KPIs.
   - Args: `{ jurisdiction?, min_fit_score?, stage?, only_with_amendments? }`
2. **`track_rfp_notice`**
   - Registers a new federal/state/municipal solicitation into the radar board.
   - Required args: `{ title, agency, naics_code, estimated_value_usd }`
3. **`collect_notice_evidence`**
   - Runs `rfp_evidence_monitor` to ingest and SHA-256 hash SOW/PWS/addendum evidence packets.
   - Required args: `{ rfp_id }`
4. **`queue_go_nogo_brief`**
   - Runs `rfp_research_dispatch` to synthesize a Go/No-Go brief.
   - Required args: `{ rfp_id, proposed_capture_lead?, custom_notes? }`
   - **Governance Rail:** Always creates brief with `status: "pending_approval"`. Never auto-approves or dispatches externally.

Example JSON-RPC call:
```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "queue_go_nogo_brief",
    "arguments": {
      "rfp_id": "RFP-MUN-0881",
      "proposed_capture_lead": "R. Chen (Commercial Capture)"
    }
  }
}
```

---

## 4. Governance & Human Approval Rules
1. **Read-Only Automated Tier:** Searching portals (`poll_rfp_search`), checking amendment diffs (`recheck_rfp_notices`), and collecting/hashing attachments (`collect_rfp_notice_evidence`) run autonomously and emit `auto_executed_readonly` receipts.
2. **Human-Gated Consequential Tier:** Compiling a Go/No-Go brief (`dispatch_rfp_research` / `queue_go_nogo_brief`) MUST park in `pending_approval`.
3. **Hard Prohibition:** No AI agent or MCP tool may authorize proposal spend, execute binding bid bonds, or transmit external submissions to SAM.gov or state portals. Only a human principal clicking **Approve Bid Dispatch** or **No-Go Archive** finalizes a brief and emits a `human_approved` / `human_rejected_archived` `OperationReceipt`.

---

## 5. Stripe Connect Billing Flow
- Growth tier: `$199/mo`
- GovCon & Enterprise tier: `$399/mo`
- UI CTA routes to `process.env.NEXT_PUBLIC_STRIPE_CHECKOUT_URL || "https://marketplace.amoslabs.com/apps/amos-rfp-radar"`.
- On AMOS Marketplace, tenant subscriptions provision dedicated NAICS feed credentials, SAM.gov API keys, and AMOS Managed Platform MCP bearer tokens via Stripe Connect webhooks.

---

## 6. Daily AI Capture Desk SOP
1. **06:00 Local — Morning Radar Poll:** Trigger `poll_rfp_search` (`rfp_opportunity_monitor`) to ingest newly published federal/state/municipal solicitations matching client NAICS codes.
2. **Every 2 Hours — Amendment Sweep:** Trigger `recheck_rfp_notices` (`rfp_amendment_monitor`) on active pursuits with deadlines < 30 days to catch Q&A addenda, prevailing wage changes, and security mandates.
3. **On Match / On Delta — Evidence Collection:** Trigger `collect_rfp_notice_evidence` (`rfp_evidence_monitor`) so every SOW, PWS, and pricing exhibit is hashed and parsed.
4. **Fit >= 80 & Evidence Collected — Research Synthesis:** Call `queue_go_nogo_brief` (`rfp_research_dispatch`) to compile executive win themes, compliance risks, and capture hours into the **Principal Approval Queue**.
5. **10:00 & 16:00 Local — Human Principal Standup:** Capture principal reviews pending briefs, acknowledges open amendments, and clicks **Approve Bid Dispatch** or **No-Go Archive**, preserving immutable `OperationReceipt` records for compliance and bid/no-bid retrospectives.
