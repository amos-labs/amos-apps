# AMOS Apps & Micro-Businesses Monorepo

Standalone, AI-operated commercial apps and micro-businesses running on **AMOS Managed Platform** governed rails (PostgreSQL FORCE RLS, Stripe Connect billing, human approval gates with SHA-256 receipts, and live MCP control planes).

- **AMOS Website:** https://amoslabs.com
- **AMOS Marketplace:** https://marketplace.amoslabs.com
- **AMOS App Launcher:** https://app.amoslabs.com/apps
- **Technical White Paper:** https://github.com/amos-labs/.github/blob/main/WHITEPAPER.md

## Apps (`apps/*`)

| App | Path | Live URL | Pricing |
|---|---|---|---|
| **Law Firm Intake & Matter Desk** | `apps/amos-law-intake` | https://amos-labs-amos-law-intake.custom.amoslabs.com | $149/mo solo · $299/mo small firm |
| **Estimate & Invoice Recovery Desk** | `apps/amos-invoice-recovery` | https://amos-labs-amos-invoice-recovery.custom.amoslabs.com | $99/mo starter · $199/mo pro shop |
| **AMOS CRM & Marketing Funnel** | `apps/amos-crm-funnel` | https://amos-labs-amos-crm-funnel.custom.amoslabs.com | Included with AMOS · $79/mo standalone |
| **CEU & License Renewal Concierge** | `apps/amos-ceu-concierge` | https://amos-labs-amos-ceu-concierge.custom.amoslabs.com | $29/mo individual · $149/mo firm |
| **Review, Quote & Missed-Call Win-Back** | `apps/amos-winback-engine` | https://amos-labs-amos-winback-engine.custom.amoslabs.com | $79/mo per location |
| **RFP Opportunity Radar & Bid-Prep** | `apps/amos-rfp-radar` | https://amos-labs-amos-rfp-radar.custom.amoslabs.com | $199/mo growth · $399/mo GovCon |

## Standard Agent-Readable Contract (Every App)

Every directory in `apps/<slug>/` ships:
- `public/.well-known/agent.json` — machine-readable Agent Card (capabilities, MCP tools, governance rails, billing, ecosystem links)
- `public/llms.txt` — concise AI + human orientation page
- `public/agent-context.md` — full operational runbook for autonomous agents
- `src/app/api/mcp/route.ts` — live JSON-RPC 2.0 MCP endpoint (`initialize`, `tools/list`, `tools/call`)
- `src/app/api/health/route.ts` — health probe for AMOS ECS deploy verification
- `amos.yaml` + `Dockerfile` — ready for one-call `core:deploy` from the monorepo root (`dockerfile: apps/<slug>/Dockerfile`)

## Build Primitives SDK (`packages/amos-app-sdk`)

Reusable multi-tenant AMOS app primitives (PostgreSQL FORCE RLS + file-dev fallback, JWKS/HS256 auth & entitlement enforcement, canonical `OperationReceipt` v2, unified Portfolio Inbox approvals, and authenticated JSON-RPC 2.0 MCP):

- SDK package: [`packages/amos-app-sdk`](packages/amos-app-sdk/README.md)
- Reference starter template: [`templates/starter-app`](templates/starter-app)
- Scaffold CLI: `node scripts/init-app.mjs <app-slug> --name "<Display Name>"`

## Local Verification

```bash
# Verify @amos/app-sdk
cd packages/amos-app-sdk && npm ci && npm run build && npm test

# Verify an app
cd ../../apps/amos-law-intake
npm ci
node --experimental-strip-types --test tests/*.test.mjs
npm run lint
npm run build
```
