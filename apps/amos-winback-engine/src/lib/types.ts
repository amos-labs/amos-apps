import type {
  AmosSessionMode,
  ApprovalRequestRecord,
  OperationReceiptV2,
} from "@amos/app-sdk";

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
  orderIndex?: number;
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
  initialSubject?: string;
  initialBody?: string;
  wasEdited?: boolean;
  offerSummary?: string;
  status: DraftStatus;
  requestedBy: "operator_ui" | "amos_mcp";
  generationSource?: "amos-qwen4" | "deterministic-fallback" | "custom-input";
  citedProcedures?: string[];
  createdAt: string;
  decidedAt?: string;
  decidedBy?: string;
  decisionRationale?: string;
  receiptId?: string;
  receiptHash?: string;
  orderIndex?: number;
}

export interface ReceiptLogEntry {
  id: string;
  receiptHash?: string;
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
  wasEdited?: boolean;
  timestamp: string;
  orderIndex?: number;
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
  mode?: AmosSessionMode;
  orgId?: string;
  opportunities: Opportunity[];
  drafts: ApprovalDraft[];
  receipts: ReceiptLogEntry[];
  approvals?: ApprovalRequestRecord[];
  operationReceipts?: OperationReceiptV2[];
  scorecard: MondayScorecard;
}
