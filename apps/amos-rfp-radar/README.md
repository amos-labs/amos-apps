# AMOS RFP Radar (`amos-rfp-radar`)

**RFP Opportunity Radar & Bid-Prep Desk** — a standalone AI-operated GovCon, municipal, and enterprise capture workspace sitting cleanly on top of **AMOS Managed Platform's 11 live `rfp_research` MCP tools** and **4 deterministic automation templates**:

- `rfp_opportunity_monitor` (`poll_rfp_search`)
- `rfp_amendment_monitor` (`recheck_rfp_notices`)
- `rfp_evidence_monitor` (`collect_rfp_notice_evidence`)
- `rfp_research_dispatch` (`dispatch_rfp_research`)

Built with **Next.js 16** (App Router, TypeScript, Tailwind CSS v4), standalone Docker output, native JSON-RPC 2.0 MCP server, and AMOS human-in-the-loop governance rails.

---

## Core Features

1. **KPI Command Strip:** Active Matched RFPs (with average fit score), Open Amendments Flagged, Est. Pipeline Value ($), and Go/No-Go Briefs Awaiting Principal Approval.
2. **Matched RFP Radar Board:** Pre-seeded federal, state, municipal, county, and regional solicitations (SAM.gov Law Enforcement Training LMS, Municipal Commercial Roofing IDIQ, County Legal Compliance & FOIA Audit Services, State Emergency Response Equipment Portal, Regional Agency AI Workflow Modernization) with NAICS codes, fit scores (0–100), deadline countdowns, amendment alerts, evidence progress, filtering, and an **Add Solicitation** modal (`POST /api/rfps`).
3. **Amendment & Evidence Inspector Drawer:** Inspect notice amendments, acknowledge scope deltas, review SHA-256 hashed SOW/PWS/pricing evidence checklists, and trigger deterministic AMOS template actions.
4. **Go/No-Go Approval Queue & Immutable Receipt Log:** AI-compiled capture briefs always park in `pending_approval` until a principal clicks **Approve Bid Dispatch** or **No-Go Archive**—emitting cryptographically checksummed `OperationReceipt` entries and never committing bid resources or external submissions autonomously.
5. **Native MCP JSON-RPC 2.0 Endpoint (`/api/mcp`):** Exposes `list_rfp_opportunities`, `track_rfp_notice`, `collect_notice_evidence`, and `queue_go_nogo_brief`.

---

## Pricing & Billing

- **Growth:** `$199/mo`
- **GovCon & Enterprise:** `$399/mo`
- Stripe Connect checkout wired to `NEXT_PUBLIC_STRIPE_CHECKOUT_URL` (defaults to `https://marketplace.amoslabs.com/apps/amos-rfp-radar`).

---

## Agent-Readable Discovery

- Agent Card: [`/.well-known/agent.json`](./public/.well-known/agent.json)
- LLM Orientation: [`/llms.txt`](./public/llms.txt)
- Operational Runbook: [`/agent-context.md`](./public/agent-context.md)
- MCP Endpoint: `/api/mcp`
- Health Endpoint: `/api/health`

---

## Local Development & Verification

```bash
npm install
npm run dev
```

Run tests, lint, and production build:

```bash
node --experimental-strip-types --test tests/*.test.mjs
npm run lint
npm run build
```

---

## AMOS Deployment

Configured for AMOS Managed Cloud via [`amos.yaml`](./amos.yaml) and multi-stage [`Dockerfile`](./Dockerfile) (`public.ecr.aws/docker/library/node:20-alpine`, Next.js `output: "standalone"`, port `3000`, health check `/api/health`).

---

## AMOS Ecosystem Links

- [AMOS Labs](https://amoslabs.com)
- [AMOS Marketplace](https://marketplace.amoslabs.com)
- [AMOS Whitepaper](https://github.com/amos-labs/.github/blob/main/WHITEPAPER.md)
