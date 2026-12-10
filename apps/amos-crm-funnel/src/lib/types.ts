import type {
  ApprovalRequestRecord,
  AmosSessionMode,
  OperationReceiptV2,
} from "@amos/app-sdk";

export type { ApprovalRequestRecord, AmosSessionMode, OperationReceiptV2 };

export type LeadStage = "new" | "contacted" | "proposal" | "won";

export type LeadSource = "Organic" | "X/LinkedIn" | "Referral" | "Direct";

export type CampaignSegment = "all_leads" | "quiet_30d" | "proposals_open";

export type CampaignStatus = "pending_approval" | "approved_sent" | "rejected";

export interface Lead {
  id: string;
  name: string;
  email: string;
  company: string;
  stage: LeadStage;
  value: number;
  source: LeadSource;
  lastActivityAt: string;
  notes: string;
  stripeCustomerId?: string;
  createdAt: string;
}

export interface Campaign {
  id: string;
  approvalId: string;
  name: string;
  subject: string;
  bodyPreview: string;
  initialSubject?: string;
  initialBodyPreview?: string;
  wasEdited?: boolean;
  draftSource?: "amos-qwen4" | "deterministic-fallback";
  citedProcedures?: string[];
  segment: CampaignSegment;
  recipientCount: number;
  senderDomain: string;
  status: CampaignStatus;
  createdBy: "ai_agent" | "human_operator";
  createdAt: string;
  approvedBy?: string;
  approvedAt?: string;
  rationale?: string;
  receiptId?: string;
  receiptHash?: string;
}

export interface AttributionRow {
  source: LeadSource;
  leads: number;
  proposals: number;
  won: number;
  conversionRate: number;
  pipelineValue: number;
  attributedMrr: number;
  avgDealValue: number;
}

export interface StageBreakdown {
  stage: LeadStage;
  count: number;
  value: number;
}

export interface FunnelMetrics {
  totalLeads: number;
  openPipelineValue: number;
  wonMrr: number;
  totalPipelineValue: number;
  winRate: number;
  pendingApprovals: number;
  sentCampaigns: number;
  quiet30dCount: number;
  proposalsOpenCount: number;
  stageBreakdown: StageBreakdown[];
  attribution: AttributionRow[];
}

export interface SegmentInfo {
  id: CampaignSegment;
  label: string;
  description: string;
  recipientCount: number;
}
