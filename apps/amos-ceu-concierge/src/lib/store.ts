import type {
  ApprovalItem,
  CompletedCredit,
  ComplianceSummary,
  CreateLicenseInput,
  LicenseRecord,
  LicenseStatus,
  LicenseWithMetrics,
  LogCreditInput,
  MandatoryTopicRequirement,
  Profession,
  ReceiptLogEntry,
  RenewalBinder,
  TopicGap,
} from "./types.ts";
import { PROFESSIONS } from "./types.ts";

function dateOffsetIso(daysFromNow: number): string {
  const now = new Date();
  const target = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysFromNow)
  );
  return target.toISOString().slice(0, 10);
}

function makeReceiptHash(seed: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `rcpt_${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function slugifyTopic(topic: string): string {
  return topic
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function createInitialLicenses(): LicenseRecord[] {
  return [
    {
      id: "lic-tx-rn-001",
      holderName: "Elena Martinez, RN, BSN",
      holderEmail: "elena.martinez@lonestarsurgery.example",
      organization: "Lone Star Outpatient Surgery",
      profession: "Nursing",
      credentialTitle: "Registered Nurse (RN)",
      state: "TX",
      boardName: "Texas Board of Nursing (BON)",
      licenseNumber: "TX-RN-948210",
      cycleStartDate: dateOffsetIso(-702),
      expirationDate: dateOffsetIso(28),
      requiredTotalHours: 20,
      renewalFeeUsd: 73,
      latePenaltyNote: "$75 delinquent fee + immediate clinical shift suspension after lapse.",
      mandatoryTopics: [
        {
          id: "tx-nursing-jurisprudence",
          topic: "Nursing Jurisprudence & Ethics",
          requiredHours: 2,
          description: "Mandatory every 3rd renewal cycle under TX BON Rule 216.3.",
        },
        {
          id: "tx-geriatric-care",
          topic: "Older Adult / Geriatric Care",
          requiredHours: 2,
          description: "Required for nurses providing care to older adult populations.",
        },
        {
          id: "tx-human-trafficking",
          topic: "Human Trafficking Prevention",
          requiredHours: 1,
          description: "HHSC-approved course required every renewal cycle.",
        },
      ],
      credits: [
        {
          id: "crd-101",
          title: "Advanced Perioperative Airway & Hemodynamic Safety",
          provider: "AORN Continuing Education",
          accreditor: "ANCC",
          certificateNumber: "AORN-2026-44182",
          completedDate: dateOffsetIso(-140),
          hours: 8,
          topicTags: ["general-clinical"],
          verified: true,
        },
        {
          id: "crd-102",
          title: "Geriatric Post-Operative Delirium Prevention",
          provider: "MedBridge Clinical Academy",
          accreditor: "ANCC",
          certificateNumber: "MB-883109",
          completedDate: dateOffsetIso(-64),
          hours: 2,
          topicTags: ["tx-geriatric-care"],
          verified: true,
        },
        {
          id: "crd-103",
          title: "Infection Control & Sepsis Bundle Updates",
          provider: "Texas Nurses Association",
          accreditor: "TNA / ANCC",
          certificateNumber: "TNA-55210",
          completedDate: dateOffsetIso(-35),
          hours: 4,
          topicTags: ["general-clinical"],
          verified: true,
        },
      ],
    },
    {
      id: "lic-ca-cpa-002",
      holderName: "Marcus Chen, CPA",
      holderEmail: "mchen@harborviewcpa.example",
      organization: "Harborview CPA Advisory LLP",
      profession: "CPA",
      credentialTitle: "Certified Public Accountant (CPA)",
      state: "CA",
      boardName: "California Board of Accountancy (CBA)",
      licenseNumber: "CA-CPA-134892",
      cycleStartDate: dateOffsetIso(-686),
      expirationDate: dateOffsetIso(44),
      requiredTotalHours: 80,
      renewalFeeUsd: 280,
      latePenaltyNote: "$140 delinquency fee + prohibited from signing attest engagements.",
      mandatoryTopics: [
        {
          id: "ca-cpa-ethics",
          topic: "California Accounting Ethics",
          requiredHours: 4,
          description: "Required every 2-year renewal under CBA Section 87.",
        },
        {
          id: "ca-regulatory-review",
          topic: "CA Regulatory Review",
          requiredHours: 2,
          description: "Board-approved CA Accountancy Act review required every 6 years.",
        },
        {
          id: "ca-technical-aa",
          topic: "Technical Accounting & Auditing",
          requiredHours: 24,
          description: "Required for licensees performing attest and compilation services.",
        },
      ],
      credits: [
        {
          id: "crd-201",
          title: "California Accountancy Act & Regulatory Review",
          provider: "CalCPA Education Foundation",
          accreditor: "NASBA",
          certificateNumber: "CALCPA-99210",
          completedDate: dateOffsetIso(-210),
          hours: 2,
          topicTags: ["ca-regulatory-review"],
          verified: true,
        },
        {
          id: "crd-202",
          title: "Professional Ethics for California CPAs",
          provider: "AICPA & CIMA",
          accreditor: "NASBA",
          certificateNumber: "AICPA-ETH-40821",
          completedDate: dateOffsetIso(-120),
          hours: 4,
          topicTags: ["ca-cpa-ethics"],
          verified: true,
        },
        {
          id: "crd-203",
          title: "ASC 606, Lease Accounting & Audit Risk Assessment",
          provider: "Becker Professional Education",
          accreditor: "NASBA",
          certificateNumber: "BCK-2026-7712",
          completedDate: dateOffsetIso(-72),
          hours: 28,
          topicTags: ["ca-technical-aa"],
          verified: true,
        },
        {
          id: "crd-204",
          title: "Federal & California Corporate Tax Strategy Symposium",
          provider: "CalCPA Education Foundation",
          accreditor: "NASBA",
          certificateNumber: "CALCPA-TAX-3319",
          completedDate: dateOffsetIso(-22),
          hours: 46,
          topicTags: ["technical-tax"],
          verified: true,
        },
      ],
    },
    {
      id: "lic-fl-re-003",
      holderName: "Sofia Delgado",
      holderEmail: "sofia@coastalkeyrealty.example",
      organization: "Coastal Key Brokerage Group",
      profession: "Real Estate",
      credentialTitle: "Licensed Real Estate Broker",
      state: "FL",
      boardName: "Florida Real Estate Commission (FREC)",
      licenseNumber: "FL-BK-3391042",
      cycleStartDate: dateOffsetIso(-711),
      expirationDate: dateOffsetIso(19),
      requiredTotalHours: 14,
      renewalFeeUsd: 72,
      latePenaltyNote: "Involuntary inactive status + commission disbursement freeze.",
      mandatoryTopics: [
        {
          id: "fl-core-law",
          topic: "Florida Core Law",
          requiredHours: 3,
          description: "Mandatory FREC Florida Real Estate Core Law update.",
        },
        {
          id: "fl-ethics-business",
          topic: "Ethics & Business Practices",
          requiredHours: 3,
          description: "Mandatory ethics and fair housing practices course.",
        },
      ],
      credits: [
        {
          id: "crd-301",
          title: "Commercial Lease Structuring & Escrow Compliance",
          provider: "Gold Coast Schools",
          accreditor: "FL DBPR",
          certificateNumber: "GCS-771920",
          completedDate: dateOffsetIso(-95),
          hours: 8,
          topicTags: ["specialty-brokerage"],
          verified: true,
        },
      ],
    },
    {
      id: "lic-tx-elec-004",
      holderName: "Derrick Holloway",
      holderEmail: "dholloway@apexgridindustrial.example",
      organization: "Apex Grid Electrical Contractors",
      profession: "Trades",
      credentialTitle: "Master Electrician",
      state: "TX",
      boardName: "Texas Dept. of Licensing & Regulation (TDLR)",
      licenseNumber: "TX-ME-419822",
      cycleStartDate: dateOffsetIso(-370),
      expirationDate: dateOffsetIso(-5),
      requiredTotalHours: 4,
      renewalFeeUsd: 45,
      latePenaltyNote: "1.5x late renewal fee + municipal permit pull block until reinstated.",
      mandatoryTopics: [
        {
          id: "tx-nec-code",
          topic: "NEC Code & Electrical Safety",
          requiredHours: 4,
          description: "Annual 4-hour National Electrical Code, TX law & NFPA 70E safety.",
        },
      ],
      credits: [],
    },
    {
      id: "lic-il-ins-005",
      holderName: "Priya Patel, CIC",
      holderEmail: "priya.patel@midwestshieldins.example",
      organization: "Midwest Shield Insurance Partners",
      profession: "Insurance",
      credentialTitle: "Property & Casualty Insurance Producer",
      state: "IL",
      boardName: "Illinois Department of Insurance (IDOI)",
      licenseNumber: "IL-PRO-882419",
      cycleStartDate: dateOffsetIso(-678),
      expirationDate: dateOffsetIso(52),
      requiredTotalHours: 24,
      renewalFeeUsd: 215,
      latePenaltyNote: "Double renewal fee + carrier appointment suspension within 30 days.",
      mandatoryTopics: [
        {
          id: "il-ins-ethics",
          topic: "Illinois Insurance Ethics (Classroom/Webinar)",
          requiredHours: 3,
          description: "3 hours of classroom or interactive webinar ethics required by IDOI.",
        },
      ],
      credits: [
        {
          id: "crd-501",
          title: "Cyber Liability & Commercial Umbrella Underwriting",
          provider: "The National Alliance (Risk & Insurance)",
          accreditor: "IDOI / NIPR",
          certificateNumber: "CIC-2026-8812",
          completedDate: dateOffsetIso(-110),
          hours: 12,
          topicTags: ["property-casualty"],
          verified: true,
        },
        {
          id: "crd-502",
          title: "Commercial Auto & Fleet Loss Control Strategies",
          provider: "WebCE Insurance Academy",
          accreditor: "IDOI",
          certificateNumber: "WEBCE-66012",
          completedDate: dateOffsetIso(-40),
          hours: 9,
          topicTags: ["property-casualty"],
          verified: true,
        },
      ],
    },
    {
      id: "lic-ny-np-006",
      holderName: "Dr. Hannah Brooks, FNP-C",
      holderEmail: "hbrooks@hudsonvalleyhealth.example",
      organization: "Hudson Valley Primary Care",
      profession: "Nursing",
      credentialTitle: "Family Nurse Practitioner (FNP-C)",
      state: "NY",
      boardName: "New York State Education Dept. (NYSED)",
      licenseNumber: "NY-NP-310944",
      cycleStartDate: dateOffsetIso(-618),
      expirationDate: dateOffsetIso(112),
      requiredTotalHours: 30,
      renewalFeeUsd: 108,
      latePenaltyNote: "Registration lapse suspends prescriptive authority and Medicaid billing.",
      mandatoryTopics: [
        {
          id: "ny-infection-control",
          topic: "NY Infection Control & Barrier Precautions",
          requiredHours: 4,
          description: "Mandatory NYSED approved infection control training.",
        },
        {
          id: "ny-controlled-substances",
          topic: "Pain Management & Controlled Substances",
          requiredHours: 3,
          description: "Required for prescribers holding active DEA registration.",
        },
      ],
      credits: [
        {
          id: "crd-601",
          title: "NYSED Infection Control & Barrier Precautions",
          provider: "New York State Nurses Association",
          accreditor: "NYSED",
          certificateNumber: "NYSNA-IC-4490",
          completedDate: dateOffsetIso(-180),
          hours: 4,
          topicTags: ["ny-infection-control"],
          verified: true,
        },
        {
          id: "crd-602",
          title: "Safe Opioid Prescribing & Pain Management in Primary Care",
          provider: "AANP CE Center",
          accreditor: "AANP",
          certificateNumber: "AANP-RX-99021",
          completedDate: dateOffsetIso(-90),
          hours: 3,
          topicTags: ["ny-controlled-substances"],
          verified: true,
        },
        {
          id: "crd-603",
          title: "Cardiometabolic & Endocrine Pharmacology Update",
          provider: "AANP CE Center",
          accreditor: "AANP",
          certificateNumber: "AANP-PHARM-7721",
          completedDate: dateOffsetIso(-25),
          hours: 23,
          topicTags: ["pharmacology"],
          verified: true,
        },
      ],
    },
    {
      id: "lic-tx-cpa-007",
      holderName: "Trevor Vance, CPA",
      holderEmail: "tvance@harborviewcpa.example",
      organization: "Harborview CPA Advisory LLP",
      profession: "CPA",
      credentialTitle: "Certified Public Accountant (CPA)",
      state: "TX",
      boardName: "Texas State Board of Public Accountancy (TSBPA)",
      licenseNumber: "TX-CPA-108441",
      cycleStartDate: dateOffsetIso(-328),
      expirationDate: dateOffsetIso(37),
      requiredTotalHours: 40,
      renewalFeeUsd: 82,
      latePenaltyNote: "$100 late penalty + administrative compliance review by TSBPA.",
      mandatoryTopics: [
        {
          id: "tx-cpa-ethics",
          topic: "TSBPA Board-Approved Ethics",
          requiredHours: 4,
          description: "4-hour Texas-specific board-approved ethics course every 2 years.",
        },
      ],
      credits: [
        {
          id: "crd-701",
          title: "Multi-State Partnership & S-Corp Tax Compliance",
          provider: "TXCPA Education",
          accreditor: "TSBPA / NASBA",
          certificateNumber: "TXCPA-55412",
          completedDate: dateOffsetIso(-85),
          hours: 26,
          topicTags: ["technical-tax"],
          verified: true,
        },
      ],
    },
  ];
}

function createInitialApprovals(): ApprovalItem[] {
  const nowIso = new Date().toISOString();
  return [
    {
      id: "apr-001",
      type: "escalation_notice",
      licenseId: "lic-tx-elec-004",
      recipientName: "Derrick Holloway",
      recipientEmail: "dholloway@apexgridindustrial.example",
      subject: "[URGENT] TX Master Electrician License #TX-ME-419822 Lapsed — 4h NEC CEU Required",
      bodyPreview:
        "Hi Derrick — Your TDLR Master Electrician license expired 5 days ago with 4.0 required NEC Code & Electrical Safety hours still missing. Complete a TDLR-approved 4h course today to lift municipal permit holds.",
      riskLevel: "high",
      status: "pending_approval",
      createdAt: nowIso,
      rationale:
        "Outbound escalation email drafted by AMOS Compliance Agent after expiration date crossed. Human sign-off required before external delivery.",
    },
    {
      id: "apr-002",
      type: "renewal_reminder_email",
      licenseId: "lic-fl-re-003",
      recipientName: "Sofia Delgado",
      recipientEmail: "sofia@coastalkeyrealty.example",
      subject: "Action Needed (19 Days Left): Missing FL Core Law & Ethics CEUs for Broker #FL-BK-3391042",
      bodyPreview:
        "Hi Sofia — You have 8 of 14 FREC hours logged, but still need 3h Florida Core Law and 3h Ethics & Business Practices before renewal in 19 days. Reply with your PDF certificates to auto-verify your audit binder.",
      riskLevel: "medium",
      status: "pending_approval",
      createdAt: nowIso,
      rationale:
        "21-day compliance countdown trigger with mandatory specialty topic gaps remaining.",
    },
    {
      id: "apr-003",
      type: "renewal_reminder_email",
      licenseId: "lic-tx-rn-001",
      recipientName: "Elena Martinez, RN, BSN",
      recipientEmail: "elena.martinez@lonestarsurgery.example",
      subject: "30-Day TX RN Renewal Checklist: 6.0 CE Hours Remaining (Incl. Jurisprudence & Trafficking)",
      bodyPreview:
        "Hi Elena — Your TX BON RN license renews in 28 days. You have 14/20 hours verified. Remaining mandatory topics: 2h Nursing Jurisprudence & Ethics + 1h HHSC Human Trafficking Prevention (+ 3h general).",
      riskLevel: "medium",
      status: "pending_approval",
      createdAt: nowIso,
      rationale:
        "Automated 30-day clinical credential reminder queued for clinic administrator approval.",
    },
  ];
}

function createInitialReceipts(): ReceiptLogEntry[] {
  const base = Date.now();
  return [
    {
      id: "rec-001",
      timestamp: new Date(base - 1000 * 60 * 95).toISOString(),
      actor: "AMOS Compliance Agent",
      action: "DAILY_GAP_AUDIT",
      target: "7 tracked licenses across 5 states",
      receiptHash: makeReceiptHash("DAILY_GAP_AUDIT:7:5"),
      details: "Recalculated total CE hours, mandatory specialty gaps, and 60-day expiration triggers.",
    },
    {
      id: "rec-002",
      timestamp: new Date(base - 1000 * 60 * 70).toISOString(),
      actor: "AMOS Compliance Agent",
      action: "DRAFT_REMINDER_QUEUED",
      target: "Derrick Holloway (TX-ME-419822)",
      receiptHash: makeReceiptHash("DRAFT_REMINDER_QUEUED:lic-tx-elec-004"),
      details: "Queued high-priority lapse escalation notice for human approval (policy: no unapproved external emails).",
    },
    {
      id: "rec-003",
      timestamp: new Date(base - 1000 * 60 * 40).toISOString(),
      actor: "Verified Certificate Sync",
      action: "CREDIT_VERIFIED",
      target: "Marcus Chen, CPA (CA-CPA-134892)",
      receiptHash: makeReceiptHash("CREDIT_VERIFIED:crd-204"),
      details: "Verified 46.0 NASBA CPE hours (Cert #CALCPA-TAX-3319). Status transitioned to AUDIT_READY.",
    },
    {
      id: "rec-004",
      timestamp: new Date(base - 1000 * 60 * 15).toISOString(),
      actor: "AMOS Compliance Agent",
      action: "BINDER_PRECHECK_PASSED",
      target: "Dr. Hannah Brooks, FNP-C (NY-NP-310944)",
      receiptHash: makeReceiptHash("BINDER_PRECHECK_PASSED:lic-ny-np-006"),
      details: "All 30.0 NYSED hours & mandatory Infection Control / Controlled Substances requirements satisfied.",
    },
  ];
}

interface StoreState {
  licenses: LicenseRecord[];
  approvals: ApprovalItem[];
  receipts: ReceiptLogEntry[];
}

const globalForStore = globalThis as unknown as {
  __amosCeuConciergeStore?: StoreState;
};

function getStore(): StoreState {
  if (!globalForStore.__amosCeuConciergeStore) {
    globalForStore.__amosCeuConciergeStore = {
      licenses: createInitialLicenses(),
      approvals: createInitialApprovals(),
      receipts: createInitialReceipts(),
    };
  }
  return globalForStore.__amosCeuConciergeStore;
}

export function resetStore(): void {
  globalForStore.__amosCeuConciergeStore = {
    licenses: createInitialLicenses(),
    approvals: createInitialApprovals(),
    receipts: createInitialReceipts(),
  };
}

function appendReceipt(actor: string, action: string, target: string, details: string): ReceiptLogEntry {
  const store = getStore();
  const timestamp = new Date().toISOString();
  const entry: ReceiptLogEntry = {
    id: `rec-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    timestamp,
    actor,
    action,
    target,
    receiptHash: makeReceiptHash(`${timestamp}:${actor}:${action}:${target}:${details}`),
    details,
  };
  store.receipts = [entry, ...store.receipts].slice(0, 60);
  return entry;
}

export function computeLicenseMetrics(record: LicenseRecord): LicenseWithMetrics {
  const completedTotalHours = Number(
    record.credits.reduce((acc, c) => acc + c.hours, 0).toFixed(2)
  );
  const remainingTotalHours = Number(
    Math.max(0, record.requiredTotalHours - completedTotalHours).toFixed(2)
  );

  const topicGaps: TopicGap[] = record.mandatoryTopics.map((req) => {
    const reqIdLower = req.id.toLowerCase();
    const reqTopicLower = req.topic.toLowerCase();
    const matchedHours = record.credits
      .filter((credit) =>
        credit.topicTags.some((tag) => {
          const normalized = tag.toLowerCase().trim();
          return (
            normalized === reqIdLower ||
            normalized === reqTopicLower ||
            normalized.includes(reqIdLower) ||
            reqTopicLower.includes(normalized)
          );
        })
      )
      .reduce((acc, c) => acc + c.hours, 0);

    const completedHours = Number(matchedHours.toFixed(2));
    const remainingHours = Number(Math.max(0, req.requiredHours - completedHours).toFixed(2));
    return {
      id: req.id,
      topic: req.topic,
      requiredHours: req.requiredHours,
      completedHours,
      remainingHours,
      description: req.description,
      satisfied: remainingHours <= 0,
    };
  });

  const totalMandatoryGapHours = Number(
    topicGaps.reduce((acc, g) => acc + g.remainingHours, 0).toFixed(2)
  );

  const effectiveMissingHours = Number(
    Math.max(remainingTotalHours, totalMandatoryGapHours).toFixed(2)
  );

  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const expParts = record.expirationDate.split("-").map(Number);
  const expUtc =
    expParts.length === 3
      ? Date.UTC(expParts[0], expParts[1] - 1, expParts[2])
      : Date.parse(record.expirationDate);
  const daysUntilExpiration = Math.round((expUtc - todayUtc) / (1000 * 60 * 60 * 24));

  let status: LicenseStatus;
  if (daysUntilExpiration < 0) {
    status = "overdue";
  } else if (effectiveMissingHours <= 0) {
    status = "compliant";
  } else {
    status = "at_risk";
  }

  const auditReady = status === "compliant" && effectiveMissingHours <= 0;
  let completionPercent =
    record.requiredTotalHours <= 0
      ? 100
      : Math.min(100, Math.round((completedTotalHours / record.requiredTotalHours) * 100));
  if (completionPercent === 100 && totalMandatoryGapHours > 0) {
    completionPercent = 95;
  }

  return {
    ...record,
    completedTotalHours,
    remainingTotalHours,
    topicGaps,
    totalMandatoryGapHours,
    effectiveMissingHours,
    daysUntilExpiration,
    status,
    auditReady,
    completionPercent,
  };
}

export function computeSummary(
  licenses: LicenseWithMetrics[],
  approvals: ApprovalItem[]
): ComplianceSummary {
  const states = new Set(licenses.map((l) => l.state));
  return {
    trackedLicenses: licenses.length,
    expiringWithin60Days: licenses.filter(
      (l) => l.daysUntilExpiration <= 60 && l.daysUntilExpiration >= 0
    ).length,
    totalMissingCeHours: Number(
      licenses.reduce((acc, l) => acc + l.effectiveMissingHours, 0).toFixed(2)
    ),
    mandatorySpecialtyGapHours: Number(
      licenses.reduce((acc, l) => acc + l.totalMandatoryGapHours, 0).toFixed(2)
    ),
    auditReadyBinders: licenses.filter((l) => l.auditReady).length,
    compliantCount: licenses.filter((l) => l.status === "compliant").length,
    atRiskCount: licenses.filter((l) => l.status === "at_risk").length,
    overdueCount: licenses.filter((l) => l.status === "overdue").length,
    pendingApprovals: approvals.filter((a) => a.status === "pending_approval").length,
    statesCovered: states.size,
  };
}

export function listLicenses(filters?: {
  profession?: string;
  status?: string;
  expiringWithinDays?: number;
}): LicenseWithMetrics[] {
  const store = getStore();
  let items = store.licenses.map(computeLicenseMetrics);

  if (filters?.profession && filters.profession !== "All") {
    items = items.filter(
      (l) => l.profession.toLowerCase() === filters.profession!.toLowerCase()
    );
  }
  if (filters?.status && filters.status !== "all") {
    items = items.filter((l) => l.status === filters.status);
  }
  if (typeof filters?.expiringWithinDays === "number" && !Number.isNaN(filters.expiringWithinDays)) {
    items = items.filter((l) => l.daysUntilExpiration <= filters.expiringWithinDays!);
  }

  return items.sort((a, b) => a.daysUntilExpiration - b.daysUntilExpiration);
}

export function getLicenseById(licenseId: string): LicenseWithMetrics | null {
  const store = getStore();
  const found = store.licenses.find((l) => l.id === licenseId);
  return found ? computeLicenseMetrics(found) : null;
}

export function getDashboardState(filters?: { profession?: string; status?: string }) {
  const store = getStore();
  const allLicenses = store.licenses
    .map(computeLicenseMetrics)
    .sort((a, b) => a.daysUntilExpiration - b.daysUntilExpiration);
  const filteredLicenses = listLicenses(filters);
  const summary = computeSummary(allLicenses, store.approvals);

  return {
    licenses: filteredLicenses,
    allLicensesCount: allLicenses.length,
    summary,
    approvals: store.approvals,
    receipts: store.receipts,
  };
}

export function calculateCeGap(licenseId: string) {
  const license = getLicenseById(licenseId);
  if (!license) return null;

  const missingTopics = license.topicGaps.filter((t) => !t.satisfied);
  const recommendedCourses = missingTopics.map((topic) => ({
    topicId: topic.id,
    topic: topic.topic,
    hoursNeeded: topic.remainingHours,
    guidance: `Complete ${topic.remainingHours}h board-approved credit tagged '${topic.id}' (${license.boardName}).`,
  }));

  if (license.remainingTotalHours > license.totalMandatoryGapHours) {
    const generalHoursNeeded = Number(
      (license.remainingTotalHours - license.totalMandatoryGapHours).toFixed(2)
    );
    recommendedCourses.push({
      topicId: "general-elective",
      topic: "Board-Approved General / Elective CE",
      hoursNeeded: generalHoursNeeded,
      guidance: `Complete ${generalHoursNeeded}h of accredited general continuing education for ${license.state} ${license.credentialTitle}.`,
    });
  }

  return {
    licenseId: license.id,
    holderName: license.holderName,
    profession: license.profession,
    state: license.state,
    boardName: license.boardName,
    licenseNumber: license.licenseNumber,
    expirationDate: license.expirationDate,
    daysUntilExpiration: license.daysUntilExpiration,
    status: license.status,
    auditReady: license.auditReady,
    requiredTotalHours: license.requiredTotalHours,
    completedTotalHours: license.completedTotalHours,
    remainingTotalHours: license.remainingTotalHours,
    totalMandatoryGapHours: license.totalMandatoryGapHours,
    effectiveMissingHours: license.effectiveMissingHours,
    topicGaps: license.topicGaps,
    recommendedCourses,
    renewalFeeUsd: license.renewalFeeUsd,
    latePenaltyNote: license.latePenaltyNote,
  };
}

export function addLicense(
  input: CreateLicenseInput,
  actor = "Human Operator"
): { license: LicenseWithMetrics; summary: ComplianceSummary; receipt: ReceiptLogEntry } {
  const store = getStore();
  const profession: Profession = PROFESSIONS.includes(input.profession)
    ? input.profession
    : "Nursing";

  const mandatoryTopics: MandatoryTopicRequirement[] = (input.mandatoryTopics ?? [])
    .filter((t) => t.topic.trim().length > 0 && t.requiredHours > 0)
    .map((t) => ({
      id: `${input.state.toLowerCase()}-${slugifyTopic(t.topic)}`,
      topic: t.topic.trim(),
      requiredHours: Number(t.requiredHours),
      description:
        t.description?.trim() ||
        `Mandatory ${input.state.toUpperCase()} specialty/ethics CE requirement.`,
    }));

  const newRecord: LicenseRecord = {
    id: `lic-${input.state.toLowerCase()}-${Date.now().toString(36)}`,
    holderName: input.holderName.trim(),
    holderEmail: input.holderEmail.trim(),
    organization: input.organization?.trim() || "Independent Practice",
    profession,
    credentialTitle: input.credentialTitle.trim(),
    state: input.state.trim().toUpperCase().slice(0, 2),
    boardName: input.boardName.trim(),
    licenseNumber: input.licenseNumber.trim().toUpperCase(),
    cycleStartDate: dateOffsetIso(-365),
    expirationDate: input.expirationDate,
    requiredTotalHours: Math.max(1, Number(input.requiredTotalHours)),
    mandatoryTopics,
    credits: [],
    renewalFeeUsd: Number(input.renewalFeeUsd ?? 95),
    latePenaltyNote:
      input.latePenaltyNote?.trim() ||
      "Late renewal fees and temporary license suspension apply after expiration date.",
  };

  store.licenses = [newRecord, ...store.licenses];
  const computed = computeLicenseMetrics(newRecord);
  const receipt = appendReceipt(
    actor,
    "LICENSE_ADDED",
    `${computed.holderName} (${computed.licenseNumber})`,
    `Enrolled ${computed.state} ${computed.credentialTitle} requiring ${computed.requiredTotalHours} CE hrs (expires ${computed.expirationDate}).`
  );

  const summary = computeSummary(store.licenses.map(computeLicenseMetrics), store.approvals);
  return { license: computed, summary, receipt };
}

export function logCompletedCredit(
  licenseId: string,
  input: LogCreditInput,
  actor = "Human Operator"
): {
  license: LicenseWithMetrics;
  credit: CompletedCredit;
  summary: ComplianceSummary;
  receipt: ReceiptLogEntry;
} | null {
  const store = getStore();
  const target = store.licenses.find((l) => l.id === licenseId);
  if (!target) return null;

  const hours = Number(input.hours);
  if (!Number.isFinite(hours) || hours <= 0) {
    throw new Error("Credit hours must be a positive number.");
  }

  const credit: CompletedCredit = {
    id: `crd-${Date.now().toString(36)}-${Math.floor(Math.random() * 999)}`,
    title: input.title.trim(),
    provider: input.provider.trim(),
    accreditor: input.accreditor?.trim() || "State Board Approved Provider",
    certificateNumber:
      input.certificateNumber?.trim() ||
      `CERT-${target.state}-${Math.floor(100000 + Math.random() * 900000)}`,
    completedDate: input.completedDate || dateOffsetIso(0),
    hours: Number(hours.toFixed(2)),
    topicTags:
      input.topicTags && input.topicTags.length > 0
        ? input.topicTags.map((t) => t.trim()).filter(Boolean)
        : ["general-elective"],
    verified: true,
  };

  target.credits = [credit, ...target.credits];
  const computed = computeLicenseMetrics(target);

  const receipt = appendReceipt(
    actor,
    "CREDIT_LOGGED",
    `${computed.holderName} (${computed.licenseNumber})`,
    `Logged ${credit.hours}h "${credit.title}" (Cert #${credit.certificateNumber}). Remaining gap: ${computed.effectiveMissingHours}h — Status: ${computed.status.toUpperCase()}.`
  );

  const summary = computeSummary(store.licenses.map(computeLicenseMetrics), store.approvals);
  return { license: computed, credit, summary, receipt };
}

export function queueReminderApproval(
  licenseId: string,
  actor = "AMOS Compliance Agent"
): { approval: ApprovalItem; summary: ComplianceSummary; receipt: ReceiptLogEntry } | null {
  const store = getStore();
  const license = getLicenseById(licenseId);
  if (!license) return null;

  const missingTopicsList = license.topicGaps
    .filter((t) => !t.satisfied)
    .map((t) => `${t.remainingHours}h ${t.topic}`)
    .join(", ");

  const isOverdue = license.daysUntilExpiration < 0;
  const urgencyLabel = isOverdue
    ? `EXPIRED ${Math.abs(license.daysUntilExpiration)} DAYS AGO`
    : `${license.daysUntilExpiration} Days Remaining`;

  const approval: ApprovalItem = {
    id: `apr-${Date.now().toString(36)}`,
    type: isOverdue ? "escalation_notice" : "renewal_reminder_email",
    licenseId: license.id,
    recipientName: license.holderName,
    recipientEmail: license.holderEmail,
    subject: `${isOverdue ? "[URGENT] " : ""}Renewal Action Required (${urgencyLabel}): ${license.state} ${license.credentialTitle} #${license.licenseNumber}`,
    bodyPreview: `Hi ${license.holderName.split(" ")[0]} — Your ${license.boardName} credential (#${license.licenseNumber}) currently has ${license.completedTotalHours}/${license.requiredTotalHours} CE hours logged (${license.effectiveMissingHours}h gap${missingTopicsList ? `, including ${missingTopicsList}` : ""}). Upload your completion certificate to generate your audit-ready renewal binder.`,
    riskLevel: isOverdue ? "high" : license.daysUntilExpiration <= 30 ? "medium" : "low",
    status: "pending_approval",
    createdAt: new Date().toISOString(),
    rationale: `Queued for human review before dispatching outbound reminder email to ${license.holderEmail}.`,
  };

  store.approvals = [approval, ...store.approvals];
  const receipt = appendReceipt(
    actor,
    "REMINDER_QUEUED",
    `${license.holderName} (${license.licenseNumber})`,
    `Drafted outbound renewal reminder (${approval.id}) pending human approval.`
  );

  const summary = computeSummary(store.licenses.map(computeLicenseMetrics), store.approvals);
  return { approval, summary, receipt };
}

export function decideApproval(
  approvalId: string,
  decision: "approved_sent" | "rejected",
  decidedBy = "Compliance Admin"
): { approval: ApprovalItem; summary: ComplianceSummary; receipt: ReceiptLogEntry } | null {
  const store = getStore();
  const item = store.approvals.find((a) => a.id === approvalId);
  if (!item) return null;

  item.status = decision;
  item.decidedAt = new Date().toISOString();
  item.decidedBy = decidedBy;

  const receipt = appendReceipt(
    decidedBy,
    decision === "approved_sent" ? "REMINDER_APPROVED_DISPATCHED" : "REMINDER_REJECTED",
    `${item.recipientName} <${item.recipientEmail}>`,
    decision === "approved_sent"
      ? `Approved & dispatched email "${item.subject}" (${item.id}).`
      : `Rejected outbound draft "${item.subject}" (${item.id}).`
  );

  const summary = computeSummary(store.licenses.map(computeLicenseMetrics), store.approvals);
  return { approval: item, summary, receipt };
}

export function generateRenewalBinder(
  licenseId: string,
  actor = "AMOS Compliance Agent"
): RenewalBinder | null {
  const license = getLicenseById(licenseId);
  if (!license) return null;

  const generatedAt = new Date().toISOString();
  const binderId = `bnd-${license.state.toLowerCase()}-${license.licenseNumber.replace(/[^A-Z0-9]/gi, "").toLowerCase()}-${generatedAt.slice(0, 10)}`;
  const integrityHash = makeReceiptHash(
    `${binderId}:${license.completedTotalHours}:${license.credits.map((c) => c.certificateNumber).join(",")}`
  );

  const recommendedNextSteps: string[] = [];
  if (license.auditReady) {
    recommendedNextSteps.push(
      `Submit renewal attestation and $${license.renewalFeeUsd} fee on ${license.boardName} portal before ${license.expirationDate}.`
    );
    recommendedNextSteps.push(
      "Retain this signed CEU audit binder for at least 4 years in case of random state board audit."
    );
  } else {
    for (const gap of license.topicGaps.filter((t) => !t.satisfied)) {
      recommendedNextSteps.push(
        `Complete ${gap.remainingHours}h mandatory "${gap.topic}" (${gap.description})`
      );
    }
    if (license.remainingTotalHours > license.totalMandatoryGapHours) {
      const rem = Number(
        (license.remainingTotalHours - license.totalMandatoryGapHours).toFixed(2)
      );
      recommendedNextSteps.push(`Complete ${rem}h additional board-accredited general CEU hours.`);
    }
    if (license.daysUntilExpiration < 0) {
      recommendedNextSteps.push(
        `URGENT: License expired ${Math.abs(license.daysUntilExpiration)} days ago — ${license.latePenaltyNote}`
      );
    }
  }

  const topicsMd =
    license.topicGaps.length === 0
      ? "- None specified for this board cycle.\n"
      : license.topicGaps
          .map(
            (t) =>
              `- [${t.satisfied ? "x" : " "}] **${t.topic}**: ${t.completedHours}/${t.requiredHours} hrs (${t.satisfied ? "Satisfied" : `Missing ${t.remainingHours} hrs`})`
          )
          .join("\n");

  const creditsMd =
    license.credits.length === 0
      ? "_No completed CE certificates logged for this cycle yet._"
      : [
          "| Date | Course Title | Provider | Accreditor | Cert # | Hours |",
          "| --- | --- | --- | --- | --- | ---: |",
          ...license.credits.map(
            (c) =>
              `| ${c.completedDate} | ${c.title} | ${c.provider} | ${c.accreditor} | ${c.certificateNumber} | ${c.hours.toFixed(1)} |`
          ),
        ].join("\n");

  const markdown = [
    `# Audit-Ready License Renewal Binder`,
    ``,
    `- **Binder ID:** \`${binderId}\``,
    `- **Generated:** ${generatedAt}`,
    `- **Integrity Receipt:** \`${integrityHash}\``,
    `- **Attestation Status:** **${license.auditReady ? "AUDIT READY — COMPLIANT" : "ACTION REQUIRED — CE GAP OPEN"}**`,
    ``,
    `## Licensee & Credential Profile`,
    `- **Licensee:** ${license.holderName} (${license.holderEmail})`,
    `- **Organization:** ${license.organization}`,
    `- **Profession:** ${license.profession} — ${license.credentialTitle}`,
    `- **Jurisdiction / Board:** ${license.state} — ${license.boardName}`,
    `- **License Number:** \`${license.licenseNumber}\``,
    `- **Renewal Cycle:** ${license.cycleStartDate} to ${license.expirationDate} (${license.daysUntilExpiration >= 0 ? `${license.daysUntilExpiration} days remaining` : `${Math.abs(license.daysUntilExpiration)} days overdue`})`,
    `- **Board Renewal Fee:** $${license.renewalFeeUsd}`,
    ``,
    `## Continuing Education Summary`,
    `- **Completed Hours:** ${license.completedTotalHours} / ${license.requiredTotalHours} hrs (${license.completionPercent}%)`,
    `- **Effective Missing Hours:** ${license.effectiveMissingHours} hrs`,
    ``,
    `### Mandatory Specialty & Ethics Requirements`,
    topicsMd,
    ``,
    `## Verified Certificate Ledger`,
    creditsMd,
    ``,
    `## Recommended Next Steps`,
    ...recommendedNextSteps.map((s) => `- ${s}`),
    ``,
    `---`,
    `_Prepared by AMOS CEU & License Renewal Concierge (amos-ceu-concierge v1.0.0)_`,
  ].join("\n");

  appendReceipt(
    actor,
    "RENEWAL_BINDER_GENERATED",
    `${license.holderName} (${license.licenseNumber})`,
    `Generated audit binder ${binderId} (${license.auditReady ? "AUDIT_READY" : "ACTION_REQUIRED"}, integrity ${integrityHash}).`
  );

  return {
    binderId,
    generatedAt,
    integrityHash,
    auditReady: license.auditReady,
    attestationStatus: license.auditReady ? "AUDIT_READY" : "ACTION_REQUIRED",
    license,
    recommendedNextSteps,
    markdown,
  };
}
