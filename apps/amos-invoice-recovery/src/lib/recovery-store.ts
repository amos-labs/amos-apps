import {
  createApprovalRequest,
  createOperationReceiptV2,
  generateWithAmosQwen,
  getApprovalRequest,
  isSandboxOrgId,
  listApprovalRequests,
  listReceipts,
  persistAndEmitReceipt,
  resolveApprovalRequest,
  sha256Canonical,
  type ApprovalFeedbackSignal,
  type ApprovalPlatformOptions,
  type ApprovalRequestRecord,
  type ForwardedAuthHeaders,
  type OperationReceiptV2,
  type ResolveApprovalOptions,
} from "@amos/app-sdk";
import { APP_SLUG, DEMO_ORG_ID, ensureAppSchema, getDb } from "./amos.ts";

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
  platformInboxId?: string | null;
  initialSubject?: string;
  initialBody?: string;
  wasEdited?: boolean;
}

export interface AuditReceipt {
  id: string;
  hash: string;
  receiptVersion?: "2";
  derivedVerdict?: "verified" | "failed";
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
  orgId: string;
  storageMode: "postgres" | "file-dev";
  metrics: RecoveryMetrics;
  invoices: RecoveryRecord[];
  nudges: RecoveryNudge[];
  receipts: AuditReceipt[];
}

interface OrgCounters {
  invoiceSeq: number;
  estimateSeq: number;
  nudgeSeq: number;
}

interface NudgeApprovalPayload {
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
  draftedBy: string;
}

const RECORDS_COLLECTION = "recovery_records";
const META_COLLECTION = "recovery_meta";
const COUNTERS_KEY = "counters";
const SEEDED_KEY = "seeded";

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

  const subject = `Crew slot open for your estimate ${record.id} (${record.jobTitle})`;
  const body =
    channel === "sms"
      ? `Hi ${firstName}, we have a crew slot opening next week for ${record.jobTitle} (${amount}). Want us to lock in material pricing and get ${record.customerName} on the schedule? Approve estimate ${record.id} here: ${record.paymentLink}${noteSuffix}`
      : `Hi ${firstName},\n\nChecking back in on estimate ${record.id} (${amount}) for ${record.jobTitle} at ${record.customerName}.\n\nWe have an installation window opening next week and can still honor current supplier material pricing if you'd like to lock the slot. You can review and sign digitally here:\n${record.paymentLink}${noteSuffix ? `\n\n${customNote?.trim()}` : ""}\n\nHappy to adjust scope or walk through options on a quick call.\n\nBest,\nEstimating & Operations Desk`;
  return { subject, body };
}

function createDemoSeedRecords(): {
  records: RecoveryRecord[];
  counters: OrgCounters;
} {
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

  return {
    records,
    counters: {
      invoiceSeq: 4932,
      estimateSeq: 2119,
      nudgeSeq: 904,
    },
  };
}

function toRecoveryNudge(record: ApprovalRequestRecord): RecoveryNudge {
  const payload = (record.payload ?? {}) as Partial<NudgeApprovalPayload>;
  const isSuperseded =
    record.status === "denied" &&
    Boolean(record.decision_rationale?.includes("Automatically closed after payment recovery"));
  const status: NudgeStatus =
    record.status === "approved"
      ? "dispatched"
      : isSuperseded
        ? "superseded"
        : record.status === "denied" ||
            record.status === "cancelled" ||
            record.status === "expired"
          ? "rejected"
          : "pending_approval";

  return {
    id: record.id,
    invoiceId: payload.invoiceId ?? record.target_ref ?? "INV-UNKNOWN",
    customerName: payload.customerName ?? "Customer",
    contactName: payload.contactName ?? "Contact",
    recipient: payload.recipient ?? "",
    amountCents: typeof payload.amountCents === "number" ? payload.amountCents : 0,
    bucket: payload.bucket ?? "30d",
    channel: payload.channel === "email" ? "email" : "sms",
    tone: payload.tone ?? "firm_30d",
    subject: payload.subject ?? record.title,
    body: payload.body ?? record.summary,
    paymentLink: payload.paymentLink ?? "",
    status,
    draftedBy: payload.draftedBy ?? record.requested_by,
    createdAt: record.created_at,
    updatedAt: record.updated_at,
    reviewedBy: record.decision_actor ?? undefined,
    reviewedAt: record.decision_at ?? undefined,
    dispatchedAt: status === "dispatched" ? record.decision_at ?? undefined : undefined,
    rejectionReason:
      status === "rejected" || status === "superseded"
        ? record.decision_rationale ?? undefined
        : undefined,
    receiptHash: record.receipt_id
      ? `rcpt_${record.payload_digest.replace(/^sha256:/, "").slice(0, 16)}`
      : undefined,
    platformInboxId: record.platform_inbox_id,
    initialSubject:
      typeof (record.initial_payload as Partial<NudgeApprovalPayload> | undefined)?.subject ===
      "string"
        ? (record.initial_payload as Partial<NudgeApprovalPayload>).subject
        : payload.subject ?? record.title,
    initialBody:
      typeof (record.initial_payload as Partial<NudgeApprovalPayload> | undefined)?.body ===
      "string"
        ? (record.initial_payload as Partial<NudgeApprovalPayload>).body
        : payload.body ?? record.summary,
    wasEdited: Boolean(record.was_edited),
  };
}

function mapOperationToReceiptAction(operation: string): ReceiptAction {
  if (operation === "invoice.created" || operation === "invoice_created") {
    return "invoice_created";
  }
  if (operation === "invoice.recovered" || operation === "invoice_recovered" || operation === "mcp.tools.call.mark_invoice_recovered") {
    return "invoice_recovered";
  }
  if (operation === "nudge.edited" || operation === "nudge_edited") {
    return "nudge_edited";
  }
  if (operation === "approval.approved" || operation === "nudge_approved_dispatched") {
    return "nudge_approved_dispatched";
  }
  if (operation === "approval.denied" || operation === "nudge_rejected") {
    return "nudge_rejected";
  }
  return "nudge_drafted";
}

export function toAuditReceipt(receipt: OperationReceiptV2): AuditReceipt {
  const meta = (receipt.metadata ?? {}) as Record<string, unknown>;
  const safeMeta: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
      safeMeta[k] = v;
    }
  }

  return {
    id: receipt.receipt_id,
    hash: `rcpt_${receipt.receipt_hash.slice(0, 16)}`,
    receiptVersion: receipt.receipt_version,
    derivedVerdict: receipt.derived_verdict,
    timestamp: receipt.created_at,
    actor: receipt.actor,
    action: mapOperationToReceiptAction(receipt.operation),
    invoiceId:
      typeof meta.invoiceId === "string"
        ? meta.invoiceId
        : typeof meta.target_ref === "string"
          ? meta.target_ref
          : receipt.receipt_id,
    nudgeId: typeof meta.nudgeId === "string" ? meta.nudgeId : undefined,
    summary: receipt.result_summary ?? receipt.intent.summary,
    metadata: safeMeta,
  };
}

async function ensureOrgInitialized(orgId: string): Promise<void> {
  await ensureAppSchema();
  const db = getDb();

  const alreadySeeded = await db.withOrg(orgId, async (ctx) => {
    const marker = await ctx.getRecord<{ seeded: boolean }>(META_COLLECTION, SEEDED_KEY);
    return Boolean(marker?.seeded);
  });
  if (alreadySeeded) return;

  if (orgId !== DEMO_ORG_ID && !isSandboxOrgId(orgId)) {
    await db.withOrg(orgId, async (ctx) => {
      const existing = await ctx.getRecord<OrgCounters>(META_COLLECTION, COUNTERS_KEY);
      if (!existing) {
        await ctx.putRecord<OrgCounters>(META_COLLECTION, COUNTERS_KEY, {
          invoiceSeq: 5001,
          estimateSeq: 2201,
          nudgeSeq: 1001,
        });
      }
      await ctx.putRecord(META_COLLECTION, SEEDED_KEY, { seeded: true });
    });
    return;
  }

  const { records, counters } = createDemoSeedRecords();
  const noForwardOpts: ApprovalPlatformOptions = {
    platformUrl: "",
    platformApiKey: "",
    receiptOptions: { platformUrl: "", platformApiKey: "" },
  };

  await db.withOrg(orgId, async (ctx) => {
    const marker = await ctx.getRecord<{ seeded: boolean }>(META_COLLECTION, SEEDED_KEY);
    if (marker?.seeded) return;
    for (const rec of records) {
      await ctx.putRecord(RECORDS_COLLECTION, rec.id, rec);
    }
    await ctx.putRecord<OrgCounters>(META_COLLECTION, COUNTERS_KEY, counters);
    await ctx.putRecord(META_COLLECTION, SEEDED_KEY, { seeded: true });
  });

  const existingApprovals = await listApprovalRequests(db, orgId, { limit: 10 });
  if (existingApprovals.length === 0) {
    const seedSpecs: Array<{
      id: string;
      invoiceId: string;
      channel: NudgeChannel;
      tone: NudgeTone;
      actionType: string;
      approve?: boolean;
    }> = [
      {
        id: "NDG-903",
        invoiceId: "INV-4821",
        channel: "email",
        tone: "escalation_60d",
        actionType: "payment_escalation",
      },
      {
        id: "NDG-902",
        invoiceId: "INV-4874",
        channel: "sms",
        tone: "firm_30d",
        actionType: "send_sms_reminder",
      },
      {
        id: "NDG-901",
        invoiceId: "INV-4912",
        channel: "sms",
        tone: "polite_15d",
        actionType: "send_sms_reminder",
      },
      {
        id: "NDG-884",
        invoiceId: "INV-4802",
        channel: "sms",
        tone: "firm_30d",
        actionType: "send_sms_reminder",
        approve: true,
      },
      {
        id: "NDG-879",
        invoiceId: "INV-4815",
        channel: "email",
        tone: "polite_15d",
        actionType: "send_email_reminder",
        approve: true,
      },
    ];

    for (const spec of seedSpecs) {
      const rec = records.find((r) => r.id === spec.invoiceId)!;
      const copy = buildNudgeCopy(rec, spec.tone, spec.channel);
      const recipient = spec.channel === "sms" ? rec.contactPhone : rec.contactEmail;
      await createApprovalRequest(
        db,
        {
          id: spec.id,
          orgId,
          appSlug: APP_SLUG,
          title: copy.subject,
          summary: `${spec.tone.replace("_", " ")} ${spec.channel.toUpperCase()} nudge for ${rec.customerName} (${formatMoneyForMessage(rec.amountCents)}) awaiting owner approval.`,
          actionType: spec.actionType,
          requestedBy: "amos-ar-agent",
          targetRef: rec.id,
          guardrails: ["owner_approval_gate", "no_auto_external_dispatch"],
          payload: {
            invoiceId: rec.id,
            customerName: rec.customerName,
            contactName: rec.contactName,
            recipient,
            amountCents: rec.amountCents,
            bucket: rec.bucket,
            channel: spec.channel,
            tone: spec.tone,
            subject: copy.subject,
            body: copy.body,
            paymentLink: rec.paymentLink,
            draftedBy: "amos-ar-agent",
          } satisfies NudgeApprovalPayload,
        },
        noForwardOpts
      );

      if (spec.approve) {
        await resolveApprovalRequest(
          db,
          spec.id,
          "approved",
          "Shop Owner",
          "Owner verified customer balance and payment link.",
          { orgId, ...noForwardOpts }
        );
      }
    }
  }

  const rcptPrefix = orgId === DEMO_ORG_ID ? "rcpt_seed" : `rcpt_${orgId}_seed`;
  const seedReceipts = [
    createOperationReceiptV2({
      receiptId: `${rcptPrefix}_403`,
      orgId,
      actor: "stripe-qbo-sync",
      operation: "invoice.recovered",
      intent: {
        summary: "Mark INV-4815 recovered ($12,550 via ACH transfer)",
        scope_classification: "data_modifying",
      },
      guardrails: ["org_scoped_persistence"],
      validation: [{ id: "payment_recorded", status: "passed", detail: "ach_7720SummitCold" }],
      inputs: { invoiceId: "INV-4815", recoveryMethod: "ach_transfer" },
      outputs: { status: "recovered", amountCents: 1255000 },
      resultSummary:
        "Recovered $12,550 from Summit Cold Storage via ACH transfer (ach_7720SummitCold).",
      metadata: {
        invoiceId: "INV-4815",
        amountCents: 1255000,
        recoveryMethod: "ach_transfer",
        paymentReference: "ach_7720SummitCold",
      },
      createdAt: "2026-12-06T11:10:00Z",
    }),
    createOperationReceiptV2({
      receiptId: `${rcptPrefix}_402`,
      orgId,
      actor: "stripe-qbo-sync",
      operation: "invoice.recovered",
      intent: {
        summary: "Mark INV-4802 recovered ($15,900 via Stripe payment link)",
        scope_classification: "data_modifying",
      },
      guardrails: ["org_scoped_persistence"],
      validation: [{ id: "payment_recorded", status: "passed", detail: "pi_3Q8x92BeaconRoof" }],
      inputs: { invoiceId: "INV-4802", recoveryMethod: "stripe_payment_link" },
      outputs: { status: "recovered", amountCents: 1590000 },
      resultSummary:
        "Recovered $15,900 from Beacon Ridge Townhomes via Stripe payment link (pi_3Q8x92BeaconRoof).",
      metadata: {
        invoiceId: "INV-4802",
        amountCents: 1590000,
        recoveryMethod: "stripe_payment_link",
        paymentReference: "pi_3Q8x92BeaconRoof",
      },
      createdAt: "2026-12-04T16:22:00Z",
    }),
  ];

  for (const rcpt of seedReceipts) {
    await persistAndEmitReceipt(db, rcpt, { platformUrl: "", platformApiKey: "" });
  }
}

async function allocateSeq(
  orgId: string,
  field: keyof OrgCounters
): Promise<number> {
  const db = getDb();
  return db.withOrg(orgId, async (ctx) => {
    const counters =
      (await ctx.getRecord<OrgCounters>(META_COLLECTION, COUNTERS_KEY)) ?? {
        invoiceSeq: 5001,
        estimateSeq: 2201,
        nudgeSeq: 1001,
      };
    const val = counters[field];
    counters[field] = val + 1;
    await ctx.putRecord(META_COLLECTION, COUNTERS_KEY, counters);
    return val;
  });
}

async function listOrgRecords(orgId: string): Promise<RecoveryRecord[]> {
  await ensureOrgInitialized(orgId);
  const db = getDb();
  const rows = await db.withOrg(orgId, (ctx) =>
    ctx.listRecords<RecoveryRecord>(RECORDS_COLLECTION, { limit: 500 })
  );
  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return rows;
}

export async function listInvoices(
  orgId = DEMO_ORG_ID,
  filters?: {
    bucket?: AgingBucket | "all";
    status?: RecordStatus | "active" | "all";
    trade?: TradeType | "all";
    search?: string;
  }
): Promise<RecoveryRecord[]> {
  const records = await listOrgRecords(orgId);
  const q = filters?.search?.trim().toLowerCase() ?? "";

  return records.filter((rec) => {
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

function computeRecoveryMetrics(
  records: RecoveryRecord[],
  nudges: RecoveryNudge[],
  receiptsCount: number
): RecoveryMetrics {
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

  for (const rec of records) {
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

  const pendingApprovalsCount = nudges.filter(
    (n) => n.status === "pending_approval"
  ).length;
  const dispatchedCount = nudges.filter((n) => n.status === "dispatched").length;

  const totalWorked = totalOverdueCents + recoveredThisMonthCents;
  const recoveryRatePct =
    totalWorked > 0
      ? Math.round((recoveredThisMonthCents / totalWorked) * 1000) / 10
      : 0;
  const starterRoiMultiple =
    recoveredThisMonthCents > 0 ? Math.round(recoveredThisMonthCents / 9900) : 0;

  return {
    totalOverdueCents,
    staleEstimatesCents,
    recoveredThisMonthCents,
    pendingApprovalsCount,
    overdueCount,
    staleEstimateCount,
    recoveredCount,
    dispatchedCount,
    receiptsCount,
    recoveryRatePct,
    starterRoiMultiple,
    buckets,
  };
}

export async function getRecoveryMetrics(
  orgId = DEMO_ORG_ID
): Promise<RecoveryMetrics> {
  await ensureOrgInitialized(orgId);
  const db = getDb();
  const [records, rawApprovals, rawReceipts] = await Promise.all([
    listOrgRecords(orgId),
    listApprovalRequests(db, orgId, { limit: 200 }),
    listReceipts(db, orgId, { limit: 200 }),
  ]);
  const nudges = rawApprovals.map(toRecoveryNudge);
  return computeRecoveryMetrics(records, nudges, rawReceipts.length);
}

export async function getStoreSnapshot(
  orgId = DEMO_ORG_ID,
  filters?: {
    bucket?: AgingBucket | "all";
    status?: RecordStatus | "active" | "all";
    trade?: TradeType | "all";
    search?: string;
  }
): Promise<StoreSnapshot> {
  await ensureOrgInitialized(orgId);
  const db = getDb();

  const [allRecords, filteredRecords, rawApprovals, rawReceipts] =
    await Promise.all([
      listOrgRecords(orgId),
      listInvoices(orgId, filters),
      listApprovalRequests(db, orgId, { limit: 200 }),
      listReceipts(db, orgId, { limit: 100 }),
    ]);

  const nudges = rawApprovals.map(toRecoveryNudge);
  const receipts = rawReceipts.map(toAuditReceipt);

  return {
    orgId,
    storageMode: db.storageMode,
    metrics: computeRecoveryMetrics(allRecords, nudges, receipts.length),
    invoices: filteredRecords,
    nudges,
    receipts,
  };
}

export interface AddInvoiceInput {
  orgId?: string;
  tenantId?: string;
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

export async function addInvoice(input: AddInvoiceInput): Promise<{
  record: RecoveryRecord;
  receipt: AuditReceipt;
  operationReceipt: OperationReceiptV2;
}> {
  const orgId = input.orgId ?? DEMO_ORG_ID;
  await ensureOrgInitialized(orgId);
  const db = getDb();

  const recordType: RecordType =
    input.recordType ?? (input.bucket === "stale_estimate" ? "estimate" : "invoice");
  const bucket = deriveBucket(recordType, input.daysAging, input.bucket);
  const seq = await allocateSeq(
    orgId,
    recordType === "estimate" ? "estimateSeq" : "invoiceSeq"
  );
  const id = recordType === "estimate" ? `EST-${seq}` : `INV-${seq}`;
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

  await db.withOrg(orgId, (ctx) => ctx.putRecord(RECORDS_COLLECTION, record.id, record));

  const actor = input.actor?.trim() || "Shop Owner";
  const operationReceipt = createOperationReceiptV2({
    orgId,
    tenantId: input.tenantId ?? orgId,
    actor,
    operation: "invoice.created",
    intent: {
      summary: `Add ${recordType} ${record.id} for ${record.customerName} (${formatMoneyForMessage(record.amountCents)})`,
      scope_classification: "data_modifying",
    },
    guardrails: ["org_scoped_persistence"],
    validation: [
      {
        id: "record_persisted",
        status: "passed",
        detail: `Persisted ${record.id} in ${db.storageMode}`,
      },
    ],
    inputs: {
      customerName: record.customerName,
      trade: record.trade,
      amountCents: record.amountCents,
      daysAging: record.daysAging,
    },
    outputs: {
      invoiceId: record.id,
      bucket: record.bucket,
      status: record.status,
    },
    resultSummary: `Added ${recordType === "estimate" ? "stale estimate" : "overdue invoice"} ${record.id} for ${record.customerName} (${formatMoneyForMessage(record.amountCents)}, ${record.bucket}).`,
    metadata: {
      invoiceId: record.id,
      recordType: record.recordType,
      bucket: record.bucket,
      trade: record.trade,
      amountCents: record.amountCents,
    },
    createdAt: now,
  });

  await persistAndEmitReceipt(db, operationReceipt);

  return {
    record,
    receipt: toAuditReceipt(operationReceipt),
    operationReceipt,
  };
}

export interface DraftNudgeInput {
  orgId?: string;
  tenantId?: string;
  invoiceId: string;
  channel?: NudgeChannel;
  tone?: NudgeTone;
  customNote?: string;
  actor?: string;
  authHeaders?: ForwardedAuthHeaders;
  approvalOptions?: ApprovalPlatformOptions;
}

export async function draftRecoveryNudge(input: DraftNudgeInput): Promise<{
  nudge: RecoveryNudge;
  approvalRecord: ApprovalRequestRecord;
  receipt: AuditReceipt;
  operationReceipt: OperationReceiptV2;
  forwarded: boolean;
}> {
  const orgId = input.orgId ?? DEMO_ORG_ID;
  await ensureOrgInitialized(orgId);
  const db = getDb();

  const record = await db.withOrg(orgId, (ctx) =>
    ctx.getRecord<RecoveryRecord>(RECORDS_COLLECTION, input.invoiceId)
  );
  if (!record) {
    throw new Error(`Invoice or estimate "${input.invoiceId}" not found.`);
  }
  if (record.status === "recovered") {
    throw new Error(`Record "${record.id}" is already recovered; no nudge needed.`);
  }

  const channel: NudgeChannel = input.channel ?? defaultChannelForRecord(record);
  const tone: NudgeTone = input.tone ?? defaultToneForBucket(record.bucket);
  const deterministicCopy = buildNudgeCopy(record, tone, channel, input.customNote);
  const qwenDraft = await generateWithAmosQwen({
    appSlug: APP_SLUG,
    taskFamily: `${APP_SLUG}.nudge_${tone}`,
    systemPrompt:
      "You are an accounts-receivable assistant for a field-service contractor shop. Draft a clear, professional payment reminder or stale estimate follow-up matching the requested channel (sms or email) and aging tone. Always preserve the exact dollar amount, invoice/estimate ID, and hosted payment link.",
    userPrompt: [
      `Record ID: ${record.id} (${record.recordType})`,
      `Customer: ${record.customerName} (${record.contactName})`,
      `Trade & Job: ${record.trade} — ${record.jobTitle}`,
      `Amount: ${formatMoneyForMessage(record.amountCents)}`,
      `Days Aging: ${record.daysAging} (${record.bucket})`,
      `Channel: ${channel.toUpperCase()} | Tone: ${tone}`,
      `Payment Link: ${record.paymentLink}`,
      input.customNote ? `Owner Note: ${input.customNote}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    authHeaders: input.authHeaders,
    fallback: () => deterministicCopy.body,
  });
  const subject = deterministicCopy.subject;
  const body = qwenDraft.output;
  const seq = await allocateSeq(orgId, "nudgeSeq");
  const nudgeId = `NDG-${seq}`;
  const draftedBy = input.actor?.trim() || "amos-ar-agent";
  const recipient = channel === "sms" ? record.contactPhone : record.contactEmail;
  const actionType =
    tone === "escalation_60d"
      ? "payment_escalation"
      : channel === "email"
        ? "send_email_reminder"
        : "send_sms_reminder";

  const payload: NudgeApprovalPayload = {
    invoiceId: record.id,
    customerName: record.customerName,
    contactName: record.contactName,
    recipient,
    amountCents: record.amountCents,
    bucket: record.bucket,
    channel,
    tone,
    subject,
    body,
    paymentLink: record.paymentLink,
    draftedBy,
  };

  const created = await createApprovalRequest(
    db,
    {
      id: nudgeId,
      orgId,
      tenantId: input.tenantId ?? orgId,
      appSlug: APP_SLUG,
      title: subject,
      summary: `Drafted ${tone.replace("_", " ")} ${channel.toUpperCase()} nudge for ${record.customerName} (${formatMoneyForMessage(record.amountCents)}) — held for owner approval.`,
      actionType,
      scopeClassification: "data_modifying",
      requestedBy: draftedBy,
      targetRef: record.id,
      citedProcedures: qwenDraft.citedProcedures,
      guardrails: ["owner_approval_gate", "no_auto_external_dispatch"],
      payload: payload as unknown as Record<string, unknown>,
    },
    input.approvalOptions
  );

  return {
    nudge: toRecoveryNudge(created.approval),
    approvalRecord: created.approval,
    receipt: {
      ...toAuditReceipt(created.receipt),
      action: "nudge_drafted",
      invoiceId: record.id,
      nudgeId: created.approval.id,
      summary: `Drafted ${tone.replace("_", " ")} ${channel.toUpperCase()} nudge for ${record.customerName} (${formatMoneyForMessage(record.amountCents)}) — held for owner approval.`,
      metadata: {
        channel,
        tone,
        bucket: record.bucket,
        amountCents: record.amountCents,
        autonomousDispatchBlocked: true,
      },
    },
    operationReceipt: created.receipt,
    forwarded: created.forwarded,
  };
}

async function updatePendingApprovalPayload(
  orgId: string,
  approval: ApprovalRequestRecord,
  updatedPayload: NudgeApprovalPayload
): Promise<ApprovalRequestRecord> {
  const db = getDb();
  const now = new Date().toISOString();
  const payloadDigest = `sha256:${sha256Canonical(updatedPayload)}`;
  const updatedRecord: ApprovalRequestRecord = {
    ...approval,
    title: updatedPayload.subject,
    payload: updatedPayload as unknown as Record<string, unknown>,
    payload_digest: payloadDigest,
    updated_at: now,
  };

  await db.withOrg(orgId, async (ctx) => {
    if (ctx.storageMode === "postgres") {
      await ctx.query(
        `UPDATE amos_approval_queue
         SET title = $1, payload = $2::jsonb, payload_digest = $3, updated_at = $4
         WHERE id = $5 AND org_id = $6 AND status = 'pending'`,
        [
          updatedRecord.title,
          JSON.stringify(updatedRecord.payload),
          updatedRecord.payload_digest,
          updatedRecord.updated_at,
          updatedRecord.id,
          orgId,
        ]
      );
    } else {
      await ctx.putRecord("amos_approval_queue", updatedRecord.id, updatedRecord);
    }
  });

  return updatedRecord;
}

export async function editRecoveryNudge(input: {
  orgId?: string;
  tenantId?: string;
  nudgeId: string;
  subject?: string;
  body?: string;
  channel?: NudgeChannel;
  actor?: string;
}): Promise<{
  nudge: RecoveryNudge;
  receipt: AuditReceipt;
  operationReceipt: OperationReceiptV2;
}> {
  const orgId = input.orgId ?? DEMO_ORG_ID;
  await ensureOrgInitialized(orgId);
  const db = getDb();

  const existing = await getApprovalRequest(db, orgId, input.nudgeId);
  if (!existing) {
    throw new Error(`Nudge "${input.nudgeId}" not found.`);
  }
  if (existing.status !== "pending") {
    throw new Error(`Nudge "${existing.id}" is ${existing.status} and cannot be edited.`);
  }

  const currentPayload = existing.payload as unknown as NudgeApprovalPayload;
  const record = await db.withOrg(orgId, (ctx) =>
    ctx.getRecord<RecoveryRecord>(RECORDS_COLLECTION, currentPayload.invoiceId)
  );

  const nextChannel = input.channel ?? currentPayload.channel;
  const nextRecipient =
    input.channel && record
      ? input.channel === "sms"
        ? record.contactPhone
        : record.contactEmail
      : currentPayload.recipient;

  const updatedPayload: NudgeApprovalPayload = {
    ...currentPayload,
    channel: nextChannel,
    recipient: nextRecipient,
    subject:
      typeof input.subject === "string" && input.subject.trim()
        ? input.subject.trim()
        : currentPayload.subject,
    body:
      typeof input.body === "string" && input.body.trim()
        ? input.body.trim()
        : currentPayload.body,
  };

  const updatedApproval = await updatePendingApprovalPayload(
    orgId,
    existing,
    updatedPayload
  );

  const actor = input.actor?.trim() || "Shop Owner";
  const operationReceipt = createOperationReceiptV2({
    orgId,
    tenantId: input.tenantId ?? orgId,
    actor,
    operation: "nudge.edited",
    intent: {
      summary: `Owner edited ${updatedPayload.channel.toUpperCase()} draft ${existing.id} for ${updatedPayload.customerName}`,
      scope_classification: "data_modifying",
    },
    guardrails: ["owner_approval_gate", "payload_integrity_updated"],
    validation: [
      {
        id: "draft_updated",
        status: "passed",
        detail: `Updated pending approval ${existing.id}`,
      },
    ],
    inputs: { nudgeId: existing.id, channel: updatedPayload.channel },
    outputs: { payloadDigest: updatedApproval.payload_digest },
    resultSummary: `Owner edited ${updatedPayload.channel.toUpperCase()} draft ${existing.id} for ${updatedPayload.customerName} prior to dispatch.`,
    metadata: {
      invoiceId: updatedPayload.invoiceId,
      nudgeId: existing.id,
      channel: updatedPayload.channel,
      tone: updatedPayload.tone,
    },
  });

  await persistAndEmitReceipt(db, operationReceipt);

  return {
    nudge: toRecoveryNudge(updatedApproval),
    receipt: toAuditReceipt(operationReceipt),
    operationReceipt,
  };
}

export async function approveAndDispatchNudge(input: {
  orgId?: string;
  nudgeId: string;
  approver?: string;
  rationale?: string;
  editedPayload?: Record<string, unknown>;
  editedSubject?: string;
  editedBody?: string;
  authHeaders?: ForwardedAuthHeaders;
  approvalOptions?: ResolveApprovalOptions;
}): Promise<{
  nudge: RecoveryNudge;
  approvalRecord: ApprovalRequestRecord;
  receipt: AuditReceipt;
  operationReceipt: OperationReceiptV2;
  feedbackSignal: ApprovalFeedbackSignal;
  wasEdited: boolean;
  forwarded: boolean;
}> {
  const orgId = input.orgId ?? DEMO_ORG_ID;
  await ensureOrgInitialized(orgId);
  const db = getDb();

  const existing = await getApprovalRequest(db, orgId, input.nudgeId);
  if (!existing) {
    throw new Error(`Nudge "${input.nudgeId}" not found.`);
  }
  if (existing.status !== "pending") {
    throw new Error(`Nudge "${existing.id}" is already ${existing.status}.`);
  }

  const currentPayload = existing.payload as unknown as NudgeApprovalPayload;
  const candidatePayload: Record<string, unknown> = {
    ...currentPayload,
    ...(input.editedPayload ?? {}),
    ...(typeof input.editedSubject === "string" && input.editedSubject.trim()
      ? { subject: input.editedSubject.trim() }
      : {}),
    ...(typeof input.editedBody === "string" && input.editedBody.trim()
      ? { body: input.editedBody.trim() }
      : {}),
  };

  const approver = input.approver?.trim() || "Shop Owner";
  const rationale =
    input.rationale?.trim() || "Owner reviewed copy, amount, and payment link for dispatch.";

  const resolved = await resolveApprovalRequest(
    db,
    existing.id,
    "approved",
    approver,
    rationale,
    {
      orgId,
      editedPayload: candidatePayload,
      authHeaders: input.authHeaders,
      ...(input.approvalOptions ?? {}),
    }
  );

  const nudge = toRecoveryNudge(resolved.approval);
  const now = resolved.approval.decision_at ?? new Date().toISOString();

  await db.withOrg(orgId, async (ctx) => {
    const rec = await ctx.getRecord<RecoveryRecord>(RECORDS_COLLECTION, nudge.invoiceId);
    if (rec) {
      rec.lastNudgedAt = now;
      await ctx.putRecord(RECORDS_COLLECTION, rec.id, rec);
    }
  });

  const auditReceipt: AuditReceipt = {
    ...toAuditReceipt(resolved.receipt),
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
  };
  nudge.receiptHash = auditReceipt.hash;

  return {
    nudge,
    approvalRecord: resolved.approval,
    receipt: auditReceipt,
    operationReceipt: resolved.receipt,
    feedbackSignal: resolved.feedbackSignal,
    wasEdited: resolved.wasEdited,
    forwarded: resolved.forwarded,
  };
}

export async function rejectRecoveryNudge(input: {
  orgId?: string;
  nudgeId: string;
  reason?: string;
  approver?: string;
  authHeaders?: ForwardedAuthHeaders;
  approvalOptions?: ResolveApprovalOptions;
}): Promise<{
  nudge: RecoveryNudge;
  approvalRecord: ApprovalRequestRecord;
  receipt: AuditReceipt;
  operationReceipt: OperationReceiptV2;
  feedbackSignal: ApprovalFeedbackSignal;
  forwarded: boolean;
}> {
  const orgId = input.orgId ?? DEMO_ORG_ID;
  await ensureOrgInitialized(orgId);
  const db = getDb();

  const approver = input.approver?.trim() || "Shop Owner";
  const reason = input.reason?.trim() || "Held by owner";

  const resolved = await resolveApprovalRequest(
    db,
    input.nudgeId,
    "denied",
    approver,
    reason,
    { orgId, authHeaders: input.authHeaders, ...(input.approvalOptions ?? {}) }
  );

  const nudge = toRecoveryNudge(resolved.approval);
  const auditReceipt: AuditReceipt = {
    ...toAuditReceipt(resolved.receipt),
    action: "nudge_rejected",
    invoiceId: nudge.invoiceId,
    nudgeId: nudge.id,
    summary: `${approver} rejected draft ${nudge.id} for ${nudge.customerName}: ${reason}.`,
    metadata: {
      channel: nudge.channel,
      reason,
    },
  };
  nudge.receiptHash = auditReceipt.hash;

  return {
    nudge,
    approvalRecord: resolved.approval,
    receipt: auditReceipt,
    operationReceipt: resolved.receipt,
    feedbackSignal: resolved.feedbackSignal,
    forwarded: resolved.forwarded,
  };
}

export async function markInvoiceRecovered(input: {
  orgId?: string;
  tenantId?: string;
  invoiceId: string;
  recoveryMethod?: RecoveryMethod;
  paymentReference?: string;
  actor?: string;
  approvalOptions?: ApprovalPlatformOptions;
}): Promise<{
  record: RecoveryRecord;
  receipt: AuditReceipt;
  operationReceipt: OperationReceiptV2;
  supersededNudges: number;
}> {
  const orgId = input.orgId ?? DEMO_ORG_ID;
  await ensureOrgInitialized(orgId);
  const db = getDb();

  const record = await db.withOrg(orgId, (ctx) =>
    ctx.getRecord<RecoveryRecord>(RECORDS_COLLECTION, input.invoiceId)
  );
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
  const actor = input.actor?.trim() || "Shop Owner";

  record.status = "recovered";
  record.recoveredAt = now;
  record.recoveryMethod = method;
  record.paymentReference = ref;

  await db.withOrg(orgId, (ctx) => ctx.putRecord(RECORDS_COLLECTION, record.id, record));

  // Automatically close any pending approval nudges for this invoice so Portfolio Inbox never dispatches stale reminders
  const pendingApprovals = await listApprovalRequests(db, orgId, {
    status: "pending",
    limit: 200,
  });
  let supersededNudges = 0;
  for (const appr of pendingApprovals) {
    if (appr.target_ref === record.id) {
      await resolveApprovalRequest(
        db,
        appr.id,
        "denied",
        actor,
        "Automatically closed after payment recovery",
        { orgId, ...(input.approvalOptions ?? {}) }
      );
      supersededNudges += 1;
    }
  }

  const operationReceipt = createOperationReceiptV2({
    orgId,
    tenantId: input.tenantId ?? orgId,
    actor,
    operation: "invoice.recovered",
    intent: {
      summary: `Mark ${record.id} (${record.customerName}) recovered for ${formatMoneyForMessage(record.amountCents)}`,
      scope_classification: "data_modifying",
    },
    guardrails: ["org_scoped_persistence", "auto_supersede_pending_nudges"],
    validation: [
      {
        id: "recovery_recorded",
        status: "passed",
        detail: `method=${method}; ref=${ref}; supersededNudges=${supersededNudges}`,
      },
    ],
    inputs: {
      invoiceId: record.id,
      recoveryMethod: method,
      paymentReference: ref,
    },
    outputs: {
      status: "recovered",
      amountCents: record.amountCents,
      supersededNudges,
    },
    resultSummary: `Marked ${record.id} (${record.customerName}) recovered for ${formatMoneyForMessage(record.amountCents)} via ${method.replace(/_/g, " ")} (${ref}).`,
    metadata: {
      invoiceId: record.id,
      amountCents: record.amountCents,
      recoveryMethod: method,
      paymentReference: ref,
      supersededNudges,
    },
    createdAt: now,
  });

  await persistAndEmitReceipt(db, operationReceipt);

  return {
    record,
    receipt: toAuditReceipt(operationReceipt),
    operationReceipt,
    supersededNudges,
  };
}
