import {
  createMcpHandler,
  type AmosDb,
  type McpToolContext,
} from "@amos/app-sdk";
import {
  APP_NAME,
  APP_SLUG,
  APP_VERSION,
  getDb,
  resolveRequestSession,
} from "../../../lib/amos.ts";
import {
  calculateCeGapForOrg,
  generateRenewalBinderForOrg,
  listLicensesForOrg,
  logCompletedCreditForOrg,
} from "../../../lib/store.ts";

const dynamicDb: AmosDb = {
  get storageMode() {
    return getDb().storageMode;
  },
  get databaseConfigured() {
    return getDb().databaseConfigured;
  },
  get fallbackFilePath() {
    return getDb().fallbackFilePath;
  },
  ensureSchema(customSql?: string) {
    return getDb().ensureSchema(customSql);
  },
  withOrg(orgId, fn) {
    return getDb().withOrg(orgId, fn);
  },
  query(text, params) {
    return getDb().query(text, params);
  },
  health(meta) {
    return getDb().health(meta);
  },
  close() {
    return getDb().close();
  },
};

async function resolveMcpReadOrgId(ctx: McpToolContext): Promise<string> {
  if (ctx.identity) {
    return ctx.identity.orgId;
  }
  const session = await resolveRequestSession(ctx.request);
  return session.orgId;
}

const mcpHandler = createMcpHandler({
  appName: APP_NAME,
  appSlug: APP_SLUG,
  version: APP_VERSION,
  endpoint: "/api/mcp",
  db: dynamicDb,
  auth: {
    defaultEntitlement: "app.access",
    requireAuthForReads: false,
    allowSandboxHeader: true,
  },
  tools: [
    {
      name: "list_licenses",
      description:
        "List tracked professional licenses with real-time CEU completion hours, mandatory specialty/ethics gaps, days until expiration, and compliance status (compliant, at_risk, overdue).",
      access: "read",
      scopeClassification: "read_only",
      inputSchema: {
        type: "object",
        properties: {
          profession: {
            type: "string",
            enum: [
              "All",
              "Nursing",
              "CPA",
              "Real Estate",
              "Insurance",
              "Trades",
            ],
            description: "Optional profession category filter.",
          },
          status: {
            type: "string",
            enum: ["all", "compliant", "at_risk", "overdue"],
            description: "Optional compliance status filter.",
          },
          expiringWithinDays: {
            type: "number",
            description:
              "Optional threshold returning licenses expiring on or before N days.",
          },
        },
        additionalProperties: false,
      },
      async handler(args: Record<string, unknown>, ctx) {
        const orgId = await resolveMcpReadOrgId(ctx);
        const licenses = await listLicensesForOrg(orgId, {
          profession:
            typeof args.profession === "string" ? args.profession : undefined,
          status: typeof args.status === "string" ? args.status : undefined,
          expiringWithinDays:
            typeof args.expiringWithinDays === "number"
              ? args.expiringWithinDays
              : undefined,
        });

        return {
          orgId,
          count: licenses.length,
          licenses,
        };
      },
    },
    {
      name: "calculate_ce_gap",
      description:
        "Compute detailed continuing-education hour deficits, missing mandatory ethics/specialty topics, late-penalty risks, and recommended remediation courses for a specific license.",
      access: "read",
      scopeClassification: "read_only",
      inputSchema: {
        type: "object",
        required: ["licenseId"],
        properties: {
          licenseId: {
            type: "string",
            description: "Unique license identifier (e.g., lic-tx-rn-001).",
          },
        },
        additionalProperties: false,
      },
      async handler(args: Record<string, unknown>, ctx) {
        const orgId = await resolveMcpReadOrgId(ctx);
        const licenseId =
          typeof args.licenseId === "string" ? args.licenseId.trim() : "";
        if (!licenseId) {
          throw new Error("Invalid params: calculate_ce_gap requires licenseId");
        }
        const gap = await calculateCeGapForOrg(orgId, licenseId);
        if (!gap) {
          throw new Error(`License not found: ${licenseId}`);
        }
        return gap;
      },
    },
    {
      name: "log_completed_credit",
      description:
        "Record a verified continuing education certificate for a license, automatically recalculating remaining CE hours, mandatory topic satisfaction, audit readiness, and emitting a canonical SHA-256 OperationReceipt v2.",
      access: "write",
      scopeClassification: "data_modifying",
      guardrails: ["CERTIFICATE_LEDGER_INTEGRITY", "GAP_ENGINE_RECALCULATION"],
      inputSchema: {
        type: "object",
        required: ["licenseId", "title", "provider", "hours"],
        properties: {
          licenseId: {
            type: "string",
            description: "Target license identifier.",
          },
          title: {
            type: "string",
            description: "Completed course or seminar title.",
          },
          provider: {
            type: "string",
            description: "Continuing education provider organization.",
          },
          hours: {
            type: "number",
            description:
              "Number of accredited CE/CPE hours earned (must be > 0).",
          },
          accreditor: {
            type: "string",
            description:
              "Accrediting body (e.g., ANCC, NASBA, FREC, TDLR, IDOI).",
          },
          certificateNumber: {
            type: "string",
            description: "Certificate verification or serial number.",
          },
          completedDate: {
            type: "string",
            description: "ISO date (YYYY-MM-DD) the course was completed.",
          },
          topicTags: {
            type: "array",
            items: { type: "string" },
            description:
              "Topic IDs or names satisfied by this certificate (e.g., tx-nursing-jurisprudence, tx-human-trafficking).",
          },
        },
        additionalProperties: false,
      },
      async handler(args: Record<string, unknown>, ctx) {
        const orgId = ctx.identity!.orgId;
        const actor =
          ctx.identity?.email ?? ctx.identity?.userId ?? "mcp:log_completed_credit";

        const licenseId =
          typeof args.licenseId === "string" ? args.licenseId.trim() : "";
        const title = typeof args.title === "string" ? args.title.trim() : "";
        const provider =
          typeof args.provider === "string" ? args.provider.trim() : "";
        const hours =
          typeof args.hours === "number" ? args.hours : Number(args.hours);

        if (
          !licenseId ||
          !title ||
          !provider ||
          !Number.isFinite(hours) ||
          hours <= 0
        ) {
          throw new Error(
            "Invalid params: log_completed_credit requires licenseId, title, provider, and positive hours"
          );
        }

        const result = await logCompletedCreditForOrg(
          orgId,
          licenseId,
          {
            title,
            provider,
            hours,
            accreditor:
              typeof args.accreditor === "string" ? args.accreditor : undefined,
            certificateNumber:
              typeof args.certificateNumber === "string"
                ? args.certificateNumber
                : undefined,
            completedDate:
              typeof args.completedDate === "string"
                ? args.completedDate
                : undefined,
            topicTags: Array.isArray(args.topicTags)
              ? args.topicTags.filter((t): t is string => typeof t === "string")
              : [],
          },
          actor
        );

        if (!result) {
          throw new Error(`License not found: ${licenseId}`);
        }

        return {
          orgId,
          license: result.license,
          credit: result.credit,
          summary: result.summary,
          operationReceipt: result.receipt,
        };
      },
    },
    {
      name: "generate_renewal_binder",
      description:
        "Generate an audit-ready license renewal binder with verified certificate ledger, mandatory topic checklist, attestation status, canonical SHA-256 OperationReceipt v2 integrity hash, and exportable Markdown or JSON.",
      access: "write",
      scopeClassification: "data_modifying",
      guardrails: ["AUDIT_BINDER_ATTESTATION", "CERTIFICATE_LEDGER_INTEGRITY"],
      inputSchema: {
        type: "object",
        required: ["licenseId"],
        properties: {
          licenseId: {
            type: "string",
            description:
              "License identifier for which to build the renewal binder.",
          },
          format: {
            type: "string",
            enum: ["json", "markdown"],
            description: "Preferred output format (defaults to json).",
          },
        },
        additionalProperties: false,
      },
      async handler(args: Record<string, unknown>, ctx) {
        const orgId = ctx.identity!.orgId;
        const actor =
          ctx.identity?.email ??
          ctx.identity?.userId ??
          "mcp:generate_renewal_binder";

        const licenseId =
          typeof args.licenseId === "string" ? args.licenseId.trim() : "";
        if (!licenseId) {
          throw new Error(
            "Invalid params: generate_renewal_binder requires licenseId"
          );
        }

        const binder = await generateRenewalBinderForOrg(
          orgId,
          licenseId,
          actor
        );
        if (!binder) {
          throw new Error(`License not found: ${licenseId}`);
        }

        return {
          orgId,
          format: args.format === "markdown" ? "markdown" : "json",
          ...binder,
          binderReceipt: binder.receipt,
        };
      },
    },
  ],
});

export const GET = mcpHandler.GET;
export const POST = mcpHandler.POST;
