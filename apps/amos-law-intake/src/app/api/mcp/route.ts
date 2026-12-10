import { createMcpHandler, type AmosDb, type McpHandler } from "@amos/app-sdk";
import { APP_CONFIG, DEMO_ORG_ID, ensureAppSchema, getDb } from "../../../lib/amos.ts";
import {
  createIntake,
  getDashboardSnapshot,
  queueEngagementLetter,
  runConflictCheck,
  type PracticeArea,
  type Urgency,
} from "../../../lib/store.ts";

let cachedDb: AmosDb | null = null;
let cachedHandler: McpHandler | null = null;

function getMcpHandler(): McpHandler {
  const db = getDb();
  if (cachedHandler && cachedDb === db) {
    return cachedHandler;
  }

  cachedDb = db;
  cachedHandler = createMcpHandler({
    appName: APP_CONFIG.name,
    appSlug: APP_CONFIG.slug,
    version: APP_CONFIG.version,
    db,
    instructions:
      "Governed Law Firm Intake & Matter Desk MCP Server. External client communications (engagement letters & retainer follow-ups) MUST be queued via queue_engagement_letter into pending_approval for human partner sign-off via AMOS Portfolio Inbox. Write tools require verified AMOS identity + 'app.access' entitlement and automatically emit canonical OperationReceipt v2 records.",
    auth: {
      requireAuthForReads: false,
      defaultEntitlement: "app.access",
      allowSandboxHeader: true,
    },
    tools: [
      {
        name: "list_intakes",
        description:
          "List client legal intakes on the Law Firm Intake & Matter Desk triage board with live KPI metrics and optional stage/practiceArea filters.",
        access: "read",
        inputSchema: {
          type: "object",
          properties: {
            stage: {
              type: "string",
              enum: [
                "all",
                "new",
                "conflict_check",
                "engagement_sent",
                "retained",
                "declined",
              ],
              description: "Optional intake pipeline stage filter.",
            },
            practiceArea: {
              type: "string",
              description: "Optional practice area filter.",
            },
            query: {
              type: "string",
              description:
                "Optional keyword search across client, opposing party, or matter title.",
            },
          },
          additionalProperties: false,
        },
        handler: async (args, ctx) => {
          await ensureAppSchema();
          const orgId = ctx.identity?.orgId ?? DEMO_ORG_ID;
          const snapshot = await getDashboardSnapshot(orgId, {
            stage: typeof args.stage === "string" ? args.stage : null,
            practiceArea:
              typeof args.practiceArea === "string" ? args.practiceArea : null,
            q: typeof args.query === "string" ? args.query : null,
          });
          return {
            orgId,
            storageMode: db.storageMode,
            metrics: snapshot.metrics,
            count: snapshot.intakes.length,
            intakes: snapshot.intakes,
          };
        },
      },
      {
        name: "create_intake",
        description:
          "Create a new prospective client intake record on the firm triage board and emit a canonical OperationReceipt v2.",
        access: "write",
        requiredEntitlement: "app.access",
        scopeClassification: "data_modifying",
        guardrails: ["org_scoped_persistence", "bar_conflict_screening_required"],
        inputSchema: {
          type: "object",
          required: ["clientName", "clientEmail", "practiceArea", "summary"],
          properties: {
            clientName: { type: "string", description: "Prospective client full name." },
            clientEmail: {
              type: "string",
              description: "Prospective client email address.",
            },
            companyName: {
              type: "string",
              description: "Optional business or organization name.",
            },
            practiceArea: {
              type: "string",
              enum: [
                "Commercial Litigation",
                "Real Estate & Leasing",
                "Estate Planning",
                "Employment Defense",
                "Corporate & Formation",
                "Intellectual Property",
              ],
              description: "Legal practice area for attorney routing.",
            },
            matterTitle: { type: "string", description: "Short descriptive matter title." },
            opposingParty: {
              type: "string",
              description:
                "Named opposing party or adverse entity for Bar conflict screening.",
            },
            urgency: {
              type: "string",
              enum: ["standard", "high", "urgent"],
              description: "Matter urgency level.",
            },
            summary: { type: "string", description: "Concise legal matter summary." },
            estimatedRetainerCents: {
              type: "number",
              description:
                "Optional initial retainer estimate in USD cents (e.g. 500000 = $5,000).",
            },
          },
          additionalProperties: false,
        },
        handler: async (args, ctx) => {
          await ensureAppSchema();
          const identity = ctx.identity!;
          const clientName =
            typeof args.clientName === "string" ? args.clientName.trim() : "";
          const clientEmail =
            typeof args.clientEmail === "string" ? args.clientEmail.trim() : "";
          const summary = typeof args.summary === "string" ? args.summary.trim() : "";
          const practiceArea =
            typeof args.practiceArea === "string"
              ? (args.practiceArea.trim() as PracticeArea)
              : ("Commercial Litigation" as PracticeArea);

          if (!clientName || !clientEmail || !summary) {
            throw new Error(
              "create_intake requires clientName, clientEmail, and summary"
            );
          }

          const { intake, operationReceipt } = await createIntake({
            orgId: identity.orgId,
            tenantId: identity.tenantId,
            actor: identity.email ?? identity.userId,
            clientName,
            clientEmail,
            companyName:
              typeof args.companyName === "string" ? args.companyName : undefined,
            practiceArea,
            matterTitle:
              typeof args.matterTitle === "string" ? args.matterTitle : undefined,
            opposingParty:
              typeof args.opposingParty === "string" ? args.opposingParty : undefined,
            urgency:
              args.urgency === "urgent" ||
              args.urgency === "high" ||
              args.urgency === "standard"
                ? (args.urgency as Urgency)
                : "standard",
            summary,
            estimatedRetainerCents:
              typeof args.estimatedRetainerCents === "number"
                ? args.estimatedRetainerCents
                : undefined,
            source: "mcp_agent",
          });

          return {
            intake,
            domainReceipt: operationReceipt,
          };
        },
      },
      {
        name: "run_conflict_check",
        description:
          "Execute an automated conflict-of-interest check for an intake against the firm's existing clients, former matters, and adverse parties, recording a canonical OperationReceipt v2 and queueing partner waiver approval if conflicts are detected.",
        access: "write",
        requiredEntitlement: "app.access",
        scopeClassification: "data_modifying",
        guardrails: ["bar_conflict_screening", "model_rule_1_9_enforcement"],
        inputSchema: {
          type: "object",
          required: ["intakeId"],
          properties: {
            intakeId: {
              type: "string",
              description:
                "Intake ID (e.g. int-101) or Matter Number (e.g. MAT-2026-0101).",
            },
            checkedBy: {
              type: "string",
              description: "Name of attorney or agent initiating the conflict check.",
            },
            opposingPartyOverride: {
              type: "string",
              description: "Optional updated opposing party string to screen.",
            },
          },
          additionalProperties: false,
        },
        handler: async (args, ctx) => {
          await ensureAppSchema();
          const identity = ctx.identity!;
          const intakeId =
            typeof args.intakeId === "string" ? args.intakeId.trim() : "";
          if (!intakeId) {
            throw new Error("run_conflict_check requires intakeId");
          }

          const result = await runConflictCheck({
            orgId: identity.orgId,
            tenantId: identity.tenantId,
            intakeId,
            checkedBy:
              typeof args.checkedBy === "string"
                ? args.checkedBy
                : identity.email ?? "AMOS MCP Conflict Agent",
            actorType: "mcp_client",
            opposingPartyOverride:
              typeof args.opposingPartyOverride === "string"
                ? args.opposingPartyOverride
                : undefined,
          });

          return {
            intake: result.intake,
            conflictCheck: result.conflictCheck,
            ...(result.conflictOverrideApproval
              ? { conflictOverrideApproval: result.conflictOverrideApproval }
              : {}),
            domainReceipt: result.operationReceipt,
          };
        },
      },
      {
        name: "queue_engagement_letter",
        description:
          "Draft an engagement letter and Stripe Connect retainer link for a matter and place it into the mandatory Partner Approval Queue (pending_approval) synced to AMOS Portfolio Inbox. NEVER sends external email without explicit human partner approval.",
        access: "write",
        requiredEntitlement: "app.access",
        scopeClassification: "data_modifying",
        guardrails: ["partner_approval_gate", "no_auto_external_dispatch"],
        inputSchema: {
          type: "object",
          required: ["intakeId"],
          properties: {
            intakeId: {
              type: "string",
              description:
                "Intake ID (e.g. int-103) or Matter Number (e.g. MAT-2026-0103).",
            },
            actionType: {
              type: "string",
              enum: ["engagement_letter", "retainer_followup"],
              description:
                "Type of client communication draft to queue for partner approval.",
            },
            retainerAmountCents: {
              type: "number",
              description: "Optional retainer amount override in USD cents.",
            },
            customNotes: {
              type: "string",
              description: "Optional custom scope clauses or attorney instructions.",
            },
          },
          additionalProperties: false,
        },
        handler: async (args, ctx) => {
          await ensureAppSchema();
          const identity = ctx.identity!;
          const intakeId =
            typeof args.intakeId === "string" ? args.intakeId.trim() : "";
          if (!intakeId) {
            throw new Error("queue_engagement_letter requires intakeId");
          }

          const actionType =
            args.actionType === "retainer_followup"
              ? "retainer_followup"
              : "engagement_letter";
          const result = await queueEngagementLetter({
            orgId: identity.orgId,
            tenantId: identity.tenantId,
            intakeId,
            actionType,
            retainerAmountCents:
              typeof args.retainerAmountCents === "number"
                ? args.retainerAmountCents
                : undefined,
            customNotes:
              typeof args.customNotes === "string" ? args.customNotes : undefined,
            draftedBy: identity.email ?? "AMOS MCP Legal Ops Agent",
            actorType: "mcp_client",
          });

          return {
            governanceNotice:
              "Queued into mandatory Partner Approval Queue (status: pending_approval) and synced to AMOS Portfolio Inbox. External dispatch is blocked until a human partner approves.",
            approval: result.approval,
            approvalRecord: result.approvalRecord,
            approvalReceipt: result.operationReceipt,
            forwarded: result.forwarded,
          };
        },
      },
    ],
  });

  return cachedHandler;
}

export async function GET(request?: Request) {
  return getMcpHandler().GET(request);
}

export async function POST(request: Request) {
  return getMcpHandler().POST(request);
}
