# Review, Quote & Missed-Call Win-Back Engine (`amos-winback-engine`)

Production-ready standalone AMOS micro-business (`$79/mo per location`) built for local service businesses (**roofing, dental, HVAC, medspas, home services**) and marketing agencies that want more 5-star Google reviews, revived 30-day dead quotes, and zero lost missed-call leads — with **100% owner-governed send approval**.

## Key Features

- **Monday Pipeline Scorecard:** Real-time KPIs for Reviews Requested / Won, Dead Quotes Revived ($), Missed Calls Saved (with avg response speed SLA), and Messages Awaiting Approval.
- **Three Interactive Operational Queues:**
  1. **Completed Jobs → Google Review Requests** — one-click personalized SMS/email review drafting with direct Google review URLs.
  2. **30-Day Dead Quotes → Win-Back Sequences** — tracks quote amount, age, and service type with one-click win-back offer drafting.
  3. **Missed Calls → Instant Text-Back Log** — tracks missed inquiries, response speed, and instant rescue SMS drafting + interactive **Add Record** modal (`POST /api/opportunities`).
- **Governed Human Approval Queue & Receipt Log:** Every drafted SMS/email waits for explicit owner action (**Approve & Send** or **Skip**), supporting inline copy edits and writing an immutable receipt (`rcpt_*`) for every decision.
- **JSON-RPC 2.0 MCP Server (`/api/mcp`):** Exposes 4 live tools for AMOS and AI operators:
  - `list_winback_candidates`
  - `queue_review_request`
  - `queue_quote_winback`
  - `get_monday_scorecard`
- **Full Agent Discovery:** Ships with `/.well-known/agent.json`, `/llms.txt`, and `/agent-context.md`.

## Architecture

- **Framework:** Next.js 16 (App Router, TypeScript, Tailwind CSS v4, `output: "standalone"`)
- **APIs (standard Web `Response.json`):**
  - `GET /api/health`
  - `GET | POST | PATCH /api/opportunities`
  - `GET | POST /api/mcp`
- **Billing CTA:** Wired to `NEXT_PUBLIC_STRIPE_CHECKOUT_URL` (defaults to `https://marketplace.amoslabs.com/apps/amos-winback-engine`).

## Local Development

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Testing, Linting & Production Build

```bash
npm test
npm run lint
npm run build
```

## Deploy to AMOS Managed Platform

This repository includes `amos.yaml` and a multi-stage `Dockerfile` using `public.ecr.aws/docker/library/node:20-alpine` (avoiding Docker Hub rate limits in AWS CodeBuild):

```yaml
name: amos-winback-engine
services:
  - name: web
    dockerfile: Dockerfile
    public: true
    port: 3000
    health_check:
      path: /api/health
```

## Ecosystem Links

- [AMOS Labs](https://amoslabs.com)
- [AMOS Marketplace](https://marketplace.amoslabs.com)
- [AMOS Whitepaper](https://github.com/amos-labs/.github/blob/main/WHITEPAPER.md)
