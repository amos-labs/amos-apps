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
  type ApprovalDecisionInput,
  type ApprovalRequestRecord,
  type ForwardedAuthHeaders,
  type OperationReceiptV2,
  type ResolveApprovalResult,
} from "@amos/app-sdk";
import { APP_SLUG, ensureAppSchema, getDb } from "./amos.ts";
import type {
  ApprovalDraft,
  Channel,
  MondayScorecard,
  Opportunity,
  OpportunityStatus,
  OpportunityType,
  ReceiptLogEntry,
  WinbackSnapshot,
} from "./types.ts";

export interface OrgOperationContext {
  orgId: string;
  tenantId?: string;
  actor?: string;
  authHeaders?: ForwardedAuthHeaders;
}

interface OrgMeta {
  initialized: boolean;
  sequence: number;
}

const COLLECTION_META = "winback_meta";
const COLLECTION_OPPORTUNITIES = "winback_opportunities";
const COLLECTION_DRAFTS = "winback_drafts";
const COLLECTION_RECEIPT_LOG = "winback_receipt_log";

const DEFAULT_REVIEW_URLS: Record<string, string> = {
  "Apex Roofing — North Dallas": "https://g.page/r/apex-roofing-north-dallas/review",
  "BrightSmile Dental — Austin": "https://g.page/r/brightsmile-dental-austin/review",
  "Summit HVAC — Plano": "https://g.page/r/summit-hvac-plano/review",
  "Lumina MedSpa — Frisco": "https://g.page/r/lumina-medspa-frisco/review",
};

function buildSeedFixtures(): {
  opportunities: Opportunity[];
  drafts: ApprovalDraft[];
  receipts: ReceiptLogEntry[];
} {
  const opportunities: Opportunity[] = [
    {
      id: "opp_job_101",
      type: "completed_job",
      customerName: "Marcus Delgado",
      phone: "+1 (214) 555-0184",
      email: "marcus.delgado@example.com",
      businessLocation: "Apex Roofing — North Dallas",
      serviceType: "Architectural Shingle Hail Repair",
      amountUsd: 6450,
      ageDays: 2,
      googleReviewUrl: DEFAULT_REVIEW_URLS["Apex Roofing — North Dallas"],
      status: "new",
      notes: "Final walkthrough passed with zero punch-list items. Crew leader: Luis.",
      createdAt: "2026-12-07T16:10:00Z",
      updatedAt: "2026-12-07T16:10:00Z",
      orderIndex: 120,
    },
    {
      id: "opp_job_102",
      type: "completed_job",
      customerName: "Elena Vance",
      phone: "+1 (512) 555-0149",
      email: "elena.vance@example.com",
      businessLocation: "BrightSmile Dental — Austin",
      serviceType: "Porcelain Veneers & Whitening",
      amountUsd: 3800,
      ageDays: 1,
      googleReviewUrl: DEFAULT_REVIEW_URLS["BrightSmile Dental — Austin"],
      status: "drafted",
      notes: "Loved the final shade match at checkout; front desk flagged as high-NPS.",
      createdAt: "2026-12-08T14:25:00Z",
      updatedAt: "2026-12-09T09:12:00Z",
      orderIndex: 119,
    },
    {
      id: "opp_job_103",
      type: "completed_job",
      customerName: "Trevor & Kim Park",
      phone: "+1 (469) 555-0192",
      email: "tpark.home@example.com",
      businessLocation: "Summit HVAC — Plano",
      serviceType: "4-Ton Heat Pump Tune-Up & Duct Seal",
      amountUsd: 1290,
      ageDays: 5,
      googleReviewUrl: DEFAULT_REVIEW_URLS["Summit HVAC — Plano"],
      status: "won",
      notes: "Posted 5-star Google review mentioning same-day technician arrival.",
      createdAt: "2026-12-04T18:00:00Z",
      updatedAt: "2026-12-06T11:30:00Z",
      wonAt: "2026-12-06T11:30:00Z",
      reviewRating: 5,
      orderIndex: 118,
    },
    {
      id: "opp_job_104",
      type: "completed_job",
      customerName: "Priya Nair",
      phone: "+1 (972) 555-0137",
      email: "priya.nair@example.com",
      businessLocation: "Lumina MedSpa — Frisco",
      serviceType: "Morpheus8 Skin Rejuvenation Package",
      amountUsd: 2150,
      ageDays: 3,
      googleReviewUrl: DEFAULT_REVIEW_URLS["Lumina MedSpa — Frisco"],
      status: "sent",
      notes: "Review SMS approved and dispatched; awaiting customer click.",
      createdAt: "2026-12-06T15:40:00Z",
      updatedAt: "2026-12-08T10:15:00Z",
      orderIndex: 117,
    },
    {
      id: "opp_quote_201",
      type: "dead_quote",
      customerName: "Darnell Washington",
      phone: "+1 (214) 555-0163",
      email: "darnell.w@example.com",
      businessLocation: "Apex Roofing — North Dallas",
      serviceType: "Full Standing-Seam Metal Roof",
      amountUsd: 18400,
      ageDays: 34,
      status: "new",
      notes: "Quote viewed twice last month; homeowner waited on HOA color sign-off.",
      createdAt: "2026-11-05T13:20:00Z",
      updatedAt: "2026-11-05T13:20:00Z",
      orderIndex: 116,
    },
    {
      id: "opp_quote_202",
      type: "dead_quote",
      customerName: "Sofia Lindqvist",
      phone: "+1 (512) 555-0176",
      email: "sofia.lindqvist@example.com",
      businessLocation: "BrightSmile Dental — Austin",
      serviceType: "Invisalign + Full-Arch Alignment Plan",
      amountUsd: 9600,
      ageDays: 31,
      status: "drafted",
      notes: "Asked about 0% monthly financing options before going quiet.",
      createdAt: "2026-11-08T10:05:00Z",
      updatedAt: "2026-12-09T09:40:00Z",
      orderIndex: 115,
    },
    {
      id: "opp_quote_203",
      type: "dead_quote",
      customerName: "Greg Kowalski",
      phone: "+1 (469) 555-0128",
      email: "gkowalski@example.com",
      businessLocation: "Summit HVAC — Plano",
      serviceType: "Dual-Zone Carrier 18-SEER AC Replacement",
      amountUsd: 11850,
      ageDays: 38,
      status: "won",
      notes: "Revived via 30-day winter priority install + $350 smart thermostat credit.",
      createdAt: "2026-11-01T16:45:00Z",
      updatedAt: "2026-12-08T17:10:00Z",
      wonAt: "2026-12-08T17:10:00Z",
      orderIndex: 114,
    },
    {
      id: "opp_quote_204",
      type: "dead_quote",
      customerName: "Hannah Abbott",
      phone: "+1 (469) 555-0155",
      email: "hannah.abbott@example.com",
      businessLocation: "Summit HVAC — Plano",
      serviceType: "Whole-Home Tankless Water Heater",
      amountUsd: 4250,
      ageDays: 29,
      status: "new",
      notes: "Comparing two local bids; open to priority next-week installation slot.",
      createdAt: "2026-11-10T11:15:00Z",
      updatedAt: "2026-11-10T11:15:00Z",
      orderIndex: 113,
    },
    {
      id: "opp_call_301",
      type: "missed_call",
      customerName: "Devon Brooks",
      phone: "+1 (469) 555-0114",
      email: "devon.brooks@example.com",
      businessLocation: "Summit HVAC — Plano",
      serviceType: "Urgent Heat Pump Not Heating — 41°F",
      amountUsd: 1450,
      ageDays: 0,
      responseSpeedSec: 24,
      status: "drafted",
      notes: "Missed call at 10:14 AM while dispatch line was full; instant SMS drafted.",
      createdAt: "2026-12-09T16:14:00Z",
      updatedAt: "2026-12-09T16:14:24Z",
      orderIndex: 112,
    },
    {
      id: "opp_call_302",
      type: "missed_call",
      customerName: "Rachel Mendoza",
      phone: "+1 (214) 555-0199",
      email: "rachel.mendoza@example.com",
      businessLocation: "Apex Roofing — North Dallas",
      serviceType: "Active Roof Leak Over Garage",
      amountUsd: 3200,
      ageDays: 0,
      responseSpeedSec: 19,
      status: "sent",
      notes: "Approved text-back delivered in 19s; homeowner replied with roof photos.",
      createdAt: "2026-12-09T15:32:00Z",
      updatedAt: "2026-12-09T15:33:00Z",
      orderIndex: 111,
    },
    {
      id: "opp_call_303",
      type: "missed_call",
      customerName: "Omar Haddad",
      phone: "+1 (512) 555-0181",
      email: "omar.haddad@example.com",
      businessLocation: "BrightSmile Dental — Austin",
      serviceType: "Same-Day Cracked Crown Emergency",
      amountUsd: 1650,
      ageDays: 1,
      responseSpeedSec: 22,
      status: "won",
      notes: "Instant text-back booked 2:30 PM emergency chair before patient called a competitor.",
      createdAt: "2026-12-08T13:05:00Z",
      updatedAt: "2026-12-08T13:18:00Z",
      wonAt: "2026-12-08T13:18:00Z",
      orderIndex: 110,
    },
    {
      id: "opp_call_304",
      type: "missed_call",
      customerName: "Courtney Blake",
      phone: "+1 (972) 555-0142",
      email: "courtney.blake@example.com",
      businessLocation: "Lumina MedSpa — Frisco",
      serviceType: "New Patient HydraFacial + Laser Consult",
      amountUsd: 950,
      ageDays: 0,
      responseSpeedSec: 31,
      status: "new",
      notes: "Missed lunch-hour call; voicemail requested weekend consultation availability.",
      createdAt: "2026-12-09T18:20:00Z",
      updatedAt: "2026-12-09T18:20:00Z",
      orderIndex: 109,
    },
  ];

  const drafts: ApprovalDraft[] = [
    {
      id: "drf_501",
      opportunityId: "opp_job_102",
      opportunityType: "completed_job",
      customerName: "Elena Vance",
      businessLocation: "BrightSmile Dental — Austin",
      destination: "+1 (512) 555-0149",
      channel: "sms",
      body: "Hi Elena! Thanks again for trusting BrightSmile Dental — Austin with your Porcelain Veneers & Whitening. If you have 30 seconds, a quick Google review helps Austin neighbors find us: https://g.page/r/brightsmile-dental-austin/review",
      initialBody:
        "Hi Elena! Thanks again for trusting BrightSmile Dental — Austin with your Porcelain Veneers & Whitening. If you have 30 seconds, a quick Google review helps Austin neighbors find us: https://g.page/r/brightsmile-dental-austin/review",
      wasEdited: false,
      offerSummary: "Direct 5-star Google review SMS",
      status: "pending_approval",
      requestedBy: "amos_mcp",
      generationSource: "deterministic-fallback",
      createdAt: "2026-12-09T09:12:00Z",
      orderIndex: 503,
    },
    {
      id: "drf_502",
      opportunityId: "opp_quote_202",
      opportunityType: "dead_quote",
      customerName: "Sofia Lindqvist",
      businessLocation: "BrightSmile Dental — Austin",
      destination: "sofia.lindqvist@example.com",
      channel: "email",
      subject:
        "Quick check-in on your Invisalign + Full-Arch Alignment Plan quote ($9,600)",
      initialSubject:
        "Quick check-in on your Invisalign + Full-Arch Alignment Plan quote ($9,600)",
      body: "Hi Sofia,\n\nWe still have your $9,600 Invisalign + Full-Arch Alignment Plan estimate on file from 31 days ago. We just opened two priority consult slots this week and can lock in 0% 12-month financing plus a complimentary digital scan refresh if you reply by Friday.\n\nWant me to hold a spot for you?\n— BrightSmile Dental — Austin",
      initialBody:
        "Hi Sofia,\n\nWe still have your $9,600 Invisalign + Full-Arch Alignment Plan estimate on file from 31 days ago. We just opened two priority consult slots this week and can lock in 0% 12-month financing plus a complimentary digital scan refresh if you reply by Friday.\n\nWant me to hold a spot for you?\n— BrightSmile Dental — Austin",
      wasEdited: false,
      offerSummary: "0% 12-mo financing + priority consult slot",
      status: "pending_approval",
      requestedBy: "amos_mcp",
      generationSource: "deterministic-fallback",
      createdAt: "2026-12-09T09:40:00Z",
      orderIndex: 502,
    },
    {
      id: "drf_503",
      opportunityId: "opp_call_301",
      opportunityType: "missed_call",
      customerName: "Devon Brooks",
      businessLocation: "Summit HVAC — Plano",
      destination: "+1 (469) 555-0114",
      channel: "sms",
      body: "Hi Devon — sorry we missed your call at Summit HVAC — Plano! We have an emergency tech wrapping up nearby for heat pump diagnostics. Reply YES with your street address and we can dispatch a priority same-day window.",
      initialBody:
        "Hi Devon — sorry we missed your call at Summit HVAC — Plano! We have an emergency tech wrapping up nearby for heat pump diagnostics. Reply YES with your street address and we can dispatch a priority same-day window.",
      wasEdited: false,
      offerSummary: "Instant missed-call rescue SMS (24s SLA)",
      status: "pending_approval",
      requestedBy: "operator_ui",
      generationSource: "deterministic-fallback",
      createdAt: "2026-12-09T16:14:24Z",
      orderIndex: 501,
    },
  ];

  const receipts: ReceiptLogEntry[] = [
    {
      id: "rcpt_901",
      action: "approved_and_sent",
      opportunityId: "opp_call_302",
      draftId: "drf_499",
      customerName: "Rachel Mendoza",
      businessLocation: "Apex Roofing — North Dallas",
      channel: "sms",
      destination: "+1 (214) 555-0199",
      actor: "Location Owner",
      summary:
        "Approved instant missed-call text-back for Active Roof Leak Over Garage (19s SLA).",
      timestamp: "2026-12-09T15:33:00Z",
      orderIndex: 905,
    },
    {
      id: "rcpt_902",
      action: "marked_won",
      opportunityId: "opp_quote_203",
      customerName: "Greg Kowalski",
      businessLocation: "Summit HVAC — Plano",
      actor: "Location Owner",
      summary:
        "Revived 38-day dead quote for Dual-Zone Carrier 18-SEER AC Replacement.",
      revenueImpactUsd: 11850,
      timestamp: "2026-12-08T17:10:00Z",
      orderIndex: 904,
    },
    {
      id: "rcpt_903",
      action: "marked_won",
      opportunityId: "opp_call_303",
      customerName: "Omar Haddad",
      businessLocation: "BrightSmile Dental — Austin",
      actor: "Front Desk Lead",
      summary:
        "Saved missed emergency call and booked Same-Day Cracked Crown appointment.",
      revenueImpactUsd: 1650,
      timestamp: "2026-12-08T13:18:00Z",
      orderIndex: 903,
    },
    {
      id: "rcpt_904",
      action: "approved_and_sent",
      opportunityId: "opp_job_104",
      draftId: "drf_496",
      customerName: "Priya Nair",
      businessLocation: "Lumina MedSpa — Frisco",
      channel: "sms",
      destination: "+1 (972) 555-0137",
      actor: "Clinic Director",
      summary:
        "Approved personalized Google review SMS with direct Frisco review URL.",
      timestamp: "2026-12-08T10:15:00Z",
      orderIndex: 902,
    },
    {
      id: "rcpt_905",
      action: "marked_won",
      opportunityId: "opp_job_103",
      customerName: "Trevor & Kim Park",
      businessLocation: "Summit HVAC — Plano",
      actor: "Location Owner",
      summary:
        "Verified 5-star Google review posted for 4-Ton Heat Pump Tune-Up & Duct Seal.",
      timestamp: "2026-12-06T11:30:00Z",
      orderIndex: 901,
    },
  ];

  return { opportunities, drafts, receipts };
}

function sortByOrderDesc<T extends { orderIndex?: number; createdAt?: string; timestamp?: string }>(
  items: T[]
): T[] {
  return [...items].sort((a, b) => {
    const ao = a.orderIndex ?? 0;
    const bo = b.orderIndex ?? 0;
    if (bo !== ao) return bo - ao;
    const at = a.createdAt ?? a.timestamp ?? "";
    const bt = b.createdAt ?? b.timestamp ?? "";
    return bt.localeCompare(at);
  });
}

function buildDraftApprovalPayload(draft: ApprovalDraft): Record<string, unknown> {
  return {
    draftId: draft.id,
    opportunityId: draft.opportunityId,
    opportunityType: draft.opportunityType,
    customerName: draft.customerName,
    businessLocation: draft.businessLocation,
    channel: draft.channel,
    destination: draft.destination,
    subject: draft.subject ?? null,
    body: draft.body,
    offerSummary: draft.offerSummary ?? null,
  };
}

function actionTypeForOpportunity(type: OpportunityType): string {
  switch (type) {
    case "completed_job":
      return "review_request_outreach";
    case "dead_quote":
      return "quote_winback_outreach";
    case "missed_call":
      return "missed_call_textback";
  }
}

function computeScorecardFromLists(
  opportunities: Opportunity[],
  drafts: ApprovalDraft[],
  receipts: ReceiptLogEntry[]
): MondayScorecard {
  const completedJobs = opportunities.filter((o) => o.type === "completed_job");
  const deadQuotes = opportunities.filter((o) => o.type === "dead_quote");
  const missedCalls = opportunities.filter((o) => o.type === "missed_call");

  const reviewsRequested = completedJobs.filter(
    (o) => o.status === "sent" || o.status === "won"
  ).length;
  const reviewsWon = completedJobs.filter((o) => o.status === "won").length;

  const revivedQuotes = deadQuotes.filter((o) => o.status === "won");
  const deadQuotesRevivedUsd = revivedQuotes.reduce(
    (sum, o) => sum + o.amountUsd,
    0
  );
  const deadQuotesPipelineUsd = deadQuotes
    .filter((o) => o.status !== "won" && o.status !== "skipped")
    .reduce((sum, o) => sum + o.amountUsd, 0);

  const missedCallsSaved = missedCalls.filter(
    (o) => o.status === "sent" || o.status === "won"
  ).length;

  const responseSpeeds = missedCalls
    .map((o) => o.responseSpeedSec)
    .filter((s): s is number => typeof s === "number" && s > 0);
  const avgMissedCallResponseSec =
    responseSpeeds.length > 0
      ? Math.round(
          responseSpeeds.reduce((sum, s) => sum + s, 0) / responseSpeeds.length
        )
      : 0;

  const messagesAwaitingApproval = drafts.filter(
    (d) => d.status === "pending_approval"
  ).length;

  const totalApprovedSent = receipts.filter(
    (r) => r.action === "approved_and_sent"
  ).length;

  const locationCount = new Set(opportunities.map((o) => o.businessLocation))
    .size;

  return {
    reviewsRequested,
    reviewsWon,
    deadQuotesRevivedUsd,
    deadQuotesRevivedCount: revivedQuotes.length,
    deadQuotesPipelineUsd,
    missedCallsSaved,
    missedCallsTotal: missedCalls.length,
    avgMissedCallResponseSec,
    messagesAwaitingApproval,
    totalApprovedSent,
    locationCount,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Pure ephemeral preview snapshot for initial SSR render when no session cookie exists yet.
 * Never mutates or shares global RAM.
 */
export function createEphemeralSeedSnapshot(): WinbackSnapshot {
  const { opportunities, drafts, receipts } = buildSeedFixtures();
  return {
    mode: "sandbox",
    opportunities,
    drafts,
    receipts,
    scorecard: computeScorecardFromLists(opportunities, drafts, receipts),
  };
}

const inFlightInits = new Map<string, Promise<void>>();

export async function ensureOrgInitialized(
  orgId: string,
  tenantId?: string
): Promise<void> {
  await ensureAppSchema();
  const db = getDb();

  const existingInit = inFlightInits.get(orgId);
  if (existingInit) {
    await existingInit;
    return;
  }

  const initPromise = (async () => {
    const existingMeta = await db.withOrg(orgId, (ctx) =>
      ctx.getRecord<OrgMeta>(COLLECTION_META, "state")
    );
    if (existingMeta?.initialized) {
      return;
    }

    const shouldSeedSandbox =
      isSandboxOrgId(orgId) || orgId === "org_demo_sandbox";

    if (!shouldSeedSandbox) {
      await db.withOrg(orgId, async (ctx) => {
        await ctx.putRecord<OrgMeta>(COLLECTION_META, "state", {
          initialized: true,
          sequence: 1000,
        });
      });
      return;
    }

    const { opportunities, drafts, receipts } = buildSeedFixtures();
    const resolvedTenantId = tenantId ?? orgId;

    // Persist seeded historical OperationReceiptV2 entries first
    for (const entry of receipts) {
      const opReceipt = createOperationReceiptV2({
        receiptId: `${entry.id}_${orgId.slice(-8).replace(/[^a-zA-Z0-9]/g, "")}`,
        orgId,
        tenantId: resolvedTenantId,
        actor: entry.actor,
        operation: `winback.${entry.action}`,
        intent: {
          summary: entry.summary,
          scope_classification:
            entry.action === "approved_and_sent"
              ? "relay_mutating"
              : "data_modifying",
        },
        guardrails: [
          "human_approval_gate",
          "tenant_isolated_session",
          "amos_receipt_v2",
        ],
        validation: [
          {
            id: "sandbox_seed_verified",
            status: "passed",
            detail: `Seeded historical event ${entry.id} for isolated session ${orgId}`,
          },
        ],
        inputs: {
          opportunityId: entry.opportunityId,
          draftId: entry.draftId ?? null,
          customerName: entry.customerName,
        },
        outputs: {
          action: entry.action,
          revenueImpactUsd: entry.revenueImpactUsd ?? null,
        },
        resultSummary: entry.summary,
        createdAt: entry.timestamp,
      });
      await persistAndEmitReceipt(db, opReceipt);
      entry.receiptHash = opReceipt.receipt_hash;
    }

    // Create canonical pending ApprovalRequestRecords for the 3 seeded drafts
    for (const draft of drafts) {
      const actionType = actionTypeForOpportunity(draft.opportunityType);
      const createdApproval = await createApprovalRequest(db, {
        id: draft.id,
        orgId,
        tenantId: resolvedTenantId,
        appSlug: APP_SLUG,
        title: `${draft.channel.toUpperCase()} outreach to ${draft.customerName} (${draft.businessLocation})`,
        summary: draft.offerSummary ?? draft.body.slice(0, 140),
        actionType,
        scopeClassification: "relay_mutating",
        requestedBy:
          draft.requestedBy === "amos_mcp"
            ? "amos-mcp-agent"
            : "Location Owner (Sandbox)",
        targetRef: draft.opportunityId,
        payload: buildDraftApprovalPayload(draft),
        guardrails: ["owner_approval_required", "no_autonomous_send"],
      });
      draft.receiptId = createdApproval.receipt.receipt_id;
      draft.receiptHash = createdApproval.receipt.receipt_hash;
    }

    await db.withOrg(orgId, async (ctx) => {
      for (const opp of opportunities) {
        await ctx.putRecord(COLLECTION_OPPORTUNITIES, opp.id, opp);
      }
      for (const draft of drafts) {
        await ctx.putRecord(COLLECTION_DRAFTS, draft.id, draft);
      }
      for (const rcpt of receipts) {
        await ctx.putRecord(COLLECTION_RECEIPT_LOG, rcpt.id, rcpt);
      }
      await ctx.putRecord<OrgMeta>(COLLECTION_META, "state", {
        initialized: true,
        sequence: 1000,
      });
    });
  })();

  inFlightInits.set(orgId, initPromise);
  try {
    await initPromise;
  } finally {
    inFlightInits.delete(orgId);
  }
}

async function allocateNextSequence(
  orgId: string,
  count = 1
): Promise<number> {
  const db = getDb();
  return db.withOrg(orgId, async (ctx) => {
    const meta = (await ctx.getRecord<OrgMeta>(COLLECTION_META, "state")) ?? {
      initialized: true,
      sequence: 1000,
    };
    const start = meta.sequence + 1;
    meta.sequence += count;
    await ctx.putRecord(COLLECTION_META, "state", meta);
    return start;
  });
}

async function readOrgDomainLists(orgId: string): Promise<{
  opportunities: Opportunity[];
  drafts: ApprovalDraft[];
  receipts: ReceiptLogEntry[];
}> {
  const db = getDb();
  const raw = await db.withOrg(orgId, async (ctx) => {
    const [opportunities, drafts, receipts] = await Promise.all([
      ctx.listRecords<Opportunity>(COLLECTION_OPPORTUNITIES, { limit: 500 }),
      ctx.listRecords<ApprovalDraft>(COLLECTION_DRAFTS, { limit: 500 }),
      ctx.listRecords<ReceiptLogEntry>(COLLECTION_RECEIPT_LOG, { limit: 500 }),
    ]);
    return { opportunities, drafts, receipts };
  });

  return {
    opportunities: sortByOrderDesc(raw.opportunities),
    drafts: sortByOrderDesc(raw.drafts),
    receipts: sortByOrderDesc(raw.receipts),
  };
}

export function buildReviewDraftCopy(
  opp: Opportunity,
  channel: Channel,
  customReviewUrl?: string
): { subject?: string; body: string; offerSummary: string } {
  const firstName = opp.customerName.split(" ")[0] || opp.customerName;
  const reviewUrl =
    customReviewUrl ||
    opp.googleReviewUrl ||
    DEFAULT_REVIEW_URLS[opp.businessLocation] ||
    "https://g.page/r/your-business/review";

  if (channel === "email") {
    return {
      subject: `Quick favor from ${opp.businessLocation}, ${firstName}?`,
      body: `Hi ${firstName},\n\nThank you for choosing ${opp.businessLocation} for your ${opp.serviceType}. Our crew loved working with you.\n\nIf you have 30 seconds, sharing an honest Google review helps local families find reliable service:\n${reviewUrl}\n\nWarmly,\n${opp.businessLocation}`,
      offerSummary: "Personalized Google review email",
    };
  }

  return {
    body: `Hi ${firstName}! Thanks again for trusting ${opp.businessLocation} with your ${opp.serviceType}. If you have 30 seconds, a quick Google review means the world to our team: ${reviewUrl}`,
    offerSummary: "Direct 5-star Google review SMS",
  };
}

export function buildQuoteWinbackCopy(
  opp: Opportunity,
  channel: Channel,
  customOffer?: string
): { subject?: string; body: string; offerSummary: string } {
  const firstName = opp.customerName.split(" ")[0] || opp.customerName;
  const formattedAmount = `$${opp.amountUsd.toLocaleString("en-US")}`;
  const offer =
    customOffer?.trim() ||
    "priority installation slot this week + $250 loyalty credit if booked by Friday";

  if (channel === "email") {
    return {
      subject: `Still considering your ${opp.serviceType} quote (${formattedAmount})?`,
      body: `Hi ${firstName},\n\nWe still have your ${formattedAmount} quote for ${opp.serviceType} saved from ${opp.ageDays} days ago. Before our schedule fills for the month, we can honor your original pricing and include a ${offer}.\n\nReply to this email if you'd like us to refresh dates or adjust the scope.\n\nBest,\n${opp.businessLocation}`,
      offerSummary: offer,
    };
  }

  return {
    body: `Hi ${firstName} — quick check-in from ${opp.businessLocation} on your ${formattedAmount} ${opp.serviceType} quote (${opp.ageDays}d ago). We can still honor that pricing + ${offer}. Want us to hold a slot this week?`,
    offerSummary: offer,
  };
}

export function buildMissedCallCopy(
  opp: Opportunity,
  channel: Channel
): { subject?: string; body: string; offerSummary: string } {
  const firstName = opp.customerName.split(" ")[0] || opp.customerName;
  if (channel === "email") {
    return {
      subject: `Sorry we missed your call — ${opp.businessLocation}`,
      body: `Hi ${firstName},\n\nSorry we missed your call about ${opp.serviceType}. Reply with a good time or your address and our dispatch lead will reach right back out.\n\n— ${opp.businessLocation}`,
      offerSummary: "Missed-call recovery email",
    };
  }

  return {
    body: `Hi ${firstName} — sorry we missed your call at ${opp.businessLocation}! We saw your inquiry regarding ${opp.serviceType}. Reply here with a good time or YES for a priority callback in the next 15 minutes.`,
    offerSummary: `Instant missed-call text-back (${opp.responseSpeedSec ?? 25}s SLA)`,
  };
}

export async function computeMondayScorecard(
  orgId: string
): Promise<MondayScorecard> {
  await ensureOrgInitialized(orgId);
  const { opportunities, drafts, receipts } = await readOrgDomainLists(orgId);
  return computeScorecardFromLists(opportunities, drafts, receipts);
}

export async function getSnapshot(
  orgId: string,
  filters?: {
    type?: OpportunityType;
    status?: OpportunityStatus;
    location?: string;
    minAgeDays?: number;
  }
): Promise<WinbackSnapshot> {
  await ensureOrgInitialized(orgId);
  const db = getDb();
  const [{ opportunities: allOpportunities, drafts, receipts }, approvals, operationReceipts] =
    await Promise.all([
      readOrgDomainLists(orgId),
      listApprovalRequests(db, orgId, { limit: 100 }),
      listReceipts(db, orgId, { limit: 100 }),
    ]);

  let opportunities = [...allOpportunities];
  if (filters?.type) {
    opportunities = opportunities.filter((o) => o.type === filters.type);
  }
  if (filters?.status) {
    opportunities = opportunities.filter((o) => o.status === filters.status);
  }
  if (filters?.location && filters.location !== "all") {
    opportunities = opportunities.filter(
      (o) => o.businessLocation === filters.location
    );
  }
  if (
    typeof filters?.minAgeDays === "number" &&
    !Number.isNaN(filters.minAgeDays)
  ) {
    opportunities = opportunities.filter(
      (o) => o.ageDays >= filters.minAgeDays!
    );
  }

  return {
    orgId,
    opportunities,
    drafts,
    receipts,
    approvals,
    operationReceipts,
    scorecard: computeScorecardFromLists(allOpportunities, drafts, receipts),
  };
}

export interface CreateOpportunityInput {
  type: OpportunityType;
  customerName: string;
  phone: string;
  email?: string;
  businessLocation: string;
  serviceType: string;
  amountUsd: number;
  ageDays?: number;
  responseSpeedSec?: number;
  googleReviewUrl?: string;
  notes?: string;
  autoQueueDraft?: boolean;
  channel?: Channel;
}

export async function createOpportunity(
  ctx: OrgOperationContext,
  input: CreateOpportunityInput
): Promise<{
  opportunity: Opportunity;
  draft?: ApprovalDraft;
  approval?: ApprovalRequestRecord;
  receipt: ReceiptLogEntry;
  operationReceipt: OperationReceiptV2;
  scorecard: MondayScorecard;
}> {
  const { orgId } = ctx;
  const tenantId = ctx.tenantId ?? orgId;
  const actor = ctx.actor?.trim() || "Operator";
  await ensureOrgInitialized(orgId, tenantId);

  const db = getDb();
  const seq = await allocateNextSequence(orgId, 2);
  const now = new Date().toISOString();
  const prefix =
    input.type === "completed_job"
      ? "opp_job"
      : input.type === "dead_quote"
        ? "opp_quote"
        : "opp_call";

  const opportunity: Opportunity = {
    id: `${prefix}_${seq}`,
    type: input.type,
    customerName: input.customerName.trim(),
    phone: input.phone.trim(),
    email: (input.email || "").trim() || "customer@example.com",
    businessLocation: input.businessLocation.trim(),
    serviceType: input.serviceType.trim(),
    amountUsd: Math.max(0, Number(input.amountUsd) || 0),
    ageDays:
      typeof input.ageDays === "number" && !Number.isNaN(input.ageDays)
        ? Math.max(0, input.ageDays)
        : input.type === "dead_quote"
          ? 30
          : input.type === "completed_job"
            ? 1
            : 0,
    responseSpeedSec:
      input.type === "missed_call"
        ? Math.max(5, Number(input.responseSpeedSec) || 26)
        : undefined,
    googleReviewUrl:
      input.type === "completed_job"
        ? input.googleReviewUrl?.trim() ||
          DEFAULT_REVIEW_URLS[input.businessLocation.trim()] ||
          "https://g.page/r/local-service-business/review"
        : undefined,
    status: "new",
    notes: input.notes?.trim() || "Added via Win-Back Engine dashboard.",
    createdAt: now,
    updatedAt: now,
    orderIndex: seq,
  };

  const summary = `Logged new ${opportunity.type.replace("_", " ")} record: ${opportunity.serviceType} ($${opportunity.amountUsd.toLocaleString("en-US")}).`;

  const operationReceipt = createOperationReceiptV2({
    orgId,
    tenantId,
    actor,
    operation: "winback.opportunity.created",
    intent: {
      summary,
      scope_classification: "data_modifying",
    },
    guardrails: ["tenant_rls_isolation", "amos_receipt_v2"],
    validation: [
      {
        id: "required_fields_present",
        status: "passed",
        detail: `${opportunity.type} for ${opportunity.customerName} at ${opportunity.businessLocation}`,
      },
    ],
    inputs: {
      type: opportunity.type,
      customerName: opportunity.customerName,
      businessLocation: opportunity.businessLocation,
      serviceType: opportunity.serviceType,
      amountUsd: opportunity.amountUsd,
    },
    outputs: {
      opportunityId: opportunity.id,
      status: opportunity.status,
    },
    resultSummary: summary,
    createdAt: now,
  });

  await persistAndEmitReceipt(db, operationReceipt);

  const receiptLog: ReceiptLogEntry = {
    id: operationReceipt.receipt_id,
    receiptHash: operationReceipt.receipt_hash,
    action: "opportunity_created",
    opportunityId: opportunity.id,
    customerName: opportunity.customerName,
    businessLocation: opportunity.businessLocation,
    actor,
    summary,
    timestamp: now,
    orderIndex: seq + 1,
  };

  await db.withOrg(orgId, async (orgCtx) => {
    await orgCtx.putRecord(COLLECTION_OPPORTUNITIES, opportunity.id, opportunity);
    await orgCtx.putRecord(COLLECTION_RECEIPT_LOG, receiptLog.id, receiptLog);
  });

  let draft: ApprovalDraft | undefined;
  let approval: ApprovalRequestRecord | undefined;
  let finalOpportunity = opportunity;

  if (input.autoQueueDraft) {
    const queued = await queueMessageDraft(ctx, {
      opportunityId: opportunity.id,
      channel: input.channel || "sms",
      requestedBy: "operator_ui",
    });
    draft = queued.draft;
    approval = queued.approval;
    finalOpportunity = queued.opportunity;
  }

  const scorecard = await computeMondayScorecard(orgId);

  return {
    opportunity: finalOpportunity,
    draft,
    approval,
    receipt: receiptLog,
    operationReceipt,
    scorecard,
  };
}

export interface QueueMessageInput {
  opportunityId: string;
  channel?: Channel;
  body?: string;
  subject?: string;
  offerSummary?: string;
  googleReviewUrl?: string;
  requestedBy?: "operator_ui" | "amos_mcp";
}

export async function queueMessageDraft(
  ctx: OrgOperationContext,
  input: QueueMessageInput
): Promise<{
  opportunity: Opportunity;
  draft: ApprovalDraft;
  approval: ApprovalRequestRecord;
  receipt: ReceiptLogEntry;
  operationReceipt: OperationReceiptV2;
  scorecard: MondayScorecard;
}> {
  const { orgId } = ctx;
  const tenantId = ctx.tenantId ?? orgId;
  await ensureOrgInitialized(orgId, tenantId);

  const db = getDb();
  const opp = await db.withOrg(orgId, (orgCtx) =>
    orgCtx.getRecord<Opportunity>(COLLECTION_OPPORTUNITIES, input.opportunityId)
  );
  if (!opp) {
    throw new Error(`Opportunity not found: ${input.opportunityId}`);
  }

  const channel: Channel = input.channel === "email" ? "email" : "sms";
  const deterministicCopy =
    opp.type === "completed_job"
      ? buildReviewDraftCopy(opp, channel, input.googleReviewUrl)
      : opp.type === "dead_quote"
        ? buildQuoteWinbackCopy(opp, channel, input.offerSummary)
        : buildMissedCallCopy(opp, channel);

  const actionType = actionTypeForOpportunity(opp.type);
  const taskFamily = `${APP_SLUG}.${actionType}`;

  let finalBody: string;
  let finalSubject: string | undefined;
  let finalOfferSummary: string;
  let generationSource: ApprovalDraft["generationSource"] =
    "deterministic-fallback";
  let citedProcedures: string[] = [];

  if (input.body && input.body.trim().length > 0) {
    finalBody = input.body.trim();
    finalSubject = input.subject?.trim() || deterministicCopy.subject;
    finalOfferSummary =
      input.offerSummary?.trim() || deterministicCopy.offerSummary;
    generationSource = "custom-input";
  } else {
    const qwenRes = await generateWithAmosQwen<{
      subject?: string;
      body: string;
      offerSummary: string;
    }>({
      appSlug: APP_SLUG,
      taskFamily,
      authHeaders: ctx.authHeaders,
      systemPrompt: [
        "You are the AMOS Win-Back Engine copywriter for local service businesses.",
        "Draft concise, warm, high-converting customer outreach.",
        'Respond ONLY with JSON matching {"subject"?: string, "body": string, "offerSummary": string}.',
        "Preserve any explicit Google review URL or offer incentive verbatim. Never claim autonomous sending.",
      ].join(" "),
      userPrompt: JSON.stringify({
        opportunityType: opp.type,
        channel,
        customerName: opp.customerName,
        businessLocation: opp.businessLocation,
        serviceType: opp.serviceType,
        amountUsd: opp.amountUsd,
        ageDays: opp.ageDays,
        responseSpeedSec: opp.responseSpeedSec,
        googleReviewUrl:
          input.googleReviewUrl ||
          opp.googleReviewUrl ||
          DEFAULT_REVIEW_URLS[opp.businessLocation],
        offerSummary: input.offerSummary,
        notes: opp.notes,
      }),
      parseResponse: (rawText) => {
        const cleaned = rawText
          .replace(/^```(?:json)?\s*/i, "")
          .replace(/\s*```$/, "")
          .trim();
        const parsed = JSON.parse(cleaned) as Record<string, unknown>;
        const body =
          typeof parsed.body === "string" && parsed.body.trim().length > 0
            ? parsed.body.trim()
            : deterministicCopy.body;
        const subject =
          channel === "email"
            ? typeof parsed.subject === "string" &&
              parsed.subject.trim().length > 0
              ? parsed.subject.trim()
              : deterministicCopy.subject
            : undefined;
        const offerSummary =
          typeof parsed.offerSummary === "string" &&
          parsed.offerSummary.trim().length > 0
            ? parsed.offerSummary.trim()
            : deterministicCopy.offerSummary;
        return { subject, body, offerSummary };
      },
      fallback: () => deterministicCopy,
    });

    finalBody = qwenRes.output.body;
    finalSubject = input.subject?.trim() || qwenRes.output.subject;
    finalOfferSummary =
      input.offerSummary?.trim() || qwenRes.output.offerSummary;
    generationSource = qwenRes.source;
    citedProcedures = qwenRes.citedProcedures;
  }

  const seq = await allocateNextSequence(orgId, 2);
  const now = new Date().toISOString();
  const draftId = `drf_${seq}`;
  const requestedBy = input.requestedBy || "operator_ui";
  const actor =
    requestedBy === "amos_mcp"
      ? ctx.actor?.trim() || "AMOS MCP Agent"
      : ctx.actor?.trim() || "Operator";

  const draft: ApprovalDraft = {
    id: draftId,
    opportunityId: opp.id,
    opportunityType: opp.type,
    customerName: opp.customerName,
    businessLocation: opp.businessLocation,
    destination: channel === "email" ? opp.email : opp.phone,
    channel,
    subject: finalSubject,
    body: finalBody,
    initialSubject: finalSubject,
    initialBody: finalBody,
    wasEdited: false,
    offerSummary: finalOfferSummary,
    status: "pending_approval",
    requestedBy,
    generationSource,
    citedProcedures,
    createdAt: now,
    orderIndex: seq,
  };

  const approvalCreated = await createApprovalRequest(db, {
    id: draft.id,
    orgId,
    tenantId,
    appSlug: APP_SLUG,
    title: `${channel.toUpperCase()} outreach to ${opp.customerName} (${opp.businessLocation})`,
    summary: `Queued ${channel.toUpperCase()} draft for ${opp.serviceType}: ${finalOfferSummary}`,
    actionType,
    scopeClassification: "relay_mutating",
    requestedBy: actor,
    targetRef: opp.id,
    payload: buildDraftApprovalPayload(draft),
    citedProcedures,
    guardrails: ["owner_approval_required", "no_autonomous_send"],
  });

  draft.receiptId = approvalCreated.receipt.receipt_id;
  draft.receiptHash = approvalCreated.receipt.receipt_hash;

  const updatedOpp: Opportunity = {
    ...opp,
    status:
      opp.status === "new" || opp.status === "skipped" ? "drafted" : opp.status,
    updatedAt: now,
  };

  const receiptEntry: ReceiptLogEntry = {
    id: approvalCreated.receipt.receipt_id,
    receiptHash: approvalCreated.receipt.receipt_hash,
    action: "draft_queued",
    opportunityId: opp.id,
    draftId: draft.id,
    customerName: opp.customerName,
    businessLocation: opp.businessLocation,
    channel,
    destination: draft.destination,
    actor,
    summary: `Queued ${channel.toUpperCase()} draft for human approval (${draft.offerSummary || opp.type}).`,
    timestamp: now,
    orderIndex: seq + 1,
  };

  await db.withOrg(orgId, async (orgCtx) => {
    await orgCtx.putRecord(COLLECTION_OPPORTUNITIES, updatedOpp.id, updatedOpp);
    await orgCtx.putRecord(COLLECTION_DRAFTS, draft.id, draft);
    await orgCtx.putRecord(COLLECTION_RECEIPT_LOG, receiptEntry.id, receiptEntry);
  });

  const scorecard = await computeMondayScorecard(orgId);

  return {
    opportunity: updatedOpp,
    draft,
    approval: approvalCreated.approval,
    receipt: receiptEntry,
    operationReceipt: approvalCreated.receipt,
    scorecard,
  };
}

export interface ResolveDraftInput {
  draftId: string;
  decision: ApprovalDecisionInput;
  editedBody?: string;
  editedSubject?: string;
  editedOfferSummary?: string;
  editedPayload?: Record<string, unknown>;
  actor?: string;
  rationale?: string;
}

export async function resolveWinbackDraftDecision(
  ctx: OrgOperationContext,
  input: ResolveDraftInput
): Promise<{
  approval: ApprovalRequestRecord;
  draft?: ApprovalDraft;
  opportunity?: Opportunity;
  receipt: ReceiptLogEntry;
  operationReceipt: OperationReceiptV2;
  feedbackSignal: ResolveApprovalResult["feedbackSignal"];
  episode: ResolveApprovalResult["episode"];
  wasEdited: boolean;
  scorecard: MondayScorecard;
}> {
  const { orgId } = ctx;
  const tenantId = ctx.tenantId ?? orgId;
  await ensureOrgInitialized(orgId, tenantId);

  const db = getDb();
  const existingApproval = await getApprovalRequest(db, orgId, input.draftId);
  const existingDraft = await db.withOrg(orgId, (orgCtx) =>
    orgCtx.getRecord<ApprovalDraft>(COLLECTION_DRAFTS, input.draftId)
  );

  if (!existingApproval && !existingDraft) {
    throw new Error(`Draft or approval request not found: ${input.draftId}`);
  }
  if (existingDraft && existingDraft.status !== "pending_approval") {
    throw new Error(
      `Draft ${input.draftId} is already ${existingDraft.status}`
    );
  }
  if (existingApproval && existingApproval.status !== "pending") {
    throw new Error(
      `Approval request '${input.draftId}' is already resolved with status '${existingApproval.status}'`
    );
  }

  const actor = input.actor?.trim() || ctx.actor?.trim() || "Location Owner";
  const normalizedApproved =
    input.decision === "approved" || input.decision === "approve";
  const rationale =
    input.rationale?.trim() ||
    (normalizedApproved
      ? "Owner approved outreach dispatch."
      : "Owner skipped queued outreach — no message sent.");

  const basePayload =
    existingApproval?.payload ??
    (existingDraft ? buildDraftApprovalPayload(existingDraft) : {});

  const hasEditInputs =
    input.editedPayload !== undefined ||
    input.editedBody !== undefined ||
    input.editedSubject !== undefined ||
    input.editedOfferSummary !== undefined;

  let editedPayload: Record<string, unknown> | undefined;
  if (hasEditInputs) {
    editedPayload = {
      ...basePayload,
      ...(input.editedPayload ?? {}),
      ...(typeof input.editedBody === "string" &&
      input.editedBody.trim().length > 0
        ? { body: input.editedBody.trim() }
        : {}),
      ...(input.editedSubject !== undefined
        ? { subject: input.editedSubject.trim() || null }
        : {}),
      ...(typeof input.editedOfferSummary === "string" &&
      input.editedOfferSummary.trim().length > 0
        ? { offerSummary: input.editedOfferSummary.trim() }
        : {}),
    };
  }

  const resolved = await resolveApprovalRequest(
    db,
    input.draftId,
    input.decision,
    actor,
    rationale,
    {
      orgId,
      editedPayload,
      authHeaders: ctx.authHeaders,
    }
  );

  const now = resolved.approval.decision_at ?? new Date().toISOString();
  const seq = await allocateNextSequence(orgId, 1);

  let updatedDraft: ApprovalDraft | undefined;
  let updatedOpportunity: Opportunity | undefined;

  if (existingDraft) {
    const finalPayload = resolved.approval.payload;
    updatedDraft = {
      ...existingDraft,
      initialBody: existingDraft.initialBody ?? existingDraft.body,
      initialSubject: existingDraft.initialSubject ?? existingDraft.subject,
      body:
        typeof finalPayload.body === "string" && finalPayload.body.trim()
          ? finalPayload.body.trim()
          : existingDraft.body,
      subject:
        typeof finalPayload.subject === "string" && finalPayload.subject.trim()
          ? finalPayload.subject.trim()
          : finalPayload.subject === null
            ? undefined
            : existingDraft.subject,
      offerSummary:
        typeof finalPayload.offerSummary === "string" &&
        finalPayload.offerSummary.trim()
          ? finalPayload.offerSummary.trim()
          : existingDraft.offerSummary,
      wasEdited: resolved.wasEdited,
      status: normalizedApproved ? "approved_sent" : "skipped",
      decidedAt: now,
      decidedBy: actor,
      decisionRationale: rationale,
      receiptId: resolved.receipt.receipt_id,
      receiptHash: resolved.receipt.receipt_hash,
    };

    const opp = await db.withOrg(orgId, (orgCtx) =>
      orgCtx.getRecord<Opportunity>(
        COLLECTION_OPPORTUNITIES,
        existingDraft.opportunityId
      )
    );
    if (opp) {
      if (normalizedApproved && opp.status !== "won") {
        updatedOpportunity = { ...opp, status: "sent", updatedAt: now };
      } else if (!normalizedApproved && opp.status === "drafted") {
        updatedOpportunity = { ...opp, status: "skipped", updatedAt: now };
      } else {
        updatedOpportunity = opp;
      }
    }
  }

  const receiptEntry: ReceiptLogEntry = {
    id: resolved.receipt.receipt_id,
    receiptHash: resolved.receipt.receipt_hash,
    action: normalizedApproved ? "approved_and_sent" : "draft_skipped",
    opportunityId:
      updatedDraft?.opportunityId ?? resolved.approval.target_ref ?? "direct",
    draftId: updatedDraft?.id ?? resolved.approval.id,
    customerName:
      updatedDraft?.customerName ??
      (typeof resolved.approval.payload.customerName === "string"
        ? resolved.approval.payload.customerName
        : resolved.approval.title),
    businessLocation:
      updatedDraft?.businessLocation ??
      (typeof resolved.approval.payload.businessLocation === "string"
        ? resolved.approval.payload.businessLocation
        : "Workspace"),
    channel: updatedDraft?.channel,
    destination: updatedDraft?.destination,
    actor,
    wasEdited: resolved.wasEdited,
    summary: normalizedApproved
      ? `Approved${resolved.wasEdited ? " (edited)" : ""} & dispatched ${(updatedDraft?.channel ?? "message").toUpperCase()} to ${updatedDraft?.destination ?? "recipient"} (${updatedDraft?.offerSummary || updatedDraft?.opportunityType || resolved.approval.action_type}).`
      : `Skipped queued ${(updatedDraft?.channel ?? "message").toUpperCase()} draft: ${rationale}`,
    timestamp: now,
    orderIndex: seq,
  };

  await db.withOrg(orgId, async (orgCtx) => {
    if (updatedDraft) {
      await orgCtx.putRecord(COLLECTION_DRAFTS, updatedDraft.id, updatedDraft);
    }
    if (updatedOpportunity) {
      await orgCtx.putRecord(
        COLLECTION_OPPORTUNITIES,
        updatedOpportunity.id,
        updatedOpportunity
      );
    }
    await orgCtx.putRecord(COLLECTION_RECEIPT_LOG, receiptEntry.id, receiptEntry);
  });

  const scorecard = await computeMondayScorecard(orgId);

  return {
    approval: resolved.approval,
    draft: updatedDraft,
    opportunity: updatedOpportunity,
    receipt: receiptEntry,
    operationReceipt: resolved.receipt,
    feedbackSignal: resolved.feedbackSignal,
    episode: resolved.episode,
    wasEdited: resolved.wasEdited,
    scorecard,
  };
}

export async function approveAndSendDraft(
  ctx: OrgOperationContext,
  input: {
    draftId: string;
    editedBody?: string;
    editedSubject?: string;
    editedOfferSummary?: string;
    editedPayload?: Record<string, unknown>;
    actor?: string;
    rationale?: string;
  }
) {
  return resolveWinbackDraftDecision(ctx, {
    draftId: input.draftId,
    decision: "approved",
    editedBody: input.editedBody,
    editedSubject: input.editedSubject,
    editedOfferSummary: input.editedOfferSummary,
    editedPayload: input.editedPayload,
    actor: input.actor,
    rationale: input.rationale,
  });
}

export async function skipDraft(
  ctx: OrgOperationContext,
  input: {
    draftId: string;
    actor?: string;
    reason?: string;
  }
) {
  return resolveWinbackDraftDecision(ctx, {
    draftId: input.draftId,
    decision: "denied",
    actor: input.actor,
    rationale: input.reason,
  });
}

export async function markOpportunityWon(
  ctx: OrgOperationContext,
  input: {
    opportunityId: string;
    amountUsd?: number;
    reviewRating?: number;
    actor?: string;
  }
): Promise<{
  opportunity: Opportunity;
  receipt: ReceiptLogEntry;
  operationReceipt: OperationReceiptV2;
  scorecard: MondayScorecard;
}> {
  const { orgId } = ctx;
  const tenantId = ctx.tenantId ?? orgId;
  await ensureOrgInitialized(orgId, tenantId);

  const db = getDb();
  const opp = await db.withOrg(orgId, (orgCtx) =>
    orgCtx.getRecord<Opportunity>(COLLECTION_OPPORTUNITIES, input.opportunityId)
  );
  if (!opp) {
    throw new Error(`Opportunity not found: ${input.opportunityId}`);
  }

  const now = new Date().toISOString();
  const actor = input.actor?.trim() || ctx.actor?.trim() || "Location Owner";
  const updatedAmount =
    typeof input.amountUsd === "number" && !Number.isNaN(input.amountUsd)
      ? Math.max(0, input.amountUsd)
      : opp.amountUsd;
  const reviewRating =
    opp.type === "completed_job" ? input.reviewRating || 5 : opp.reviewRating;

  const updatedOpp: Opportunity = {
    ...opp,
    amountUsd: updatedAmount,
    ...(reviewRating !== undefined ? { reviewRating } : {}),
    status: "won",
    wonAt: now,
    updatedAt: now,
  };

  const summary =
    updatedOpp.type === "completed_job"
      ? `Verified ${updatedOpp.reviewRating || 5}-star Google review won for ${updatedOpp.serviceType}.`
      : updatedOpp.type === "dead_quote"
        ? `Revived ${updatedOpp.ageDays}-day dead quote for ${updatedOpp.serviceType} ($${updatedOpp.amountUsd.toLocaleString("en-US")}).`
        : `Saved missed call & booked ${updatedOpp.serviceType} ($${updatedOpp.amountUsd.toLocaleString("en-US")}).`;

  const operationReceipt = createOperationReceiptV2({
    orgId,
    tenantId,
    actor,
    operation: "winback.opportunity.marked_won",
    intent: {
      summary,
      scope_classification: "data_modifying",
    },
    guardrails: ["verified_outcome_recorded", "amos_receipt_v2"],
    validation: [
      {
        id: "opportunity_exists",
        status: "passed",
        detail: `Opportunity ${updatedOpp.id} transitioned to status=won`,
      },
    ],
    inputs: {
      opportunityId: updatedOpp.id,
      amountUsd: updatedOpp.amountUsd,
      reviewRating: updatedOpp.reviewRating ?? null,
    },
    outputs: {
      opportunityId: updatedOpp.id,
      status: "won",
      wonAt: now,
      revenueImpactUsd:
        updatedOpp.type === "completed_job" ? 0 : updatedOpp.amountUsd,
    },
    resultSummary: summary,
    createdAt: now,
  });

  await persistAndEmitReceipt(db, operationReceipt);

  const seq = await allocateNextSequence(orgId, 1);
  const receiptEntry: ReceiptLogEntry = {
    id: operationReceipt.receipt_id,
    receiptHash: operationReceipt.receipt_hash,
    action: "marked_won",
    opportunityId: updatedOpp.id,
    customerName: updatedOpp.customerName,
    businessLocation: updatedOpp.businessLocation,
    actor,
    summary,
    revenueImpactUsd:
      updatedOpp.type === "completed_job" ? undefined : updatedOpp.amountUsd,
    timestamp: now,
    orderIndex: seq,
  };

  await db.withOrg(orgId, async (orgCtx) => {
    await orgCtx.putRecord(COLLECTION_OPPORTUNITIES, updatedOpp.id, updatedOpp);
    await orgCtx.putRecord(COLLECTION_RECEIPT_LOG, receiptEntry.id, receiptEntry);
  });

  const scorecard = await computeMondayScorecard(orgId);

  return {
    opportunity: updatedOpp,
    receipt: receiptEntry,
    operationReceipt,
    scorecard,
  };
}
