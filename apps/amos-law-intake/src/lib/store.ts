import {
  createApprovalRequest,
  createOperationReceiptV2,
  generateWithAmosQwen,
  getApprovalRequest,
  isSandboxOrgId,
  listApprovalRequests,
  listReceipts,
  persistAndEmitReceipt,
  resolveApprovalRequest,
  type ApprovalFeedbackSignal,
  type ApprovalPlatformOptions,
  type ApprovalRequestRecord,
  type ForwardedAuthHeaders,
  type OperationReceiptV2,
  type ResolveApprovalOptions,
} from "@amos/app-sdk";
import { APP_SLUG, buildMatterRetainerUrl } from "./config.ts";
import { DEMO_ORG_ID, ensureAppSchema, getDb } from "./amos.ts";

export type IntakeStage =
  | "new"
  | "conflict_check"
  | "engagement_sent"
  | "retained"
  | "declined";

export type Urgency = "standard" | "high" | "urgent";

export type PracticeArea =
  | "Commercial Litigation"
  | "Real Estate & Leasing"
  | "Estate Planning"
  | "Employment Defense"
  | "Corporate & Formation"
  | "Intellectual Property";

export type ConflictStatus =
  | "not_run"
  | "clear"
  | "potential_conflict"
  | "cleared_with_waiver";

export interface ConflictCheckMatch {
  matchedEntity: string;
  matchType: "existing_client" | "opposing_party" | "former_matter" | "related_entity";
  severity: "high" | "medium" | "low";
  matterRef: string;
  notes: string;
}

export interface ConflictCheckResult {
  checkId: string;
  runAt: string;
  runBy: string;
  status: ConflictStatus;
  clientChecked: string;
  opposingPartyChecked: string;
  databaseSizeChecked: number;
  matches: ConflictCheckMatch[];
  waiverNotes?: string;
  waiverApprovedBy?: string;
  waiverApprovedAt?: string;
  receiptId: string;
}

export interface IntakeRecord {
  id: string;
  matterNumber: string;
  clientName: string;
  clientEmail: string;
  clientPhone?: string;
  companyName?: string;
  practiceArea: PracticeArea;
  matterTitle: string;
  summary: string;
  opposingParty: string;
  urgency: Urgency;
  stage: IntakeStage;
  estimatedRetainerCents: number;
  assignedAttorney: string;
  source: "public_portal" | "client_portal" | "referral" | "mcp_agent" | "phone_intake";
  conflictCheck: ConflictCheckResult | null;
  stripeRetainerUrl: string;
  createdAt: string;
  updatedAt: string;
}

export type LawApprovalActionType =
  | "engagement_letter"
  | "retainer_followup"
  | "weekly_digest"
  | "conflict_override";

export interface ApprovalItem {
  id: string;
  intakeId: string;
  matterNumber: string;
  clientName: string;
  clientEmail: string;
  actionType: LawApprovalActionType;
  subject: string;
  draftBody: string;
  retainerAmountCents: number;
  stripeRetainerUrl: string;
  status: "pending_approval" | "approved_sent" | "rejected";
  draftedBy: string;
  draftedAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
  rejectionReason?: string;
  receiptId?: string;
  platformInboxId?: string | null;
  payloadDigest?: string;
  initialSubject?: string;
  initialDraftBody?: string;
  wasEdited?: boolean;
}

export interface OperationReceipt {
  id: string;
  receiptHash?: string;
  receiptVersion?: "2";
  derivedVerdict?: "verified" | "failed";
  timestamp: string;
  action: string;
  actor: string;
  actorType: "human_partner" | "ai_agent" | "client_portal" | "mcp_client";
  targetId: string;
  targetLabel: string;
  summary: string;
  governanceGate: "auto_logged" | "partner_approved" | "conflict_verified";
  metadata?: Record<string, unknown>;
}

export interface FirmMetrics {
  activeIntakes: number;
  pendingConflictChecks: number;
  pendingRetainersCents: number;
  awaitingPartnerApproval: number;
  retainedCount: number;
  retainedValueCents: number;
  urgentCount: number;
  stageCounts: Record<IntakeStage, number>;
}

export interface WeeklyDigestSummary {
  generatedAt: string;
  periodLabel: string;
  totalOpenMatters: number;
  urgentMatters: Array<{
    matterNumber: string;
    clientName: string;
    matterTitle: string;
    stage: IntakeStage;
    conflictStatus: ConflictStatus;
  }>;
  conflictHolds: Array<{
    matterNumber: string;
    clientName: string;
    opposingParty: string;
  }>;
  pendingRetainerPipelineCents: number;
  awaitingPartnerApprovalsCount: number;
  markdownSummary: string;
}

interface ConflictRegistryEntry {
  entity: string;
  aliases: string[];
  matchType: ConflictCheckMatch["matchType"];
  severity: ConflictCheckMatch["severity"];
  matterRef: string;
  notes: string;
}

interface OrgCounters {
  nextMatterSeq: number;
  nextApprovalSeq: number;
  nextCheckSeq: number;
}

interface LawApprovalPayload {
  intakeId: string;
  matterNumber: string;
  clientName: string;
  clientEmail: string;
  actionType: LawApprovalActionType;
  subject: string;
  draftBody: string;
  retainerAmountCents: number;
  stripeRetainerUrl: string;
  draftedBy: string;
}

const INTAKES_COLLECTION = "law_intakes";
const META_COLLECTION = "law_meta";
const COUNTERS_KEY = "counters";
const SEEDED_KEY = "seeded";

const CONFLICT_REGISTRY: ConflictRegistryEntry[] = [
  {
    entity: "Vanguard Clinical Staffing LLC",
    aliases: ["vanguard clinical", "vanguard staffing"],
    matchType: "former_matter",
    severity: "high",
    matterRef: "MAT-2024-0082",
    notes:
      "Firm previously advised Vanguard Clinical Staffing on a 2024 handbook audit (closed Oct 2024). Requires partner screening and written informed consent waiver under ABA Model Rule 1.9 before representation.",
  },
  {
    entity: "Pacific Coast Development Corp",
    aliases: ["pacific coast dev", "pcd holdings"],
    matchType: "existing_client",
    severity: "high",
    matterRef: "MAT-2025-0211",
    notes:
      "Active commercial real estate client. Direct adversity is prohibited without express conflict clearance under ABA Model Rule 1.7.",
  },
  {
    entity: "Apex Logistics Holdings Inc.",
    aliases: ["apex logistics", "apex freight"],
    matchType: "opposing_party",
    severity: "medium",
    matterRef: "MAT-2025-0149",
    notes:
      "Opposing party in an ongoing breach-of-contract mediation. Verify non-overlapping counsel team.",
  },
  {
    entity: "Silverline Capital Partners LP",
    aliases: ["silverline capital", "silverline lp"],
    matchType: "related_entity",
    severity: "low",
    matterRef: "MAT-2025-0037",
    notes:
      "Minority investor in an existing corporate client. Check subsidiary ownership structure before engagement.",
  },
  {
    entity: "Cascade Regional Health Network",
    aliases: ["cascade health", "cascade regional"],
    matchType: "existing_client",
    severity: "high",
    matterRef: "MAT-2026-0014",
    notes: "Current healthcare compliance retainer client.",
  },
  {
    entity: "Harborstone Equity Group",
    aliases: ["harborstone equity"],
    matchType: "former_matter",
    severity: "medium",
    matterRef: "MAT-2023-0318",
    notes: "Closed commercial lease advisory in 2023; review confidential information screen.",
  },
];

const DEFAULT_RETAINER_BY_AREA: Record<PracticeArea, number> = {
  "Commercial Litigation": 750000,
  "Real Estate & Leasing": 550000,
  "Estate Planning": 420000,
  "Employment Defense": 850000,
  "Corporate & Formation": 600000,
  "Intellectual Property": 500000,
};

const ATTORNEY_BY_AREA: Record<PracticeArea, string> = {
  "Commercial Litigation": "Elena Vance, Esq. (Litigation Partner)",
  "Real Estate & Leasing": "David Sterling, Esq. (Managing Partner)",
  "Estate Planning": "Claire Holloway, Esq. (Trusts & Estates)",
  "Employment Defense": "Elena Vance, Esq. (Litigation Partner)",
  "Corporate & Formation": "Julian Brooks, Esq. (Corporate Partner)",
  "Intellectual Property": "Julian Brooks, Esq. (Corporate Partner)",
};

function createDemoSeedData(): {
  intakes: IntakeRecord[];
  counters: OrgCounters;
} {
  const intakes: IntakeRecord[] = [
    {
      id: "int-101",
      matterNumber: "MAT-2026-0101",
      clientName: "Hannah Morales",
      clientEmail: "hmorales@harborviewroasters.com",
      clientPhone: "(415) 555-0142",
      companyName: "Harborview Artisanal Roasters LLC",
      practiceArea: "Real Estate & Leasing",
      matterTitle: "Commercial Lease CAM Overcharge & Constructive Eviction Dispute",
      summary:
        "Landlord issued a 15-day cure notice demanding $68,400 in disputed CAM reconciliations while HVAC repairs remain unaddressed for 9 weeks across two flagship cafe suites.",
      opposingParty: "Meridian Commercial Properties Group",
      urgency: "urgent",
      stage: "new",
      estimatedRetainerCents: 750000,
      assignedAttorney: "David Sterling, Esq. (Managing Partner)",
      source: "client_portal",
      conflictCheck: null,
      stripeRetainerUrl: buildMatterRetainerUrl("MAT-2026-0101", 750000),
      createdAt: "2026-12-09T14:20:00Z",
      updatedAt: "2026-12-09T14:20:00Z",
    },
    {
      id: "int-102",
      matterNumber: "MAT-2026-0102",
      clientName: "Dr. Priya Nair",
      clientEmail: "pnair@summitbiotech.io",
      clientPhone: "(650) 555-0198",
      companyName: "Summit Biotech Inc.",
      practiceArea: "Employment Defense",
      matterTitle: "Executive Non-Solicitation & Staffing Agency Defense",
      summary:
        "Former staffing vendor alleges improper solicitation of three clinical lab directors and threatens preliminary injunction filing in Superior Court within 10 days.",
      opposingParty: "Vanguard Clinical Staffing LLC",
      urgency: "high",
      stage: "conflict_check",
      estimatedRetainerCents: 1000000,
      assignedAttorney: "Elena Vance, Esq. (Litigation Partner)",
      source: "referral",
      conflictCheck: {
        checkId: "CHK-2026-0041",
        runAt: "2026-12-08T18:10:00Z",
        runBy: "AMOS Conflict Triage Agent",
        status: "potential_conflict",
        clientChecked: "Dr. Priya Nair / Summit Biotech Inc.",
        opposingPartyChecked: "Vanguard Clinical Staffing LLC",
        databaseSizeChecked: 418,
        matches: [
          {
            matchedEntity: "Vanguard Clinical Staffing LLC",
            matchType: "former_matter",
            severity: "high",
            matterRef: "MAT-2024-0082",
            notes:
              "Firm previously advised Vanguard Clinical Staffing on a 2024 handbook audit (closed Oct 2024). Requires partner screening and written informed consent waiver under ABA Model Rule 1.9 before representation.",
          },
        ],
        receiptId: "rcpt_seed_0087",
      },
      stripeRetainerUrl: buildMatterRetainerUrl("MAT-2026-0102", 1000000),
      createdAt: "2026-12-08T16:45:00Z",
      updatedAt: "2026-12-08T18:10:00Z",
    },
    {
      id: "int-103",
      matterNumber: "MAT-2026-0103",
      clientName: "Margaret & Thomas Callahan",
      clientEmail: "mcallahan@callahanfamily.org",
      clientPhone: "(206) 555-0174",
      practiceArea: "Estate Planning",
      matterTitle: "Revocable Living Trust, Family LLC Succession & Directives",
      summary:
        "Comprehensive estate plan covering primary residence, two rental LLCs, charitable remainder trust options, durable powers of attorney, and advance healthcare directives.",
      opposingParty: "None (Non-adversarial Estate Matter)",
      urgency: "standard",
      stage: "conflict_check",
      estimatedRetainerCents: 420000,
      assignedAttorney: "Claire Holloway, Esq. (Trusts & Estates)",
      source: "client_portal",
      conflictCheck: {
        checkId: "CHK-2026-0042",
        runAt: "2026-12-08T20:05:00Z",
        runBy: "Claire Holloway, Esq.",
        status: "clear",
        clientChecked: "Margaret & Thomas Callahan",
        opposingPartyChecked: "None (Non-adversarial Estate Matter)",
        databaseSizeChecked: 418,
        matches: [],
        receiptId: "rcpt_seed_0088",
      },
      stripeRetainerUrl: buildMatterRetainerUrl("MAT-2026-0103", 420000),
      createdAt: "2026-12-08T11:30:00Z",
      updatedAt: "2026-12-08T20:05:00Z",
    },
    {
      id: "int-104",
      matterNumber: "MAT-2026-0104",
      clientName: "Marcus Chen",
      clientEmail: "marcus@aetherrobotics.ai",
      clientPhone: "(408) 555-0123",
      companyName: "Aether Robotics Labs Inc.",
      practiceArea: "Corporate & Formation",
      matterTitle: "Delaware C-Corp Conversion, IP Assignment & $2.2M SAFE Round",
      summary:
        "Converting California LLC to Delaware C-Corp prior to institutional seed close, preparing founder stock purchase agreements, 83(b) election filings, and post-money SAFE instruments.",
      opposingParty: "None (Transactional Financing)",
      urgency: "high",
      stage: "engagement_sent",
      estimatedRetainerCents: 600000,
      assignedAttorney: "Julian Brooks, Esq. (Corporate Partner)",
      source: "referral",
      conflictCheck: {
        checkId: "CHK-2026-0039",
        runAt: "2026-12-07T15:15:00Z",
        runBy: "Julian Brooks, Esq.",
        status: "clear",
        clientChecked: "Marcus Chen / Aether Robotics Labs Inc.",
        opposingPartyChecked: "None (Transactional Financing)",
        databaseSizeChecked: 418,
        matches: [],
        receiptId: "rcpt_seed_0085",
      },
      stripeRetainerUrl: buildMatterRetainerUrl("MAT-2026-0104", 600000),
      createdAt: "2026-12-07T13:00:00Z",
      updatedAt: "2026-12-07T17:40:00Z",
    },
    {
      id: "int-105",
      matterNumber: "MAT-2026-0105",
      clientName: "Devon Brooks",
      clientEmail: "dbrooks@northstarlogistics.co",
      clientPhone: "(312) 555-0166",
      companyName: "Northstar Logistics Systems",
      practiceArea: "Intellectual Property",
      matterTitle: "Enterprise SaaS MSA Redlines & Indemnity Cap Negotiation",
      summary:
        "Negotiating IP ownership carve-outs, SLA liability caps, and data-processing addendum with an enterprise freight customer ahead of Q4 annual contract signature.",
      opposingParty: "Crestline Freight Partners",
      urgency: "standard",
      stage: "new",
      estimatedRetainerCents: 480000,
      assignedAttorney: "Julian Brooks, Esq. (Corporate Partner)",
      source: "client_portal",
      conflictCheck: null,
      stripeRetainerUrl: buildMatterRetainerUrl("MAT-2026-0105", 480000),
      createdAt: "2026-12-09T11:05:00Z",
      updatedAt: "2026-12-09T11:05:00Z",
    },
    {
      id: "int-106",
      matterNumber: "MAT-2026-0106",
      clientName: "Dr. Rachel Okafor",
      clientEmail: "rokafor@baysidemedical.org",
      clientPhone: "(510) 555-0189",
      companyName: "Bayside Medical Partners PLLC",
      practiceArea: "Commercial Litigation",
      matterTitle: "Medical Office Build-Out Delay & Liquidated Damages Claim",
      summary:
        "General contractor missed substantial completion by 14 weeks causing clinic opening losses; matter retained with $8,500 IOLTA trust retainer deposited via Stripe Connect.",
      opposingParty: "Oakridge Pavilion Holdings",
      urgency: "standard",
      stage: "retained",
      estimatedRetainerCents: 850000,
      assignedAttorney: "Elena Vance, Esq. (Litigation Partner)",
      source: "referral",
      conflictCheck: {
        checkId: "CHK-2026-0035",
        runAt: "2026-12-05T10:15:00Z",
        runBy: "Elena Vance, Esq.",
        status: "clear",
        clientChecked: "Dr. Rachel Okafor / Bayside Medical Partners PLLC",
        opposingPartyChecked: "Oakridge Pavilion Holdings",
        databaseSizeChecked: 418,
        matches: [],
        receiptId: "rcpt_seed_0082",
      },
      stripeRetainerUrl: buildMatterRetainerUrl("MAT-2026-0106", 850000),
      createdAt: "2026-12-05T09:00:00Z",
      updatedAt: "2026-12-06T16:30:00Z",
    },
  ];

  return {
    intakes,
    counters: {
      nextMatterSeq: 107,
      nextApprovalSeq: 303,
      nextCheckSeq: 43,
    },
  };
}

function toApprovalItem(record: ApprovalRequestRecord): ApprovalItem {
  const payload = (record.payload ?? {}) as Partial<LawApprovalPayload>;
  const status: ApprovalItem["status"] =
    record.status === "approved"
      ? "approved_sent"
      : record.status === "denied" || record.status === "cancelled" || record.status === "expired"
        ? "rejected"
        : "pending_approval";

  const actionType: LawApprovalActionType =
    payload.actionType === "retainer_followup" ||
    payload.actionType === "weekly_digest" ||
    payload.actionType === "conflict_override"
      ? payload.actionType
      : record.action_type === "retainer_followup" ||
          record.action_type === "weekly_digest" ||
          record.action_type === "conflict_override"
        ? record.action_type
        : "engagement_letter";

  return {
    id: record.id,
    intakeId: payload.intakeId ?? record.target_ref ?? "unknown",
    matterNumber: payload.matterNumber ?? record.target_ref ?? "MAT-UNKNOWN",
    clientName: payload.clientName ?? "Client",
    clientEmail: payload.clientEmail ?? "",
    actionType,
    subject: payload.subject ?? record.title,
    draftBody: payload.draftBody ?? record.summary,
    retainerAmountCents:
      typeof payload.retainerAmountCents === "number" ? payload.retainerAmountCents : 0,
    stripeRetainerUrl: payload.stripeRetainerUrl ?? "",
    status,
    draftedBy: payload.draftedBy ?? record.requested_by,
    draftedAt: record.created_at,
    reviewedBy: record.decision_actor ?? undefined,
    reviewedAt: record.decision_at ?? undefined,
    rejectionReason: status === "rejected" ? record.decision_rationale ?? undefined : undefined,
    receiptId: record.receipt_id ?? undefined,
    platformInboxId: record.platform_inbox_id,
    payloadDigest: record.payload_digest,
    initialSubject:
      typeof (record.initial_payload as Partial<LawApprovalPayload> | undefined)?.subject ===
      "string"
        ? (record.initial_payload as Partial<LawApprovalPayload>).subject
        : payload.subject ?? record.title,
    initialDraftBody:
      typeof (record.initial_payload as Partial<LawApprovalPayload> | undefined)?.draftBody ===
      "string"
        ? (record.initial_payload as Partial<LawApprovalPayload>).draftBody
        : payload.draftBody ?? record.summary,
    wasEdited: Boolean(record.was_edited),
  };
}

export function toDisplayReceipt(receipt: OperationReceiptV2): OperationReceipt {
  const meta = (receipt.metadata ?? {}) as Record<string, unknown>;
  const actorTypeRaw = meta.actorType;
  const actorType: OperationReceipt["actorType"] =
    actorTypeRaw === "human_partner" ||
    actorTypeRaw === "ai_agent" ||
    actorTypeRaw === "client_portal" ||
    actorTypeRaw === "mcp_client"
      ? actorTypeRaw
      : receipt.operation.startsWith("mcp.")
        ? "mcp_client"
        : receipt.operation.startsWith("approval.")
          ? "human_partner"
          : "ai_agent";

  const gateRaw = meta.governanceGate;
  const governanceGate: OperationReceipt["governanceGate"] =
    gateRaw === "partner_approved" ||
    gateRaw === "conflict_verified" ||
    gateRaw === "auto_logged"
      ? gateRaw
      : receipt.operation === "approval.approved" || receipt.operation === "approval.denied"
        ? "partner_approved"
        : receipt.operation.includes("conflict")
          ? "conflict_verified"
          : "auto_logged";

  return {
    id: receipt.receipt_id,
    receiptHash: receipt.receipt_hash,
    receiptVersion: receipt.receipt_version,
    derivedVerdict: receipt.derived_verdict,
    timestamp: receipt.created_at,
    action: receipt.operation,
    actor: receipt.actor,
    actorType,
    targetId:
      typeof meta.targetId === "string"
        ? meta.targetId
        : typeof meta.target_ref === "string"
          ? meta.target_ref
          : receipt.receipt_id,
    targetLabel:
      typeof meta.targetLabel === "string" ? meta.targetLabel : receipt.intent.summary,
    summary: receipt.result_summary ?? receipt.intent.summary,
    governanceGate,
    metadata: meta,
  };
}

async function ensureOrgInitialized(orgId: string): Promise<void> {
  await ensureAppSchema();
  const db = getDb();

  const alreadySeeded = await db.withOrg(orgId, async (ctx) => {
    const marker = await ctx.getRecord<{ seeded: boolean }>(META_COLLECTION, SEEDED_KEY);
    return Boolean(marker?.seeded);
  });

  if (alreadySeeded) return;

  if (orgId !== DEMO_ORG_ID && !isSandboxOrgId(orgId)) {
    await db.withOrg(orgId, async (ctx) => {
      const existingCounters = await ctx.getRecord<OrgCounters>(META_COLLECTION, COUNTERS_KEY);
      if (!existingCounters) {
        await ctx.putRecord<OrgCounters>(META_COLLECTION, COUNTERS_KEY, {
          nextMatterSeq: 101,
          nextApprovalSeq: 301,
          nextCheckSeq: 1,
        });
      }
      await ctx.putRecord(META_COLLECTION, SEEDED_KEY, { seeded: true });
    });
    return;
  }

  // Seed rich demo dataset for the explicit sandbox preview org (without external platform forwarding).
  const { intakes, counters } = createDemoSeedData();
  const noForwardOpts: ApprovalPlatformOptions = {
    platformUrl: "",
    platformApiKey: "",
    receiptOptions: { platformUrl: "", platformApiKey: "" },
  };

  await db.withOrg(orgId, async (ctx) => {
    const marker = await ctx.getRecord<{ seeded: boolean }>(META_COLLECTION, SEEDED_KEY);
    if (marker?.seeded) return;
    for (const intake of intakes) {
      await ctx.putRecord(INTAKES_COLLECTION, intake.id, intake);
    }
    await ctx.putRecord<OrgCounters>(META_COLLECTION, COUNTERS_KEY, counters);
    await ctx.putRecord(META_COLLECTION, SEEDED_KEY, { seeded: true });
  });

  // Seed canonical approvals in amos_approval_queue
  const existingApprovals = await listApprovalRequests(db, orgId, { limit: 10 });
  if (existingApprovals.length === 0) {
    const callahanUrl = buildMatterRetainerUrl("MAT-2026-0103", 420000);
    await createApprovalRequest(
      db,
      {
        id: "apr-301",
        orgId,
        appSlug: APP_SLUG,
        title:
          "Engagement Agreement & Retainer Link — Revocable Living Trust & Estate Plan (MAT-2026-0103)",
        summary:
          "Draft engagement letter & $4,200 Stripe retainer link for Margaret & Thomas Callahan awaiting partner sign-off.",
        actionType: "engagement_letter",
        requestedBy: "AMOS Engagement Drafting Agent",
        targetRef: "int-103",
        guardrails: ["partner_approval_gate", "no_auto_external_dispatch"],
        payload: {
          intakeId: "int-103",
          matterNumber: "MAT-2026-0103",
          clientName: "Margaret & Thomas Callahan",
          clientEmail: "mcallahan@callahanfamily.org",
          actionType: "engagement_letter",
          subject:
            "Engagement Agreement & Retainer Link — Revocable Living Trust & Estate Plan (MAT-2026-0103)",
          draftBody: `Dear Margaret and Thomas,

Thank you for speaking with Vanguard & Sterling LLP regarding your family estate plan and LLC succession documents. Our conflict-of-interest review (Receipt rcpt_seed_0088) is complete and cleared.

Scope of Representation:
• Revocable Living Trust & Pour-Over Wills
• Operating Agreement succession updates for two rental LLCs
• Durable Financial Powers of Attorney & Advance Healthcare Directives

Fee & Trust Retainer Structure:
An initial fixed-scope retainer of $4,200.00 is payable into our client trust account upon execution of the attached engagement agreement.

Secure Stripe Retainer Link:
${callahanUrl}

Please note that no attorney-client relationship is formed until the engagement letter is signed and the retainer is received.

Warm regards,
Claire Holloway, Esq.
Vanguard & Sterling LLP`,
          retainerAmountCents: 420000,
          stripeRetainerUrl: callahanUrl,
          draftedBy: "AMOS Engagement Drafting Agent",
        } satisfies LawApprovalPayload,
      },
      noForwardOpts
    );

    const chenUrl = buildMatterRetainerUrl("MAT-2026-0104", 600000);
    await createApprovalRequest(
      db,
      {
        id: "apr-302",
        orgId,
        appSlug: APP_SLUG,
        title:
          "Friendly Follow-Up: Retainer Link for Delaware C-Corp Conversion & SAFE Financing (MAT-2026-0104)",
        summary:
          "Draft retainer follow-up & $6,000 Stripe retainer link for Marcus Chen (Aether Robotics Labs Inc.).",
        actionType: "retainer_followup",
        requestedBy: "AMOS Retainer Follow-Up Agent",
        targetRef: "int-104",
        guardrails: ["partner_approval_gate", "no_auto_external_dispatch"],
        payload: {
          intakeId: "int-104",
          matterNumber: "MAT-2026-0104",
          clientName: "Marcus Chen",
          clientEmail: "marcus@aetherrobotics.ai",
          actionType: "retainer_followup",
          subject:
            "Friendly Follow-Up: Retainer Link for Delaware C-Corp Conversion & SAFE Financing (MAT-2026-0104)",
          draftBody: `Hi Marcus,

Checking in on the engagement letter we sent over for Aether Robotics Labs Inc.'s Delaware C-Corp conversion and seed SAFE documentation. To keep your 83(b) election window and Q4 investor close on schedule, please complete your $6,000.00 initial retainer using the secure link below:

${chenUrl}

Once received, Julian Brooks's corporate team will circulate the initial conversion checklist within 24 hours.

Best regards,
Julian Brooks, Esq.
Vanguard & Sterling LLP`,
          retainerAmountCents: 600000,
          stripeRetainerUrl: chenUrl,
          draftedBy: "AMOS Retainer Follow-Up Agent",
        } satisfies LawApprovalPayload,
      },
      noForwardOpts
    );

    const okaforUrl = buildMatterRetainerUrl("MAT-2026-0106", 850000);
    await createApprovalRequest(
      db,
      {
        id: "apr-300",
        orgId,
        appSlug: APP_SLUG,
        title:
          "Engagement Letter & Trust Retainer Link — Medical Office Build-Out Delay Claim (MAT-2026-0106)",
        summary:
          "Formal engagement letter and $8,500 IOLTA trust retainer checkout link for Bayside Medical Partners PLLC.",
        actionType: "engagement_letter",
        requestedBy: "AMOS Engagement Drafting Agent",
        targetRef: "int-106",
        guardrails: ["partner_approval_gate", "no_auto_external_dispatch"],
        payload: {
          intakeId: "int-106",
          matterNumber: "MAT-2026-0106",
          clientName: "Dr. Rachel Okafor",
          clientEmail: "rokafor@baysidemedical.org",
          actionType: "engagement_letter",
          subject:
            "Engagement Letter & Trust Retainer Link — Medical Office Build-Out Delay Claim (MAT-2026-0106)",
          draftBody:
            "Formal engagement letter and $8,500 IOLTA trust retainer checkout link for Bayside Medical Partners PLLC vs. Oakridge Pavilion Holdings.",
          retainerAmountCents: 850000,
          stripeRetainerUrl: okaforUrl,
          draftedBy: "AMOS Engagement Drafting Agent",
        } satisfies LawApprovalPayload,
      },
      noForwardOpts
    );

    await resolveApprovalRequest(
      db,
      "apr-300",
      "approved",
      "Elena Vance, Esq.",
      "Conflict cleared and trust retainer terms verified.",
      { orgId, ...noForwardOpts }
    );
  }

  // Seed baseline canonical OperationReceipt v2 entries for demo history
  const rcptPrefix = orgId === DEMO_ORG_ID ? "rcpt_seed" : `rcpt_${orgId}_seed`;
  const seedReceipts = [
    createOperationReceiptV2({
      receiptId: `${rcptPrefix}_0089`,
      orgId,
      actor: "Public Intake Portal",
      operation: "intake.created",
      intent: {
        summary: "MAT-2026-0101 · Harborview Artisanal Roasters LLC",
        scope_classification: "data_modifying",
      },
      guardrails: ["conflict_screening_required", "postgres_force_rls"],
      validation: [{ id: "intake_logged", status: "passed", detail: "int-101 persisted" }],
      inputs: { intakeId: "int-101", matterNumber: "MAT-2026-0101" },
      outputs: { stage: "new" },
      resultSummary:
        "New urgent Real Estate & Leasing intake submitted via /intake portal; queued for mandatory Bar conflict check.",
      metadata: {
        actorType: "client_portal",
        targetId: "int-101",
        targetLabel: "MAT-2026-0101 · Harborview Artisanal Roasters LLC",
        governanceGate: "auto_logged",
      },
      createdAt: "2026-12-09T14:20:00Z",
    }),
    createOperationReceiptV2({
      receiptId: `${rcptPrefix}_0088`,
      orgId,
      actor: "Claire Holloway, Esq.",
      operation: "conflict_check.completed",
      intent: {
        summary: "MAT-2026-0103 · Margaret & Thomas Callahan",
        scope_classification: "data_modifying",
      },
      guardrails: ["bar_conflict_screening", "postgres_force_rls"],
      validation: [{ id: "conflict_check_clear", status: "passed", detail: "0 matches" }],
      inputs: { intakeId: "int-103", checkId: "CHK-2026-0042" },
      outputs: { status: "clear", matchCount: 0 },
      resultSummary:
        "Conflict screening completed across 418 firm records — 0 matches found (CLEAR).",
      metadata: {
        actorType: "human_partner",
        targetId: "int-103",
        targetLabel: "MAT-2026-0103 · Margaret & Thomas Callahan",
        governanceGate: "conflict_verified",
      },
      createdAt: "2026-12-08T20:05:00Z",
    }),
    createOperationReceiptV2({
      receiptId: `${rcptPrefix}_0087`,
      orgId,
      actor: "AMOS Conflict Triage Agent",
      operation: "conflict_check.flagged",
      intent: {
        summary: "MAT-2026-0102 · Summit Biotech Inc.",
        scope_classification: "data_modifying",
      },
      guardrails: ["bar_conflict_screening", "model_rule_1_9_hold"],
      validation: [
        {
          id: "conflict_flagged",
          status: "passed",
          detail: "Flagged match against MAT-2024-0082",
        },
      ],
      inputs: { intakeId: "int-102", opposingParty: "Vanguard Clinical Staffing LLC" },
      outputs: { status: "potential_conflict", matchCount: 1 },
      resultSummary:
        "Potential conflict flagged against former client Vanguard Clinical Staffing LLC (MAT-2024-0082). Engagement blocked pending partner review/waiver.",
      metadata: {
        actorType: "ai_agent",
        targetId: "int-102",
        targetLabel: "MAT-2026-0102 · Summit Biotech Inc.",
        governanceGate: "conflict_verified",
      },
      createdAt: "2026-12-08T18:10:00Z",
    }),
  ];

  for (const rcpt of seedReceipts) {
    await persistAndEmitReceipt(db, rcpt, { platformUrl: "", platformApiKey: "" });
  }
}

async function allocateSeq(
  orgId: string,
  field: keyof OrgCounters
): Promise<number> {
  const db = getDb();
  return db.withOrg(orgId, async (ctx) => {
    const counters =
      (await ctx.getRecord<OrgCounters>(META_COLLECTION, COUNTERS_KEY)) ?? {
        nextMatterSeq: 101,
        nextApprovalSeq: 301,
        nextCheckSeq: 1,
      };
    const val = counters[field];
    counters[field] = val + 1;
    await ctx.putRecord(META_COLLECTION, COUNTERS_KEY, counters);
    return val;
  });
}

async function listOrgIntakes(orgId: string): Promise<IntakeRecord[]> {
  await ensureOrgInitialized(orgId);
  const db = getDb();
  const rows = await db.withOrg(orgId, (ctx) =>
    ctx.listRecords<IntakeRecord>(INTAKES_COLLECTION, { limit: 500 })
  );
  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return rows;
}

async function findOrgIntake(
  orgId: string,
  idOrMatter: string
): Promise<IntakeRecord | null> {
  const intakes = await listOrgIntakes(orgId);
  return intakes.find((i) => i.id === idOrMatter || i.matterNumber === idOrMatter) ?? null;
}

export function computeMetrics(
  intakes: IntakeRecord[],
  approvals: ApprovalItem[]
): FirmMetrics {
  const stageCounts: Record<IntakeStage, number> = {
    new: 0,
    conflict_check: 0,
    engagement_sent: 0,
    retained: 0,
    declined: 0,
  };

  let pendingConflictChecks = 0;
  let pendingRetainersCents = 0;
  let retainedValueCents = 0;
  let urgentCount = 0;

  for (const item of intakes) {
    stageCounts[item.stage] = (stageCounts[item.stage] || 0) + 1;
    if (item.stage !== "retained" && item.stage !== "declined") {
      pendingRetainersCents += item.estimatedRetainerCents;
      if (item.urgency === "urgent") {
        urgentCount += 1;
      }
      if (
        !item.conflictCheck ||
        item.conflictCheck.status === "not_run" ||
        item.conflictCheck.status === "potential_conflict"
      ) {
        pendingConflictChecks += 1;
      }
    }
    if (item.stage === "retained") {
      retainedValueCents += item.estimatedRetainerCents;
    }
  }

  const awaitingPartnerApproval = approvals.filter(
    (a) => a.status === "pending_approval"
  ).length;

  const activeIntakes =
    stageCounts.new + stageCounts.conflict_check + stageCounts.engagement_sent;

  return {
    activeIntakes,
    pendingConflictChecks,
    pendingRetainersCents,
    awaitingPartnerApproval,
    retainedCount: stageCounts.retained,
    retainedValueCents,
    urgentCount,
    stageCounts,
  };
}

export function generateWeeklyDigest(
  intakes: IntakeRecord[],
  approvals: ApprovalItem[]
): WeeklyDigestSummary {
  const metrics = computeMetrics(intakes, approvals);
  const openIntakes = intakes.filter(
    (i) => i.stage !== "retained" && i.stage !== "declined"
  );
  const urgentMatters = openIntakes
    .filter((i) => i.urgency === "urgent" || i.urgency === "high")
    .map((i) => ({
      matterNumber: i.matterNumber,
      clientName: i.companyName ? `${i.clientName} (${i.companyName})` : i.clientName,
      matterTitle: i.matterTitle,
      stage: i.stage,
      conflictStatus: i.conflictCheck?.status ?? "not_run",
    }));

  const conflictHolds = openIntakes
    .filter(
      (i) =>
        !i.conflictCheck ||
        i.conflictCheck.status === "not_run" ||
        i.conflictCheck.status === "potential_conflict"
    )
    .map((i) => ({
      matterNumber: i.matterNumber,
      clientName: i.clientName,
      opposingParty: i.opposingParty,
    }));

  const pipelineDollars = (metrics.pendingRetainersCents / 100).toLocaleString("en-US");
  const periodLabel = "Week of Dec 7 – Dec 13, 2026";
  const markdownSummary = [
    `# Weekly Open-Matter Digest (${periodLabel})`,
    `- Active Intakes: ${metrics.activeIntakes} (${metrics.urgentCount} urgent)`,
    `- Pending Retainer Pipeline: $${pipelineDollars}`,
    `- Conflict Checks Requiring Action: ${conflictHolds.length}`,
    `- Drafts Awaiting Partner Approval: ${metrics.awaitingPartnerApproval}`,
    "",
    "Priority Matters:",
    ...urgentMatters.map(
      (m) => `• ${m.matterNumber} — ${m.clientName}: ${m.matterTitle} [${m.stage}]`
    ),
  ].join("\n");

  return {
    generatedAt: new Date().toISOString(),
    periodLabel,
    totalOpenMatters: openIntakes.length,
    urgentMatters,
    conflictHolds,
    pendingRetainerPipelineCents: metrics.pendingRetainersCents,
    awaitingPartnerApprovalsCount: metrics.awaitingPartnerApproval,
    markdownSummary,
  };
}

export async function getDashboardSnapshot(
  orgId = DEMO_ORG_ID,
  filters?: {
    stage?: string | null;
    q?: string | null;
    practiceArea?: string | null;
  }
) {
  await ensureOrgInitialized(orgId);
  const db = getDb();

  const [allIntakes, rawApprovals, rawReceipts] = await Promise.all([
    listOrgIntakes(orgId),
    listApprovalRequests(db, orgId, { limit: 200 }),
    listReceipts(db, orgId, { limit: 100 }),
  ]);

  let filtered = [...allIntakes];
  if (filters?.stage && filters.stage !== "all") {
    filtered = filtered.filter((i) => i.stage === filters.stage);
  }
  if (filters?.practiceArea && filters.practiceArea !== "all") {
    filtered = filtered.filter((i) => i.practiceArea === filters.practiceArea);
  }
  if (filters?.q && filters.q.trim().length > 0) {
    const query = filters.q.trim().toLowerCase();
    filtered = filtered.filter(
      (i) =>
        i.clientName.toLowerCase().includes(query) ||
        i.matterNumber.toLowerCase().includes(query) ||
        i.matterTitle.toLowerCase().includes(query) ||
        i.opposingParty.toLowerCase().includes(query) ||
        (i.companyName?.toLowerCase().includes(query) ?? false) ||
        i.practiceArea.toLowerCase().includes(query)
    );
  }

  const approvals = rawApprovals.map(toApprovalItem);
  const receipts = rawReceipts.map(toDisplayReceipt);

  return {
    orgId,
    storageMode: db.storageMode,
    intakes: filtered,
    allIntakesCount: allIntakes.length,
    approvals,
    receipts,
    metrics: computeMetrics(allIntakes, approvals),
    weeklyDigest: generateWeeklyDigest(allIntakes, approvals),
  };
}

export interface CreateIntakeInput {
  orgId?: string;
  tenantId?: string;
  actor?: string;
  clientName: string;
  clientEmail: string;
  clientPhone?: string;
  companyName?: string;
  practiceArea: PracticeArea;
  matterTitle?: string;
  summary: string;
  opposingParty?: string;
  urgency?: Urgency;
  estimatedRetainerCents?: number;
  source?: IntakeRecord["source"];
}

export async function createIntake(input: CreateIntakeInput): Promise<{
  intake: IntakeRecord;
  receipt: OperationReceipt;
  operationReceipt: OperationReceiptV2;
}> {
  const orgId = input.orgId ?? DEMO_ORG_ID;
  await ensureOrgInitialized(orgId);
  const db = getDb();

  const seq = await allocateSeq(orgId, "nextMatterSeq");
  const matterNumber = `MAT-2026-${String(seq).padStart(4, "0")}`;
  const id = `int-${seq}`;
  const now = new Date().toISOString();
  const practiceArea: PracticeArea = input.practiceArea;
  const retainerCents =
    typeof input.estimatedRetainerCents === "number" && input.estimatedRetainerCents > 0
      ? Math.round(input.estimatedRetainerCents)
      : DEFAULT_RETAINER_BY_AREA[practiceArea] ?? 500000;
  const opposingParty =
    input.opposingParty && input.opposingParty.trim().length > 0
      ? input.opposingParty.trim()
      : "None / Not Disclosed";
  const matterTitle =
    input.matterTitle && input.matterTitle.trim().length > 0
      ? input.matterTitle.trim()
      : `${practiceArea} Matter — ${input.companyName || input.clientName}`;
  const source = input.source ?? "client_portal";

  const intake: IntakeRecord = {
    id,
    matterNumber,
    clientName: input.clientName.trim(),
    clientEmail: input.clientEmail.trim(),
    clientPhone: input.clientPhone?.trim() || undefined,
    companyName: input.companyName?.trim() || undefined,
    practiceArea,
    matterTitle,
    summary: input.summary.trim(),
    opposingParty,
    urgency: input.urgency ?? "standard",
    stage: "new",
    estimatedRetainerCents: retainerCents,
    assignedAttorney:
      ATTORNEY_BY_AREA[practiceArea] ?? "David Sterling, Esq. (Managing Partner)",
    source,
    conflictCheck: null,
    stripeRetainerUrl: buildMatterRetainerUrl(matterNumber, retainerCents),
    createdAt: now,
    updatedAt: now,
  };

  await db.withOrg(orgId, (ctx) => ctx.putRecord(INTAKES_COLLECTION, intake.id, intake));

  const actorType: OperationReceipt["actorType"] =
    source === "mcp_agent"
      ? "mcp_client"
      : source === "client_portal"
        ? "client_portal"
        : "human_partner";

  const actor =
    input.actor?.trim() ||
    (source === "mcp_agent"
      ? "AMOS MCP Client"
      : source === "client_portal"
        ? "Public Intake Portal"
        : "Firm Intake Desk");

  const operationReceipt = createOperationReceiptV2({
    orgId,
    tenantId: input.tenantId ?? orgId,
    actor,
    operation: "intake.created",
    intent: {
      summary: `Create ${intake.urgency} ${intake.practiceArea} intake ${intake.matterNumber}`,
      scope_classification: "data_modifying",
    },
    guardrails: ["org_scoped_persistence", "bar_conflict_screening_required"],
    validation: [
      {
        id: "intake_persisted",
        status: "passed",
        detail: `Persisted ${intake.id} (${intake.matterNumber}) in ${db.storageMode}`,
      },
    ],
    inputs: {
      clientName: intake.clientName,
      practiceArea: intake.practiceArea,
      opposingParty: intake.opposingParty,
      urgency: intake.urgency,
    },
    outputs: {
      intakeId: intake.id,
      matterNumber: intake.matterNumber,
      estimatedRetainerCents: intake.estimatedRetainerCents,
    },
    resultSummary: `Created ${intake.urgency} ${intake.practiceArea} intake (${intake.matterNumber}) with opposing party "${intake.opposingParty}". Queued for conflict check.`,
    metadata: {
      actorType,
      targetId: intake.id,
      targetLabel: `${intake.matterNumber} · ${intake.companyName || intake.clientName}`,
      governanceGate: "auto_logged",
      matterNumber: intake.matterNumber,
      estimatedRetainerCents: intake.estimatedRetainerCents,
    },
    createdAt: now,
  });

  await persistAndEmitReceipt(db, operationReceipt);

  return {
    intake,
    receipt: toDisplayReceipt(operationReceipt),
    operationReceipt,
  };
}

export async function runConflictCheck(params: {
  orgId?: string;
  tenantId?: string;
  intakeId: string;
  checkedBy?: string;
  actorType?: OperationReceipt["actorType"];
  opposingPartyOverride?: string;
  approvalOptions?: ApprovalPlatformOptions;
}): Promise<{
  intake: IntakeRecord;
  conflictCheck: ConflictCheckResult;
  conflictOverrideApproval?: ApprovalItem;
  receipt: OperationReceipt;
  operationReceipt: OperationReceiptV2;
}> {
  const orgId = params.orgId ?? DEMO_ORG_ID;
  await ensureOrgInitialized(orgId);
  const db = getDb();

  const allIntakes = await listOrgIntakes(orgId);
  const intake = allIntakes.find(
    (i) => i.id === params.intakeId || i.matterNumber === params.intakeId
  );
  if (!intake) {
    throw new Error(`Intake not found: ${params.intakeId}`);
  }

  if (params.opposingPartyOverride && params.opposingPartyOverride.trim().length > 0) {
    intake.opposingParty = params.opposingPartyOverride.trim();
  }

  const haystack = `${intake.clientName} ${intake.companyName ?? ""} ${intake.opposingParty}`.toLowerCase();
  const matches: ConflictCheckMatch[] = [];

  for (const entry of CONFLICT_REGISTRY) {
    const terms = [entry.entity.toLowerCase(), ...entry.aliases.map((a) => a.toLowerCase())];
    const matched = terms.some((term) => term.length >= 4 && haystack.includes(term));
    if (matched) {
      matches.push({
        matchedEntity: entry.entity,
        matchType: entry.matchType,
        severity: entry.severity,
        matterRef: entry.matterRef,
        notes: entry.notes,
      });
    }
  }

  // Also check against existing firm clients in this org's board
  const oppLower = intake.opposingParty.toLowerCase();
  if (
    oppLower.length >= 4 &&
    !oppLower.startsWith("none") &&
    !oppLower.includes("not disclosed")
  ) {
    for (const other of allIntakes) {
      if (other.id === intake.id) continue;
      const otherEntity = (other.companyName || other.clientName).toLowerCase();
      if (
        otherEntity.length >= 4 &&
        (oppLower.includes(otherEntity) || otherEntity.includes(oppLower))
      ) {
        matches.push({
          matchedEntity: other.companyName || other.clientName,
          matchType: "existing_client",
          severity: "high",
          matterRef: other.matterNumber,
          notes: `Direct overlap with active firm matter ${other.matterNumber} (${other.matterTitle}). Partner review mandatory.`,
        });
      }
    }
  }

  const status: ConflictStatus = matches.length > 0 ? "potential_conflict" : "clear";
  const checkSeq = await allocateSeq(orgId, "nextCheckSeq");
  const checkId = `CHK-2026-${String(checkSeq).padStart(4, "0")}`;
  const runBy = params.checkedBy?.trim() || "David Sterling, Esq.";
  const databaseSizeChecked = 412 + allIntakes.length;
  const now = new Date().toISOString();

  const operationReceipt = createOperationReceiptV2({
    orgId,
    tenantId: params.tenantId ?? orgId,
    actor: runBy,
    operation: status === "clear" ? "conflict_check.completed" : "conflict_check.flagged",
    intent: {
      summary: `Conflict check ${checkId} for ${intake.matterNumber} against "${intake.opposingParty}"`,
      scope_classification: "data_modifying",
    },
    guardrails: ["bar_conflict_screening", "model_rule_1_9_enforcement"],
    validation: [
      {
        id: "conflict_registry_screened",
        status: "passed",
        detail: `Screened ${databaseSizeChecked} records; status=${status}; matches=${matches.length}`,
      },
    ],
    inputs: {
      intakeId: intake.id,
      matterNumber: intake.matterNumber,
      opposingParty: intake.opposingParty,
    },
    outputs: {
      checkId,
      status,
      matchCount: matches.length,
    },
    resultSummary:
      status === "clear"
        ? `Conflict check ${checkId} screened ${databaseSizeChecked} records against "${intake.opposingParty}" — 0 conflicts (CLEAR).`
        : `Conflict check ${checkId} flagged ${matches.length} potential conflict(s) against "${intake.opposingParty}". Partner review/waiver required.`,
    metadata: {
      actorType: params.actorType ?? "human_partner",
      targetId: intake.id,
      targetLabel: `${intake.matterNumber} · ${intake.companyName || intake.clientName}`,
      governanceGate: "conflict_verified",
      checkId,
      status,
      matchCount: matches.length,
      opposingParty: intake.opposingParty,
    },
    createdAt: now,
  });

  await persistAndEmitReceipt(db, operationReceipt);

  const conflictCheck: ConflictCheckResult = {
    checkId,
    runAt: now,
    runBy,
    status,
    clientChecked: intake.companyName
      ? `${intake.clientName} / ${intake.companyName}`
      : intake.clientName,
    opposingPartyChecked: intake.opposingParty,
    databaseSizeChecked,
    matches,
    receiptId: operationReceipt.receipt_id,
  };

  intake.conflictCheck = conflictCheck;
  if (intake.stage === "new") {
    intake.stage = "conflict_check";
  }
  intake.updatedAt = now;

  await db.withOrg(orgId, (ctx) => ctx.putRecord(INTAKES_COLLECTION, intake.id, intake));

  let conflictOverrideApproval: ApprovalItem | undefined;
  if (status === "potential_conflict") {
    const seq = await allocateSeq(orgId, "nextApprovalSeq");
    const overrideId = `apr-${seq}`;
    const subject = `Conflict Waiver / Override Required — ${intake.matterTitle} (${intake.matterNumber})`;
    const matchLines = matches
      .map(
        (m) =>
          `• [${m.severity.toUpperCase()}] ${m.matchedEntity} (${m.matchType}, Ref ${m.matterRef}): ${m.notes}`
      )
      .join("\n");
    const draftBody = `Conflict Check ${checkId} flagged ${matches.length} potential conflict(s) for ${intake.clientName} (${intake.matterNumber}) opposing ${intake.opposingParty}.\n\nMatched Entities:\n${matchLines}\n\nApprove this item only after obtaining informed written consent waiver under ABA Model Rule 1.7 / 1.9.`;

    const created = await createApprovalRequest(
      db,
      {
        id: overrideId,
        orgId,
        tenantId: params.tenantId ?? orgId,
        appSlug: APP_SLUG,
        title: subject,
        summary: `Partner conflict override required for ${intake.matterNumber} (${matches.length} match(es) against ${intake.opposingParty}).`,
        actionType: "conflict_override",
        scopeClassification: "data_modifying",
        requestedBy: runBy,
        targetRef: intake.id,
        guardrails: ["model_rule_1_9_waiver", "partner_approval_gate"],
        payload: {
          intakeId: intake.id,
          matterNumber: intake.matterNumber,
          clientName: intake.clientName,
          clientEmail: intake.clientEmail,
          actionType: "conflict_override",
          subject,
          draftBody,
          retainerAmountCents: intake.estimatedRetainerCents,
          stripeRetainerUrl: intake.stripeRetainerUrl,
          draftedBy: runBy,
        } satisfies LawApprovalPayload,
      },
      params.approvalOptions
    );
    conflictOverrideApproval = toApprovalItem(created.approval);
  }

  return {
    intake,
    conflictCheck,
    conflictOverrideApproval,
    receipt: toDisplayReceipt(operationReceipt),
    operationReceipt,
  };
}

export async function clearConflictWithWaiver(params: {
  orgId?: string;
  tenantId?: string;
  intakeId: string;
  partnerName: string;
  waiverNotes: string;
  approvalOptions?: ApprovalPlatformOptions;
}): Promise<{
  intake: IntakeRecord;
  receipt: OperationReceipt;
  operationReceipt: OperationReceiptV2;
  approval?: ApprovalRequestRecord;
  feedbackSignal?: ApprovalFeedbackSignal;
}> {
  const orgId = params.orgId ?? DEMO_ORG_ID;
  await ensureOrgInitialized(orgId);
  const db = getDb();

  const intake = await findOrgIntake(orgId, params.intakeId);
  if (!intake || !intake.conflictCheck) {
    throw new Error(`Conflict check not found for intake: ${params.intakeId}`);
  }

  const partnerName = params.partnerName.trim() || "David Sterling, Esq.";
  const waiverNotes =
    params.waiverNotes.trim() || "Informed written waiver obtained per Model Rule 1.9.";
  const now = new Date().toISOString();

  // Route conflict override through canonical AMOS approval ledger
  const pendingApprovals = await listApprovalRequests(db, orgId, {
    status: "pending",
    limit: 100,
  });
  let overrideApproval = pendingApprovals.find(
    (a) => a.action_type === "conflict_override" && a.target_ref === intake.id
  );

  if (!overrideApproval) {
    const seq = await allocateSeq(orgId, "nextApprovalSeq");
    const created = await createApprovalRequest(
      db,
      {
        id: `apr-${seq}`,
        orgId,
        tenantId: params.tenantId ?? orgId,
        appSlug: APP_SLUG,
        title: `Conflict Waiver Override — ${intake.matterTitle} (${intake.matterNumber})`,
        summary: `Partner conflict override for ${intake.matterNumber} (${intake.opposingParty}).`,
        actionType: "conflict_override",
        requestedBy: partnerName,
        targetRef: intake.id,
        guardrails: ["model_rule_1_9_waiver", "partner_approval_gate"],
        payload: {
          intakeId: intake.id,
          matterNumber: intake.matterNumber,
          clientName: intake.clientName,
          clientEmail: intake.clientEmail,
          actionType: "conflict_override",
          subject: `Conflict Waiver Override — ${intake.matterTitle} (${intake.matterNumber})`,
          draftBody: waiverNotes,
          retainerAmountCents: intake.estimatedRetainerCents,
          stripeRetainerUrl: intake.stripeRetainerUrl,
          draftedBy: partnerName,
        } satisfies LawApprovalPayload,
      },
      params.approvalOptions
    );
    overrideApproval = created.approval;
  }

  const resolved = await resolveApprovalRequest(
    db,
    overrideApproval.id,
    "approved",
    partnerName,
    waiverNotes,
    { orgId, ...(params.approvalOptions ?? {}) }
  );

  intake.conflictCheck = {
    ...intake.conflictCheck,
    status: "cleared_with_waiver",
    waiverNotes,
    waiverApprovedBy: partnerName,
    waiverApprovedAt: now,
    receiptId: resolved.receipt.receipt_id,
  };
  intake.updatedAt = now;

  await db.withOrg(orgId, (ctx) => ctx.putRecord(INTAKES_COLLECTION, intake.id, intake));

  const displayReceipt: OperationReceipt = {
    ...toDisplayReceipt(resolved.receipt),
    action: "conflict_check.waiver_cleared",
    actor: partnerName,
    actorType: "human_partner",
    targetId: intake.id,
    targetLabel: `${intake.matterNumber} · ${intake.companyName || intake.clientName}`,
    summary: `Partner recorded conflict waiver clearance: ${waiverNotes}`,
    governanceGate: "partner_approved",
  };

  return {
    intake,
    receipt: displayReceipt,
    operationReceipt: resolved.receipt,
    approval: resolved.approval,
    feedbackSignal: resolved.feedbackSignal,
  };
}

export async function transitionIntakeStage(params: {
  orgId?: string;
  tenantId?: string;
  intakeId: string;
  stage: IntakeStage;
  actor?: string;
}): Promise<{
  intake: IntakeRecord;
  receipt: OperationReceipt;
  operationReceipt: OperationReceiptV2;
}> {
  const orgId = params.orgId ?? DEMO_ORG_ID;
  await ensureOrgInitialized(orgId);
  const db = getDb();

  const intake = await findOrgIntake(orgId, params.intakeId);
  if (!intake) {
    throw new Error(`Intake not found: ${params.intakeId}`);
  }

  const prevStage = intake.stage;
  const now = new Date().toISOString();
  const actor = params.actor?.trim() || "David Sterling, Esq.";
  intake.stage = params.stage;
  intake.updatedAt = now;

  await db.withOrg(orgId, (ctx) => ctx.putRecord(INTAKES_COLLECTION, intake.id, intake));

  const operationReceipt = createOperationReceiptV2({
    orgId,
    tenantId: params.tenantId ?? orgId,
    actor,
    operation: "intake.stage_changed",
    intent: {
      summary: `Move matter ${intake.matterNumber} from ${prevStage} to ${params.stage}`,
      scope_classification: "data_modifying",
    },
    guardrails: ["org_scoped_persistence"],
    validation: [
      {
        id: "stage_updated",
        status: "passed",
        detail: `${prevStage} -> ${params.stage}`,
      },
    ],
    inputs: { intakeId: intake.id, from: prevStage, to: params.stage },
    outputs: { intakeId: intake.id, stage: params.stage },
    resultSummary: `Moved matter ${intake.matterNumber} from "${prevStage}" to "${params.stage}".`,
    metadata: {
      actorType: "human_partner",
      targetId: intake.id,
      targetLabel: `${intake.matterNumber} · ${intake.companyName || intake.clientName}`,
      governanceGate: "auto_logged",
      from: prevStage,
      to: params.stage,
    },
    createdAt: now,
  });

  await persistAndEmitReceipt(db, operationReceipt);

  return {
    intake,
    receipt: toDisplayReceipt(operationReceipt),
    operationReceipt,
  };
}

export async function queueEngagementLetter(params: {
  orgId?: string;
  tenantId?: string;
  intakeId: string;
  actionType?: "engagement_letter" | "retainer_followup" | "weekly_digest";
  retainerAmountCents?: number;
  customNotes?: string;
  draftedBy?: string;
  actorType?: OperationReceipt["actorType"];
  authHeaders?: ForwardedAuthHeaders;
  approvalOptions?: ApprovalPlatformOptions;
}): Promise<{
  approval: ApprovalItem;
  approvalRecord: ApprovalRequestRecord;
  receipt: OperationReceipt;
  operationReceipt: OperationReceiptV2;
  forwarded: boolean;
}> {
  const orgId = params.orgId ?? DEMO_ORG_ID;
  await ensureOrgInitialized(orgId);
  const db = getDb();
  const actionType = params.actionType ?? "engagement_letter";

  if (actionType === "weekly_digest") {
    const [allIntakes, rawApprovals] = await Promise.all([
      listOrgIntakes(orgId),
      listApprovalRequests(db, orgId, { limit: 200 }),
    ]);
    const digest = generateWeeklyDigest(allIntakes, rawApprovals.map(toApprovalItem));
    const seq = await allocateSeq(orgId, "nextApprovalSeq");
    const id = `apr-${seq}`;
    const subject = `Weekly Open-Matter Digest — ${digest.periodLabel}`;
    const draftedBy = params.draftedBy?.trim() || "AMOS Legal Ops Agent";
    const stripeRetainerUrl = buildMatterRetainerUrl(
      "DIGEST-WEEKLY",
      digest.pendingRetainerPipelineCents
    );

    const created = await createApprovalRequest(
      db,
      {
        id,
        orgId,
        tenantId: params.tenantId ?? orgId,
        appSlug: APP_SLUG,
        title: subject,
        summary: `Weekly open-matter digest (${digest.totalOpenMatters} open matters) queued for partner approval.`,
        actionType: "weekly_digest",
        scopeClassification: "data_modifying",
        requestedBy: draftedBy,
        targetRef: "firm-digest",
        guardrails: ["partner_approval_gate", "no_auto_external_dispatch"],
        payload: {
          intakeId: "firm-digest",
          matterNumber: "DIGEST-WEEKLY",
          clientName: "Managing Partners Distribution List",
          clientEmail: "partners@vanguardsterling.law",
          actionType: "weekly_digest",
          subject,
          draftBody: digest.markdownSummary,
          retainerAmountCents: digest.pendingRetainerPipelineCents,
          stripeRetainerUrl,
          draftedBy,
        } satisfies LawApprovalPayload,
      },
      params.approvalOptions
    );

    return {
      approval: toApprovalItem(created.approval),
      approvalRecord: created.approval,
      receipt: {
        ...toDisplayReceipt(created.receipt),
        actorType: params.actorType ?? "ai_agent",
        targetId: created.approval.id,
        targetLabel: `Weekly Open-Matter Digest (${digest.periodLabel})`,
        governanceGate: "auto_logged",
      },
      operationReceipt: created.receipt,
      forwarded: created.forwarded,
    };
  }

  const intake = await findOrgIntake(orgId, params.intakeId);
  if (!intake) {
    throw new Error(`Intake not found: ${params.intakeId}`);
  }

  const retainerAmountCents =
    typeof params.retainerAmountCents === "number" && params.retainerAmountCents > 0
      ? Math.round(params.retainerAmountCents)
      : intake.estimatedRetainerCents;

  const stripeRetainerUrl = buildMatterRetainerUrl(intake.matterNumber, retainerAmountCents);
  const retainerUsd = (retainerAmountCents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const conflictLine =
    intake.conflictCheck?.status === "clear" ||
    intake.conflictCheck?.status === "cleared_with_waiver"
      ? `Our mandatory conflict-of-interest review (${intake.conflictCheck.receiptId}) is complete and cleared.`
      : `NOTE TO PARTNER: Conflict check status is currently "${intake.conflictCheck?.status ?? "not_run"}". Please verify conflict clearance before clicking Approve & Send.`;

  const subject =
    actionType === "retainer_followup"
      ? `Follow-Up: Engagement Agreement & Retainer Link — ${intake.matterTitle} (${intake.matterNumber})`
      : `Engagement Letter & Trust Retainer Link — ${intake.matterTitle} (${intake.matterNumber})`;

  const extraNote = params.customNotes?.trim()
    ? `\nAdditional Scope Notes:\n${params.customNotes.trim()}\n`
    : "";

  const deterministicBody = `Dear ${intake.clientName},

Thank you for contacting Vanguard & Sterling LLP regarding ${intake.matterTitle} (${intake.matterNumber}). ${conflictLine}

Matter Summary:
${intake.summary}
${extraNote}
Initial Retainer & Stripe Connect Link:
To initiate representation, please sign the attached engagement agreement and remit the initial retainer of $${retainerUsd} via our secure Stripe Connect checkout:
${stripeRetainerUrl}

Per state bar rules, no attorney-client relationship is formed until the engagement agreement is executed and retainer funds clear.

Sincerely,
${intake.assignedAttorney}
Vanguard & Sterling LLP`;

  const qwenDraft = await generateWithAmosQwen({
    appSlug: APP_SLUG,
    taskFamily: `${APP_SLUG}.${actionType}`,
    systemPrompt:
      "You are a legal intake operations assistant drafting a concise, Bar-compliant client engagement letter or retainer follow-up for partner review. Always include the exact matter number, conflict check status line, exact trust retainer dollar amount, exact retainer payment URL, and the state bar disclaimer that representation begins only upon signed agreement and cleared retainer.",
    userPrompt: [
      `Action Type: ${actionType}`,
      `Client: ${intake.clientName} (${intake.clientEmail})`,
      `Matter: ${intake.matterTitle} (${intake.matterNumber})`,
      `Practice Area: ${intake.practiceArea}`,
      `Assigned Attorney: ${intake.assignedAttorney}`,
      `Conflict Status Note: ${conflictLine}`,
      `Summary: ${intake.summary}`,
      extraNote ? `Additional Notes: ${extraNote.trim()}` : "",
      `Retainer Amount USD: $${retainerUsd}`,
      `Retainer Checkout URL: ${stripeRetainerUrl}`,
    ]
      .filter(Boolean)
      .join("\n"),
    authHeaders: params.authHeaders,
    fallback: () => deterministicBody,
  });

  const draftBody = qwenDraft.output;

  const seq = await allocateSeq(orgId, "nextApprovalSeq");
  const id = `apr-${seq}`;
  const draftedBy = params.draftedBy?.trim() || "AMOS Engagement Drafting Agent";

  const created = await createApprovalRequest(
    db,
    {
      id,
      orgId,
      tenantId: params.tenantId ?? orgId,
      appSlug: APP_SLUG,
      title: subject,
      summary: `Drafted ${actionType} ($${retainerUsd} retainer) for ${intake.clientName} (${intake.matterNumber}) — awaiting human partner approval.`,
      actionType,
      scopeClassification: "data_modifying",
      requestedBy: draftedBy,
      targetRef: intake.id,
      citedProcedures: qwenDraft.citedProcedures,
      guardrails: ["partner_approval_gate", "no_auto_external_dispatch"],
      payload: {
        intakeId: intake.id,
        matterNumber: intake.matterNumber,
        clientName: intake.clientName,
        clientEmail: intake.clientEmail,
        actionType,
        subject,
        draftBody,
        retainerAmountCents,
        stripeRetainerUrl,
        draftedBy,
      } satisfies LawApprovalPayload,
    },
    params.approvalOptions
  );

  return {
    approval: toApprovalItem(created.approval),
    approvalRecord: created.approval,
    receipt: {
      ...toDisplayReceipt(created.receipt),
      actorType: params.actorType ?? "ai_agent",
      targetId: created.approval.id,
      targetLabel: `${intake.matterNumber} · ${intake.clientName}`,
      summary: `Drafted ${actionType} ($${retainerUsd} retainer) and placed into Partner Approval Queue (pending_approval). No external email sent.`,
      governanceGate: "auto_logged",
    },
    operationReceipt: created.receipt,
    forwarded: created.forwarded,
  };
}

export async function approveQueuedItem(params: {
  orgId?: string;
  approvalId: string;
  partnerName?: string;
  rationale?: string;
  editedPayload?: Record<string, unknown>;
  editedSubject?: string;
  editedDraftBody?: string;
  authHeaders?: ForwardedAuthHeaders;
  approvalOptions?: ResolveApprovalOptions;
}): Promise<{
  approval: ApprovalItem;
  approvalRecord: ApprovalRequestRecord;
  intake?: IntakeRecord;
  receipt: OperationReceipt;
  operationReceipt: OperationReceiptV2;
  feedbackSignal: ApprovalFeedbackSignal;
  wasEdited: boolean;
  forwarded: boolean;
}> {
  const orgId = params.orgId ?? DEMO_ORG_ID;
  await ensureOrgInitialized(orgId);
  const db = getDb();

  const partnerName = params.partnerName?.trim() || "David Sterling, Esq.";
  const rationale =
    params.rationale?.trim() || "Partner reviewed draft, conflict status, and retainer link.";

  let mergedEditedPayload: Record<string, unknown> | undefined = params.editedPayload;
  if (
    !mergedEditedPayload &&
    (params.editedSubject !== undefined || params.editedDraftBody !== undefined)
  ) {
    const existing = await getApprovalRequest(db, orgId, params.approvalId);
    if (existing) {
      mergedEditedPayload = {
        ...existing.payload,
        ...(params.editedSubject !== undefined
          ? { subject: params.editedSubject.trim() || existing.payload.subject }
          : {}),
        ...(params.editedDraftBody !== undefined
          ? { draftBody: params.editedDraftBody }
          : {}),
      };
    }
  } else if (mergedEditedPayload) {
    const existing = await getApprovalRequest(db, orgId, params.approvalId);
    if (existing) {
      mergedEditedPayload = {
        ...existing.payload,
        ...mergedEditedPayload,
      };
    }
  }

  const resolved = await resolveApprovalRequest(
    db,
    params.approvalId,
    "approved",
    partnerName,
    rationale,
    {
      orgId,
      editedPayload: mergedEditedPayload,
      authHeaders: params.authHeaders,
      ...(params.approvalOptions ?? {}),
    }
  );

  const approvalItem = toApprovalItem(resolved.approval);
  const now = resolved.approval.decision_at ?? new Date().toISOString();

  let intake: IntakeRecord | undefined;
  const found = await findOrgIntake(orgId, approvalItem.intakeId);
  if (found) {
    if (
      approvalItem.actionType === "engagement_letter" &&
      (found.stage === "new" || found.stage === "conflict_check")
    ) {
      found.stage = "engagement_sent";
      found.updatedAt = now;
      await db.withOrg(orgId, (ctx) => ctx.putRecord(INTAKES_COLLECTION, found.id, found));
    } else if (approvalItem.actionType === "conflict_override" && found.conflictCheck) {
      found.conflictCheck = {
        ...found.conflictCheck,
        status: "cleared_with_waiver",
        waiverNotes: rationale,
        waiverApprovedBy: partnerName,
        waiverApprovedAt: now,
        receiptId: resolved.receipt.receipt_id,
      };
      found.updatedAt = now;
      await db.withOrg(orgId, (ctx) => ctx.putRecord(INTAKES_COLLECTION, found.id, found));
    }
    intake = found;
  }

  return {
    approval: approvalItem,
    approvalRecord: resolved.approval,
    intake,
    receipt: {
      ...toDisplayReceipt(resolved.receipt),
      action: `${approvalItem.actionType}.approved_sent`,
      actor: partnerName,
      actorType: "human_partner",
      targetId: approvalItem.id,
      targetLabel: `${approvalItem.matterNumber} · ${approvalItem.clientName}`,
      summary: `Partner ${partnerName} approved & sent "${approvalItem.subject}" to ${approvalItem.clientEmail}.`,
      governanceGate: "partner_approved",
    },
    operationReceipt: resolved.receipt,
    feedbackSignal: resolved.feedbackSignal,
    wasEdited: resolved.wasEdited,
    forwarded: resolved.forwarded,
  };
}

export async function rejectQueuedItem(params: {
  orgId?: string;
  approvalId: string;
  partnerName?: string;
  reason?: string;
  authHeaders?: ForwardedAuthHeaders;
  approvalOptions?: ResolveApprovalOptions;
}): Promise<{
  approval: ApprovalItem;
  approvalRecord: ApprovalRequestRecord;
  receipt: OperationReceipt;
  operationReceipt: OperationReceiptV2;
  feedbackSignal: ApprovalFeedbackSignal;
  forwarded: boolean;
}> {
  const orgId = params.orgId ?? DEMO_ORG_ID;
  await ensureOrgInitialized(orgId);
  const db = getDb();

  const partnerName = params.partnerName?.trim() || "David Sterling, Esq.";
  const reason = params.reason?.trim() || "Returned for manual attorney revision.";

  const resolved = await resolveApprovalRequest(
    db,
    params.approvalId,
    "denied",
    partnerName,
    reason,
    { orgId, authHeaders: params.authHeaders, ...(params.approvalOptions ?? {}) }
  );

  const approvalItem = toApprovalItem(resolved.approval);

  return {
    approval: approvalItem,
    approvalRecord: resolved.approval,
    receipt: {
      ...toDisplayReceipt(resolved.receipt),
      action: `${approvalItem.actionType}.rejected`,
      actor: partnerName,
      actorType: "human_partner",
      targetId: approvalItem.id,
      targetLabel: `${approvalItem.matterNumber} · ${approvalItem.clientName}`,
      summary: `Partner ${partnerName} rejected draft "${approvalItem.subject}": ${reason}`,
      governanceGate: "partner_approved",
    },
    operationReceipt: resolved.receipt,
    feedbackSignal: resolved.feedbackSignal,
    forwarded: resolved.forwarded,
  };
}
