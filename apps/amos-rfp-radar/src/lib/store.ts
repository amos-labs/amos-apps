import { createHash } from "node:crypto";

export type Jurisdiction =
  | "federal"
  | "state"
  | "municipal"
  | "county"
  | "regional";

export type RfpStage =
  | "discovered"
  | "monitoring"
  | "evidence_ready"
  | "brief_pending_approval"
  | "bid_dispatched"
  | "archived_no_go";

export type TemplateAction =
  | "poll_rfp_search"
  | "recheck_rfp_notices"
  | "collect_rfp_notice_evidence"
  | "dispatch_rfp_research";

export type AmosTemplateName =
  | "rfp_opportunity_monitor"
  | "rfp_amendment_monitor"
  | "rfp_evidence_monitor"
  | "rfp_research_dispatch"
  | "human_principal_gate";

export interface AmendmentRecord {
  id: string;
  amendmentNumber: string;
  issuedAt: string;
  summary: string;
  impactLevel: "high" | "medium" | "low";
  deadlineShiftDays?: number;
  acknowledged: boolean;
}

export interface EvidencePacketItem {
  id: string;
  filename: string;
  docType:
    | "SOW"
    | "PWS"
    | "Pricing Sheet"
    | "Q&A Addendum"
    | "Bonding & Compliance"
    | "Past Performance Rubric";
  status: "collected" | "pending" | "missing";
  sizeKb?: number;
  sha256Short?: string;
  extractedKeyPoints: string[];
  collectedAt?: string;
}

export interface TemplateRunEntry {
  template: AmosTemplateName;
  action: TemplateAction;
  ranAt: string;
  summary: string;
}

export interface RfpOpportunity {
  id: string;
  noticeId: string;
  title: string;
  agency: string;
  jurisdiction: Jurisdiction;
  sourcePortal: string;
  naicsCode: string;
  naicsLabel: string;
  setAside: string;
  estimatedValueUsd: number;
  fitScore: number;
  fitRationale: string[];
  responseDeadline: string;
  stage: RfpStage;
  amendments: AmendmentRecord[];
  hasUnreviewedAmendment: boolean;
  evidenceChecklist: EvidencePacketItem[];
  lastCheckedAt: string;
  templateHistory: TemplateRunEntry[];
  summary: string;
}

export interface GoNoGoBrief {
  id: string;
  rfpId: string;
  noticeId: string;
  rfpTitle: string;
  agency: string;
  estimatedValueUsd: number;
  fitScore: number;
  recommendation: "GO" | "CONDITIONAL_GO" | "NO_GO";
  status: "pending_approval" | "approved_dispatched" | "archived_no_go";
  executiveSummary: string;
  winThemes: string[];
  complianceRisks: string[];
  estimatedBidEffortHours: number;
  proposedCaptureLead: string;
  createdAt: string;
  createdBy: string;
  decidedAt?: string;
  decidedBy?: string;
  decisionNote?: string;
  receiptId?: string;
}

export interface OperationReceipt {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  targetId: string;
  targetTitle: string;
  governanceStatus:
    | "auto_executed_readonly"
    | "queued_for_approval"
    | "human_approved"
    | "human_rejected_archived";
  amosTemplate: AmosTemplateName;
  checksum: string;
  details: string;
}

export interface AmosTemplateDescriptor {
  id: Exclude<AmosTemplateName, "human_principal_gate">;
  action: TemplateAction;
  label: string;
  cadence: string;
  description: string;
  governanceMode: "read_only_automated" | "queues_human_approval";
  lastRunAt: string;
  runsCount: number;
}

export interface WorkspaceKpis {
  activeMatchedRfps: number;
  averageFitScore: number;
  openAmendmentsFlagged: number;
  estimatedPipelineValueUsd: number;
  briefsAwaitingApproval: number;
  dispatchedBids: number;
  evidenceCollectedCount: number;
  evidenceTotalCount: number;
}

export interface WorkspaceState {
  rfps: RfpOpportunity[];
  briefs: GoNoGoBrief[];
  receipts: OperationReceipt[];
  templates: AmosTemplateDescriptor[];
  kpis: WorkspaceKpis;
  generatedAtMs: number;
  defaultDeadlineDate: string;
}

interface InternalStore {
  rfps: RfpOpportunity[];
  briefs: GoNoGoBrief[];
  receipts: OperationReceipt[];
  templates: AmosTemplateDescriptor[];
  discoveryCursor: number;
  seq: number;
}

function isoOffsetDays(days: number): string {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return d.toISOString();
}

function isoOffsetHours(hours: number): string {
  const d = new Date(Date.now() + hours * 60 * 60 * 1000);
  return d.toISOString();
}

function makeChecksum(seed: string): string {
  return (
    "sha256-" +
    createHash("sha256").update(seed).digest("hex").slice(0, 14)
  );
}

const DISCOVERY_POOL: Omit<
  RfpOpportunity,
  "responseDeadline" | "lastCheckedAt" | "templateHistory"
>[] = [
  {
    id: "RFP-SAM-0914",
    noticeId: "SAM-47QTCA26R-0194",
    title: "Federal Cybersecurity & SOC Continuous Monitoring BPA",
    agency: "U.S. General Services Administration (GSA FAS)",
    jurisdiction: "federal",
    sourcePortal: "SAM.gov",
    naicsCode: "541519",
    naicsLabel: "Other Computer Related Services",
    setAside: "Small Business Set-Aside",
    estimatedValueUsd: 2750000,
    fitScore: 86,
    fitRationale: [
      "Direct NAICS 541519 alignment with existing GSA MAS labor categories",
      "Requires FedRAMP Moderate telemetry dashboards and audit trail receipts",
      "5-year BPA ceiling with 2 funded initial task orders",
    ],
    stage: "discovered",
    amendments: [],
    hasUnreviewedAmendment: false,
    evidenceChecklist: [
      {
        id: "EV-914-1",
        filename: "GSA_BPA_PWS_Rev1.pdf",
        docType: "PWS",
        status: "collected",
        sizeKb: 1420,
        sha256Short: "8c2f19a0e4b1",
        extractedKeyPoints: [
          "24x7 SIEM triage SLA under 15 minutes for P1 alerts",
          "Monthly executive compliance digest with immutable receipts",
        ],
        collectedAt: isoOffsetHours(-1),
      },
      {
        id: "EV-914-2",
        filename: "Pricing_Rate_Card_Template.xlsx",
        docType: "Pricing Sheet",
        status: "pending",
        extractedKeyPoints: [],
      },
      {
        id: "EV-914-3",
        filename: "Past_Performance_Questionnaire.docx",
        docType: "Past Performance Rubric",
        status: "pending",
        extractedKeyPoints: [],
      },
    ],
    summary:
      "Multi-year Blanket Purchase Agreement for continuous endpoint monitoring, SIEM alerting, and quarterly compliance attestation across civilian agencies.",
  },
  {
    id: "RFP-MUN-1120",
    noticeId: "MUN-DEN-2026-FAC-402",
    title: "Municipal Aviation Terminal Envelope & Roof Replacement",
    agency: "City & County of Denver — Dept. of Aviation",
    jurisdiction: "municipal",
    sourcePortal: "BidNet Direct",
    naicsCode: "238160",
    naicsLabel: "Roofing Contractors",
    setAside: "M/WBE 18% Goal",
    estimatedValueUsd: 4100000,
    fitScore: 82,
    fitRationale: [
      "High-margin standing seam + PVC membrane scope matching crew certifications",
      "Mandatory pre-bid site walk in 7 days creates high barrier to low-quality bidders",
      "Bonding requirement ($4.5M aggregate) within current surety line",
    ],
    stage: "discovered",
    amendments: [],
    hasUnreviewedAmendment: false,
    evidenceChecklist: [
      {
        id: "EV-1120-1",
        filename: "Terminal_Concourse_SOW_Specs.pdf",
        docType: "SOW",
        status: "collected",
        sizeKb: 3890,
        sha256Short: "4d7e81c922fa",
        extractedKeyPoints: [
          "Night-shift staging requirements for active airside zones",
          "25-year NDL manufacturer warranty required",
        ],
        collectedAt: isoOffsetHours(-1),
      },
      {
        id: "EV-1120-2",
        filename: "Surety_Bond_and_MWBE_Exhibit.pdf",
        docType: "Bonding & Compliance",
        status: "pending",
        extractedKeyPoints: [],
      },
    ],
    summary:
      "Phased low-slope membrane replacement, lightning protection re-certification, and drainage upgrades across Concourse C maintenance hangars.",
  },
];

function createInitialStore(): InternalStore {
  const rfps: RfpOpportunity[] = [
    {
      id: "RFP-SAM-0419",
      noticeId: "SAM-15F06726R-0042",
      title: "SAM.gov Law Enforcement Training LMS Modernization",
      agency: "U.S. Dept. of Justice — FLETC / Law Enforcement Training Division",
      jurisdiction: "federal",
      sourcePortal: "SAM.gov",
      naicsCode: "611430",
      naicsLabel: "Professional & Management Development Training",
      setAside: "Small Business Set-Aside",
      estimatedValueUsd: 1850000,
      fitScore: 94,
      fitRationale: [
        "94/100 semantic match to POST/CJIS-aligned law enforcement training & CEU tracking capabilities",
        "Explicit requirement for automated roll-call verification, certificate vaults, and audit packs",
        "Strong past performance alignment across multi-jurisdiction academy deployments",
      ],
      responseDeadline: isoOffsetDays(12),
      stage: "brief_pending_approval",
      amendments: [
        {
          id: "AMD-0419-01",
          amendmentNumber: "Amendment 0002",
          issuedAt: isoOffsetHours(-6),
          summary:
            "Added CJIS Security Policy v5.9.5 encryption attestation, SCORM 2004 / xAPI dual-track requirement, and extended vendor Q&A cutoff by 4 business days.",
          impactLevel: "high",
          deadlineShiftDays: 4,
          acknowledged: false,
        },
        {
          id: "AMD-0419-00",
          amendmentNumber: "Amendment 0001",
          issuedAt: isoOffsetDays(-3),
          summary:
            "Published virtual pre-solicitation conference slide deck and attendee roster (14 primes).",
          impactLevel: "low",
          acknowledged: true,
        },
      ],
      hasUnreviewedAmendment: true,
      evidenceChecklist: [
        {
          id: "EV-0419-1",
          filename: "FLETC_LMS_PWS_v2.1.pdf",
          docType: "PWS",
          status: "collected",
          sizeKb: 2480,
          sha256Short: "a91f4c02be83",
          extractedKeyPoints: [
            "Must support 18,500 sworn officers across 62 regional training sites",
            "Offline-tolerant attendance capture with instructor signature audit log",
            "Section 508 WCAG 2.1 AA conformance mandatory at Day 1",
          ],
          collectedAt: isoOffsetHours(-18),
        },
        {
          id: "EV-0419-2",
          filename: "Amendment_0002_CJIS_Addendum.pdf",
          docType: "Q&A Addendum",
          status: "collected",
          sizeKb: 640,
          sha256Short: "3e71bd90aa12",
          extractedKeyPoints: [
            "Requires FIPS 140-3 validated modules for training records at rest",
            "Q&A responses confirm SaaS cloud hosting on AWS GovCloud or commercial FedRAMP Moderate",
          ],
          collectedAt: isoOffsetHours(-5),
        },
        {
          id: "EV-0419-3",
          filename: "CLIN_Pricing_Workbook_FY26.xlsx",
          docType: "Pricing Sheet",
          status: "collected",
          sizeKb: 412,
          sha256Short: "77d0e1a4bc90",
          extractedKeyPoints: [
            "Base year + four 1-year option periods (FFP SaaS + T&M migration CLIN)",
            "Price realism evaluated alongside Technical Approach (Technical > Price)",
          ],
          collectedAt: isoOffsetHours(-16),
        },
        {
          id: "EV-0419-4",
          filename: "Section_M_Past_Performance_Matrix.pdf",
          docType: "Past Performance Rubric",
          status: "pending",
          extractedKeyPoints: [],
        },
      ],
      lastCheckedAt: isoOffsetHours(-1),
      templateHistory: [
        {
          template: "rfp_opportunity_monitor",
          action: "poll_rfp_search",
          ranAt: isoOffsetDays(-5),
          summary: "Matched NAICS 611430 solicitation on SAM.gov with 94 fit score.",
        },
        {
          template: "rfp_amendment_monitor",
          action: "recheck_rfp_notices",
          ranAt: isoOffsetHours(-6),
          summary: "Detected high-impact Amendment 0002 (CJIS v5.9.5 & +4d Q&A shift).",
        },
        {
          template: "rfp_evidence_monitor",
          action: "collect_rfp_notice_evidence",
          ranAt: isoOffsetHours(-5),
          summary: "Collected & hashed 3/4 core packets including Amendment 0002 addendum.",
        },
        {
          template: "rfp_research_dispatch",
          action: "dispatch_rfp_research",
          ranAt: isoOffsetHours(-3),
          summary: "Compiled Go/No-Go brief BRIEF-2026-101 and parked for principal approval.",
        },
      ],
      summary:
        "Modern cloud Learning Management System and compliance accreditation portal for federal & state partner law enforcement academies, including CEU tracking, firearms/defensive tactics qualification logs, and automated state POST reporting.",
    },
    {
      id: "RFP-MUN-0881",
      noticeId: "MUN-ATX-2026-RF-881",
      title: "Municipal Commercial Roofing Indefinite-Delivery Contract (IDIQ)",
      agency: "City of Austin — Building Services Department",
      jurisdiction: "municipal",
      sourcePortal: "Austin Finance Online / BidNet",
      naicsCode: "238160",
      naicsLabel: "Roofing Contractors",
      setAside: "Local Small Business / MBE Goals",
      estimatedValueUsd: 3400000,
      fitScore: 88,
      fitRationale: [
        "3-year IDIQ covering 42 municipal fire stations, libraries, and transit depots",
        "Strong fit for commercial TPO/EPDM restoration and emergency storm dispatch SLAs",
        "Prevailing wage & 100% payment/performance bond requirements verified achievable",
      ],
      responseDeadline: isoOffsetDays(19),
      stage: "monitoring",
      amendments: [
        {
          id: "AMD-0881-01",
          amendmentNumber: "Addendum #3",
          issuedAt: isoOffsetHours(-11),
          summary:
            "Updated minimum TPO membrane spec from 60-mil to 80-mil fleece-back on high-traffic HVAC roofs and revised Davis-Bacon wage table Exhibit C.",
          impactLevel: "medium",
          acknowledged: false,
        },
      ],
      hasUnreviewedAmendment: true,
      evidenceChecklist: [
        {
          id: "EV-0881-1",
          filename: "COA_IDIQ_Roofing_SOW_2026.pdf",
          docType: "SOW",
          status: "collected",
          sizeKb: 4120,
          sha256Short: "c152f09e771b",
          extractedKeyPoints: [
            "4-hour emergency leak response SLA for Tier-1 public safety buildings",
            "Infrared moisture scan deliverable required prior to task order pricing",
          ],
          collectedAt: isoOffsetDays(-1),
        },
        {
          id: "EV-0881-2",
          filename: "Unit_Price_Bid_Schedule_IDIQ.xlsx",
          docType: "Pricing Sheet",
          status: "collected",
          sizeKb: 318,
          sha256Short: "90a4d2c8fe31",
          extractedKeyPoints: [
            "68 line-item unit prices (tear-off, tapered ISO, 80-mil TPO, metal coping)",
            "Annual CPI escalation cap of 4.5% on Option Years 2 and 3",
          ],
          collectedAt: isoOffsetDays(-1),
        },
        {
          id: "EV-0881-3",
          filename: "Addendum_03_Wage_Exhibit_C.pdf",
          docType: "Q&A Addendum",
          status: "pending",
          extractedKeyPoints: [],
        },
        {
          id: "EV-0881-4",
          filename: "Bid_Bond_5pct_and_Insurance_Form.pdf",
          docType: "Bonding & Compliance",
          status: "pending",
          extractedKeyPoints: [],
        },
      ],
      lastCheckedAt: isoOffsetHours(-2),
      templateHistory: [
        {
          template: "rfp_opportunity_monitor",
          action: "poll_rfp_search",
          ranAt: isoOffsetDays(-4),
          summary: "Matched NAICS 238160 municipal IDIQ valued at $3.4M.",
        },
        {
          template: "rfp_amendment_monitor",
          action: "recheck_rfp_notices",
          ranAt: isoOffsetHours(-11),
          summary: "Flagged Addendum #3 (80-mil TPO upgrade & wage table update).",
        },
      ],
      summary:
        "On-call commercial roof replacement, preventative maintenance, thermal moisture diagnostics, and emergency storm response across City of Austin municipal facilities.",
    },
    {
      id: "RFP-CTY-0019",
      noticeId: "CTY-MAR-2026-LEG-19",
      title: "County Legal Compliance & FOIA Audit Services",
      agency: "Maricopa County — Office of General Counsel & Procurement",
      jurisdiction: "county",
      sourcePortal: "Periscope S2G / County Portal",
      naicsCode: "541110",
      naicsLabel: "Offices of Lawyers",
      setAside: "Full & Open Competition",
      estimatedValueUsd: 640000,
      fitScore: 83,
      fitRationale: [
        "Focused scope: public records statutory compliance audit & redaction workflow QA",
        "High win probability for boutique gov-compliance legal & intake automation teams",
        "All 3 solicitation evidence packets collected and conflict-check cleared",
      ],
      responseDeadline: isoOffsetDays(9),
      stage: "brief_pending_approval",
      amendments: [
        {
          id: "AMD-0019-01",
          amendmentNumber: "Clarification #1",
          issuedAt: isoOffsetDays(-2),
          summary:
            "Confirmed outside counsel may partner with an automated e-discovery / records triage platform under the primary fixed-fee deliverable schedule.",
          impactLevel: "low",
          acknowledged: true,
        },
      ],
      hasUnreviewedAmendment: false,
      evidenceChecklist: [
        {
          id: "EV-0019-1",
          filename: "County_FOIA_Audit_SOW.pdf",
          docType: "SOW",
          status: "collected",
          sizeKb: 980,
          sha256Short: "54b8e21a9f0c",
          extractedKeyPoints: [
            "Audit 12 county departments on Arizona Public Records Law turnaround compliance",
            "Deliver board-ready remediation playbook within 120 calendar days",
          ],
          collectedAt: isoOffsetDays(-2),
        },
        {
          id: "EV-0019-2",
          filename: "Fee_Proposal_and_Key_Personnel.docx",
          docType: "Pricing Sheet",
          status: "collected",
          sizeKb: 224,
          sha256Short: "11f9c87a2d4e",
          extractedKeyPoints: [
            "Blended attorney + compliance analyst hourly ceiling of $285/hr",
            "Fixed-milestone billing tied to Phase 1 Assessment and Phase 2 Audit Sign-off",
          ],
          collectedAt: isoOffsetDays(-2),
        },
        {
          id: "EV-0019-3",
          filename: "Conflict_of_Interest_and_Malpractice.pdf",
          docType: "Bonding & Compliance",
          status: "collected",
          sizeKb: 310,
          sha256Short: "62ac309de811",
          extractedKeyPoints: [
            "$2M professional liability / E&O coverage certificate required at award",
            "Active state bar good-standing attestation for Lead Counsel",
          ],
          collectedAt: isoOffsetDays(-1),
        },
      ],
      lastCheckedAt: isoOffsetHours(-2),
      templateHistory: [
        {
          template: "rfp_opportunity_monitor",
          action: "poll_rfp_search",
          ranAt: isoOffsetDays(-6),
          summary: "Matched County FOIA & Legal Compliance Audit RFP ($640K).",
        },
        {
          template: "rfp_evidence_monitor",
          action: "collect_rfp_notice_evidence",
          ranAt: isoOffsetDays(-1),
          summary: "All 3/3 required SOW, pricing, and malpractice compliance packets verified.",
        },
        {
          template: "rfp_research_dispatch",
          action: "dispatch_rfp_research",
          ranAt: isoOffsetHours(-4),
          summary: "Compiled Go/No-Go brief BRIEF-2026-102 and queued for principal sign-off.",
        },
      ],
      summary:
        "Independent legal compliance audit of county public records fulfillment, privilege redaction controls, statutory response SLAs, and intake escalation protocols.",
    },
    {
      id: "RFP-ST-0309",
      noticeId: "ST-FL-DEM-2026-0309",
      title: "State Emergency Response Equipment & Fleet Portal",
      agency: "Florida Division of Emergency Management (FDEM)",
      jurisdiction: "state",
      sourcePortal: "MyFloridaMarketPlace (MFMP)",
      naicsCode: "339113",
      naicsLabel: "Surgical Appliance & Safety Equipment / Emergency Gear",
      setAside: "Full & Open · Veteran Preference",
      estimatedValueUsd: 2150000,
      fitScore: 76,
      fitRationale: [
        "Hybrid procurement: emergency field equipment fulfillment + real-time readiness inventory portal",
        "Strong software & logistics telemetry angle; requires hardware teaming partner for PPE/generators",
        "27-day window provides adequate time to finalize OEM teaming letter",
      ],
      responseDeadline: isoOffsetDays(27),
      stage: "monitoring",
      amendments: [
        {
          id: "AMD-0309-01",
          amendmentNumber: "Addendum 01",
          issuedAt: isoOffsetDays(-4),
          summary:
            "Clarified FEMA grant reimbursement invoicing codes (2 CFR 200 compliance) and API export format for county EOC dashboards.",
          impactLevel: "low",
          acknowledged: true,
        },
      ],
      hasUnreviewedAmendment: false,
      evidenceChecklist: [
        {
          id: "EV-0309-1",
          filename: "FDEM_Equipment_Portal_ITN_Specs.pdf",
          docType: "PWS",
          status: "collected",
          sizeKb: 3150,
          sha256Short: "88e12b4f903c",
          extractedKeyPoints: [
            "Real-time warehouse readiness & pallet chain-of-custody tracking across 6 staging zones",
            "Must support surge dispatch during named hurricane declarations within 6 hours",
          ],
          collectedAt: isoOffsetDays(-3),
        },
        {
          id: "EV-0309-2",
          filename: "FEMA_2CFR200_Compliance_Checklist.pdf",
          docType: "Bonding & Compliance",
          status: "collected",
          sizeKb: 510,
          sha256Short: "29da77c04e18",
          extractedKeyPoints: [
            "Buy America / BABA country-of-origin reporting required for hardware items",
          ],
          collectedAt: isoOffsetDays(-3),
        },
        {
          id: "EV-0309-3",
          filename: "Hardware_SKU_Pricing_Catalog.xlsx",
          docType: "Pricing Sheet",
          status: "missing",
          extractedKeyPoints: [],
        },
        {
          id: "EV-0309-4",
          filename: "Vendor_QA_Round1_Transcript.pdf",
          docType: "Q&A Addendum",
          status: "missing",
          extractedKeyPoints: [],
        },
      ],
      lastCheckedAt: isoOffsetHours(-5),
      templateHistory: [
        {
          template: "rfp_opportunity_monitor",
          action: "poll_rfp_search",
          ranAt: isoOffsetDays(-7),
          summary: "Matched MFMP ITN for Emergency Equipment & Readiness Portal.",
        },
      ],
      summary:
        "Statewide emergency response equipment fulfillment contract paired with a cloud inventory, chain-of-custody, and county EOC deployment portal compliant with FEMA 2 CFR 200.",
    },
    {
      id: "RFP-REG-0107",
      noticeId: "REG-NCTCOG-2026-AI07",
      title: "Regional Agency AI Workflow & Citizen Intake Modernization",
      agency: "North Central Texas Council of Governments (NCTCOG)",
      jurisdiction: "regional",
      sourcePortal: "PublicPurchase / NCTCOG Share",
      naicsCode: "541512",
      naicsLabel: "Computer Systems Design Services",
      setAside: "Cooperative Purchasing (TXShare)",
      estimatedValueUsd: 1280000,
      fitScore: 91,
      fitRationale: [
        "Cooperative contract (TXShare) unlocks direct follow-on orders across 230+ local governments",
        "Explicitly requests human-in-the-loop approval gates and immutable AI operation receipts",
        "Direct architectural match to AMOS agent workflows and MCP tool governance",
      ],
      responseDeadline: isoOffsetDays(15),
      stage: "evidence_ready",
      amendments: [
        {
          id: "AMD-0107-01",
          amendmentNumber: "Amendment A2",
          issuedAt: isoOffsetHours(-4),
          summary:
            "Added Section 4.8 AI Governance Mandate: all citizen-facing or financial AI recommendations must park in human approval queue with cryptographic audit receipts.",
          impactLevel: "high",
          acknowledged: false,
        },
      ],
      hasUnreviewedAmendment: true,
      evidenceChecklist: [
        {
          id: "EV-0107-1",
          filename: "TXShare_AI_Workflow_RFP_Scope.pdf",
          docType: "SOW",
          status: "collected",
          sizeKb: 1840,
          sha256Short: "e419fa88c302",
          extractedKeyPoints: [
            "Multi-tenant deployment supporting permitting, public works, and citizen intake triage",
            "Open API / MCP interoperability required to avoid vendor lock-in",
          ],
          collectedAt: isoOffsetHours(-20),
        },
        {
          id: "EV-0107-2",
          filename: "Amendment_A2_AI_Governance_Spec.pdf",
          docType: "Q&A Addendum",
          status: "collected",
          sizeKb: 420,
          sha256Short: "f08c21b9d74a",
          extractedKeyPoints: [
            "Zero autonomous external submissions permitted without principal sign-off",
            "Immutable JSON operation receipts exportable for state auditors",
          ],
          collectedAt: isoOffsetHours(-4),
        },
        {
          id: "EV-0107-3",
          filename: "TXShare_Admin_Fee_and_Pricing_Table.xlsx",
          docType: "Pricing Sheet",
          status: "collected",
          sizeKb: 295,
          sha256Short: "b73a90e1c455",
          extractedKeyPoints: [
            "2% TXShare cooperative administrative fee built into catalog pricing",
          ],
          collectedAt: isoOffsetHours(-19),
        },
        {
          id: "EV-0107-4",
          filename: "Reference_Agency_Case_Study_Template.docx",
          docType: "Past Performance Rubric",
          status: "pending",
          extractedKeyPoints: [],
        },
      ],
      lastCheckedAt: isoOffsetHours(-1),
      templateHistory: [
        {
          template: "rfp_opportunity_monitor",
          action: "poll_rfp_search",
          ranAt: isoOffsetDays(-4),
          summary: "Matched TXShare cooperative AI modernization RFP (91 fit score).",
        },
        {
          template: "rfp_amendment_monitor",
          action: "recheck_rfp_notices",
          ranAt: isoOffsetHours(-4),
          summary: "Flagged Amendment A2 introducing mandatory human approval & audit receipts.",
        },
        {
          template: "rfp_evidence_monitor",
          action: "collect_rfp_notice_evidence",
          ranAt: isoOffsetHours(-4),
          summary: "Collected 3/4 evidence packets including AI Governance Spec.",
        },
      ],
      summary:
        "Regional cooperative procurement for AI-assisted citizen intake, permitting triage, and governed workflow automation across 230+ North Texas municipalities and agencies.",
    },
  ];

  const briefs: GoNoGoBrief[] = [
    {
      id: "BRIEF-2026-101",
      rfpId: "RFP-SAM-0419",
      noticeId: "SAM-15F06726R-0042",
      rfpTitle: "SAM.gov Law Enforcement Training LMS Modernization",
      agency: "U.S. Dept. of Justice — FLETC / Law Enforcement Training Division",
      estimatedValueUsd: 1850000,
      fitScore: 94,
      recommendation: "GO",
      status: "pending_approval",
      executiveSummary:
        "High-conviction GO recommendation. Our academy roll-call, CEU credential vault, and automated POST audit pack architecture satisfies 94% of PWS technical requirements out of the box. Amendment 0002 raises the CJIS v5.9.5 bar, which narrows the competitive field and favors disciplined cloud engineering.",
      winThemes: [
        "Turnkey CJIS v5.9.5 & FIPS 140-3 readiness with immutable officer training receipts",
        "Zero-friction academy roll-call and offline range/field qualification capture",
        "Proven 45-day phased migration playbook with zero historical transcript loss",
      ],
      complianceRisks: [
        "Amendment 0002 requires formal FIPS 140-3 module documentation prior to award",
        "Section M Past Performance Matrix still pending final extraction & 3 agency CPARS letters",
      ],
      estimatedBidEffortHours: 64,
      proposedCaptureLead: "M. Alvarez (GovCon Capture Director)",
      createdAt: isoOffsetHours(-3),
      createdBy: "amos-rfp-research-agent",
    },
    {
      id: "BRIEF-2026-102",
      rfpId: "RFP-CTY-0019",
      noticeId: "CTY-MAR-2026-LEG-19",
      rfpTitle: "County Legal Compliance & FOIA Audit Services",
      agency: "Maricopa County — Office of General Counsel & Procurement",
      estimatedValueUsd: 640000,
      fitScore: 83,
      recommendation: "CONDITIONAL_GO",
      status: "pending_approval",
      executiveSummary:
        "CONDITIONAL GO pending partner attorney bar attestation. Clarification #1 explicitly permits pairing outside counsel with automated FOIA intake/redaction QA tooling, yielding a 40% margin advantage under the $285/hr blended rate cap.",
      winThemes: [
        "Combined statutory legal audit + automated FOIA SLA bottleneck diagnostics",
        "Fixed-milestone delivery in 95 days (25 days faster than county ceiling)",
        "Board-ready compliance scorecards across all 12 county departments",
      ],
      complianceRisks: [
        "Tight 9-day response deadline requires immediate capture kickoff upon approval",
        "Must attach Lead Counsel active Arizona State Bar good-standing certificate",
      ],
      estimatedBidEffortHours: 36,
      proposedCaptureLead: "D. Patel (Legal & Municipal Practice Lead)",
      createdAt: isoOffsetHours(-4),
      createdBy: "amos-rfp-research-agent",
    },
  ];

  const receipts: OperationReceipt[] = [
    {
      id: "RCPT-AMOS-1004",
      timestamp: isoOffsetHours(-3),
      actor: "amos-rfp-research-agent",
      action: "dispatch_rfp_research",
      targetId: "BRIEF-2026-101",
      targetTitle: "SAM.gov Law Enforcement Training LMS Modernization",
      governanceStatus: "queued_for_approval",
      amosTemplate: "rfp_research_dispatch",
      checksum: makeChecksum("RCPT-AMOS-1004|BRIEF-2026-101|pending_approval"),
      details:
        "Compiled Go/No-Go brief (94 fit, $1.85M) and parked in Principal Approval Queue. Zero external submission or bid spend committed.",
    },
    {
      id: "RCPT-AMOS-1003",
      timestamp: isoOffsetHours(-4),
      actor: "amos-rfp-amendment-agent",
      action: "recheck_rfp_notices",
      targetId: "RFP-REG-0107",
      targetTitle: "Regional Agency AI Workflow & Citizen Intake Modernization",
      governanceStatus: "auto_executed_readonly",
      amosTemplate: "rfp_amendment_monitor",
      checksum: makeChecksum("RCPT-AMOS-1003|RFP-REG-0107|AMD-0107-01"),
      details:
        "Detected Amendment A2 (HIGH impact): added Section 4.8 mandatory human approval & audit receipt requirement.",
    },
    {
      id: "RCPT-AMOS-1002",
      timestamp: isoOffsetHours(-4),
      actor: "amos-rfp-research-agent",
      action: "dispatch_rfp_research",
      targetId: "BRIEF-2026-102",
      targetTitle: "County Legal Compliance & FOIA Audit Services",
      governanceStatus: "queued_for_approval",
      amosTemplate: "rfp_research_dispatch",
      checksum: makeChecksum("RCPT-AMOS-1002|BRIEF-2026-102|pending_approval"),
      details:
        "Compiled CONDITIONAL_GO brief (83 fit, $640K) and parked in Principal Approval Queue awaiting sign-off.",
    },
    {
      id: "RCPT-AMOS-1001",
      timestamp: isoOffsetHours(-5),
      actor: "amos-rfp-evidence-agent",
      action: "collect_rfp_notice_evidence",
      targetId: "RFP-SAM-0419",
      targetTitle: "SAM.gov Law Enforcement Training LMS Modernization",
      governanceStatus: "auto_executed_readonly",
      amosTemplate: "rfp_evidence_monitor",
      checksum: makeChecksum("RCPT-AMOS-1001|RFP-SAM-0419|EV-0419-2"),
      details:
        "Downloaded & SHA-256 hashed Amendment_0002_CJIS_Addendum.pdf (640 KB); extracted 2 compliance requirements.",
    },
  ];

  const templates: AmosTemplateDescriptor[] = [
    {
      id: "rfp_opportunity_monitor",
      action: "poll_rfp_search",
      label: "Opportunity Radar Monitor",
      cadence: "Every 6h · Deterministic Poll",
      description:
        "Queries SAM.gov, state, municipal, and cooperative portals across target NAICS codes and scores fit (0–100).",
      governanceMode: "read_only_automated",
      lastRunAt: isoOffsetHours(-1),
      runsCount: 42,
    },
    {
      id: "rfp_amendment_monitor",
      action: "recheck_rfp_notices",
      label: "Amendment & Delta Watcher",
      cadence: "Every 2h · Diff Check",
      description:
        "Re-checks tracked solicitations for Q&A addenda, scope mutations, wage updates, and deadline shifts.",
      governanceMode: "read_only_automated",
      lastRunAt: isoOffsetHours(-1),
      runsCount: 118,
    },
    {
      id: "rfp_evidence_monitor",
      action: "collect_rfp_notice_evidence",
      label: "Attachment & SOW Evidence Collector",
      cadence: "On Delta / On Demand",
      description:
        "Ingests SOW, PWS, pricing workbooks, and bonding exhibits; computes SHA-256 digests and extracts compliance clauses.",
      governanceMode: "read_only_automated",
      lastRunAt: isoOffsetHours(-4),
      runsCount: 67,
    },
    {
      id: "rfp_research_dispatch",
      action: "dispatch_rfp_research",
      label: "Go/No-Go Research Dispatcher",
      cadence: "Human-Gated Dispatch",
      description:
        "Synthesizes capture strategy, win themes, effort estimate, and compliance risks into a brief parked in Principal Approval Queue.",
      governanceMode: "queues_human_approval",
      lastRunAt: isoOffsetHours(-3),
      runsCount: 19,
    },
  ];

  return {
    rfps,
    briefs,
    receipts,
    templates,
    discoveryCursor: 0,
    seq: 1005,
  };
}

const globalForStore = globalThis as typeof globalThis & {
  __amosRfpRadarStore?: InternalStore;
};

function getStore(): InternalStore {
  if (!globalForStore.__amosRfpRadarStore) {
    globalForStore.__amosRfpRadarStore = createInitialStore();
  }
  return globalForStore.__amosRfpRadarStore;
}

export function resetStore(): WorkspaceState {
  globalForStore.__amosRfpRadarStore = createInitialStore();
  return getWorkspaceState();
}

function nextId(prefix: string): string {
  const store = getStore();
  store.seq += 1;
  return `${prefix}-${store.seq}`;
}

function appendReceipt(
  input: Omit<OperationReceipt, "id" | "timestamp" | "checksum">
): OperationReceipt {
  const store = getStore();
  const id = nextId("RCPT-AMOS");
  const timestamp = new Date().toISOString();
  const receipt: OperationReceipt = {
    id,
    timestamp,
    ...input,
    checksum: makeChecksum(
      `${id}|${timestamp}|${input.action}|${input.targetId}|${input.governanceStatus}`
    ),
  };
  store.receipts.unshift(receipt);
  if (store.receipts.length > 80) {
    store.receipts = store.receipts.slice(0, 80);
  }
  return receipt;
}

function bumpTemplateRun(templateId: AmosTemplateDescriptor["id"]): void {
  const store = getStore();
  const tpl = store.templates.find((t) => t.id === templateId);
  if (tpl) {
    tpl.lastRunAt = new Date().toISOString();
    tpl.runsCount += 1;
  }
}

export function computeKpis(): WorkspaceKpis {
  const store = getStore();
  const activeRfps = store.rfps.filter((r) => r.stage !== "archived_no_go");
  const openAmendmentsFlagged = activeRfps.reduce(
    (sum, r) => sum + r.amendments.filter((a) => !a.acknowledged).length,
    0
  );
  const estimatedPipelineValueUsd = activeRfps.reduce(
    (sum, r) => sum + r.estimatedValueUsd,
    0
  );
  const averageFitScore =
    activeRfps.length > 0
      ? Math.round(
          activeRfps.reduce((sum, r) => sum + r.fitScore, 0) / activeRfps.length
        )
      : 0;
  const briefsAwaitingApproval = store.briefs.filter(
    (b) => b.status === "pending_approval"
  ).length;
  const dispatchedBids = store.briefs.filter(
    (b) => b.status === "approved_dispatched"
  ).length;

  let evidenceCollectedCount = 0;
  let evidenceTotalCount = 0;
  for (const rfp of activeRfps) {
    evidenceTotalCount += rfp.evidenceChecklist.length;
    evidenceCollectedCount += rfp.evidenceChecklist.filter(
      (e) => e.status === "collected"
    ).length;
  }

  return {
    activeMatchedRfps: activeRfps.length,
    averageFitScore,
    openAmendmentsFlagged,
    estimatedPipelineValueUsd,
    briefsAwaitingApproval,
    dispatchedBids,
    evidenceCollectedCount,
    evidenceTotalCount,
  };
}

export function getWorkspaceState(filters?: {
  jurisdiction?: string | null;
  minFit?: number | null;
  stage?: string | null;
  search?: string | null;
  onlyAmendments?: boolean;
}): WorkspaceState {
  const store = getStore();
  let rfps = store.rfps;

  if (filters) {
    if (filters.jurisdiction && filters.jurisdiction !== "all") {
      rfps = rfps.filter((r) => r.jurisdiction === filters.jurisdiction);
    }
    if (typeof filters.minFit === "number" && !Number.isNaN(filters.minFit)) {
      rfps = rfps.filter((r) => r.fitScore >= filters.minFit!);
    }
    if (filters.stage && filters.stage !== "all") {
      rfps = rfps.filter((r) => r.stage === filters.stage);
    }
    if (filters.onlyAmendments) {
      rfps = rfps.filter((r) => r.hasUnreviewedAmendment);
    }
    if (filters.search && filters.search.trim().length > 0) {
      const q = filters.search.trim().toLowerCase();
      rfps = rfps.filter(
        (r) =>
          r.title.toLowerCase().includes(q) ||
          r.agency.toLowerCase().includes(q) ||
          r.naicsCode.toLowerCase().includes(q) ||
          r.noticeId.toLowerCase().includes(q) ||
          r.summary.toLowerCase().includes(q)
      );
    }
  }

  const generatedAtMs = Date.now();
  const defaultDeadlineDate = new Date(generatedAtMs + 21 * 86400000)
    .toISOString()
    .slice(0, 10);

  return {
    rfps: structuredClone(rfps),
    briefs: structuredClone(store.briefs),
    receipts: structuredClone(store.receipts),
    templates: structuredClone(store.templates),
    kpis: computeKpis(),
    generatedAtMs,
    defaultDeadlineDate,
  };
}

export interface AddSolicitationInput {
  title: string;
  agency: string;
  noticeId?: string;
  jurisdiction?: Jurisdiction;
  sourcePortal?: string;
  naicsCode: string;
  naicsLabel?: string;
  setAside?: string;
  estimatedValueUsd: number;
  fitScore?: number;
  responseDeadline?: string;
  summary?: string;
  actor?: string;
}

export function addSolicitation(input: AddSolicitationInput): {
  rfp: RfpOpportunity;
  receipt: OperationReceipt;
  kpis: WorkspaceKpis;
} {
  const store = getStore();
  const title = input.title?.trim();
  const agency = input.agency?.trim();
  const naicsCode = input.naicsCode?.trim();

  if (!title || !agency || !naicsCode) {
    throw new Error("title, agency, and naicsCode are required.");
  }

  const value = Number(input.estimatedValueUsd);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error("estimatedValueUsd must be a positive number.");
  }

  const fitScore = Math.max(
    0,
    Math.min(100, Math.round(Number(input.fitScore ?? 80)))
  );
  const jurisdiction: Jurisdiction = input.jurisdiction ?? "federal";
  const now = new Date().toISOString();
  const id = nextId("RFP-TRK");
  const noticeId =
    input.noticeId?.trim() ||
    `${jurisdiction.toUpperCase().slice(0, 3)}-2026-${store.seq}`;
  const responseDeadline =
    input.responseDeadline && !Number.isNaN(Date.parse(input.responseDeadline))
      ? new Date(input.responseDeadline).toISOString()
      : isoOffsetDays(21);

  const rfp: RfpOpportunity = {
    id,
    noticeId,
    title,
    agency,
    jurisdiction,
    sourcePortal:
      input.sourcePortal?.trim() ||
      (jurisdiction === "federal" ? "SAM.gov" : "State/Municipal Portal"),
    naicsCode,
    naicsLabel: input.naicsLabel?.trim() || `NAICS ${naicsCode} Scope`,
    setAside: input.setAside?.trim() || "Full & Open",
    estimatedValueUsd: Math.round(value),
    fitScore,
    fitRationale: [
      `Tracked under NAICS ${naicsCode} with initial capability score ${fitScore}/100`,
      `Registered for deterministic amendment diffing & evidence packet hashing`,
    ],
    responseDeadline,
    stage: "monitoring",
    amendments: [],
    hasUnreviewedAmendment: false,
    evidenceChecklist: [
      {
        id: `${id}-EV1`,
        filename: `${noticeId}_Main_SOW.pdf`,
        docType: "SOW",
        status: "pending",
        extractedKeyPoints: [],
      },
      {
        id: `${id}-EV2`,
        filename: `${noticeId}_Pricing_Schedule.xlsx`,
        docType: "Pricing Sheet",
        status: "pending",
        extractedKeyPoints: [],
      },
      {
        id: `${id}-EV3`,
        filename: `${noticeId}_Compliance_Forms.pdf`,
        docType: "Bonding & Compliance",
        status: "pending",
        extractedKeyPoints: [],
      },
    ],
    lastCheckedAt: now,
    templateHistory: [
      {
        template: "rfp_opportunity_monitor",
        action: "poll_rfp_search",
        ranAt: now,
        summary: `Solicitation ${noticeId} registered in AMOS RFP Radar.`,
      },
    ],
    summary:
      input.summary?.trim() ||
      `Tracked ${jurisdiction} solicitation issued by ${agency} under NAICS ${naicsCode}.`,
  };

  store.rfps.unshift(rfp);
  bumpTemplateRun("rfp_opportunity_monitor");

  const receipt = appendReceipt({
    actor: input.actor || "capture-operator",
    action: "track_rfp_notice",
    targetId: rfp.id,
    targetTitle: rfp.title,
    governanceStatus: "auto_executed_readonly",
    amosTemplate: "rfp_opportunity_monitor",
    details: `Registered ${rfp.noticeId} (${rfp.agency}, NAICS ${rfp.naicsCode}, $${rfp.estimatedValueUsd.toLocaleString()}, fit ${rfp.fitScore}).`,
  });

  return {
    rfp: structuredClone(rfp),
    receipt,
    kpis: computeKpis(),
  };
}

export function runPollRfpSearch(actor = "amos-opportunity-monitor"): {
  discoveredRfp?: RfpOpportunity;
  refreshedCount: number;
  receipt: OperationReceipt;
  kpis: WorkspaceKpis;
} {
  const store = getStore();
  const now = new Date().toISOString();
  bumpTemplateRun("rfp_opportunity_monitor");

  if (store.discoveryCursor < DISCOVERY_POOL.length) {
    const candidate = DISCOVERY_POOL[store.discoveryCursor];
    store.discoveryCursor += 1;
    const alreadyExists = store.rfps.some((r) => r.noticeId === candidate.noticeId);
    if (!alreadyExists) {
      const discovered: RfpOpportunity = {
        ...structuredClone(candidate),
        responseDeadline: isoOffsetDays(24 + store.discoveryCursor * 3),
        lastCheckedAt: now,
        templateHistory: [
          {
            template: "rfp_opportunity_monitor",
            action: "poll_rfp_search",
            ranAt: now,
            summary: `Auto-discovered ${candidate.noticeId} via deterministic NAICS search poll.`,
          },
        ],
      };
      store.rfps.unshift(discovered);
      const receipt = appendReceipt({
        actor,
        action: "poll_rfp_search",
        targetId: discovered.id,
        targetTitle: discovered.title,
        governanceStatus: "auto_executed_readonly",
        amosTemplate: "rfp_opportunity_monitor",
        details: `Discovered new solicitation ${discovered.noticeId} (${discovered.agency}, $${discovered.estimatedValueUsd.toLocaleString()}, fit ${discovered.fitScore}/100).`,
      });
      return {
        discoveredRfp: structuredClone(discovered),
        refreshedCount: store.rfps.length,
        receipt,
        kpis: computeKpis(),
      };
    }
  }

  for (const rfp of store.rfps) {
    rfp.lastCheckedAt = now;
  }

  const receipt = appendReceipt({
    actor,
    action: "poll_rfp_search",
    targetId: "RADAR-ALL",
    targetTitle: `All ${store.rfps.length} Tracked Solicitations`,
    governanceStatus: "auto_executed_readonly",
    amosTemplate: "rfp_opportunity_monitor",
    details: `Polled SAM.gov, state, and municipal feeds across ${store.rfps.length} active notices. No net-new unindexed solicitations found.`,
  });

  return {
    refreshedCount: store.rfps.length,
    receipt,
    kpis: computeKpis(),
  };
}

export function recheckRfpNotice(
  rfpId: string,
  actor = "amos-amendment-monitor"
): {
  rfp: RfpOpportunity;
  newAmendment?: AmendmentRecord;
  receipt: OperationReceipt;
  kpis: WorkspaceKpis;
} {
  const store = getStore();
  const rfp = store.rfps.find((r) => r.id === rfpId);
  if (!rfp) {
    throw new Error(`RFP not found: ${rfpId}`);
  }

  const now = new Date().toISOString();
  rfp.lastCheckedAt = now;
  bumpTemplateRun("rfp_amendment_monitor");

  let newAmendment: AmendmentRecord | undefined;
  // If this notice has no unreviewed amendment yet, deterministically verify and surface a realistic Q&A/clarification delta on first recheck if amendments < 2
  if (!rfp.hasUnreviewedAmendment && rfp.amendments.length < 2) {
    const nextNum = rfp.amendments.length + 1;
    newAmendment = {
      id: nextId("AMD"),
      amendmentNumber: `Addendum #${nextNum + 1}`,
      issuedAt: now,
      summary: `Portal diff detected updated vendor Q&A matrix and clarified submission packaging checklist for ${rfp.noticeId}.`,
      impactLevel: "medium",
      deadlineShiftDays: 2,
      acknowledged: false,
    };
    rfp.amendments.unshift(newAmendment);
    rfp.hasUnreviewedAmendment = true;
  }

  const summaryMsg = newAmendment
    ? `Detected ${newAmendment.amendmentNumber} (${newAmendment.impactLevel.toUpperCase()} impact) on ${rfp.noticeId}.`
    : `Verified ${rfp.noticeId} against ${rfp.sourcePortal}: amendment state current (${rfp.amendments.length} recorded).`;

  rfp.templateHistory.unshift({
    template: "rfp_amendment_monitor",
    action: "recheck_rfp_notices",
    ranAt: now,
    summary: summaryMsg,
  });

  const receipt = appendReceipt({
    actor,
    action: "recheck_rfp_notices",
    targetId: rfp.id,
    targetTitle: rfp.title,
    governanceStatus: "auto_executed_readonly",
    amosTemplate: "rfp_amendment_monitor",
    details: summaryMsg,
  });

  return {
    rfp: structuredClone(rfp),
    newAmendment,
    receipt,
    kpis: computeKpis(),
  };
}

export function acknowledgeAmendment(
  rfpId: string,
  amendmentId: string,
  actor = "capture-principal"
): {
  rfp: RfpOpportunity;
  receipt: OperationReceipt;
  kpis: WorkspaceKpis;
} {
  const store = getStore();
  const rfp = store.rfps.find((r) => r.id === rfpId);
  if (!rfp) {
    throw new Error(`RFP not found: ${rfpId}`);
  }
  const amd = rfp.amendments.find((a) => a.id === amendmentId);
  if (!amd) {
    throw new Error(`Amendment not found: ${amendmentId}`);
  }

  amd.acknowledged = true;
  rfp.hasUnreviewedAmendment = rfp.amendments.some((a) => !a.acknowledged);

  const receipt = appendReceipt({
    actor,
    action: "acknowledge_amendment",
    targetId: `${rfp.id}/${amd.id}`,
    targetTitle: `${rfp.title} — ${amd.amendmentNumber}`,
    governanceStatus: "human_approved",
    amosTemplate: "human_principal_gate",
    details: `Principal acknowledged ${amd.amendmentNumber} (${amd.impactLevel} impact) and confirmed capture alignment.`,
  });

  return {
    rfp: structuredClone(rfp),
    receipt,
    kpis: computeKpis(),
  };
}

export function collectNoticeEvidence(
  rfpId: string,
  actor = "amos-evidence-monitor"
): {
  rfp: RfpOpportunity;
  collectedFiles: string[];
  receipt: OperationReceipt;
  kpis: WorkspaceKpis;
} {
  const store = getStore();
  const rfp = store.rfps.find((r) => r.id === rfpId);
  if (!rfp) {
    throw new Error(`RFP not found: ${rfpId}`);
  }

  const now = new Date().toISOString();
  const collectedFiles: string[] = [];

  for (const item of rfp.evidenceChecklist) {
    if (item.status !== "collected") {
      item.status = "collected";
      item.collectedAt = now;
      item.sizeKb = item.sizeKb ?? 380 + Math.floor(item.filename.length * 14);
      item.sha256Short = makeChecksum(`${rfp.id}|${item.filename}|${now}`).slice(
        7,
        19
      );
      item.extractedKeyPoints = [
        `Ingested ${item.docType} packet from ${rfp.sourcePortal} and verified SHA-256 digest`,
        `Mapped compliance requirements into capture checklist for ${rfp.noticeId}`,
      ];
      collectedFiles.push(item.filename);
    }
  }

  if (rfp.stage === "discovered" || rfp.stage === "monitoring") {
    rfp.stage = "evidence_ready";
  }
  rfp.lastCheckedAt = now;
  bumpTemplateRun("rfp_evidence_monitor");

  const summaryMsg =
    collectedFiles.length > 0
      ? `Collected & hashed ${collectedFiles.length} evidence packet(s): ${collectedFiles.join(", ")}.`
      : `All ${rfp.evidenceChecklist.length}/${rfp.evidenceChecklist.length} evidence packets already verified & hashed.`;

  rfp.templateHistory.unshift({
    template: "rfp_evidence_monitor",
    action: "collect_rfp_notice_evidence",
    ranAt: now,
    summary: summaryMsg,
  });

  const receipt = appendReceipt({
    actor,
    action: "collect_rfp_notice_evidence",
    targetId: rfp.id,
    targetTitle: rfp.title,
    governanceStatus: "auto_executed_readonly",
    amosTemplate: "rfp_evidence_monitor",
    details: summaryMsg,
  });

  return {
    rfp: structuredClone(rfp),
    collectedFiles,
    receipt,
    kpis: computeKpis(),
  };
}

export function queueGoNoGoBrief(
  rfpId: string,
  options?: {
    proposedCaptureLead?: string;
    customNotes?: string;
    actor?: string;
  }
): {
  brief: GoNoGoBrief;
  rfp: RfpOpportunity;
  receipt: OperationReceipt;
  kpis: WorkspaceKpis;
} {
  const store = getStore();
  const rfp = store.rfps.find((r) => r.id === rfpId);
  if (!rfp) {
    throw new Error(`RFP not found: ${rfpId}`);
  }

  // If a pending brief already exists for this RFP, return it with an audit note rather than duplicating
  const existingPending = store.briefs.find(
    (b) => b.rfpId === rfpId && b.status === "pending_approval"
  );
  if (existingPending) {
    const receipt = appendReceipt({
      actor: options?.actor || "amos-rfp-research-agent",
      action: "dispatch_rfp_research",
      targetId: existingPending.id,
      targetTitle: rfp.title,
      governanceStatus: "queued_for_approval",
      amosTemplate: "rfp_research_dispatch",
      details: `Brief ${existingPending.id} is already parked in pending_approval awaiting human principal sign-off.`,
    });
    return {
      brief: structuredClone(existingPending),
      rfp: structuredClone(rfp),
      receipt,
      kpis: computeKpis(),
    };
  }

  const now = new Date().toISOString();
  const collectedCount = rfp.evidenceChecklist.filter(
    (e) => e.status === "collected"
  ).length;
  const totalCount = rfp.evidenceChecklist.length;
  const recommendation: GoNoGoBrief["recommendation"] =
    rfp.fitScore >= 85
      ? "GO"
      : rfp.fitScore >= 72
        ? "CONDITIONAL_GO"
        : "NO_GO";

  const brief: GoNoGoBrief = {
    id: nextId("BRIEF-2026"),
    rfpId: rfp.id,
    noticeId: rfp.noticeId,
    rfpTitle: rfp.title,
    agency: rfp.agency,
    estimatedValueUsd: rfp.estimatedValueUsd,
    fitScore: rfp.fitScore,
    recommendation,
    status: "pending_approval", // ALWAYS parks for principal approval
    executiveSummary:
      options?.customNotes?.trim() ||
      `AMOS Research Desk compiled a ${recommendation.replace("_", " ")} brief for ${rfp.noticeId} (${rfp.agency}). Fit score ${rfp.fitScore}/100 across $${rfp.estimatedValueUsd.toLocaleString()} estimated ceiling with ${collectedCount}/${totalCount} evidence packets verified. Parked for human principal Go/No-Go authorization before committing proposal hours.`,
    winThemes: [
      ...rfp.fitRationale.slice(0, 2),
      `Verified evidence readiness (${collectedCount}/${totalCount} solicitation packets hashed)`,
    ],
    complianceRisks: [
      ...(rfp.hasUnreviewedAmendment
        ? ["Contains unreviewed solicitation amendment requiring principal sign-off"]
        : ["All recorded amendments reviewed and reflected in capture plan"]),
      ...(collectedCount < totalCount
        ? [
            `${totalCount - collectedCount} evidence attachment(s) still pending collection prior to Pink Team review`,
          ]
        : ["Full solicitation evidence packet verified"]),
    ],
    estimatedBidEffortHours:
      rfp.estimatedValueUsd >= 2000000
        ? 72
        : rfp.estimatedValueUsd >= 1000000
          ? 52
          : 32,
    proposedCaptureLead:
      options?.proposedCaptureLead?.trim() ||
      "M. Alvarez (GovCon Capture Director)",
    createdAt: now,
    createdBy: options?.actor || "amos-rfp-research-agent",
  };

  store.briefs.unshift(brief);
  rfp.stage = "brief_pending_approval";
  rfp.lastCheckedAt = now;
  bumpTemplateRun("rfp_research_dispatch");

  rfp.templateHistory.unshift({
    template: "rfp_research_dispatch",
    action: "dispatch_rfp_research",
    ranAt: now,
    summary: `Compiled Go/No-Go brief ${brief.id} (${brief.recommendation}) and parked in pending_approval.`,
  });

  const receipt = appendReceipt({
    actor: brief.createdBy,
    action: "dispatch_rfp_research",
    targetId: brief.id,
    targetTitle: rfp.title,
    governanceStatus: "queued_for_approval",
    amosTemplate: "rfp_research_dispatch",
    details: `Compiled ${brief.recommendation} brief ${brief.id} ($${rfp.estimatedValueUsd.toLocaleString()}, fit ${rfp.fitScore}) and parked in Principal Approval Queue. No bid resources or external submission executed.`,
  });

  return {
    brief: structuredClone(brief),
    rfp: structuredClone(rfp),
    receipt,
    kpis: computeKpis(),
  };
}

export function decideGoNoGoBrief(
  briefId: string,
  decision: "approve" | "archive",
  options?: { decidedBy?: string; decisionNote?: string }
): {
  brief: GoNoGoBrief;
  rfp?: RfpOpportunity;
  receipt: OperationReceipt;
  kpis: WorkspaceKpis;
} {
  const store = getStore();
  const brief = store.briefs.find((b) => b.id === briefId);
  if (!brief) {
    throw new Error(`Brief not found: ${briefId}`);
  }
  if (brief.status !== "pending_approval") {
    throw new Error(`Brief ${briefId} is already finalized (${brief.status}).`);
  }

  const now = new Date().toISOString();
  const decidedBy = options?.decidedBy?.trim() || "Managing Principal";
  const decisionNote =
    options?.decisionNote?.trim() ||
    (decision === "approve"
      ? "Approved capture kickoff and proposal resource allocation."
      : "Archived as No-Go to protect capture capacity for higher-fit pursuits.");

  brief.status =
    decision === "approve" ? "approved_dispatched" : "archived_no_go";
  brief.decidedAt = now;
  brief.decidedBy = decidedBy;
  brief.decisionNote = decisionNote;

  const rfp = store.rfps.find((r) => r.id === brief.rfpId);
  if (rfp) {
    rfp.stage = decision === "approve" ? "bid_dispatched" : "archived_no_go";
    rfp.lastCheckedAt = now;
  }

  const receipt = appendReceipt({
    actor: decidedBy,
    action:
      decision === "approve" ? "approve_bid_dispatch" : "archive_no_go_brief",
    targetId: brief.id,
    targetTitle: brief.rfpTitle,
    governanceStatus:
      decision === "approve" ? "human_approved" : "human_rejected_archived",
    amosTemplate: "human_principal_gate",
    details:
      decision === "approve"
        ? `Principal authorized Bid Dispatch for ${brief.noticeId} (${brief.estimatedBidEffortHours}h capture budget). Note: ${decisionNote}`
        : `Principal archived ${brief.noticeId} as No-Go. Note: ${decisionNote}`,
  });

  brief.receiptId = receipt.id;

  return {
    brief: structuredClone(brief),
    rfp: rfp ? structuredClone(rfp) : undefined,
    receipt,
    kpis: computeKpis(),
  };
}
