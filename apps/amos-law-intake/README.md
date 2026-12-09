# Law Firm Intake & Matter Desk (`amos-law-intake`)

A production-ready standalone **AMOS** micro-business built with **Next.js 16**, **TypeScript**, and **Tailwind CSS v4** for solo and small law firms (2–20 attorneys).

It delivers governed prospective client intake triage, Bar-compliant conflict-of-interest screening with timestamped receipts, a **Human Partner Approval Queue** for AI-drafted engagement letters and Stripe Connect retainer links, weekly open-matter digests, and a JSON-RPC 2.0 **MCP server** for AI operators.

## Key Features

- **Client Intake Triage Desk (`/`)**: Live KPI strip (Active Intakes, Pending Conflict Checks, Pending Retainers, Awaiting Partner Approval), stage-filterable intake board (`new`, `conflict_check`, `engagement_sent`, `retained`), search, and one-click workflow actions.
- **Conflict-Check Checklist Drawer**: 4-step Bar compliance checklist that screens prospective clients and opposing parties against active clients, former matters, and adverse entities, emitting timestamped `OperationReceipt` records and supporting Model Rule 1.9 partner waivers.
- **Partner Approval Queue (AMOS Governance Rail)**: AI-drafted engagement letters and retainer follow-ups stay quarantined in `pending_approval` until a partner clicks **Approve & Send** — zero unapproved client communications ever leave the firm.
- **Public Branded Client Intake Portal (`/intake`)**: Self-serve client inquiry portal (`POST /api/intakes`) that feeds directly into the live triage board and renders a Stripe Connect retainer checkout confirmation step.
- **MCP JSON-RPC 2.0 Server (`/api/mcp`)**: Exposes `list_intakes`, `create_intake`, `run_conflict_check`, and `queue_engagement_letter` for autonomous agent workflows.
- **Agent-Readable Discovery**: Ships with `/.well-known/agent.json`, `/llms.txt`, and `/agent-context.md`.

## Pricing & Marketplace

- **Solo Attorney:** `$149/mo`
- **Small Firm (2–20 attorneys):** `$299/mo`
- **Billing / Kit CTA:** Configured via `NEXT_PUBLIC_STRIPE_CHECKOUT_URL` (defaults to `https://marketplace.amoslabs.com/apps/law-firm-matter-kit`).

## Local Development

```bash
npm install
npm run dev
```

Visit:
- Firm Dashboard: `http://localhost:3000/`
- Public Client Intake Portal: `http://localhost:3000/intake`
- Health Check: `http://localhost:3000/api/health`
- MCP Endpoint: `http://localhost:3000/api/mcp`

## Verification

```bash
node --experimental-strip-types --test tests/*.test.mjs
npm run lint
npm run build
```

## AMOS Deployment

Configured for one-command deployment on AMOS Managed Platform via `amos.yaml` and a multi-stage standalone `Dockerfile` built on `public.ecr.aws/docker/library/node:20-alpine` exposing port `3000` with health check `/api/health`.

## Ecosystem Links

- [AMOS Labs](https://amoslabs.com)
- [AMOS Marketplace](https://marketplace.amoslabs.com)
- [AMOS Whitepaper](https://github.com/amos-labs/.github/blob/main/WHITEPAPER.md)
