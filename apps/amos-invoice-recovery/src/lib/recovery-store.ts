import { createHash } from "node:crypto";

export type AgingBucket = "15d" | "30d" | "60d+" | "stale_estimate";
export type TradeType = "roofing" | "hvac" | "plumbing" | "electrical";
export type RecordType = "invoice" | "estimate";
export type RecordStatus = "overdue" | "stale_estimate" | "recovered";
export type NudgeChannel = "sms" | "email";
export type NudgeTone =
  | "polite_15d"
  | "firm_30d"
  | "escalation_60d"
  | "estimate_followup";
export type NudgeStatus =
  | "pending_approval"
  | "dispatched"
  | "rejected"
  | "superseded";

export type RecoveryMethod =
  | "stripe_payment_link"
  | "ach_transfer"
  | "check"
  | "card_on_file"
  | "estimate_signed";

export type ReceiptAction =
  | "invoice_created"
  | "nudge_drafted"
  | "nudge_edited"
  | "nudge_approved_dispatched"
  | "nudge_rejected"
  | "invoice_recovered";

export interface RecoveryRecord {
  id: string;
  recordType: RecordType;
  customerName: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  trade: TradeType;
  jobTitle: string;
  amountCents: number;
  daysAging: number;
  bucket: AgingBucket;
  status: RecordStatus;
  paymentLink: string;
  quickbooksRef: string;
  createdAt: string;
  lastNudgedAt?: string;
  recoveredAt?: string;
  recoveryMethod?: RecoveryMethod;
  paymentReference?: string;
}

export interface RecoveryNudge {
  id: string;
  invoiceId: string;
  customerName: string;
  contactName: string;
  recipient: string;
  amountCents: number;
  bucket: AgingBucket;
  channel: NudgeChannel;
  tone: NudgeTone;
  subject: string;
  body: string;
  paymentLink: string;
  status: NudgeStatus;
  draftedBy: string;
  createdAt: string;
  updatedAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
  dispatchedAt?: string;
  rejectionReason?: string;
  receiptHash?: string;
}

export interface AuditReceipt {
  id: string;
  hash: string;
  timestamp: string;
  actor: string;
  action: ReceiptAction;
  invoiceId: string;
  nudgeId?: string;
  summary: string;
  metadata: Record<string, string | number | boolean>;
}

export interface RecoveryMetrics {
  totalOverdueCents: number;
  staleEstimatesCents: number;
  recoveredThisMonthCents: number;
  pendingApprovalsCount: number;
  overdueCount: number;
  staleEstimateCount: number;
  recoveredCount: number;
  dispatchedCount: number;
  receiptsCount: number;
  recoveryRatePct: number;
  starterRoiMultiple: number;
  buckets: Record<AgingBucket, { count: number; amountCents: number }>;
}

export interface StoreSnapshot {
  metrics: RecoveryMetrics;
  invoices: RecoveryRecord[];
  nudges: RecoveryNudge[];
  receipts: AuditReceipt[];
}

interface InternalStoreState {
  records: RecoveryRecord[];
  nudges: RecoveryNudge[];
  receipts: AuditReceipt[];
  invoiceSeq: number;
  estimateSeq: number;
  nudgeSeq: number;
  receiptSeq: number;
}

function makeReceiptHash(payload: string): string {
  return `rcpt_${createHash("sha256").update(payload).digest("hex").slice(0, 16)}`;
}

function formatMoneyForMessage(amountCents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(amountCents / 100);
}

export function deriveBucket(
  recordType: RecordType,
  daysAging: number,
  explicitBucket?: AgingBucket
): AgingBucket {
  if (explicitBucket) return explicitBucket;
  if (recordType === "estimate") return "stale_estimate";
  if (daysAging >= 60) return "60d+";
  if (daysAging >= 30) return "30d";
  return "15d";
}

function defaultToneForBucket(bucket: AgingBucket): NudgeTone {
  switch (bucket) {
    case "15d":
      return "polite_15d";
    case "30d":
      return "firm_30d";
    case "60d+":
      return "escalation_60d";
    case "stale_estimate":
      return "estimate_followup";
  }
}

function defaultChannelForRecord(record: RecoveryRecord): NudgeChannel {
  if (record.bucket === "60d+" || record.amountCents >= 2000000) {
    return "email";
  }
  return "sms";
}

function buildNudgeCopy(
  record: RecoveryRecord,
  tone: NudgeTone,
  channel: NudgeChannel,
  customNote?: string
): { subject: string; body: string } {
  const firstName = record.contactName.split(" ")[0] || record.contactName;
  const amount = formatMoneyForMessage(record.amountCents);
  const noteSuffix = customNote?.trim() ? ` ${customNote.trim()}` : "";

  if (tone === "polite_15d") {
    const subject = `Quick check-in on ${record.id} (${record.jobTitle})`;
    const body =
      channel === "sms"
        ? `Hi ${firstName}, checking in from the office on ${record.id} (${amount}) for ${record.jobTitle}. Hope everything is working great! Here's your direct 1-click payment link whenever it's convenient: ${record.paymentLink}${noteSuffix}`
        : `Hi ${firstName},\n\nHope everything is running smoothly after our crew wrapped up ${record.jobTitle} for ${record.customerName}.\n\nI'm doing a quick check-in on invoice ${record.id} (${amount}, ${record.daysAging} days past due) in case it got buried in your inbox. You can settle by card or ACH in 30 seconds here:\n${record.paymentLink}${noteSuffix ? `\n\n${customNote?.trim()}` : ""}\n\nReply here if you need a revised PDF or job photos for accounting.\n\nBest,\nOperations Desk`;
    return { subject, body };
  }

  if (tone === "firm_30d") {
    const subject = `Action needed: Invoice ${record.id} (${amount}) — 30+ days overdue`;
    const body =
      channel === "sms"
        ? `Hi ${firstName}, friendly reminder that invoice ${record.id} for ${record.customerName} (${amount}) is now ${record.daysAging} days past due. Please complete payment today via ACH or card: ${record.paymentLink}${noteSuffix}`
        : `Hi ${firstName},\n\nOur books show invoice ${record.id} for ${record.jobTitle} (${amount}) is now ${record.daysAging} days past due.\n\nPlease use the secure Stripe payment link below to settle the balance by ACH or card today:\n${record.paymentLink}${noteSuffix ? `\n\nNote: ${customNote?.trim()}` : ""}\n\nIf a check is already in the mail, please reply with the check number so we can pause reminders immediately.\n\nThank you,\nAccounts Receivable Desk`;
    return { subject, body };
  }

  if (tone === "escalation_60d") {
    const subject = `Owner follow-up: Open balance on ${record.id} (${amount}) — ${record.customerName}`;
    const body =
      channel === "sms"
        ? `Hi ${firstName}, this is the shop owner following up directly on ${record.id} (${amount}, ${record.daysAging} days overdue) for ${record.jobTitle}. Can we clear this today or set up a 2-part ACH schedule? Pay link: ${record.paymentLink}${noteSuffix}`
        : `Hi ${firstName},\n\nI'm reaching out directly as the shop owner regarding open invoice ${record.id} (${amount}) for ${record.jobTitle} at ${record.customerName}, which is now ${record.daysAging} days past due.\n\nWe value our relationship with your team and want to get this closed cleanly this week. You can submit full payment via ACH/card here:\n${record.paymentLink}\n\nIf it helps to split this into two scheduled ACH payments or review any closeout paperwork together, reply with a good 5-minute window tomorrow.${noteSuffix ? `\n\n${customNote?.trim()}` : ""}\n\nThanks,\nShop Owner`;
    return { subject, body };
  }

  // estimate_followup
  const subject = `Crew slot open for your estimate ${record.id} (${record.jobTitle})`;
  const body =
    channel === "sms"
      ? `Hi ${firstName}, we have a crew slot opening next week for ${record.jobTitle} (${amount}). Want us to lock in material pricing and get ${record.customerName} on the schedule? Approve estimate ${record.id} here: ${record.paymentLink}${noteSuffix}`
      : `Hi ${firstName},\n\nChecking back in on estimate ${record.id} (${amount}) for ${record.jobTitle} at ${record.customerName}.\n\nWe have an installation window opening next week and can still honor current supplier material pricing if you'd like to lock the slot. You can review and sign digitally here:\n${record.paymentLink}${noteSuffix ? `\n\n${customNote?.trim()}` : ""}\n\nHappy to adjust scope or walk through options on a quick call.\n\nBest,\nEstimating & Operations Desk`;
  return { subject, body };
}

function createSeedState(): InternalStoreState {
  const records: RecoveryRecord[] = [
    {
      id: "INV-4821",
      recordType: "invoice",
      customerName: "Oakridge HOA Building B",
      contactName: "Denise Gallagher",
      contactEmail: "dgallagher@oakridgehoa.org",
      contactPhone: "+1-512-555-0148",
      trade: "roofing",
      jobTitle: "32-Square Standing Seam Metal Roof Replacement",
      amountCents: 2480000,
      daysAging: 64,
      bucket: "60d+",
      status: "overdue",
      paymentLink: "https://pay.amoslabs.com/inv/INV-4821",
      quickbooksRef: "QBO-99142",
      createdAt: "2026-09-20T14:10:00Z",
      lastNudgedAt: "2026-11-18T15:00:00Z",
    },
    {
      id: "INV-4874",
      recordType: "invoice",
      customerName: "Mesa Verde Dental Plaza",
      contactName: "Dr. Alan Patel",
      contactEmail: "apatel@mesaverdedental.com",
      contactPhone: "+1-512-555-0182",
      trade: "hvac",
      jobTitle: "Dual 10-Ton Rooftop Package Unit Retrofit",
      amountCents: 1845000,
      daysAging: 34,
      bucket: "30d",
      status: "overdue",
      paymentLink: "https://pay.amoslabs.com/inv/INV-4874",
      quickbooksRef: "QBO-99210",
      createdAt: "2026-10-20T16:45:00Z",
      lastNudgedAt: "2026-11-24T13:20:00Z",
    },
    {
      id: "INV-4899",
      recordType: "invoice",
      customerName: "Crestline Logistics Warehouse",
      contactName: "Marcus Vance",
      contactEmail: "mvance@crestlinelogistics.com",
      contactPhone: "+1-512-555-0163",
      trade: "electrical",
      jobTitle: "400A Subpanel Upgrade & LED High-Bay Conversion",
      amountCents: 1120000,
      daysAging: 31,
      bucket: "30d",
      status: "overdue",
      paymentLink: "https://pay.amoslabs.com/inv/INV-4899",
      quickbooksRef: "QBO-99265",
      createdAt: "2026-10-24T10:00:00Z",
    },
    {
      id: "INV-4931",
      recordType: "invoice",
      customerName: "Sandra & Mark Holloway",
      contactName: "Sandra Holloway",
      contactEmail: "sandra.holloway@example.com",
      contactPhone: "+1-512-555-0129",
      trade: "roofing",
      jobTitle: "Hail Damage Architectural Shingle Tear-Off + Ridge Vent",
      amountCents: 1460000,
      daysAging: 16,
      bucket: "15d",
      status: "overdue",
      paymentLink: "https://pay.amoslabs.com/inv/INV-4931",
      quickbooksRef: "QBO-99308",
      createdAt: "2026-11-08T17:30:00Z",
    },
    {
      id: "INV-4912",
      recordType: "invoice",
      customerName: "Harborview Bistro & Bakery",
      contactName: "Carlos Mendez",
      contactEmail: "carlos@harborviewbistro.com",
      contactPhone: "+1-512-555-0177",
      trade: "plumbing",
      jobTitle: "Emergency Main Sewer Line Hydro-Jet & Cast Iron Repipe",
      amountCents: 685000,
      daysAging: 18,
      bucket: "15d",
      status: "overdue",
      paymentLink: "https://pay.amoslabs.com/inv/INV-4912",
      quickbooksRef: "QBO-99291",
      createdAt: "2026-11-06T09:15:00Z",
    },
    {
      id: "EST-2104",
      recordType: "estimate",
      customerName: "Pinecrest Property Management",
      contactName: "Heather Brooks",
      contactEmail: "hbrooks@pinecrestpm.com",
      contactPhone: "+1-512-555-0191",
      trade: "roofing",
      jobTitle: "4-Building TPO Flat Roof Elastomeric Coating & Flashing",
      amountCents: 3420000,
      daysAging: 19,
      bucket: "stale_estimate",
      status: "stale_estimate",
      paymentLink: "https://pay.amoslabs.com/est/EST-2104",
      quickbooksRef: "EST-QBO-4412",
      createdAt: "2026-11-05T11:20:00Z",
    },
    {
      id: "EST-2089",
      recordType: "estimate",
      customerName: "Riverbend Medical Offices",
      contactName: "Kevin Morales",
      contactEmail: "kmorales@riverbendmed.org",
      contactPhone: "+1-512-555-0136",
      trade: "electrical",
      jobTitle: "Standby 48kW Backup Generator & Automatic Transfer Switch",
      amountCents: 1675000,
      daysAging: 25,
      bucket: "stale_estimate",
      status: "stale_estimate",
      paymentLink: "https://pay.amoslabs.com/est/EST-2089",
      quickbooksRef: "EST-QBO-4398",
      createdAt: "2026-10-30T15:05:00Z",
    },
    {
      id: "EST-2118",
      recordType: "estimate",
      customerName: "Northstar Fitness Studio",
      contactName: "Tasha Lindholm",
      contactEmail: "tasha@northstarfit.co",
      contactPhone: "+1-512-555-0154",
      trade: "hvac",
      jobTitle: "Zone Damper Balancing & Commercial Smart Thermostat Package",
      amountCents: 940000,
      daysAging: 12,
      bucket: "stale_estimate",
      status: "stale_estimate",
      paymentLink: "https://pay.amoslabs.com/est/EST-2118",
      quickbooksRef: "EST-QBO-4429",
      createdAt: "2026-11-12T13:40:00Z",
    },
    {
      id: "INV-4802",
      recordType: "invoice",
      customerName: "Beacon Ridge Townhomes",
      contactName: "Greg Thornton",
      contactEmail: "gthornton@beaconridgetownhomes.com",
      contactPhone: "+1-512-555-0115",
      trade: "roofing",
      jobTitle: "Storm Flashing Rebuild & Chimney Cricket Waterproofing",
      amountCents: 1590000,
      daysAging: 32,
      bucket: "30d",
      status: "recovered",
      paymentLink: "https://pay.amoslabs.com/inv/INV-4802",
      quickbooksRef: "QBO-99118",
      createdAt: "2026-10-12T08:30:00Z",
      lastNudgedAt: "2026-12-03T14:05:00Z",
      recoveredAt: "2026-12-04T16:22:00Z",
      recoveryMethod: "stripe_payment_link",
      paymentReference: "pi_3Q8x92BeaconRoof",
    },
    {
      id: "INV-4815",
      recordType: "invoice",
      customerName: "Summit Cold Storage",
      contactName: "Priya Nair",
      contactEmail: "pnair@summitcold.io",
      contactPhone: "+1-512-555-0107",
      trade: "hvac",
      jobTitle: "Walk-In Freezer Compressor Swap & Refrigerant Recovery",
      amountCents: 1255000,
      daysAging: 17,
      bucket: "15d",
      status: "recovered",
      paymentLink: "https://pay.amoslabs.com/inv/INV-4815",
      quickbooksRef: "QBO-99131",
      createdAt: "2026-10-29T12:15:00Z",
      lastNudgedAt: "2026-12-05T13:30:00Z",
      recoveredAt: "2026-12-06T11:10:00Z",
      recoveryMethod: "ach_transfer",
      paymentReference: "ach_7720SummitCold",
    },
  ];

  const inv4912 = records.find((r) => r.id === "INV-4912")!;
  const inv4874 = records.find((r) => r.id === "INV-4874")!;
  const inv4821 = records.find((r) => r.id === "INV-4821")!;
  const inv4802 = records.find((r) => r.id === "INV-4802")!;
  const inv4815 = records.find((r) => r.id === "INV-4815")!;

  const copy4912 = buildNudgeCopy(inv4912, "polite_15d", "sms");
  const copy4874 = buildNudgeCopy(inv4874, "firm_30d", "sms");
  const copy4821 = buildNudgeCopy(inv4821, "escalation_60d", "email");
  const copy4802 = buildNudgeCopy(inv4802, "firm_30d", "sms");
  const copy4815 = buildNudgeCopy(inv4815, "polite_15d", "email");

  const nudges: RecoveryNudge[] = [
    {
      id: "NDG-903",
      invoiceId: inv4821.id,
      customerName: inv4821.customerName,
      contactName: inv4821.contactName,
      recipient: inv4821.contactEmail,
      amountCents: inv4821.amountCents,
      bucket: inv4821.bucket,
      channel: "email",
      tone: "escalation_60d",
      subject: copy4821.subject,
      body: copy4821.body,
      paymentLink: inv4821.paymentLink,
      status: "pending_approval",
      draftedBy: "amos-ar-agent",
      createdAt: "2026-12-09T13:15:00Z",
      updatedAt: "2026-12-09T13:15:00Z",
    },
    {
      id: "NDG-902",
      invoiceId: inv4874.id,
      customerName: inv4874.customerName,
      contactName: inv4874.contactName,
      recipient: inv4874.contactPhone,
      amountCents: inv4874.amountCents,
      bucket: inv4874.bucket,
      channel: "sms",
      tone: "firm_30d",
      subject: copy4874.subject,
      body: copy4874.body,
      paymentLink: inv4874.paymentLink,
      status: "pending_approval",
      draftedBy: "amos-ar-agent",
      createdAt: "2026-12-09T13:12:00Z",
      updatedAt: "2026-12-09T13:12:00Z",
    },
    {
      id: "NDG-901",
      invoiceId: inv4912.id,
      customerName: inv4912.customerName,
      contactName: inv4912.contactName,
      recipient: inv4912.contactPhone,
      amountCents: inv4912.amountCents,
      bucket: inv4912.bucket,
      channel: "sms",
      tone: "polite_15d",
      subject: copy4912.subject,
      body: copy4912.body,
      paymentLink: inv4912.paymentLink,
      status: "pending_approval",
      draftedBy: "amos-ar-agent",
      createdAt: "2026-12-09T13:10:00Z",
      updatedAt: "2026-12-09T13:10:00Z",
    },
    {
      id: "NDG-884",
      invoiceId: inv4802.id,
      customerName: inv4802.customerName,
      contactName: inv4802.contactName,
      recipient: inv4802.contactPhone,
      amountCents: inv4802.amountCents,
      bucket: inv4802.bucket,
      channel: "sms",
      tone: "firm_30d",
      subject: copy4802.subject,
      body: copy4802.body,
      paymentLink: inv4802.paymentLink,
      status: "dispatched",
      draftedBy: "amos-ar-agent",
      createdAt: "2026-12-03T13:50:00Z",
      updatedAt: "2026-12-03T14:05:00Z",
      reviewedBy: "Shop Owner",
      reviewedAt: "2026-12-03T14:05:00Z",
      dispatchedAt: "2026-12-03T14:05:00Z",
      receiptHash: makeReceiptHash("NDG-884|INV-4802|dispatched|2026-12-03T14:05:00Z"),
    },
    {
      id: "NDG-879",
      invoiceId: inv4815.id,
      customerName: inv4815.customerName,
      contactName: inv4815.contactName,
      recipient: inv4815.contactEmail,
      amountCents: inv4815.amountCents,
      bucket: inv4815.bucket,
      channel: "email",
      tone: "polite_15d",
      subject: copy4815.subject,
      body: copy4815.body,
      paymentLink: inv4815.paymentLink,
      status: "dispatched",
      draftedBy: "amos-ar-agent",
      createdAt: "2026-12-05T13:00:00Z",
      updatedAt: "2026-12-05T13:30:00Z",
      reviewedBy: "Shop Owner",
      reviewedAt: "2026-12-05T13:30:00Z",
      dispatchedAt: "2026-12-05T13:30:00Z",
      receiptHash: makeReceiptHash("NDG-879|INV-4815|dispatched|2026-12-05T13:30:00Z"),
    },
  ];

  const receipts: AuditReceipt[] = [
    {
      id: "REC-405",
      hash: makeReceiptHash("REC-405|NDG-903|INV-4821|nudge_drafted"),
      timestamp: "2026-12-09T13:15:00Z",
      actor: "amos-ar-agent",
      action: "nudge_drafted",
      invoiceId: "INV-4821",
      nudgeId: "NDG-903",
      summary:
        "Queued 60d+ owner escalation email for Oakridge HOA Building B ($24,800) awaiting owner approval.",
      metadata: {
        channel: "email",
        tone: "escalation_60d",
        amountCents: 2480000,
        autonomousDispatchBlocked: true,
      },
    },
    {
      id: "REC-404",
      hash: makeReceiptHash("REC-404|NDG-902|INV-4874|nudge_drafted"),
      timestamp: "2026-12-09T13:12:00Z",
      actor: "amos-ar-agent",
      action: "nudge_drafted",
      invoiceId: "INV-4874",
      nudgeId: "NDG-902",
      summary:
        "Queued 30d payment-link SMS for Mesa Verde Dental Plaza ($18,450) awaiting owner approval.",
      metadata: {
        channel: "sms",
        tone: "firm_30d",
        amountCents: 1845000,
        autonomousDispatchBlocked: true,
      },
    },
    {
      id: "REC-403",
      hash: makeReceiptHash("REC-403|INV-4815|invoice_recovered"),
      timestamp: "2026-12-06T11:10:00Z",
      actor: "stripe-qbo-sync",
      action: "invoice_recovered",
      invoiceId: "INV-4815",
      summary:
        "Recovered $12,550 from Summit Cold Storage via ACH transfer (ach_7720SummitCold).",
      metadata: {
        amountCents: 1255000,
        recoveryMethod: "ach_transfer",
        paymentReference: "ach_7720SummitCold",
      },
    },
    {
      id: "REC-402",
      hash: makeReceiptHash("REC-402|INV-4802|invoice_recovered"),
      timestamp: "2026-12-04T16:22:00Z",
      actor: "stripe-qbo-sync",
      action: "invoice_recovered",
      invoiceId: "INV-4802",
      summary:
        "Recovered $15,900 from Beacon Ridge Townhomes via Stripe payment link (pi_3Q8x92BeaconRoof).",
      metadata: {
        amountCents: 1590000,
        recoveryMethod: "stripe_payment_link",
        paymentReference: "pi_3Q8x92BeaconRoof",
      },
    },
    {
      id: "REC-401",
      hash: makeReceiptHash("NDG-884|INV-4802|dispatched|2026-12-03T14:05:00Z"),
      timestamp: "2026-12-03T14:05:00Z",
      actor: "Shop Owner",
      action: "nudge_approved_dispatched",
      invoiceId: "INV-4802",
      nudgeId: "NDG-884",
      summary:
        "Owner approved & dispatched 30d SMS nudge to Beacon Ridge Townhomes (+1-512-555-0115).",
      metadata: {
        channel: "sms",
        tone: "firm_30d",
        amountCents: 1590000,
      },
    },
  ];

  return {
    records,
    nudges,
    receipts,
    invoiceSeq: 4932,
    estimateSeq: 2119,
    nudgeSeq: 904,
    receiptSeq: 406,
  };
}

const globalForRecoveryStore = globalThis as typeof globalThis & {
  __amosInvoiceRecoveryStore?: InternalStoreState;
};

function getState(): InternalStoreState {
  if (!globalForRecoveryStore.__amosInvoiceRecoveryStore) {
    globalForRecoveryStore.__amosInvoiceRecoveryStore = createSeedState();
  }
  return globalForRecoveryStore.__amosInvoiceRecoveryStore;
}

export function resetRecoveryStore(): void {
  globalForRecoveryStore.__amosInvoiceRecoveryStore = createSeedState();
}

function appendReceipt(
  state: InternalStoreState,
  input: {
    actor: string;
    action: ReceiptAction;
    invoiceId: string;
    nudgeId?: string;
    summary: string;
    metadata: Record<string, string | number | boolean>;
  }
): AuditReceipt {
  const timestamp = new Date().toISOString();
  const id = `REC-${state.receiptSeq++}`;
  const hash = makeReceiptHash(
    JSON.stringify({
      id,
      timestamp,
      actor: input.actor,
      action: input.action,
      invoiceId: input.invoiceId,
      nudgeId: input.nudgeId ?? "",
      metadata: input.metadata,
    })
  );
  const receipt: AuditReceipt = {
    id,
    hash,
    timestamp,
    actor: input.actor,
    action: input.action,
    invoiceId: input.invoiceId,
    nudgeId: input.nudgeId,
    summary: input.summary,
    metadata: input.metadata,
  };
  state.receipts.unshift(receipt);
  return receipt;
}

export function listInvoices(filters?: {
  bucket?: AgingBucket | "all";
  status?: RecordStatus | "active" | "all";
  trade?: TradeType | "all";
  search?: string;
}): RecoveryRecord[] {
  const state = getState();
  const q = filters?.search?.trim().toLowerCase() ?? "";

  return state.records.filter((rec) => {
    if (filters?.bucket && filters.bucket !== "all" && rec.bucket !== filters.bucket) {
      return false;
    }
    if (filters?.status && filters.status !== "all") {
      if (filters.status === "active") {
        if (rec.status === "recovered") return false;
      } else if (rec.status !== filters.status) {
        return false;
      }
    }
    if (filters?.trade && filters.trade !== "all" && rec.trade !== filters.trade) {
      return false;
    }
    if (q) {
      const hay = `${rec.id} ${rec.customerName} ${rec.contactName} ${rec.jobTitle} ${rec.trade}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function getRecoveryMetrics(): RecoveryMetrics {
  const state = getState();
  const buckets: Record<AgingBucket, { count: number; amountCents: number }> = {
    "15d": { count: 0, amountCents: 0 },
    "30d": { count: 0, amountCents: 0 },
    "60d+": { count: 0, amountCents: 0 },
    stale_estimate: { count: 0, amountCents: 0 },
  };

  let totalOverdueCents = 0;
  let staleEstimatesCents = 0;
  let recoveredThisMonthCents = 0;
  let overdueCount = 0;
  let staleEstimateCount = 0;
  let recoveredCount = 0;

  for (const rec of state.records) {
    if (rec.status === "recovered") {
      recoveredThisMonthCents += rec.amountCents;
      recoveredCount += 1;
      continue;
    }
    buckets[rec.bucket].count += 1;
    buckets[rec.bucket].amountCents += rec.amountCents;
    if (rec.status === "stale_estimate" || rec.bucket === "stale_estimate") {
      staleEstimatesCents += rec.amountCents;
      staleEstimateCount += 1;
    } else {
      totalOverdueCents += rec.amountCents;
      overdueCount += 1;
    }
  }

  const pendingApprovalsCount = state.nudges.filter(
    (n) => n.status === "pending_approval"
  ).length;
  const dispatchedCount = state.nudges.filter(
    (n) => n.status === "dispatched"
  ).length;

  const totalWorked = totalOverdueCents + recoveredThisMonthCents;
  const recoveryRatePct =
    totalWorked > 0
      ? Math.round((recoveredThisMonthCents / totalWorked) * 1000) / 10
      : 0;
  const starterRoiMultiple =
    recoveredThisMonthCents > 0
      ? Math.round(recoveredThisMonthCents / 9900)
      : 0;

  return {
    totalOverdueCents,
    staleEstimatesCents,
    recoveredThisMonthCents,
    pendingApprovalsCount,
    overdueCount,
    staleEstimateCount,
    recoveredCount,
    dispatchedCount,
    receiptsCount: state.receipts.length,
    recoveryRatePct,
    starterRoiMultiple,
    buckets,
  };
}

export function getStoreSnapshot(filters?: {
  bucket?: AgingBucket | "all";
  status?: RecordStatus | "active" | "all";
  trade?: TradeType | "all";
  search?: string;
}): StoreSnapshot {
  const state = getState();
  return {
    metrics: getRecoveryMetrics(),
    invoices: listInvoices(filters),
    nudges: [...state.nudges],
    receipts: [...state.receipts],
  };
}

export interface AddInvoiceInput {
  customerName: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  trade: TradeType;
  jobTitle: string;
  amountCents: number;
  daysAging: number;
  recordType?: RecordType;
  bucket?: AgingBucket;
  actor?: string;
}

export function addInvoice(input: AddInvoiceInput): {
  record: RecoveryRecord;
  receipt: AuditReceipt;
} {
  const state = getState();
  const recordType: RecordType =
    input.recordType ?? (input.bucket === "stale_estimate" ? "estimate" : "invoice");
  const bucket = deriveBucket(recordType, input.daysAging, input.bucket);
  const id =
    recordType === "estimate"
      ? `EST-${state.estimateSeq++}`
      : `INV-${state.invoiceSeq++}`;

  const now = new Date().toISOString();
  const record: RecoveryRecord = {
    id,
    recordType,
    customerName: input.customerName.trim(),
    contactName: input.contactName.trim(),
    contactEmail: input.contactEmail.trim(),
    contactPhone: input.contactPhone.trim(),
    trade: input.trade,
    jobTitle: input.jobTitle.trim(),
    amountCents: Math.round(input.amountCents),
    daysAging: Math.max(1, Math.round(input.daysAging)),
    bucket,
    status: bucket === "stale_estimate" ? "stale_estimate" : "overdue",
    paymentLink: `https://pay.amoslabs.com/${recordType === "estimate" ? "est" : "inv"}/${id}`,
    quickbooksRef: `${recordType === "estimate" ? "EST-QBO" : "QBO"}-${Math.floor(10000 + Math.random() * 89999)}`,
    createdAt: now,
  };

  state.records.unshift(record);

  const receipt = appendReceipt(state, {
    actor: input.actor ?? "Shop Owner",
    action: "invoice_created",
    invoiceId: record.id,
    summary: `Added ${recordType === "estimate" ? "stale estimate" : "overdue invoice"} ${record.id} for ${record.customerName} (${formatMoneyForMessage(record.amountCents)}, ${record.bucket}).`,
    metadata: {
      recordType: record.recordType,
      bucket: record.bucket,
      trade: record.trade,
      amountCents: record.amountCents,
    },
  });

  return { record, receipt };
}

export interface DraftNudgeInput {
  invoiceId: string;
  channel?: NudgeChannel;
  tone?: NudgeTone;
  customNote?: string;
  actor?: string;
}

export function draftRecoveryNudge(input: DraftNudgeInput): {
  nudge: RecoveryNudge;
  receipt: AuditReceipt;
} {
  const state = getState();
  const record = state.records.find((r) => r.id === input.invoiceId);
  if (!record) {
    throw new Error(`Invoice or estimate "${input.invoiceId}" not found.`);
  }
  if (record.status === "recovered") {
    throw new Error(`Record "${record.id}" is already recovered; no nudge needed.`);
  }

  const channel: NudgeChannel = input.channel ?? defaultChannelForRecord(record);
  const tone: NudgeTone = input.tone ?? defaultToneForBucket(record.bucket);
  const { subject, body } = buildNudgeCopy(record, tone, channel, input.customNote);
  const now = new Date().toISOString();

  const nudge: RecoveryNudge = {
    id: `NDG-${state.nudgeSeq++}`,
    invoiceId: record.id,
    customerName: record.customerName,
    contactName: record.contactName,
    recipient: channel === "sms" ? record.contactPhone : record.contactEmail,
    amountCents: record.amountCents,
    bucket: record.bucket,
    channel,
    tone,
    subject,
    body,
    paymentLink: record.paymentLink,
    status: "pending_approval",
    draftedBy: input.actor ?? "amos-ar-agent",
    createdAt: now,
    updatedAt: now,
  };

  state.nudges.unshift(nudge);

  const receipt = appendReceipt(state, {
    actor: nudge.draftedBy,
    action: "nudge_drafted",
    invoiceId: record.id,
    nudgeId: nudge.id,
    summary: `Drafted ${tone.replace("_", " ")} ${channel.toUpperCase()} nudge for ${record.customerName} (${formatMoneyForMessage(record.amountCents)}) — held for owner approval.`,
    metadata: {
      channel,
      tone,
      bucket: record.bucket,
      amountCents: record.amountCents,
      autonomousDispatchBlocked: true,
    },
  });

  return { nudge, receipt };
}

export function editRecoveryNudge(input: {
  nudgeId: string;
  subject?: string;
  body?: string;
  channel?: NudgeChannel;
  actor?: string;
}): { nudge: RecoveryNudge; receipt: AuditReceipt } {
  const state = getState();
  const nudge = state.nudges.find((n) => n.id === input.nudgeId);
  if (!nudge) {
    throw new Error(`Nudge "${input.nudgeId}" not found.`);
  }
  if (nudge.status !== "pending_approval") {
    throw new Error(`Nudge "${nudge.id}" is ${nudge.status} and cannot be edited.`);
  }

  const record = state.records.find((r) => r.id === nudge.invoiceId);
  if (input.channel && record) {
    nudge.channel = input.channel;
    nudge.recipient =
      input.channel === "sms" ? record.contactPhone : record.contactEmail;
  }
  if (typeof input.subject === "string" && input.subject.trim()) {
    nudge.subject = input.subject.trim();
  }
  if (typeof input.body === "string" && input.body.trim()) {
    nudge.body = input.body.trim();
  }
  nudge.updatedAt = new Date().toISOString();

  const receipt = appendReceipt(state, {
    actor: input.actor ?? "Shop Owner",
    action: "nudge_edited",
    invoiceId: nudge.invoiceId,
    nudgeId: nudge.id,
    summary: `Owner edited ${nudge.channel.toUpperCase()} draft ${nudge.id} for ${nudge.customerName} prior to dispatch.`,
    metadata: {
      channel: nudge.channel,
      tone: nudge.tone,
    },
  });

  return { nudge, receipt };
}

export function approveAndDispatchNudge(input: {
  nudgeId: string;
  approver?: string;
  editedSubject?: string;
  editedBody?: string;
}): { nudge: RecoveryNudge; receipt: AuditReceipt } {
  const state = getState();
  const nudge = state.nudges.find((n) => n.id === input.nudgeId);
  if (!nudge) {
    throw new Error(`Nudge "${input.nudgeId}" not found.`);
  }
  if (nudge.status !== "pending_approval") {
    throw new Error(`Nudge "${nudge.id}" is already ${nudge.status}.`);
  }

  if (typeof input.editedSubject === "string" && input.editedSubject.trim()) {
    nudge.subject = input.editedSubject.trim();
  }
  if (typeof input.editedBody === "string" && input.editedBody.trim()) {
    nudge.body = input.editedBody.trim();
  }

  const now = new Date().toISOString();
  const approver = input.approver?.trim() || "Shop Owner";
  nudge.status = "dispatched";
  nudge.reviewedBy = approver;
  nudge.reviewedAt = now;
  nudge.dispatchedAt = now;
  nudge.updatedAt = now;

  const record = state.records.find((r) => r.id === nudge.invoiceId);
  if (record) {
    record.lastNudgedAt = now;
  }

  const receipt = appendReceipt(state, {
    actor: approver,
    action: "nudge_approved_dispatched",
    invoiceId: nudge.invoiceId,
    nudgeId: nudge.id,
    summary: `${approver} approved & dispatched ${nudge.channel.toUpperCase()} reminder (${nudge.id}) to ${nudge.customerName} (${nudge.recipient}).`,
    metadata: {
      channel: nudge.channel,
      tone: nudge.tone,
      recipient: nudge.recipient,
      amountCents: nudge.amountCents,
      deliveryProvider: nudge.channel === "sms" ? "amos-sms-gateway" : "aws-ses",
    },
  });

  nudge.receiptHash = receipt.hash;
  return { nudge, receipt };
}

export function rejectRecoveryNudge(input: {
  nudgeId: string;
  reason?: string;
  approver?: string;
}): { nudge: RecoveryNudge; receipt: AuditReceipt } {
  const state = getState();
  const nudge = state.nudges.find((n) => n.id === input.nudgeId);
  if (!nudge) {
    throw new Error(`Nudge "${input.nudgeId}" not found.`);
  }
  if (nudge.status !== "pending_approval") {
    throw new Error(`Nudge "${nudge.id}" is already ${nudge.status}.`);
  }

  const now = new Date().toISOString();
  const approver = input.approver?.trim() || "Shop Owner";
  const reason = input.reason?.trim() || "Held by owner";
  nudge.status = "rejected";
  nudge.reviewedBy = approver;
  nudge.reviewedAt = now;
  nudge.updatedAt = now;
  nudge.rejectionReason = reason;

  const receipt = appendReceipt(state, {
    actor: approver,
    action: "nudge_rejected",
    invoiceId: nudge.invoiceId,
    nudgeId: nudge.id,
    summary: `${approver} rejected draft ${nudge.id} for ${nudge.customerName}: ${reason}.`,
    metadata: {
      channel: nudge.channel,
      reason,
    },
  });

  nudge.receiptHash = receipt.hash;
  return { nudge, receipt };
}

export function markInvoiceRecovered(input: {
  invoiceId: string;
  recoveryMethod?: RecoveryMethod;
  paymentReference?: string;
  actor?: string;
}): { record: RecoveryRecord; receipt: AuditReceipt; supersededNudges: number } {
  const state = getState();
  const record = state.records.find((r) => r.id === input.invoiceId);
  if (!record) {
    throw new Error(`Invoice or estimate "${input.invoiceId}" not found.`);
  }
  if (record.status === "recovered") {
    throw new Error(`Record "${record.id}" is already marked as recovered.`);
  }

  const now = new Date().toISOString();
  const method: RecoveryMethod =
    input.recoveryMethod ??
    (record.recordType === "estimate" ? "estimate_signed" : "stripe_payment_link");
  const ref =
    input.paymentReference?.trim() ||
    `pay_${record.id.replace(/[^a-zA-Z0-9]/g, "")}_${Date.now().toString(36)}`;

  record.status = "recovered";
  record.recoveredAt = now;
  record.recoveryMethod = method;
  record.paymentReference = ref;

  let supersededNudges = 0;
  for (const nudge of state.nudges) {
    if (nudge.invoiceId === record.id && nudge.status === "pending_approval") {
      nudge.status = "superseded";
      nudge.updatedAt = now;
      nudge.rejectionReason = "Automatically closed after payment recovery";
      supersededNudges += 1;
    }
  }

  const receipt = appendReceipt(state, {
    actor: input.actor ?? "Shop Owner",
    action: "invoice_recovered",
    invoiceId: record.id,
    summary: `Marked ${record.id} (${record.customerName}) recovered for ${formatMoneyForMessage(record.amountCents)} via ${method.replace(/_/g, " ")} (${ref}).`,
    metadata: {
      amountCents: record.amountCents,
      recoveryMethod: method,
      paymentReference: ref,
      supersededNudges,
    },
  });

  return { record, receipt, supersededNudges };
}
