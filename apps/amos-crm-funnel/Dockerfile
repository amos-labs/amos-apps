FROM public.ecr.aws/docker/library/node:20-alpine AS sdk-builder
WORKDIR /repo/packages/amos-app-sdk
COPY packages/amos-app-sdk/package.json packages/amos-app-sdk/package-lock.json* ./
RUN npm ci --ignore-scripts --no-audit --no-fund || npm install --ignore-scripts --no-audit --no-fund
COPY packages/amos-app-sdk/ .
RUN npm run build

FROM public.ecr.aws/docker/library/node:20-alpine AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /repo
COPY --from=sdk-builder /repo/packages/amos-app-sdk ./packages/amos-app-sdk
WORKDIR /repo/apps/amos-crm-funnel
COPY apps/amos-crm-funnel/package.json apps/amos-crm-funnel/package-lock.json* ./
RUN npm ci --ignore-scripts --no-audit --no-fund || npm install --ignore-scripts --no-audit --no-fund

FROM public.ecr.aws/docker/library/node:20-alpine AS builder
WORKDIR /repo
COPY --from=sdk-builder /repo/packages/amos-app-sdk ./packages/amos-app-sdk
COPY --from=deps /repo/apps/amos-crm-funnel/node_modules ./apps/amos-crm-funnel/node_modules
COPY apps/amos-crm-funnel/ ./apps/amos-crm-funnel/
WORKDIR /repo/apps/amos-crm-funnel
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM public.ecr.aws/docker/library/node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

COPY --from=builder /repo/apps/amos-crm-funnel/.next/standalone ./
COPY --from=builder /repo/apps/amos-crm-funnel/public ./apps/amos-crm-funnel/public
COPY --from=builder /repo/apps/amos-crm-funnel/.next/static ./apps/amos-crm-funnel/.next/static

RUN chown -R nextjs:nodejs /app
USER nextjs

EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

CMD ["node", "apps/amos-crm-funnel/server.js"]
