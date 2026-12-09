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
  name: string;
  subject: string;
  bodyPreview: string;
  segment: CampaignSegment;
  recipientCount: number;
  senderDomain: string;
  status: CampaignStatus;
  createdBy: "ai_agent" | "human_operator";
  createdAt: string;
  approvedBy?: string;
  approvedAt?: string;
  receiptId?: string;
}

export type ReceiptAction =
  | "campaign.drafted"
  | "campaign.approved_sent"
  | "campaign.rejected"
  | "lead.created"
  | "lead.stage_advanced"
  | "lead.updated"
  | "mcp.tool_called";

export interface GovernanceReceipt {
  id: string;
  timestamp: string;
  action: ReceiptAction;
  actor: string;
  targetId: string;
  summary: string;
  policy: string;
  status: "logged" | "approved" | "blocked";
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
