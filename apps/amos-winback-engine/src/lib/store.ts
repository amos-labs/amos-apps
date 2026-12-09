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

interface StoreState {
  opportunities: Opportunity[];
  drafts: ApprovalDraft[];
  receipts: ReceiptLogEntry[];
  sequence: number;
}

const DEFAULT_REVIEW_URLS: Record<string, string> = {
  "Apex Roofing — North Dallas": "https://g.page/r/apex-roofing-north-dallas/review",
  "BrightSmile Dental — Austin": "https://g.page/r/brightsmile-dental-austin/review",
  "Summit HVAC — Plano": "https://g.page/r/summit-hvac-plano/review",
  "Lumina MedSpa — Frisco": "https://g.page/r/lumina-medspa-frisco/review",
};

function createInitialState(): StoreState {
  const opportunities: Opportunity[] = [
    // Completed Jobs -> Google Review Requests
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
    },

    // 30-Day Dead Quotes -> Win-Back Sequences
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
    },

    // Missed Calls -> Instant Text-Back Log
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
      offerSummary: "Direct 5-star Google review SMS",
      status: "pending_approval",
      requestedBy: "amos_mcp",
      createdAt: "2026-12-09T09:12:00Z",
    },
    {
      id: "drf_502",
      opportunityId: "opp_quote_202",
      opportunityType: "dead_quote",
      customerName: "Sofia Lindqvist",
      businessLocation: "BrightSmile Dental — Austin",
      destination: "sofia.lindqvist@example.com",
      channel: "email",
      subject: "Quick check-in on your Invisalign + Full-Arch Alignment Plan quote ($9,600)",
      body: "Hi Sofia,\n\nWe still have your $9,600 Invisalign + Full-Arch Alignment Plan estimate on file from 31 days ago. We just opened two priority consult slots this week and can lock in 0% 12-month financing plus a complimentary digital scan refresh if you reply by Friday.\n\nWant me to hold a spot for you?\n— BrightSmile Dental — Austin",
      offerSummary: "0% 12-mo financing + priority consult slot",
      status: "pending_approval",
      requestedBy: "amos_mcp",
      createdAt: "2026-12-09T09:40:00Z",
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
      offerSummary: "Instant missed-call rescue SMS (24s SLA)",
      status: "pending_approval",
      requestedBy: "operator_ui",
      createdAt: "2026-12-09T16:14:24Z",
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
      summary: "Approved instant missed-call text-back for Active Roof Leak Over Garage (19s SLA).",
      timestamp: "2026-12-09T15:33:00Z",
    },
    {
      id: "rcpt_902",
      action: "marked_won",
      opportunityId: "opp_quote_203",
      customerName: "Greg Kowalski",
      businessLocation: "Summit HVAC — Plano",
      actor: "Location Owner",
      summary: "Revived 38-day dead quote for Dual-Zone Carrier 18-SEER AC Replacement.",
      revenueImpactUsd: 11850,
      timestamp: "2026-12-08T17:10:00Z",
    },
    {
      id: "rcpt_903",
      action: "marked_won",
      opportunityId: "opp_call_303",
      customerName: "Omar Haddad",
      businessLocation: "BrightSmile Dental — Austin",
      actor: "Front Desk Lead",
      summary: "Saved missed emergency call and booked Same-Day Cracked Crown appointment.",
      revenueImpactUsd: 1650,
      timestamp: "2026-12-08T13:18:00Z",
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
      summary: "Approved personalized Google review SMS with direct Frisco review URL.",
      timestamp: "2026-12-08T10:15:00Z",
    },
    {
      id: "rcpt_905",
      action: "marked_won",
      opportunityId: "opp_job_103",
      customerName: "Trevor & Kim Park",
      businessLocation: "Summit HVAC — Plano",
      actor: "Location Owner",
      summary: "Verified 5-star Google review posted for 4-Ton Heat Pump Tune-Up & Duct Seal.",
      timestamp: "2026-12-06T11:30:00Z",
    },
  ];

  return {
    opportunities,
    drafts,
    receipts,
    sequence: 1000,
  };
}

const globalForWinback = globalThis as unknown as {
  __amosWinbackStore?: StoreState;
};

function getState(): StoreState {
  if (!globalForWinback.__amosWinbackStore) {
    globalForWinback.__amosWinbackStore = createInitialState();
  }
  return globalForWinback.__amosWinbackStore;
}

export function resetStore(): void {
  globalForWinback.__amosWinbackStore = createInitialState();
}

function nextId(prefix: string): string {
  const state = getState();
  state.sequence += 1;
  return `${prefix}_${state.sequence}`;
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

export function computeMondayScorecard(): MondayScorecard {
  const state = getState();
  const completedJobs = state.opportunities.filter((o) => o.type === "completed_job");
  const deadQuotes = state.opportunities.filter((o) => o.type === "dead_quote");
  const missedCalls = state.opportunities.filter((o) => o.type === "missed_call");

  const reviewsRequested = completedJobs.filter(
    (o) => o.status === "sent" || o.status === "won"
  ).length;
  const reviewsWon = completedJobs.filter((o) => o.status === "won").length;

  const revivedQuotes = deadQuotes.filter((o) => o.status === "won");
  const deadQuotesRevivedUsd = revivedQuotes.reduce((sum, o) => sum + o.amountUsd, 0);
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
      ? Math.round(responseSpeeds.reduce((sum, s) => sum + s, 0) / responseSpeeds.length)
      : 0;

  const messagesAwaitingApproval = state.drafts.filter(
    (d) => d.status === "pending_approval"
  ).length;

  const totalApprovedSent = state.receipts.filter(
    (r) => r.action === "approved_and_sent"
  ).length;

  const locationCount = new Set(state.opportunities.map((o) => o.businessLocation)).size;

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

export function getSnapshot(filters?: {
  type?: OpportunityType;
  status?: OpportunityStatus;
  location?: string;
  minAgeDays?: number;
}): WinbackSnapshot {
  const state = getState();
  let opportunities = [...state.opportunities];

  if (filters?.type) {
    opportunities = opportunities.filter((o) => o.type === filters.type);
  }
  if (filters?.status) {
    opportunities = opportunities.filter((o) => o.status === filters.status);
  }
  if (filters?.location && filters.location !== "all") {
    opportunities = opportunities.filter((o) => o.businessLocation === filters.location);
  }
  if (typeof filters?.minAgeDays === "number" && !Number.isNaN(filters.minAgeDays)) {
    opportunities = opportunities.filter((o) => o.ageDays >= filters.minAgeDays!);
  }

  return {
    opportunities,
    drafts: [...state.drafts],
    receipts: [...state.receipts],
    scorecard: computeMondayScorecard(),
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

export function createOpportunity(input: CreateOpportunityInput): {
  opportunity: Opportunity;
  draft?: ApprovalDraft;
  scorecard: MondayScorecard;
} {
  const state = getState();
  const now = new Date().toISOString();
  const prefix =
    input.type === "completed_job"
      ? "opp_job"
      : input.type === "dead_quote"
        ? "opp_quote"
        : "opp_call";

  const opportunity: Opportunity = {
    id: nextId(prefix),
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
  };

  state.opportunities.unshift(opportunity);
  state.receipts.unshift({
    id: nextId("rcpt"),
    action: "opportunity_created",
    opportunityId: opportunity.id,
    customerName: opportunity.customerName,
    businessLocation: opportunity.businessLocation,
    actor: "Operator",
    summary: `Logged new ${opportunity.type.replace("_", " ")} record: ${opportunity.serviceType} ($${opportunity.amountUsd.toLocaleString("en-US")}).`,
    timestamp: now,
  });

  let draft: ApprovalDraft | undefined;
  if (input.autoQueueDraft) {
    const queued = queueMessageDraft({
      opportunityId: opportunity.id,
      channel: input.channel || "sms",
      requestedBy: "operator_ui",
    });
    draft = queued.draft;
  }

  return {
    opportunity,
    draft,
    scorecard: computeMondayScorecard(),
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

export function queueMessageDraft(input: QueueMessageInput): {
  opportunity: Opportunity;
  draft: ApprovalDraft;
  receipt: ReceiptLogEntry;
  scorecard: MondayScorecard;
} {
  const state = getState();
  const opp = state.opportunities.find((o) => o.id === input.opportunityId);
  if (!opp) {
    throw new Error(`Opportunity not found: ${input.opportunityId}`);
  }

  const channel: Channel = input.channel === "email" ? "email" : "sms";
  const generated =
    opp.type === "completed_job"
      ? buildReviewDraftCopy(opp, channel, input.googleReviewUrl)
      : opp.type === "dead_quote"
        ? buildQuoteWinbackCopy(opp, channel, input.offerSummary)
        : buildMissedCallCopy(opp, channel);

  const now = new Date().toISOString();
  const draft: ApprovalDraft = {
    id: nextId("drf"),
    opportunityId: opp.id,
    opportunityType: opp.type,
    customerName: opp.customerName,
    businessLocation: opp.businessLocation,
    destination: channel === "email" ? opp.email : opp.phone,
    channel,
    subject: input.subject?.trim() || generated.subject,
    body: input.body?.trim() || generated.body,
    offerSummary: input.offerSummary?.trim() || generated.offerSummary,
    status: "pending_approval",
    requestedBy: input.requestedBy || "operator_ui",
    createdAt: now,
  };

  if (opp.status === "new" || opp.status === "skipped") {
    opp.status = "drafted";
  }
  opp.updatedAt = now;

  state.drafts.unshift(draft);

  const receipt: ReceiptLogEntry = {
    id: nextId("rcpt"),
    action: "draft_queued",
    opportunityId: opp.id,
    draftId: draft.id,
    customerName: opp.customerName,
    businessLocation: opp.businessLocation,
    channel,
    destination: draft.destination,
    actor: draft.requestedBy === "amos_mcp" ? "AMOS MCP Agent" : "Operator",
    summary: `Queued ${channel.toUpperCase()} draft for human approval (${draft.offerSummary || opp.type}).`,
    timestamp: now,
  };
  state.receipts.unshift(receipt);

  return {
    opportunity: opp,
    draft,
    receipt,
    scorecard: computeMondayScorecard(),
  };
}

export function approveAndSendDraft(input: {
  draftId: string;
  editedBody?: string;
  actor?: string;
}): {
  draft: ApprovalDraft;
  opportunity?: Opportunity;
  receipt: ReceiptLogEntry;
  scorecard: MondayScorecard;
} {
  const state = getState();
  const draft = state.drafts.find((d) => d.id === input.draftId);
  if (!draft) {
    throw new Error(`Draft not found: ${input.draftId}`);
  }
  if (draft.status !== "pending_approval") {
    throw new Error(`Draft ${input.draftId} is already ${draft.status}`);
  }

  const now = new Date().toISOString();
  const actor = input.actor?.trim() || "Location Owner";
  if (input.editedBody && input.editedBody.trim().length > 0) {
    draft.body = input.editedBody.trim();
  }

  const receiptId = nextId("rcpt");
  draft.status = "approved_sent";
  draft.decidedAt = now;
  draft.decidedBy = actor;
  draft.receiptId = receiptId;

  const opp = state.opportunities.find((o) => o.id === draft.opportunityId);
  if (opp && opp.status !== "won") {
    opp.status = "sent";
    opp.updatedAt = now;
  }

  const receipt: ReceiptLogEntry = {
    id: receiptId,
    action: "approved_and_sent",
    opportunityId: draft.opportunityId,
    draftId: draft.id,
    customerName: draft.customerName,
    businessLocation: draft.businessLocation,
    channel: draft.channel,
    destination: draft.destination,
    actor,
    summary: `Approved & dispatched ${draft.channel.toUpperCase()} to ${draft.destination} (${draft.offerSummary || draft.opportunityType}).`,
    timestamp: now,
  };

  state.receipts.unshift(receipt);

  return {
    draft,
    opportunity: opp,
    receipt,
    scorecard: computeMondayScorecard(),
  };
}

export function skipDraft(input: {
  draftId: string;
  actor?: string;
  reason?: string;
}): {
  draft: ApprovalDraft;
  opportunity?: Opportunity;
  receipt: ReceiptLogEntry;
  scorecard: MondayScorecard;
} {
  const state = getState();
  const draft = state.drafts.find((d) => d.id === input.draftId);
  if (!draft) {
    throw new Error(`Draft not found: ${input.draftId}`);
  }
  if (draft.status !== "pending_approval") {
    throw new Error(`Draft ${input.draftId} is already ${draft.status}`);
  }

  const now = new Date().toISOString();
  const actor = input.actor?.trim() || "Location Owner";
  const receiptId = nextId("rcpt");
  draft.status = "skipped";
  draft.decidedAt = now;
  draft.decidedBy = actor;
  draft.receiptId = receiptId;

  const opp = state.opportunities.find((o) => o.id === draft.opportunityId);
  if (opp && opp.status === "drafted") {
    opp.status = "skipped";
    opp.updatedAt = now;
  }

  const receipt: ReceiptLogEntry = {
    id: receiptId,
    action: "draft_skipped",
    opportunityId: draft.opportunityId,
    draftId: draft.id,
    customerName: draft.customerName,
    businessLocation: draft.businessLocation,
    channel: draft.channel,
    destination: draft.destination,
    actor,
    summary: `Skipped queued ${draft.channel.toUpperCase()} draft${input.reason ? `: ${input.reason}` : " — no customer message sent."}`,
    timestamp: now,
  };
  state.receipts.unshift(receipt);

  return {
    draft,
    opportunity: opp,
    receipt,
    scorecard: computeMondayScorecard(),
  };
}

export function markOpportunityWon(input: {
  opportunityId: string;
  amountUsd?: number;
  reviewRating?: number;
  actor?: string;
}): {
  opportunity: Opportunity;
  receipt: ReceiptLogEntry;
  scorecard: MondayScorecard;
} {
  const state = getState();
  const opp = state.opportunities.find((o) => o.id === input.opportunityId);
  if (!opp) {
    throw new Error(`Opportunity not found: ${input.opportunityId}`);
  }

  const now = new Date().toISOString();
  const actor = input.actor?.trim() || "Location Owner";
  if (typeof input.amountUsd === "number" && !Number.isNaN(input.amountUsd)) {
    opp.amountUsd = Math.max(0, input.amountUsd);
  }
  if (opp.type === "completed_job") {
    opp.reviewRating = input.reviewRating || 5;
  }

  opp.status = "won";
  opp.wonAt = now;
  opp.updatedAt = now;

  const summary =
    opp.type === "completed_job"
      ? `Verified ${opp.reviewRating || 5}-star Google review won for ${opp.serviceType}.`
      : opp.type === "dead_quote"
        ? `Revived ${opp.ageDays}-day dead quote for ${opp.serviceType} ($${opp.amountUsd.toLocaleString("en-US")}).`
        : `Saved missed call & booked ${opp.serviceType} ($${opp.amountUsd.toLocaleString("en-US")}).`;

  const receipt: ReceiptLogEntry = {
    id: nextId("rcpt"),
    action: "marked_won",
    opportunityId: opp.id,
    customerName: opp.customerName,
    businessLocation: opp.businessLocation,
    actor,
    summary,
    revenueImpactUsd: opp.type === "completed_job" ? undefined : opp.amountUsd,
    timestamp: now,
  };

  state.receipts.unshift(receipt);

  return {
    opportunity: opp,
    receipt,
    scorecard: computeMondayScorecard(),
  };
}
