import crypto from "node:crypto";
import {
  createApprovalRequest,
  createOperationReceiptV2,
  generateWithAmosQwen,
  getApprovalRequest,
  isSandboxOrgId,
  listApprovalRequests,
  listReceipts as sdkListReceipts,
  persistAndEmitReceipt,
  resolveApprovalRequest,
  type ApprovalDecisionInput,
  type ApprovalRequestRecord,
  type ApprovalStatus,
  type ForwardedAuthHeaders,
  type OperationReceiptV2,
  type ResolveApprovalResult,
} from "@amos/app-sdk";
import { APP_SLUG, DEMO_ORG_ID, ensureAppSchema, getDb } from "./amos.ts";
import {
  isValidNonNegativeAmount,
  isValidPositiveHours,
} from "./validation.ts";
import {
  PROFESSIONS,
  type ApprovalItem,
  type ApprovalType,
  type CompletedCredit,
  type ComplianceSummary,
  type CreateLicenseInput,
  type LicenseRecord,
  type LicenseStatus,
  type LicenseWithMetrics,
  type LogCreditInput,
  type MandatoryTopicRequirement,
  type Profession,
  type RenewalBinder,
  type TopicGap,
} from "./types.ts";

const LICENSES_COLLECTION = "ceu_licenses";
const META_COLLECTION = "ceu_meta";

function dateOffsetIso(daysFromNow: number): string {
  const now = new Date();
  const target = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() + daysFromNow
    )
  );
  return target.toISOString().slice(0, 10);
}

function slugifyTopic(topic: string): string {
  return topic
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export function createInitialLicenses(): LicenseRecord[] {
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
      latePenaltyNote:
        "$75 delinquent fee + immediate clinical shift suspension after lapse.",
      mandatoryTopics: [
        {
          id: "tx-nursing-jurisprudence",
          topic: "Nursing Jurisprudence & Ethics",
          requiredHours: 2,
          description:
            "Mandatory every 3rd renewal cycle under TX BON Rule 216.3.",
        },
        {
          id: "tx-geriatric-care",
          topic: "Older Adult / Geriatric Care",
          requiredHours: 2,
          description:
            "Required for nurses providing care to older adult populations.",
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
      latePenaltyNote:
        "$140 delinquency fee + prohibited from signing attest engagements.",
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
          description:
            "Board-approved CA Accountancy Act review required every 6 years.",
        },
        {
          id: "ca-technical-aa",
          topic: "Technical Accounting & Auditing",
          requiredHours: 24,
          description:
            "Required for licensees performing attest and compilation services.",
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
      latePenaltyNote:
        "Involuntary inactive status + commission disbursement freeze.",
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
      latePenaltyNote:
        "1.5x late renewal fee + municipal permit pull block until reinstated.",
      mandatoryTopics: [
        {
          id: "tx-nec-code",
          topic: "NEC Code & Electrical Safety",
          requiredHours: 4,
          description:
            "Annual 4-hour National Electrical Code, TX law & NFPA 70E safety.",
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
      latePenaltyNote:
        "Double renewal fee + carrier appointment suspension within 30 days.",
      mandatoryTopics: [
        {
          id: "il-ins-ethics",
          topic: "Illinois Insurance Ethics (Classroom/Webinar)",
          requiredHours: 3,
          description:
            "3 hours of classroom or interactive webinar ethics required by IDOI.",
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
      latePenaltyNote:
        "Registration lapse suspends prescriptive authority and Medicaid billing.",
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
          description:
            "Required for prescribers holding active DEA registration.",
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
      latePenaltyNote:
        "$100 late penalty + administrative compliance review by TSBPA.",
      mandatoryTopics: [
        {
          id: "tx-cpa-ethics",
          topic: "TSBPA Board-Approved Ethics",
          requiredHours: 4,
          description:
            "4-hour Texas-specific board-approved ethics course every 2 years.",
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

export function createInitialApprovalFixtures(): ApprovalItem[] {
  const nowIso = new Date().toISOString();
  return [
    {
      id: "apr-001",
      type: "escalation_notice",
      licenseId: "lic-tx-elec-004",
      recipientName: "Derrick Holloway",
      recipientEmail: "dholloway@apexgridindustrial.example",
      subject:
        "[URGENT] TX Master Electrician License #TX-ME-419822 Lapsed — 4h NEC CEU Required",
      bodyPreview:
        "Hi Derrick — Your TDLR Master Electrician license expired 5 days ago with 4.0 required NEC Code & Electrical Safety hours still missing. Complete a TDLR-approved 4h course today to lift municipal permit holds.",
      initialSubject:
        "[URGENT] TX Master Electrician License #TX-ME-419822 Lapsed — 4h NEC CEU Required",
      initialBodyPreview:
        "Hi Derrick — Your TDLR Master Electrician license expired 5 days ago with 4.0 required NEC Code & Electrical Safety hours still missing. Complete a TDLR-approved 4h course today to lift municipal permit holds.",
      wasEdited: false,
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
      subject:
        "Action Needed (19 Days Left): Missing FL Core Law & Ethics CEUs for Broker #FL-BK-3391042",
      bodyPreview:
        "Hi Sofia — You have 8 of 14 FREC hours logged, but still need 3h Florida Core Law and 3h Ethics & Business Practices before renewal in 19 days. Reply with your PDF certificates to auto-verify your audit binder.",
      initialSubject:
        "Action Needed (19 Days Left): Missing FL Core Law & Ethics CEUs for Broker #FL-BK-3391042",
      initialBodyPreview:
        "Hi Sofia — You have 8 of 14 FREC hours logged, but still need 3h Florida Core Law and 3h Ethics & Business Practices before renewal in 19 days. Reply with your PDF certificates to auto-verify your audit binder.",
      wasEdited: false,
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
      subject:
        "30-Day TX RN Renewal Checklist: 6.0 CE Hours Remaining (Incl. Jurisprudence & Trafficking)",
      bodyPreview:
        "Hi Elena — Your TX BON RN license renews in 28 days. You have 14/20 hours verified. Remaining mandatory topics: 2h Nursing Jurisprudence & Ethics + 1h HHSC Human Trafficking Prevention (+ 3h general).",
      initialSubject:
        "30-Day TX RN Renewal Checklist: 6.0 CE Hours Remaining (Incl. Jurisprudence & Trafficking)",
      initialBodyPreview:
        "Hi Elena — Your TX BON RN license renews in 28 days. You have 14/20 hours verified. Remaining mandatory topics: 2h Nursing Jurisprudence & Ethics + 1h HHSC Human Trafficking Prevention (+ 3h general).",
      wasEdited: false,
      riskLevel: "medium",
      status: "pending_approval",
      createdAt: nowIso,
      rationale:
        "Automated 30-day clinical credential reminder queued for clinic administrator approval.",
    },
  ];
}

function createSeedReceipts(orgId: string): OperationReceiptV2[] {
  const base = Date.now();
  return [
    createOperationReceiptV2({
      receiptId: `rcpt_seed_audit_${orgId.slice(-8)}`,
      orgId,
      tenantId: orgId,
      actor: "AMOS Compliance Agent",
      operation: "compliance.daily_gap_audit",
      intent: {
        summary:
          "Recalculated total CE hours, mandatory specialty gaps, and 60-day expiration triggers across 7 tracked licenses in 5 states.",
        scope_classification: "data_modifying",
      },
      guardrails: ["MULTI_STATE_BOARD_RULES", "postgres_force_rls"],
      validation: [
        {
          id: "gap_rules_evaluated",
          status: "passed",
          detail: "Evaluated 7 licenses across TX, CA, FL, IL, NY",
        },
      ],
      inputs: { trackedLicenses: 7, states: 5 },
      outputs: { auditReadyBinders: 2, expiringWithin60Days: 5 },
      resultSummary: "Daily CEU gap audit completed",
      metadata: { target: "7 tracked licenses across 5 states" },
      createdAt: new Date(base - 1000 * 60 * 95).toISOString(),
    }),
    createOperationReceiptV2({
      receiptId: `rcpt_seed_credit_${orgId.slice(-8)}`,
      orgId,
      tenantId: orgId,
      actor: "Verified Certificate Sync",
      operation: "license.credit_verified",
      intent: {
        summary:
          "Verified 46.0 NASBA CPE hours (Cert #CALCPA-TAX-3319) for Marcus Chen, CPA (CA-CPA-134892). Status transitioned to AUDIT_READY.",
        scope_classification: "data_modifying",
      },
      guardrails: ["CERTIFICATE_LEDGER_INTEGRITY"],
      validation: [
        {
          id: "certificate_verified",
          status: "passed",
          detail: "CALCPA-TAX-3319 · 46.0h NASBA",
        },
      ],
      inputs: { licenseId: "lic-ca-cpa-002", certificateNumber: "CALCPA-TAX-3319" },
      outputs: { completedHours: 80, auditReady: true },
      resultSummary: "Marcus Chen, CPA transitioned to AUDIT_READY",
      metadata: { target: "Marcus Chen, CPA (CA-CPA-134892)" },
      createdAt: new Date(base - 1000 * 60 * 40).toISOString(),
    }),
  ];
}

function shouldSeedDemoFixtures(orgId: string): boolean {
  return isSandboxOrgId(orgId) || orgId === DEMO_ORG_ID;
}

export function approvalRecordToItem(
  record: ApprovalRequestRecord
): ApprovalItem {
  const p = record.payload ?? {};
  const initP = record.initial_payload ?? p;
  const rawType = String(p.type ?? record.action_type);
  const type: ApprovalType =
    rawType === "escalation_notice" ||
    rawType === "binder_submission_packet" ||
    rawType === "renewal_reminder_email"
      ? rawType
      : "renewal_reminder_email";

  const riskRaw = String(p.riskLevel ?? "medium");
  const riskLevel: "low" | "medium" | "high" =
    riskRaw === "high" || riskRaw === "low" ? riskRaw : "medium";

  const status =
    record.status === "pending"
      ? "pending_approval"
      : record.status === "approved"
        ? "approved_sent"
        : "rejected";

  return {
    id: record.id,
    type,
    licenseId: String(record.target_ref ?? p.licenseId ?? ""),
    recipientName: String(p.recipientName ?? "License Holder"),
    recipientEmail: String(p.recipientEmail ?? "holder@practice.example"),
    subject: String(p.subject ?? record.title),
    bodyPreview: String(p.bodyPreview ?? record.summary),
    initialSubject: String(initP.subject ?? record.title),
    initialBodyPreview: String(initP.bodyPreview ?? record.summary),
    wasEdited: record.was_edited,
    citedProcedures: record.cited_procedures,
    riskLevel,
    status,
    createdAt: record.created_at,
    decidedAt: record.decision_at ?? undefined,
    decidedBy: record.decision_actor ?? undefined,
    rationale: String(p.rationale ?? record.summary),
    decisionRationale: record.decision_rationale ?? undefined,
    receiptId: record.receipt_id ?? undefined,
  };
}

export async function ensureOrgSeeded(orgId: string): Promise<void> {
  await ensureAppSchema();
  if (!shouldSeedDemoFixtures(orgId)) {
    return;
  }

  const db = getDb();
  const alreadySeeded = await db.withOrg(orgId, async (ctx) => {
    const marker = await ctx.getRecord<{ seeded: boolean }>(
      META_COLLECTION,
      "seed_v1"
    );
    if (marker?.seeded) {
      return true;
    }

    for (const lic of createInitialLicenses()) {
      await ctx.putRecord(LICENSES_COLLECTION, lic.id, lic);
    }
    await ctx.putRecord(META_COLLECTION, "seed_v1", {
      seeded: true,
      seededAt: new Date().toISOString(),
    });
    return false;
  });

  if (alreadySeeded) {
    return;
  }

  for (const rcpt of createSeedReceipts(orgId)) {
    await persistAndEmitReceipt(db, rcpt);
  }

  for (const item of createInitialApprovalFixtures()) {
    await createApprovalRequest(db, {
      id: item.id,
      orgId,
      tenantId: orgId,
      appSlug: APP_SLUG,
      title: item.subject,
      summary: item.bodyPreview,
      actionType: item.type,
      scopeClassification: "relay_mutating",
      requestedBy: "AMOS Compliance Agent",
      targetRef: item.licenseId,
      payload: {
        licenseId: item.licenseId,
        type: item.type,
        recipientName: item.recipientName,
        recipientEmail: item.recipientEmail,
        subject: item.subject,
        bodyPreview: item.bodyPreview,
        riskLevel: item.riskLevel,
        rationale: item.rationale,
      },
      guardrails: [
        "STAFF_EMAIL_APPROVAL_GATE",
        "no_unapproved_external_emails",
      ],
    });
  }
}

export function computeLicenseMetrics(
  record: LicenseRecord
): LicenseWithMetrics {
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
    const remainingHours = Number(
      Math.max(0, req.requiredHours - completedHours).toFixed(2)
    );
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
  const todayUtc = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate()
  );
  const expParts = record.expirationDate.split("-").map(Number);
  const expUtc =
    expParts.length === 3
      ? Date.UTC(expParts[0], expParts[1] - 1, expParts[2])
      : Date.parse(record.expirationDate);
  const daysUntilExpiration = Math.round(
    (expUtc - todayUtc) / (1000 * 60 * 60 * 24)
  );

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
      : Math.min(
          100,
          Math.round((completedTotalHours / record.requiredTotalHours) * 100)
        );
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
    pendingApprovals: approvals.filter((a) => a.status === "pending_approval")
      .length,
    statesCovered: states.size,
  };
}

/**
 * Pure read-only preview snapshot for first SSR paint before a browser receives its
 * isolated `amos_sandbox_sid` HttpOnly cookie (never mutates shared RAM).
 */
export function getStaticPreviewState(): {
  licenses: LicenseWithMetrics[];
  summary: ComplianceSummary;
  approvals: ApprovalItem[];
  receipts: OperationReceiptV2[];
} {
  const licenses = createInitialLicenses()
    .map(computeLicenseMetrics)
    .sort((a, b) => a.daysUntilExpiration - b.daysUntilExpiration);
  const approvals = createInitialApprovalFixtures();
  return {
    licenses,
    summary: computeSummary(licenses, approvals),
    approvals,
    receipts: createSeedReceipts("sandbox_ssr_preview"),
  };
}

async function getAllLicenseRecordsForOrg(
  orgId: string
): Promise<LicenseRecord[]> {
  await ensureOrgSeeded(orgId);
  const db = getDb();
  return db.withOrg(orgId, (ctx) =>
    ctx.listRecords<LicenseRecord>(LICENSES_COLLECTION, { limit: 500 })
  );
}

export async function listLicensesForOrg(
  orgId: string,
  filters?: {
    profession?: string;
    status?: string;
    expiringWithinDays?: number;
  }
): Promise<LicenseWithMetrics[]> {
  const records = await getAllLicenseRecordsForOrg(orgId);
  let items = records.map(computeLicenseMetrics);

  if (filters?.profession && filters.profession !== "All") {
    items = items.filter(
      (l) => l.profession.toLowerCase() === filters.profession!.toLowerCase()
    );
  }
  if (filters?.status && filters.status !== "all") {
    items = items.filter((l) => l.status === filters.status);
  }
  if (
    typeof filters?.expiringWithinDays === "number" &&
    !Number.isNaN(filters.expiringWithinDays)
  ) {
    items = items.filter(
      (l) => l.daysUntilExpiration <= filters.expiringWithinDays!
    );
  }

  return items.sort((a, b) => a.daysUntilExpiration - b.daysUntilExpiration);
}

export async function getLicenseByIdForOrg(
  orgId: string,
  licenseId: string
): Promise<LicenseWithMetrics | null> {
  await ensureOrgSeeded(orgId);
  const db = getDb();
  const found = await db.withOrg(orgId, (ctx) =>
    ctx.getRecord<LicenseRecord>(LICENSES_COLLECTION, licenseId)
  );
  return found ? computeLicenseMetrics(found) : null;
}

export async function listApprovalRecordsForOrg(
  orgId: string,
  opts: { status?: ApprovalStatus; limit?: number } = {}
): Promise<ApprovalRequestRecord[]> {
  await ensureOrgSeeded(orgId);
  return listApprovalRequests(getDb(), orgId, opts);
}

export async function listApprovalItemsForOrg(
  orgId: string
): Promise<ApprovalItem[]> {
  const records = await listApprovalRecordsForOrg(orgId, { limit: 100 });
  return records.map(approvalRecordToItem);
}

export async function listReceiptsForOrg(
  orgId: string,
  limit = 40
): Promise<OperationReceiptV2[]> {
  await ensureOrgSeeded(orgId);
  return sdkListReceipts(getDb(), orgId, { limit });
}

export async function getDashboardStateForOrg(
  orgId: string,
  filters?: { profession?: string; status?: string }
): Promise<{
  licenses: LicenseWithMetrics[];
  allLicensesCount: number;
  summary: ComplianceSummary;
  approvals: ApprovalItem[];
  receipts: OperationReceiptV2[];
}> {
  const [rawRecords, approvalItems, receipts] = await Promise.all([
    getAllLicenseRecordsForOrg(orgId),
    listApprovalItemsForOrg(orgId),
    listReceiptsForOrg(orgId, 40),
  ]);

  const allLicenses = rawRecords
    .map(computeLicenseMetrics)
    .sort((a, b) => a.daysUntilExpiration - b.daysUntilExpiration);

  let filteredLicenses = allLicenses;
  if (filters?.profession && filters.profession !== "All") {
    filteredLicenses = filteredLicenses.filter(
      (l) => l.profession.toLowerCase() === filters.profession!.toLowerCase()
    );
  }
  if (filters?.status && filters.status !== "all") {
    filteredLicenses = filteredLicenses.filter(
      (l) => l.status === filters.status
    );
  }

  return {
    licenses: filteredLicenses,
    allLicensesCount: allLicenses.length,
    summary: computeSummary(allLicenses, approvalItems),
    approvals: approvalItems,
    receipts,
  };
}

export async function calculateCeGapForOrg(
  orgId: string,
  licenseId: string
) {
  const license = await getLicenseByIdForOrg(orgId, licenseId);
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

export async function addLicenseForOrg(
  orgId: string,
  input: CreateLicenseInput,
  actor = "Human Operator"
): Promise<{
  license: LicenseWithMetrics;
  summary: ComplianceSummary;
  receipt: OperationReceiptV2;
}> {
  await ensureOrgSeeded(orgId);
  const db = getDb();

  const profession: Profession = PROFESSIONS.includes(input.profession)
    ? input.profession
    : "Nursing";

  const mandatoryTopics: MandatoryTopicRequirement[] = (
    Array.isArray(input.mandatoryTopics) ? input.mandatoryTopics : []
  )
    .filter(
      (t) =>
        typeof t === "object" &&
        t !== null &&
        typeof t.topic === "string" &&
        t.topic.trim().length > 0 &&
        isValidPositiveHours(t.requiredHours)
    )
    .map((t) => ({
      id: `${input.state.toLowerCase()}-${slugifyTopic(t.topic)}`,
      topic: t.topic.trim(),
      requiredHours: t.requiredHours,
      description:
        t.description?.trim() ||
        `Mandatory ${input.state.toUpperCase()} specialty/ethics CE requirement.`,
    }));

  if (
    !isValidPositiveHours(input.requiredTotalHours) ||
    (input.renewalFeeUsd !== undefined &&
      !isValidNonNegativeAmount(input.renewalFeeUsd))
  ) {
    throw new Error(
      "requiredTotalHours must be a finite number between 0 and 1000 and renewalFeeUsd must be a finite non-negative number."
    );
  }

  const stateCode = input.state.trim().toUpperCase().slice(0, 2);
  const newRecord: LicenseRecord = {
    id: `lic-${stateCode.toLowerCase()}-${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`,
    holderName: input.holderName.trim(),
    holderEmail: input.holderEmail.trim(),
    organization: input.organization?.trim() || "Independent Practice",
    profession,
    credentialTitle: input.credentialTitle.trim(),
    state: stateCode,
    boardName: input.boardName.trim(),
    licenseNumber: input.licenseNumber.trim().toUpperCase(),
    cycleStartDate: dateOffsetIso(-365),
    expirationDate: input.expirationDate,
    requiredTotalHours: input.requiredTotalHours,
    mandatoryTopics,
    credits: [],
    renewalFeeUsd: input.renewalFeeUsd ?? 95,
    latePenaltyNote:
      input.latePenaltyNote?.trim() ||
      "Late renewal fees and temporary license suspension apply after expiration date.",
  };

  await db.withOrg(orgId, (ctx) =>
    ctx.putRecord(LICENSES_COLLECTION, newRecord.id, newRecord)
  );

  const computed = computeLicenseMetrics(newRecord);
  const summaryText = `Enrolled ${computed.state} ${computed.credentialTitle} (${computed.licenseNumber}) for ${computed.holderName} requiring ${computed.requiredTotalHours} CE hrs (expires ${computed.expirationDate}).`;

  const receipt = createOperationReceiptV2({
    orgId,
    tenantId: orgId,
    actor,
    operation: "license.enrolled",
    intent: {
      summary: summaryText,
      scope_classification: "data_modifying",
    },
    guardrails: ["LICENSE_ENROLLMENT_AUDIT", "postgres_force_rls"],
    validation: [
      {
        id: "license_record_persisted",
        status: "passed",
        detail: `Persisted ${computed.id} (${computed.licenseNumber})`,
      },
    ],
    inputs: {
      holderName: computed.holderName,
      state: computed.state,
      licenseNumber: computed.licenseNumber,
      requiredTotalHours: computed.requiredTotalHours,
    },
    outputs: {
      licenseId: computed.id,
      effectiveMissingHours: computed.effectiveMissingHours,
      status: computed.status,
    },
    resultSummary: summaryText,
    metadata: {
      app_slug: APP_SLUG,
      target: `${computed.holderName} (${computed.licenseNumber})`,
    },
  });

  await persistAndEmitReceipt(db, receipt);

  const [allRaw, approvals] = await Promise.all([
    getAllLicenseRecordsForOrg(orgId),
    listApprovalItemsForOrg(orgId),
  ]);
  const summary = computeSummary(allRaw.map(computeLicenseMetrics), approvals);

  return { license: computed, summary, receipt };
}

export async function logCompletedCreditForOrg(
  orgId: string,
  licenseId: string,
  input: LogCreditInput,
  actor = "Human Operator"
): Promise<{
  license: LicenseWithMetrics;
  credit: CompletedCredit;
  summary: ComplianceSummary;
  receipt: OperationReceiptV2;
} | null> {
  await ensureOrgSeeded(orgId);
  const db = getDb();

  const target = await db.withOrg(orgId, (ctx) =>
    ctx.getRecord<LicenseRecord>(LICENSES_COLLECTION, licenseId)
  );
  if (!target) return null;

  if (
    !isValidNonNegativeAmount(input.hours) ||
    !isValidPositiveHours(input.hours)
  ) {
    throw new Error("Credit hours must be a finite number between 0 and 1000.");
  }

  const creditHours = input.hours;

  const credit: CompletedCredit = {
    id: `crd-${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`,
    title: input.title.trim(),
    provider: input.provider.trim(),
    accreditor: input.accreditor?.trim() || "State Board Approved Provider",
    certificateNumber:
      input.certificateNumber?.trim() ||
      `CERT-${target.state}-${Math.floor(100000 + Math.random() * 900000)}`,
    completedDate: input.completedDate || dateOffsetIso(0),
    hours: Number(creditHours.toFixed(2)),
    topicTags:
      input.topicTags && input.topicTags.length > 0
        ? input.topicTags.map((t) => t.trim()).filter(Boolean)
        : ["general-elective"],
    verified: true,
  };

  const updatedRecord: LicenseRecord = {
    ...target,
    credits: [credit, ...target.credits],
  };

  await db.withOrg(orgId, (ctx) =>
    ctx.putRecord(LICENSES_COLLECTION, updatedRecord.id, updatedRecord)
  );

  const computed = computeLicenseMetrics(updatedRecord);
  const summaryText = `Logged ${credit.hours}h "${credit.title}" (Cert #${credit.certificateNumber}) for ${computed.holderName} (${computed.licenseNumber}). Remaining gap: ${computed.effectiveMissingHours}h — Status: ${computed.status.toUpperCase()}.`;

  const receipt = createOperationReceiptV2({
    orgId,
    tenantId: orgId,
    actor,
    operation: "license.credit_logged",
    intent: {
      summary: summaryText,
      scope_classification: "data_modifying",
    },
    guardrails: ["CERTIFICATE_LEDGER_INTEGRITY", "GAP_ENGINE_RECALCULATION"],
    validation: [
      {
        id: "credit_hours_positive",
        status: "passed",
        detail: `${credit.hours}h verified from ${credit.provider}`,
      },
      {
        id: "gap_recalculated",
        status: "passed",
        detail: `effectiveMissingHours=${computed.effectiveMissingHours}; auditReady=${String(computed.auditReady)}`,
      },
    ],
    inputs: {
      licenseId,
      title: credit.title,
      provider: credit.provider,
      hours: credit.hours,
      topicTags: credit.topicTags,
    },
    outputs: {
      creditId: credit.id,
      completedTotalHours: computed.completedTotalHours,
      effectiveMissingHours: computed.effectiveMissingHours,
      status: computed.status,
      auditReady: computed.auditReady,
    },
    resultSummary: summaryText,
    metadata: {
      app_slug: APP_SLUG,
      target: `${computed.holderName} (${computed.licenseNumber})`,
    },
  });

  await persistAndEmitReceipt(db, receipt);

  const [allRaw, approvals] = await Promise.all([
    getAllLicenseRecordsForOrg(orgId),
    listApprovalItemsForOrg(orgId),
  ]);
  const summary = computeSummary(allRaw.map(computeLicenseMetrics), approvals);

  return { license: computed, credit, summary, receipt };
}

function parseQwenReminderDraft(
  rawText: string,
  fallbackDraft: { subject: string; bodyPreview: string }
): { subject: string; bodyPreview: string } {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    const subject =
      typeof parsed.subject === "string" && parsed.subject.trim().length > 0
        ? parsed.subject.trim()
        : fallbackDraft.subject;
    const bodyPreview =
      typeof parsed.bodyPreview === "string" &&
      parsed.bodyPreview.trim().length > 0
        ? parsed.bodyPreview.trim()
        : typeof parsed.body === "string" && parsed.body.trim().length > 0
          ? parsed.body.trim()
          : fallbackDraft.bodyPreview;
    return { subject, bodyPreview };
  } catch {
    return {
      subject: fallbackDraft.subject,
      bodyPreview: cleaned.length > 0 ? cleaned : fallbackDraft.bodyPreview,
    };
  }
}

export async function queueReminderApprovalForOrg(
  orgId: string,
  licenseId: string,
  opts: {
    actor?: string;
    tenantId?: string;
    authHeaders?: ForwardedAuthHeaders;
    fetch?: typeof globalThis.fetch;
    qwenBaseUrl?: string;
  } = {}
): Promise<{
  approval: ApprovalItem;
  approvalRecord: ApprovalRequestRecord;
  summary: ComplianceSummary;
  receipt: OperationReceiptV2;
} | null> {
  const license = await getLicenseByIdForOrg(orgId, licenseId);
  if (!license) return null;

  const db = getDb();
  const actor = opts.actor?.trim() || "AMOS Compliance Agent";

  const missingTopicsList = license.topicGaps
    .filter((t) => !t.satisfied)
    .map((t) => `${t.remainingHours}h ${t.topic}`)
    .join(", ");

  const isOverdue = license.daysUntilExpiration < 0;
  const urgencyLabel = isOverdue
    ? `EXPIRED ${Math.abs(license.daysUntilExpiration)} DAYS AGO`
    : `${license.daysUntilExpiration} Days Remaining`;

  const fallbackCopy = {
    subject: `${isOverdue ? "[URGENT] " : ""}Renewal Action Required (${urgencyLabel}): ${license.state} ${license.credentialTitle} #${license.licenseNumber}`,
    bodyPreview: `Hi ${license.holderName.split(" ")[0]} — Your ${license.boardName} credential (#${license.licenseNumber}) currently has ${license.completedTotalHours}/${license.requiredTotalHours} CE hours logged (${license.effectiveMissingHours}h gap${missingTopicsList ? `, including ${missingTopicsList}` : ""}). Upload your completion certificate to generate your audit-ready renewal binder.`,
  };

  const qwenResult = await generateWithAmosQwen<{
    subject: string;
    bodyPreview: string;
  }>({
    appSlug: APP_SLUG,
    taskFamily: "ceu_renewal_reminder",
    systemPrompt:
      "You are the AMOS CEU & License Renewal Concierge compliance coordinator. Draft clear, accurate, board-specific continuing education reminder emails for licensed staff. Respond ONLY with JSON containing {\"subject\": \"...\", \"bodyPreview\": \"...\"}.",
    userPrompt: JSON.stringify({
      holderName: license.holderName,
      credentialTitle: license.credentialTitle,
      state: license.state,
      boardName: license.boardName,
      licenseNumber: license.licenseNumber,
      daysUntilExpiration: license.daysUntilExpiration,
      completedTotalHours: license.completedTotalHours,
      requiredTotalHours: license.requiredTotalHours,
      effectiveMissingHours: license.effectiveMissingHours,
      missingTopics: missingTopicsList || "none",
      latePenaltyNote: license.latePenaltyNote,
    }),
    authHeaders: opts.authHeaders,
    qwenBaseUrl: opts.qwenBaseUrl,
    fetch: opts.fetch,
    timeoutMs: 1500,
    parseResponse: (rawText) => parseQwenReminderDraft(rawText, fallbackCopy),
    fallback: () => fallbackCopy,
  });

  const approvalType: ApprovalType = isOverdue
    ? "escalation_notice"
    : "renewal_reminder_email";
  const riskLevel: "low" | "medium" | "high" = isOverdue
    ? "high"
    : license.daysUntilExpiration <= 30
      ? "medium"
      : "low";
  const rationale = `Queued for human review before dispatching outbound reminder email to ${license.holderEmail}.`;

  const created = await createApprovalRequest(
    db,
    {
      id: `apr-${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`,
      orgId,
      tenantId: opts.tenantId ?? orgId,
      appSlug: APP_SLUG,
      title: qwenResult.output.subject,
      summary: qwenResult.output.bodyPreview,
      actionType: approvalType,
      scopeClassification: "relay_mutating",
      requestedBy: actor,
      targetRef: license.id,
      payload: {
        licenseId: license.id,
        type: approvalType,
        recipientName: license.holderName,
        recipientEmail: license.holderEmail,
        subject: qwenResult.output.subject,
        bodyPreview: qwenResult.output.bodyPreview,
        riskLevel,
        rationale,
        draftSource: qwenResult.source,
      },
      citedProcedures: qwenResult.citedProcedures,
      guardrails: [
        "STAFF_EMAIL_APPROVAL_GATE",
        "no_unapproved_external_emails",
      ],
    },
    opts.fetch ? { fetch: opts.fetch } : {}
  );

  const approvalItem: ApprovalItem = {
    ...approvalRecordToItem(created.approval),
    draftSource: qwenResult.source,
  };

  const [allRaw, approvals] = await Promise.all([
    getAllLicenseRecordsForOrg(orgId),
    listApprovalItemsForOrg(orgId),
  ]);
  const summary = computeSummary(allRaw.map(computeLicenseMetrics), approvals);

  return {
    approval: approvalItem,
    approvalRecord: created.approval,
    summary,
    receipt: created.receipt,
  };
}

export async function resolveReminderApprovalForOrg(
  orgId: string,
  input: {
    id: string;
    decision: ApprovalDecisionInput;
    actor: string;
    rationale?: string;
    editedPayload?: Record<string, unknown>;
  },
  opts: {
    authHeaders?: ForwardedAuthHeaders;
    fetch?: typeof globalThis.fetch;
    awaitEpisode?: boolean;
  } = {}
): Promise<
  | {
      ok: true;
      resolved: ResolveApprovalResult;
      approvalItem: ApprovalItem;
      summary: ComplianceSummary;
    }
  | { ok: false; code: number; error: string }
> {
  await ensureOrgSeeded(orgId);
  const db = getDb();

  const existing = await getApprovalRequest(db, orgId, input.id);
  if (!existing) {
    return {
      ok: false,
      code: 404,
      error: `Approval item '${input.id}' not found.`,
    };
  }

  if (existing.status !== "pending") {
    return {
      ok: false,
      code: 409,
      error: `Approval item '${input.id}' is already '${existing.status}' and cannot be re-processed.`,
    };
  }

  const mergedEditedPayload = input.editedPayload
    ? {
        ...existing.payload,
        ...input.editedPayload,
      }
    : undefined;

  const resolved = await resolveApprovalRequest(
    db,
    input.id,
    input.decision,
    input.actor,
    input.rationale ?? "",
    {
      orgId,
      editedPayload: mergedEditedPayload,
      taskFamily: "ceu_renewal_reminder",
      objective: existing.title,
      authHeaders: opts.authHeaders,
      fetch: opts.fetch,
      awaitEpisode: opts.awaitEpisode,
    }
  );

  const [allRaw, approvals] = await Promise.all([
    getAllLicenseRecordsForOrg(orgId),
    listApprovalItemsForOrg(orgId),
  ]);
  const summary = computeSummary(allRaw.map(computeLicenseMetrics), approvals);

  return {
    ok: true,
    resolved,
    approvalItem: approvalRecordToItem(resolved.approval),
    summary,
  };
}

export async function generateRenewalBinderForOrg(
  orgId: string,
  licenseId: string,
  actor = "AMOS Compliance Agent"
): Promise<RenewalBinder | null> {
  const license = await getLicenseByIdForOrg(orgId, licenseId);
  if (!license) return null;

  const db = getDb();
  const generatedAt = new Date().toISOString();
  const binderId = `bnd-${license.state.toLowerCase()}-${license.licenseNumber
    .replace(/[^A-Z0-9]/gi, "")
    .toLowerCase()}-${generatedAt.slice(0, 10)}`;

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
        (license.remainingTotalHours - license.totalMandatoryGapHours).toFixed(
          2
        )
      );
      recommendedNextSteps.push(
        `Complete ${rem}h additional board-accredited general CEU hours.`
      );
    }
    if (license.daysUntilExpiration < 0) {
      recommendedNextSteps.push(
        `URGENT: License expired ${Math.abs(license.daysUntilExpiration)} days ago — ${license.latePenaltyNote}`
      );
    }
  }

  const receipt = createOperationReceiptV2({
    orgId,
    tenantId: orgId,
    actor,
    operation: "license.binder_generated",
    intent: {
      summary: `Generated audit binder ${binderId} for ${license.holderName} (${license.licenseNumber}) — ${license.auditReady ? "AUDIT_READY" : "ACTION_REQUIRED"}.`,
      scope_classification: "data_modifying",
    },
    guardrails: ["AUDIT_BINDER_ATTESTATION", "CERTIFICATE_LEDGER_INTEGRITY"],
    validation: [
      {
        id: "certificate_ledger_hashed",
        status: "passed",
        detail: `${license.credits.length} verified certificates (${license.completedTotalHours}/${license.requiredTotalHours}h)`,
      },
      {
        id: "mandatory_topics_checked",
        status: "passed",
        detail: `mandatoryGapHours=${license.totalMandatoryGapHours}`,
      },
    ],
    inputs: {
      licenseId: license.id,
      licenseNumber: license.licenseNumber,
      certificates: license.credits.map((c) => c.certificateNumber),
    },
    outputs: {
      binderId,
      auditReady: license.auditReady,
      completedTotalHours: license.completedTotalHours,
      effectiveMissingHours: license.effectiveMissingHours,
    },
    resultSummary: `Binder ${binderId} generated (${license.auditReady ? "AUDIT_READY" : "ACTION_REQUIRED"})`,
    metadata: {
      app_slug: APP_SLUG,
      target: `${license.holderName} (${license.licenseNumber})`,
    },
    createdAt: generatedAt,
  });

  await persistAndEmitReceipt(db, receipt);

  const integrityHash = `sha256:${receipt.receipt_hash}`;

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
    `- **Receipt ID:** \`${receipt.receipt_id}\``,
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

  return {
    binderId,
    generatedAt,
    integrityHash,
    receiptId: receipt.receipt_id,
    receipt,
    auditReady: license.auditReady,
    attestationStatus: license.auditReady ? "AUDIT_READY" : "ACTION_REQUIRED",
    license,
    recommendedNextSteps,
    markdown,
  };
}
