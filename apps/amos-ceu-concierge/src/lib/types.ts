export type Profession =
  | "Nursing"
  | "CPA"
  | "Real Estate"
  | "Insurance"
  | "Trades";

export const PROFESSIONS: Profession[] = [
  "Nursing",
  "CPA",
  "Real Estate",
  "Insurance",
  "Trades",
];

export type LicenseStatus = "compliant" | "at_risk" | "overdue";

export interface MandatoryTopicRequirement {
  id: string;
  topic: string;
  requiredHours: number;
  description: string;
}

export interface CompletedCredit {
  id: string;
  title: string;
  provider: string;
  accreditor: string;
  certificateNumber: string;
  completedDate: string;
  hours: number;
  topicTags: string[];
  verified: boolean;
}

export interface LicenseRecord {
  id: string;
  holderName: string;
  holderEmail: string;
  organization: string;
  profession: Profession;
  credentialTitle: string;
  state: string;
  boardName: string;
  licenseNumber: string;
  cycleStartDate: string;
  expirationDate: string;
  requiredTotalHours: number;
  mandatoryTopics: MandatoryTopicRequirement[];
  credits: CompletedCredit[];
  renewalFeeUsd: number;
  latePenaltyNote: string;
}

export interface TopicGap {
  id: string;
  topic: string;
  requiredHours: number;
  completedHours: number;
  remainingHours: number;
  description: string;
  satisfied: boolean;
}

export interface LicenseWithMetrics extends LicenseRecord {
  completedTotalHours: number;
  remainingTotalHours: number;
  topicGaps: TopicGap[];
  totalMandatoryGapHours: number;
  effectiveMissingHours: number;
  daysUntilExpiration: number;
  status: LicenseStatus;
  auditReady: boolean;
  completionPercent: number;
}

export type ApprovalType =
  | "renewal_reminder_email"
  | "escalation_notice"
  | "binder_submission_packet";

export type ApprovalStatus = "pending_approval" | "approved_sent" | "rejected";

export interface ApprovalItem {
  id: string;
  type: ApprovalType;
  licenseId: string;
  recipientName: string;
  recipientEmail: string;
  subject: string;
  bodyPreview: string;
  riskLevel: "low" | "medium" | "high";
  status: ApprovalStatus;
  createdAt: string;
  decidedAt?: string;
  decidedBy?: string;
  rationale: string;
}

export interface ReceiptLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  target: string;
  receiptHash: string;
  details: string;
}

export interface ComplianceSummary {
  trackedLicenses: number;
  expiringWithin60Days: number;
  totalMissingCeHours: number;
  mandatorySpecialtyGapHours: number;
  auditReadyBinders: number;
  compliantCount: number;
  atRiskCount: number;
  overdueCount: number;
  pendingApprovals: number;
  statesCovered: number;
}

export interface RenewalBinder {
  binderId: string;
  generatedAt: string;
  integrityHash: string;
  auditReady: boolean;
  attestationStatus: "AUDIT_READY" | "ACTION_REQUIRED";
  license: LicenseWithMetrics;
  recommendedNextSteps: string[];
  markdown: string;
}

export interface CreateLicenseInput {
  holderName: string;
  holderEmail: string;
  organization?: string;
  profession: Profession;
  credentialTitle: string;
  state: string;
  boardName: string;
  licenseNumber: string;
  expirationDate: string;
  requiredTotalHours: number;
  renewalFeeUsd?: number;
  latePenaltyNote?: string;
  mandatoryTopics?: Array<{
    topic: string;
    requiredHours: number;
    description?: string;
  }>;
}

export interface LogCreditInput {
  title: string;
  provider: string;
  accreditor?: string;
  certificateNumber?: string;
  completedDate?: string;
  hours: number;
  topicTags?: string[];
}
