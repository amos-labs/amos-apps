export type OpportunityType = "completed_job" | "dead_quote" | "missed_call";

export type OpportunityStatus = "new" | "drafted" | "sent" | "won" | "skipped";

export type Channel = "sms" | "email";

export type DraftStatus = "pending_approval" | "approved_sent" | "skipped";

export type ReceiptAction =
  | "opportunity_created"
  | "draft_queued"
  | "approved_and_sent"
  | "draft_skipped"
  | "marked_won";

export interface Opportunity {
  id: string;
  type: OpportunityType;
  customerName: string;
  phone: string;
  email: string;
  businessLocation: string;
  serviceType: string;
  amountUsd: number;
  ageDays: number;
  responseSpeedSec?: number;
  googleReviewUrl?: string;
  status: OpportunityStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
  wonAt?: string;
  reviewRating?: number;
}

export interface ApprovalDraft {
  id: string;
  opportunityId: string;
  opportunityType: OpportunityType;
  customerName: string;
  businessLocation: string;
  destination: string;
  channel: Channel;
  subject?: string;
  body: string;
  offerSummary?: string;
  status: DraftStatus;
  requestedBy: "operator_ui" | "amos_mcp";
  createdAt: string;
  decidedAt?: string;
  decidedBy?: string;
  receiptId?: string;
}

export interface ReceiptLogEntry {
  id: string;
  action: ReceiptAction;
  opportunityId: string;
  draftId?: string;
  customerName: string;
  businessLocation: string;
  channel?: Channel;
  destination?: string;
  actor: string;
  summary: string;
  revenueImpactUsd?: number;
  timestamp: string;
}

export interface MondayScorecard {
  reviewsRequested: number;
  reviewsWon: number;
  deadQuotesRevivedUsd: number;
  deadQuotesRevivedCount: number;
  deadQuotesPipelineUsd: number;
  missedCallsSaved: number;
  missedCallsTotal: number;
  avgMissedCallResponseSec: number;
  messagesAwaitingApproval: number;
  totalApprovedSent: number;
  locationCount: number;
  generatedAt: string;
}

export interface WinbackSnapshot {
  opportunities: Opportunity[];
  drafts: ApprovalDraft[];
  receipts: ReceiptLogEntry[];
  scorecard: MondayScorecard;
}
