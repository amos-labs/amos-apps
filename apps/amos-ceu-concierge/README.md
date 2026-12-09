# CEU & License Renewal Concierge (`amos-ceu-concierge`)

A standalone, AI-operated compliance micro-business built on the **AMOS Labs** platform. Clones Nuvola's proven continuing-education gap loop into regulated civilian professions—**Nursing (RN/NP), CPAs, Real Estate Brokers, Insurance Producers, EMS, and Licensed Trades**—preventing costly fines, commission freezes, and license suspensions.

## Pricing
- **$29/mo Individual Professional** — Multi-state CE gap tracking, certificate ledger, and printable audit-ready binders.
- **$149/mo Firm / Clinic (up to 25 licenses)** — Multi-staff matrix, automated reminder drafting with AMOS Human Approval Queue, and MCP agent automation.
- Checkout CTA wired to `NEXT_PUBLIC_STRIPE_CHECKOUT_URL` (defaults to `https://marketplace.amoslabs.com/apps/amos-ceu-concierge`).

## Core Features
- **Interactive License & CEU Gap Matrix (`/`)**: Profession filter pills (`All`, `Nursing`, `CPA`, `Real Estate`, `Insurance`, `Trades`), KPI strip, completed vs. required hour progress bars, mandatory state ethics/specialty topic gap chips, and live `compliant` / `at_risk` / `overdue` status calculation.
- **Live Credit & License Workflows**: Log completed CE certificates (`POST /api/licenses/credits`) with board-specific mandatory topic tags and enroll new licenses (`POST /api/licenses`) with instant recalculation.
- **Printable Audit-Ready Renewal Binder**: Slide-over print-friendly (`window.print()`) board audit packet with downloadable JSON and Markdown exports and cryptographic-style integrity receipt hashes.
- **AMOS Human Approval Queue & Immutable Receipt Log**: Automated outbound staff renewal reminders pause for human approval (`PATCH /api/licenses`) before dispatch, with every decision logged to the live receipt feed.
- **Native MCP Server (`POST /api/mcp`)**: JSON-RPC 2.0 endpoint exposing `list_licenses`, `calculate_ce_gap`, `log_completed_credit`, and `generate_renewal_binder`.

## Architecture
```text
src/
├── app/
│   ├── api/
│   │   ├── health/route.ts           # GET /api/health
│   │   ├── licenses/route.ts         # GET / POST / PATCH /api/licenses
│   │   ├── licenses/credits/route.ts # POST /api/licenses/credits
│   │   ├── licenses/binder/route.ts  # GET /api/licenses/binder
│   │   └── mcp/route.ts              # GET / POST JSON-RPC 2.0 MCP server
│   ├── globals.css                   # Dark-slate/indigo SaaS theme + @media print
│   ├── layout.tsx
│   └── page.tsx
├── components/
│   ├── ConciergeDashboard.tsx
│   ├── LogCreditModal.tsx
│   ├── AddLicenseModal.tsx
│   └── RenewalBinderDrawer.tsx
└── lib/
    ├── types.ts
    └── store.ts                      # Pre-seeded multi-state compliance store
public/
├── .well-known/agent.json            # Machine-readable Agent Card
├── llms.txt                          # AI + human quick orientation
└── agent-context.md                  # Full agent operational runbook
```

## Local Development
```bash
npm install
npm run dev
```
Open [http://localhost:3000](http://localhost:3000).

## Testing, Lint & Production Build
```bash
npm test          # node --experimental-strip-types --test tests/*.test.mjs
npm run lint
npm run build
```

## AMOS Managed Platform Deploy
This repository includes `amos.yaml` and a multi-stage standalone `Dockerfile` (`public.ecr.aws/docker/library/node:20-alpine`):
```bash
amos deploy
```

## Agent Discovery & Ecosystem Links
- Agent Card: `/.well-known/agent.json`
- LLMs Orientation: `/llms.txt`
- Agent Runbook: `/agent-context.md`
- AMOS Labs: [https://amoslabs.com](https://amoslabs.com)
- AMOS Marketplace: [https://marketplace.amoslabs.com](https://marketplace.amoslabs.com)
- AMOS Whitepaper: [https://github.com/amos-labs/.github/blob/main/WHITEPAPER.md](https://github.com/amos-labs/.github/blob/main/WHITEPAPER.md)
