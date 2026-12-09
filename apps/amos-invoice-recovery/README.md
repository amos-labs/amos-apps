# Estimate & Invoice Recovery Desk (`amos-invoice-recovery`)

An AI-operated standalone micro-business built for the **AMOS Managed Platform**. Designed for roofing, HVAC, plumbing, electrical, and field-service contractors who routinely have **$15k–$80k sitting in unclosed estimates and 15/30/60-day overdue invoices**.

## What It Does
- **Aging Receivables & Stale Estimates Desk:** Tracks `15d`, `30d`, `60d+` overdue invoices and `stale_estimate` bids in one operational console, with instant filtering, trade badges, manual intake (`POST /api/invoices`), and one-click recovery drafting.
- **Owner Approval Queue & Immutable Receipt Log:** AI agents draft tailored SMS/email reminders (polite 15-day check-in, firm 30-day payment-link nudge, 60-day owner escalation, estimate follow-up), but **every outbound message requires one-click owner approval** (with inline edit or reject) and emits a SHA-256 hashed audit receipt.
- **Interactive Recovery ROI Calculator:** Lets shop owners model average job size, overdue volume, and recovery rate against the **$99/mo Starter** and **$199/mo Pro Shop** plans.
- **Native MCP JSON-RPC 2.0 Server (`/api/mcp`):** Exposes `list_overdue_invoices`, `draft_recovery_nudge`, `mark_invoice_recovered`, and `get_recovery_metrics` for AMOS agents.
- **Agent-Readable Discovery:** Ships `/.well-known/agent.json`, `/llms.txt`, and `/agent-context.md` out of the box.

## Architecture
- **Framework:** Next.js 16 (App Router, TypeScript, `output: "standalone"`) + Tailwind CSS v4 + Lucide icons
- **API Layer:** Standard Web `Response.json` route handlers (`/api/health`, `/api/invoices`, `/api/mcp`)
- **Domain Store:** Pre-seeded contractor AR & approval-queue store with SHA-256 receipt ledger (`src/lib/recovery-store.ts`)
- **Billing:** Stripe Connect CTA wired to `NEXT_PUBLIC_STRIPE_CHECKOUT_URL` (defaults to `https://marketplace.amoslabs.com/apps/amos-invoice-recovery`)

## Local Development

```bash
npm install
npm run dev
```

Visit [http://localhost:3000](http://localhost:3000).

## Testing, Lint & Production Build

```bash
node --experimental-strip-types --test tests/*.test.mjs
npm run lint
npm run build
```

## Deploy to AMOS Managed Platform

This repository includes `amos.yaml` and a multi-stage `Dockerfile` (based on `public.ecr.aws/docker/library/node:20-alpine` with standalone Next.js output on port `3000` and `/api/health` readiness probe).

```bash
docker build -t amos-invoice-recovery .
docker run -p 3000:3000 amos-invoice-recovery
```

## AMOS Ecosystem
- [AMOS Labs](https://amoslabs.com)
- [AMOS Marketplace](https://marketplace.amoslabs.com)
- [AMOS Whitepaper](https://github.com/amos-labs/.github/blob/main/WHITEPAPER.md)
