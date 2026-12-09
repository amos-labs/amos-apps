# AMOS CRM & Marketing Funnel (`amos-crm-funnel`)

A standalone, AI-operated CRM, human-approved SES campaign studio, and first-party Stripe Connect revenue attribution workspace for owner-run SMBs, agencies, and AMOS micro-business operators.

Replaces the retired SSR `/crm` and `/marketing` routes from `amos-managed-platform` with a fast, independent Next.js 16 application wired directly into AMOS collections, SES sending domains, Stripe Connect conversions, and MCP.

- **Pricing:** Included with AMOS · **$79/mo** standalone commercial license
- **Product Shape:** `standalone-app`
- **Ecosystem:** `amos`

## Key Features

1. **Pipeline & Leads (`/`):** 4-stage Kanban board (`new`, `contacted`, `proposal`, `won`) with drag-free one-click stage advancement, deal value tracking, first-party source tags (`Organic`, `X/LinkedIn`, `Referral`, `Direct`), quiet-30d indicators, and an inline **Add Lead** form (`POST /api/leads`).
2. **Campaign Studio & Human Approval Gate (`/`):** Draft nurture campaigns targeting live segments (`all_leads`, `quiet_30d`, `proposals_open`). Every campaign enters `pending_approval` and requires explicit human sign-off before logging a governed SES send receipt — AI agents and callers can never dispatch unapproved blasts.
3. **Attribution & Revenue Dashboard (`/`):** First-party source attribution table tied directly to Stripe Connect conversions, win rates, open pipeline, and MRR.
4. **AMOS Governance & Receipt Log:** Immutable real-time audit stream for every lead write, stage transition, campaign draft, human approval/rejection, and MCP tool invocation.
5. **JSON-RPC 2.0 MCP Server (`/api/mcp`):** Exposes `list_leads`, `upsert_lead`, `draft_campaign`, and `get_funnel_metrics`.

## Architecture & Endpoints

- **UI:** Next.js 16 App Router, TypeScript, Tailwind CSS v4, Lucide icons (`output: "standalone"`).
- **REST APIs (Web `Response.json`):**
  - `GET /api/health`
  - `GET /api/leads`, `POST /api/leads`, `PATCH /api/leads`
  - `GET /api/campaigns`, `POST /api/campaigns`, `PATCH /api/campaigns`
  - `GET /api/receipts`
  - `POST /api/mcp` (JSON-RPC 2.0 MCP)
- **Agent-Readable Discovery Assets:**
  - `public/.well-known/agent.json`
  - `public/llms.txt`
  - `public/agent-context.md`

## Local Development

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Optional environment variable:
```bash
NEXT_PUBLIC_STRIPE_CHECKOUT_URL=https://marketplace.amoslabs.com/apps/amos-crm-marketing
```

## Verification & Tests

```bash
node --experimental-strip-types --test tests/*.test.mjs
npm run lint
npm run build
```

## Deploying on AMOS

This repository ships with `amos.yaml` and a multi-stage `Dockerfile` built from `public.ecr.aws/docker/library/node:20-alpine` (exposing port `3000`, health check at `/api/health`).

```bash
docker build -t amos-crm-funnel .
docker run -p 3000:3000 amos-crm-funnel
```

## Ecosystem Links

- [AMOS Labs](https://amoslabs.com)
- [AMOS Marketplace](https://marketplace.amoslabs.com)
- [AMOS CRM & Marketing Listing](https://marketplace.amoslabs.com/apps/amos-crm-marketing)
- [AMOS Whitepaper](https://github.com/amos-labs/.github/blob/main/WHITEPAPER.md)
