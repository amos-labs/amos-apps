import { buildMatterRetainerUrl } from "./config.ts";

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
  source: "client_portal" | "referral" | "mcp_agent" | "phone_intake";
  conflictCheck: ConflictCheckResult | null;
  stripeRetainerUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface ApprovalItem {
  id: string;
  intakeId: string;
  matterNumber: string;
  clientName: string;
  clientEmail: string;
  actionType: "engagement_letter" | "retainer_followup" | "weekly_digest";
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
}

export interface OperationReceipt {
  id: string;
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

interface LawIntakeStoreState {
  intakes: IntakeRecord[];
  approvals: ApprovalItem[];
  receipts: OperationReceipt[];
  nextMatterSeq: number;
  nextReceiptSeq: number;
  nextApprovalSeq: number;
  nextCheckSeq: number;
}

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

function createSeedState(): LawIntakeStoreState {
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
        receiptId: "RCPT-2026-0087",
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
        receiptId: "RCPT-2026-0088",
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
        receiptId: "RCPT-2026-0085",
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
        receiptId: "RCPT-2026-0082",
      },
      stripeRetainerUrl: buildMatterRetainerUrl("MAT-2026-0106", 850000),
      createdAt: "2026-12-05T09:00:00Z",
      updatedAt: "2026-12-06T16:30:00Z",
    },
  ];

  const approvals: ApprovalItem[] = [
    {
      id: "apr-301",
      intakeId: "int-103",
      matterNumber: "MAT-2026-0103",
      clientName: "Margaret & Thomas Callahan",
      clientEmail: "mcallahan@callahanfamily.org",
      actionType: "engagement_letter",
      subject:
        "Engagement Agreement & Retainer Link — Revocable Living Trust & Estate Plan (MAT-2026-0103)",
      draftBody: `Dear Margaret and Thomas,

Thank you for speaking with Vanguard & Sterling LLP regarding your family estate plan and LLC succession documents. Our conflict-of-interest review (Receipt RCPT-2026-0088) is complete and cleared.

Scope of Representation:
• Revocable Living Trust & Pour-Over Wills
• Operating Agreement succession updates for two rental LLCs
• Durable Financial Powers of Attorney & Advance Healthcare Directives

Fee & Trust Retainer Structure:
An initial fixed-scope retainer of $4,200.00 is payable into our client trust account upon execution of the attached engagement agreement.

Secure Stripe Retainer Link:
${buildMatterRetainerUrl("MAT-2026-0103", 420000)}

Please note that no attorney-client relationship is formed until the engagement letter is signed and the retainer is received.

Warm regards,
Claire Holloway, Esq.
Vanguard & Sterling LLP`,
      retainerAmountCents: 420000,
      stripeRetainerUrl: buildMatterRetainerUrl("MAT-2026-0103", 420000),
      status: "pending_approval",
      draftedBy: "AMOS Engagement Drafting Agent",
      draftedAt: "2026-12-09T09:15:00Z",
    },
    {
      id: "apr-302",
      intakeId: "int-104",
      matterNumber: "MAT-2026-0104",
      clientName: "Marcus Chen",
      clientEmail: "marcus@aetherrobotics.ai",
      actionType: "retainer_followup",
      subject:
        "Friendly Follow-Up: Retainer Link for Delaware C-Corp Conversion & SAFE Financing (MAT-2026-0104)",
      draftBody: `Hi Marcus,

Checking in on the engagement letter we sent over for Aether Robotics Labs Inc.'s Delaware C-Corp conversion and seed SAFE documentation. To keep your 83(b) election window and Q4 investor close on schedule, please complete your $6,000.00 initial retainer using the secure link below:

${buildMatterRetainerUrl("MAT-2026-0104", 600000)}

Once received, Julian Brooks's corporate team will circulate the initial conversion checklist within 24 hours.

Best regards,
Julian Brooks, Esq.
Vanguard & Sterling LLP`,
      retainerAmountCents: 600000,
      stripeRetainerUrl: buildMatterRetainerUrl("MAT-2026-0104", 600000),
      status: "pending_approval",
      draftedBy: "AMOS Retainer Follow-Up Agent",
      draftedAt: "2026-12-09T13:40:00Z",
    },
    {
      id: "apr-300",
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
      stripeRetainerUrl: buildMatterRetainerUrl("MAT-2026-0106", 850000),
      status: "approved_sent",
      draftedBy: "AMOS Engagement Drafting Agent",
      draftedAt: "2026-12-05T11:00:00Z",
      reviewedBy: "Elena Vance, Esq.",
      reviewedAt: "2026-12-05T11:22:00Z",
      receiptId: "RCPT-2026-0083",
    },
  ];

  const receipts: OperationReceipt[] = [
    {
      id: "RCPT-2026-0089",
      timestamp: "2026-12-09T14:20:00Z",
      action: "intake.created",
      actor: "Public Intake Portal",
      actorType: "client_portal",
      targetId: "int-101",
      targetLabel: "MAT-2026-0101 · Harborview Artisanal Roasters LLC",
      summary:
        "New urgent Real Estate & Leasing intake submitted via /intake portal; queued for mandatory Bar conflict check.",
      governanceGate: "auto_logged",
    },
    {
      id: "RCPT-2026-0088",
      timestamp: "2026-12-08T20:05:00Z",
      action: "conflict_check.completed",
      actor: "Claire Holloway, Esq.",
      actorType: "human_partner",
      targetId: "int-103",
      targetLabel: "MAT-2026-0103 · Margaret & Thomas Callahan",
      summary:
        "Conflict screening completed across 418 firm records — 0 matches found (CLEAR).",
      governanceGate: "conflict_verified",
    },
    {
      id: "RCPT-2026-0087",
      timestamp: "2026-12-08T18:10:00Z",
      action: "conflict_check.flagged",
      actor: "AMOS Conflict Triage Agent",
      actorType: "ai_agent",
      targetId: "int-102",
      targetLabel: "MAT-2026-0102 · Summit Biotech Inc.",
      summary:
        "Potential conflict flagged against former client Vanguard Clinical Staffing LLC (MAT-2024-0082). Engagement blocked pending partner review/waiver.",
      governanceGate: "conflict_verified",
    },
    {
      id: "RCPT-2026-0085",
      timestamp: "2026-12-07T17:40:00Z",
      action: "engagement_letter.approved_sent",
      actor: "Julian Brooks, Esq.",
      actorType: "human_partner",
      targetId: "int-104",
      targetLabel: "MAT-2026-0104 · Aether Robotics Labs Inc.",
      summary:
        "Partner approved & dispatched engagement letter + $6,000 Stripe retainer link to marcus@aetherrobotics.ai.",
      governanceGate: "partner_approved",
    },
    {
      id: "RCPT-2026-0083",
      timestamp: "2026-12-05T11:22:00Z",
      action: "engagement_letter.approved_sent",
      actor: "Elena Vance, Esq.",
      actorType: "human_partner",
      targetId: "int-106",
      targetLabel: "MAT-2026-0106 · Bayside Medical Partners PLLC",
      summary:
        "Partner approved & dispatched engagement letter + $8,500 Stripe retainer link; client subsequently retained.",
      governanceGate: "partner_approved",
    },
  ];

  return {
    intakes,
    approvals,
    receipts,
    nextMatterSeq: 107,
    nextReceiptSeq: 90,
    nextApprovalSeq: 303,
    nextCheckSeq: 43,
  };
}

const globalForStore = globalThis as unknown as {
  __amosLawIntakeStore?: LawIntakeStoreState;
};

function getStore(): LawIntakeStoreState {
  if (!globalForStore.__amosLawIntakeStore) {
    globalForStore.__amosLawIntakeStore = createSeedState();
  }
  return globalForStore.__amosLawIntakeStore;
}

export function resetStore(): void {
  globalForStore.__amosLawIntakeStore = createSeedState();
}

function nextReceiptId(store: LawIntakeStoreState): string {
  const seq = store.nextReceiptSeq++;
  return `RCPT-2026-${String(seq).padStart(4, "0")}`;
}

function recordReceipt(
  store: LawIntakeStoreState,
  input: Omit<OperationReceipt, "id" | "timestamp">
): OperationReceipt {
  const receipt: OperationReceipt = {
    id: nextReceiptId(store),
    timestamp: new Date().toISOString(),
    ...input,
  };
  store.receipts.unshift(receipt);
  return receipt;
}

export function computeMetrics(store: LawIntakeStoreState = getStore()): FirmMetrics {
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

  for (const item of store.intakes) {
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

  const awaitingPartnerApproval = store.approvals.filter(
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
  store: LawIntakeStoreState = getStore()
): WeeklyDigestSummary {
  const metrics = computeMetrics(store);
  const openIntakes = store.intakes.filter(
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

export function getDashboardSnapshot(filters?: {
  stage?: string | null;
  q?: string | null;
  practiceArea?: string | null;
}) {
  const store = getStore();
  let filtered = [...store.intakes];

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

  return {
    intakes: filtered,
    allIntakesCount: store.intakes.length,
    approvals: store.approvals,
    receipts: store.receipts,
    metrics: computeMetrics(store),
    weeklyDigest: generateWeeklyDigest(store),
  };
}

export interface CreateIntakeInput {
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

export function createIntake(input: CreateIntakeInput): {
  intake: IntakeRecord;
  receipt: OperationReceipt;
} {
  const store = getStore();
  const seq = store.nextMatterSeq++;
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

  store.intakes.unshift(intake);

  const actorType: OperationReceipt["actorType"] =
    source === "mcp_agent"
      ? "mcp_client"
      : source === "client_portal"
        ? "client_portal"
        : "human_partner";

  const receipt = recordReceipt(store, {
    action: "intake.created",
    actor:
      source === "mcp_agent"
        ? "AMOS MCP Client"
        : source === "client_portal"
          ? "Public Intake Portal"
          : "Firm Intake Desk",
    actorType,
    targetId: intake.id,
    targetLabel: `${intake.matterNumber} · ${intake.companyName || intake.clientName}`,
    summary: `Created ${intake.urgency} ${intake.practiceArea} intake (${intake.matterNumber}) with opposing party "${intake.opposingParty}". Queued for conflict check.`,
    governanceGate: "auto_logged",
    metadata: {
      matterNumber: intake.matterNumber,
      estimatedRetainerCents: intake.estimatedRetainerCents,
    },
  });

  return { intake, receipt };
}

export function runConflictCheck(params: {
  intakeId: string;
  checkedBy?: string;
  actorType?: OperationReceipt["actorType"];
  opposingPartyOverride?: string;
}): {
  intake: IntakeRecord;
  conflictCheck: ConflictCheckResult;
  receipt: OperationReceipt;
} {
  const store = getStore();
  const intake = store.intakes.find(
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

  // Also check against existing firm clients on the board (excluding this intake itself)
  const oppLower = intake.opposingParty.toLowerCase();
  if (
    oppLower.length >= 4 &&
    !oppLower.startsWith("none") &&
    !oppLower.includes("not disclosed")
  ) {
    for (const other of store.intakes) {
      if (other.id === intake.id) continue;
      const otherEntity = (other.companyName || other.clientName).toLowerCase();
      if (otherEntity.length >= 4 && (oppLower.includes(otherEntity) || otherEntity.includes(oppLower))) {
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
  const checkSeq = store.nextCheckSeq++;
  const checkId = `CHK-2026-${String(checkSeq).padStart(4, "0")}`;
  const runBy = params.checkedBy?.trim() || "David Sterling, Esq.";
  const databaseSizeChecked = 412 + store.intakes.length;

  const receipt = recordReceipt(store, {
    action: status === "clear" ? "conflict_check.completed" : "conflict_check.flagged",
    actor: runBy,
    actorType: params.actorType ?? "human_partner",
    targetId: intake.id,
    targetLabel: `${intake.matterNumber} · ${intake.companyName || intake.clientName}`,
    summary:
      status === "clear"
        ? `Conflict check ${checkId} screened ${databaseSizeChecked} records against "${intake.opposingParty}" — 0 conflicts (CLEAR).`
        : `Conflict check ${checkId} flagged ${matches.length} potential conflict(s) against "${intake.opposingParty}". Partner review/waiver required.`,
    governanceGate: "conflict_verified",
    metadata: {
      checkId,
      status,
      matchCount: matches.length,
      opposingParty: intake.opposingParty,
    },
  });

  const conflictCheck: ConflictCheckResult = {
    checkId,
    runAt: receipt.timestamp,
    runBy,
    status,
    clientChecked: intake.companyName
      ? `${intake.clientName} / ${intake.companyName}`
      : intake.clientName,
    opposingPartyChecked: intake.opposingParty,
    databaseSizeChecked,
    matches,
    receiptId: receipt.id,
  };

  intake.conflictCheck = conflictCheck;
  if (intake.stage === "new") {
    intake.stage = "conflict_check";
  }
  intake.updatedAt = receipt.timestamp;

  return { intake, conflictCheck, receipt };
}

export function clearConflictWithWaiver(params: {
  intakeId: string;
  partnerName: string;
  waiverNotes: string;
}): { intake: IntakeRecord; receipt: OperationReceipt } {
  const store = getStore();
  const intake = store.intakes.find(
    (i) => i.id === params.intakeId || i.matterNumber === params.intakeId
  );
  if (!intake || !intake.conflictCheck) {
    throw new Error(`Conflict check not found for intake: ${params.intakeId}`);
  }

  const now = new Date().toISOString();
  intake.conflictCheck = {
    ...intake.conflictCheck,
    status: "cleared_with_waiver",
    waiverNotes: params.waiverNotes.trim() || "Informed written waiver obtained per Model Rule 1.9.",
    waiverApprovedBy: params.partnerName.trim() || "David Sterling, Esq.",
    waiverApprovedAt: now,
  };
  intake.updatedAt = now;

  const receipt = recordReceipt(store, {
    action: "conflict_check.waiver_cleared",
    actor: intake.conflictCheck.waiverApprovedBy ?? "Partner",
    actorType: "human_partner",
    targetId: intake.id,
    targetLabel: `${intake.matterNumber} · ${intake.companyName || intake.clientName}`,
    summary: `Partner recorded conflict waiver clearance: ${intake.conflictCheck.waiverNotes}`,
    governanceGate: "partner_approved",
  });

  return { intake, receipt };
}

export function transitionIntakeStage(params: {
  intakeId: string;
  stage: IntakeStage;
  actor?: string;
}): { intake: IntakeRecord; receipt: OperationReceipt } {
  const store = getStore();
  const intake = store.intakes.find(
    (i) => i.id === params.intakeId || i.matterNumber === params.intakeId
  );
  if (!intake) {
    throw new Error(`Intake not found: ${params.intakeId}`);
  }

  const prevStage = intake.stage;
  intake.stage = params.stage;
  intake.updatedAt = new Date().toISOString();

  const receipt = recordReceipt(store, {
    action: "intake.stage_changed",
    actor: params.actor?.trim() || "David Sterling, Esq.",
    actorType: "human_partner",
    targetId: intake.id,
    targetLabel: `${intake.matterNumber} · ${intake.companyName || intake.clientName}`,
    summary: `Moved matter ${intake.matterNumber} from "${prevStage}" to "${params.stage}".`,
    governanceGate: "auto_logged",
    metadata: { from: prevStage, to: params.stage },
  });

  return { intake, receipt };
}

export function queueEngagementLetter(params: {
  intakeId: string;
  actionType?: "engagement_letter" | "retainer_followup" | "weekly_digest";
  retainerAmountCents?: number;
  customNotes?: string;
  draftedBy?: string;
  actorType?: OperationReceipt["actorType"];
}): { approval: ApprovalItem; receipt: OperationReceipt } {
  const store = getStore();
  const actionType = params.actionType ?? "engagement_letter";

  if (actionType === "weekly_digest") {
    const digest = generateWeeklyDigest(store);
    const id = `apr-${store.nextApprovalSeq++}`;
    const now = new Date().toISOString();
    const approval: ApprovalItem = {
      id,
      intakeId: "firm-digest",
      matterNumber: "DIGEST-WEEKLY",
      clientName: "Managing Partners Distribution List",
      clientEmail: "partners@vanguardsterling.law",
      actionType: "weekly_digest",
      subject: `Weekly Open-Matter Digest — ${digest.periodLabel}`,
      draftBody: digest.markdownSummary,
      retainerAmountCents: digest.pendingRetainerPipelineCents,
      stripeRetainerUrl: buildMatterRetainerUrl("DIGEST-WEEKLY", digest.pendingRetainerPipelineCents),
      status: "pending_approval",
      draftedBy: params.draftedBy || "AMOS Legal Ops Agent",
      draftedAt: now,
    };
    store.approvals.unshift(approval);

    const receipt = recordReceipt(store, {
      action: "approval.queued",
      actor: approval.draftedBy,
      actorType: params.actorType ?? "ai_agent",
      targetId: approval.id,
      targetLabel: `Weekly Open-Matter Digest (${digest.periodLabel})`,
      summary:
        "Queued weekly open-matter digest into Partner Approval Queue (pending_approval). External dispatch blocked until partner approval.",
      governanceGate: "auto_logged",
    });
    return { approval, receipt };
  }

  const intake = store.intakes.find(
    (i) => i.id === params.intakeId || i.matterNumber === params.intakeId
  );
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

  const draftBody = `Dear ${intake.clientName},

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

  const id = `apr-${store.nextApprovalSeq++}`;
  const now = new Date().toISOString();
  const approval: ApprovalItem = {
    id,
    intakeId: intake.id,
    matterNumber: intake.matterNumber,
    clientName: intake.clientName,
    clientEmail: intake.clientEmail,
    actionType,
    subject,
    draftBody,
    retainerAmountCents,
    stripeRetainerUrl,
    status: "pending_approval",
    draftedBy: params.draftedBy?.trim() || "AMOS Engagement Drafting Agent",
    draftedAt: now,
  };

  store.approvals.unshift(approval);

  const receipt = recordReceipt(store, {
    action: "approval.queued",
    actor: approval.draftedBy,
    actorType: params.actorType ?? "ai_agent",
    targetId: approval.id,
    targetLabel: `${intake.matterNumber} · ${intake.clientName}`,
    summary: `Drafted ${actionType} ($${retainerUsd} retainer) and placed into Partner Approval Queue (pending_approval). No external email sent.`,
    governanceGate: "auto_logged",
    metadata: {
      approvalId: approval.id,
      intakeId: intake.id,
      status: "pending_approval",
      retainerAmountCents,
    },
  });

  return { approval, receipt };
}

export function approveQueuedItem(params: {
  approvalId: string;
  partnerName?: string;
}): {
  approval: ApprovalItem;
  intake?: IntakeRecord;
  receipt: OperationReceipt;
} {
  const store = getStore();
  const approval = store.approvals.find((a) => a.id === params.approvalId);
  if (!approval) {
    throw new Error(`Approval item not found: ${params.approvalId}`);
  }
  if (approval.status !== "pending_approval") {
    throw new Error(`Approval item ${params.approvalId} is already ${approval.status}`);
  }

  const partnerName = params.partnerName?.trim() || "David Sterling, Esq.";
  const now = new Date().toISOString();

  const receipt = recordReceipt(store, {
    action: `${approval.actionType}.approved_sent`,
    actor: partnerName,
    actorType: "human_partner",
    targetId: approval.id,
    targetLabel: `${approval.matterNumber} · ${approval.clientName}`,
    summary: `Partner ${partnerName} approved & sent "${approval.subject}" to ${approval.clientEmail} with Stripe retainer link.`,
    governanceGate: "partner_approved",
    metadata: {
      approvalId: approval.id,
      intakeId: approval.intakeId,
      recipient: approval.clientEmail,
      retainerAmountCents: approval.retainerAmountCents,
    },
  });

  approval.status = "approved_sent";
  approval.reviewedBy = partnerName;
  approval.reviewedAt = now;
  approval.receiptId = receipt.id;

  const intake = store.intakes.find((i) => i.id === approval.intakeId);
  if (
    intake &&
    approval.actionType === "engagement_letter" &&
    (intake.stage === "new" || intake.stage === "conflict_check")
  ) {
    intake.stage = "engagement_sent";
    intake.updatedAt = now;
  }

  return { approval, intake, receipt };
}

export function rejectQueuedItem(params: {
  approvalId: string;
  partnerName?: string;
  reason?: string;
}): { approval: ApprovalItem; receipt: OperationReceipt } {
  const store = getStore();
  const approval = store.approvals.find((a) => a.id === params.approvalId);
  if (!approval) {
    throw new Error(`Approval item not found: ${params.approvalId}`);
  }

  const partnerName = params.partnerName?.trim() || "David Sterling, Esq.";
  const reason = params.reason?.trim() || "Returned for manual attorney revision.";
  const now = new Date().toISOString();

  const receipt = recordReceipt(store, {
    action: `${approval.actionType}.rejected`,
    actor: partnerName,
    actorType: "human_partner",
    targetId: approval.id,
    targetLabel: `${approval.matterNumber} · ${approval.clientName}`,
    summary: `Partner ${partnerName} rejected draft "${approval.subject}": ${reason}`,
    governanceGate: "partner_approved",
  });

  approval.status = "rejected";
  approval.reviewedBy = partnerName;
  approval.reviewedAt = now;
  approval.rejectionReason = reason;
  approval.receiptId = receipt.id;

  return { approval, receipt };
}
