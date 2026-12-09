import type {
  AttributionRow,
  Campaign,
  CampaignSegment,
  FunnelMetrics,
  GovernanceReceipt,
  Lead,
  LeadSource,
  LeadStage,
  ReceiptAction,
  SegmentInfo,
  StageBreakdown,
} from "./types.ts";

export const LEAD_STAGES: LeadStage[] = ["new", "contacted", "proposal", "won"];
export const LEAD_SOURCES: LeadSource[] = [
  "Organic",
  "X/LinkedIn",
  "Referral",
  "Direct",
];
export const CAMPAIGN_SEGMENTS: CampaignSegment[] = [
  "all_leads",
  "quiet_30d",
  "proposals_open",
];

const DEFAULT_SES_DOMAIN = "mail.amoslabs.com";

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

function createInitialLeads(): Lead[] {
  return [
    {
      id: "lead_101",
      name: "Hannah Mercer",
      email: "hannah@mercerbuild.co",
      company: "Mercer Field Services",
      stage: "won",
      value: 2400,
      source: "Referral",
      lastActivityAt: daysAgoIso(2),
      notes: "Migrated 420 homeowner contacts from HubSpot. Stripe Connect billing active.",
      stripeCustomerId: "cus_Q9mR2xMercer01",
      createdAt: daysAgoIso(28),
    },
    {
      id: "lead_102",
      name: "Devon Brooks",
      email: "devon@northstarstudio.io",
      company: "Northstar Brand Studio",
      stage: "won",
      value: 1850,
      source: "X/LinkedIn",
      lastActivityAt: daysAgoIso(4),
      notes: "Agency license + SES sending domain verified for client nurture workflows.",
      stripeCustomerId: "cus_Q9mR5kNorth02",
      createdAt: daysAgoIso(24),
    },
    {
      id: "lead_103",
      name: "Priya Nair",
      email: "priya@veridianops.com",
      company: "Veridian Ops Advisory",
      stage: "won",
      value: 3200,
      source: "Organic",
      lastActivityAt: daysAgoIso(6),
      notes: "Signed annual AMOS micro-business suite after organic MCP discovery.",
      stripeCustomerId: "cus_Q9mR8pVerid03",
      createdAt: daysAgoIso(35),
    },
    {
      id: "lead_104",
      name: "Marcus Vance",
      email: "marcus@vanceplumbing.net",
      company: "Vance Mechanical Group",
      stage: "proposal",
      value: 2900,
      source: "Organic",
      lastActivityAt: daysAgoIso(3),
      notes: "Proposal sent for CRM + automated seasonal maintenance nurture sequence.",
      createdAt: daysAgoIso(14),
    },
    {
      id: "lead_105",
      name: "Elena Rostova",
      email: "elena@kestrelcraft.ai",
      company: "Kestrel Craft Labs",
      stage: "proposal",
      value: 4500,
      source: "X/LinkedIn",
      lastActivityAt: daysAgoIso(5),
      notes: "Reviewing MCP integration spec for autonomous outbound drafts with human approval.",
      createdAt: daysAgoIso(19),
    },
    {
      id: "lead_106",
      name: "Tomás Delgado",
      email: "tomas@solsticeaccounting.co",
      company: "Solstice Advisory CPA",
      stage: "contacted",
      value: 1600,
      source: "Referral",
      lastActivityAt: daysAgoIso(38),
      notes: "Quiet 30d+ after initial discovery call — strong fit for Q2 tax-prep reactivation.",
      createdAt: daysAgoIso(49),
    },
    {
      id: "lead_107",
      name: "Claire Whitfield",
      email: "claire@whitfielddesign.co",
      company: "Whitfield Architecture",
      stage: "contacted",
      value: 2100,
      source: "Direct",
      lastActivityAt: daysAgoIso(44),
      notes: "Requested Stripe attribution demo; paused during studio relocation.",
      createdAt: daysAgoIso(52),
    },
    {
      id: "lead_108",
      name: "Jordan Takahashi",
      email: "jordan@harborfreightops.io",
      company: "Harbor Logistics SMB",
      stage: "new",
      value: 3400,
      source: "Direct",
      lastActivityAt: daysAgoIso(1),
      notes: "Inbound from AMOS Marketplace listing; wants governed SES campaigns.",
      createdAt: daysAgoIso(1),
    },
    {
      id: "lead_109",
      name: "Nadia Al-Mansoor",
      email: "nadia@crestlinehealth.org",
      company: "Crestline Wellness Clinic",
      stage: "new",
      value: 1950,
      source: "X/LinkedIn",
      lastActivityAt: daysAgoIso(33),
      notes: "Signed up for ROI calculator; no reply yet — eligible for quiet_30d reactivation.",
      createdAt: daysAgoIso(34),
    },
  ];
}

function createInitialCampaigns(): Campaign[] {
  return [
    {
      id: "cmp_201",
      name: "Quiet 30d Pipeline Reactivation",
      subject: "Quick check-in + 15-min AMOS CRM walkthrough?",
      bodyPreview:
        "Hi {{first_name}} — noticed we haven't connected in 30+ days. We just shipped zero-bloat Stripe Connect attribution and governed SES sequences. Want a live 15-minute walkthrough this week?",
      segment: "quiet_30d",
      recipientCount: 3,
      senderDomain: DEFAULT_SES_DOMAIN,
      status: "pending_approval",
      createdBy: "ai_agent",
      createdAt: daysAgoIso(1),
    },
    {
      id: "cmp_202",
      name: "Open Proposals — Executive ROI Brief",
      subject: "Your custom CRM + Stripe attribution rollout plan",
      bodyPreview:
        "Hi {{first_name}} — attaching the 7-day migration checklist for {{company}}. Every outbound touch stays gated behind your approval queue while Stripe MRR updates in real time.",
      segment: "proposals_open",
      recipientCount: 2,
      senderDomain: DEFAULT_SES_DOMAIN,
      status: "pending_approval",
      createdBy: "ai_agent",
      createdAt: daysAgoIso(0.5),
    },
    {
      id: "cmp_200",
      name: "Q1 Product Release — Governed Funnel Launch",
      subject: "Meet AMOS CRM & Marketing Funnel (Standalone Edition)",
      bodyPreview:
        "We replaced legacy monolithic CRM screens with a fast, MCP-native workspace tied directly to SES sending domains and Stripe Connect conversions.",
      segment: "all_leads",
      recipientCount: 9,
      senderDomain: DEFAULT_SES_DOMAIN,
      status: "approved_sent",
      createdBy: "human_operator",
      createdAt: daysAgoIso(7),
      approvedBy: "human:founder@amoslabs.com",
      approvedAt: daysAgoIso(7),
      receiptId: "rcpt_8994",
    },
  ];
}

function createInitialReceipts(): GovernanceReceipt[] {
  return [
    {
      id: "rcpt_8999",
      timestamp: daysAgoIso(0.5),
      action: "campaign.drafted",
      actor: "agent:amos-growth",
      targetId: "cmp_202",
      summary:
        "Drafted campaign 'Open Proposals — Executive ROI Brief' for segment proposals_open (2 recipients). Parked in pending_approval.",
      policy: "SES_APPROVAL_GATE_V1",
      status: "logged",
    },
    {
      id: "rcpt_8998",
      timestamp: daysAgoIso(1),
      action: "campaign.drafted",
      actor: "agent:amos-growth",
      targetId: "cmp_201",
      summary:
        "Drafted campaign 'Quiet 30d Pipeline Reactivation' for segment quiet_30d (3 recipients). Parked in pending_approval.",
      policy: "SES_APPROVAL_GATE_V1",
      status: "logged",
    },
    {
      id: "rcpt_8997",
      timestamp: daysAgoIso(1),
      action: "lead.created",
      actor: "human:operator",
      targetId: "lead_108",
      summary:
        "Created lead Jordan Takahashi (Harbor Logistics SMB, $3,400, Direct) in stage new.",
      policy: "CRM_WRITE_AUDIT",
      status: "logged",
    },
    {
      id: "rcpt_8995",
      timestamp: daysAgoIso(2),
      action: "lead.stage_advanced",
      actor: "human:operator",
      targetId: "lead_101",
      summary:
        "Advanced Mercer Field Services to won ($2,400 MRR) and linked Stripe Connect cus_Q9mR2xMercer01.",
      policy: "STRIPE_ATTRIBUTION_SYNC",
      status: "approved",
    },
    {
      id: "rcpt_8994",
      timestamp: daysAgoIso(7),
      action: "campaign.approved_sent",
      actor: "human:founder@amoslabs.com",
      targetId: "cmp_200",
      summary:
        "Human approved and dispatched 'Q1 Product Release — Governed Funnel Launch' to 9 recipients via mail.amoslabs.com.",
      policy: "SES_APPROVAL_GATE_V1",
      status: "approved",
    },
  ];
}

interface CrmStoreState {
  leads: Lead[];
  campaigns: Campaign[];
  receipts: GovernanceReceipt[];
  seq: number;
}

const globalForStore = globalThis as unknown as {
  __amosCrmFunnelStore?: CrmStoreState;
};

function createFreshState(): CrmStoreState {
  return {
    leads: createInitialLeads(),
    campaigns: createInitialCampaigns(),
    receipts: createInitialReceipts(),
    seq: 9000,
  };
}

function getState(): CrmStoreState {
  if (!globalForStore.__amosCrmFunnelStore) {
    globalForStore.__amosCrmFunnelStore = createFreshState();
  }
  return globalForStore.__amosCrmFunnelStore;
}

export function resetStore(): void {
  globalForStore.__amosCrmFunnelStore = createFreshState();
}

function nextId(prefix: string): string {
  const state = getState();
  state.seq += 1;
  return `${prefix}_${state.seq}`;
}

export function isQuiet30d(lead: Lead, nowMs = Date.now()): boolean {
  if (lead.stage === "won") return false;
  const lastMs = new Date(lead.lastActivityAt).getTime();
  if (Number.isNaN(lastMs)) return false;
  return nowMs - lastMs >= 30 * 24 * 60 * 60 * 1000;
}

export function getLeadsForSegment(segment: CampaignSegment): Lead[] {
  const { leads } = getState();
  if (segment === "all_leads") return leads;
  if (segment === "quiet_30d") return leads.filter((l) => isQuiet30d(l));
  if (segment === "proposals_open") {
    return leads.filter((l) => l.stage === "proposal");
  }
  return leads;
}

export function getSegmentsSummary(): SegmentInfo[] {
  return [
    {
      id: "all_leads",
      label: "All Leads",
      description: "Every active contact across all funnel stages",
      recipientCount: getLeadsForSegment("all_leads").length,
    },
    {
      id: "quiet_30d",
      label: "Quiet 30d+",
      description: "Non-won leads with no touchpoint in 30+ days",
      recipientCount: getLeadsForSegment("quiet_30d").length,
    },
    {
      id: "proposals_open",
      label: "Proposals Open",
      description: "Qualified accounts currently in the proposal stage",
      recipientCount: getLeadsForSegment("proposals_open").length,
    },
  ];
}

export function addReceipt(input: {
  action: ReceiptAction;
  actor: string;
  targetId: string;
  summary: string;
  policy: string;
  status?: "logged" | "approved" | "blocked";
}): GovernanceReceipt {
  const state = getState();
  const receipt: GovernanceReceipt = {
    id: nextId("rcpt"),
    timestamp: new Date().toISOString(),
    action: input.action,
    actor: input.actor,
    targetId: input.targetId,
    summary: input.summary,
    policy: input.policy,
    status: input.status ?? "logged",
  };
  state.receipts.unshift(receipt);
  return receipt;
}

export function listReceipts(limit = 30): GovernanceReceipt[] {
  return getState().receipts.slice(0, limit);
}

export function listLeads(filters?: {
  stage?: LeadStage;
  source?: LeadSource;
  segment?: CampaignSegment;
}): Lead[] {
  let result = filters?.segment
    ? getLeadsForSegment(filters.segment)
    : [...getState().leads];

  if (filters?.stage) {
    result = result.filter((l) => l.stage === filters.stage);
  }
  if (filters?.source) {
    result = result.filter((l) => l.source === filters.source);
  }
  return result;
}

export function getNextStage(stage: LeadStage): LeadStage | null {
  const idx = LEAD_STAGES.indexOf(stage);
  if (idx === -1 || idx >= LEAD_STAGES.length - 1) return null;
  return LEAD_STAGES[idx + 1];
}

export function upsertLead(
  input: {
    id?: string;
    name: string;
    email: string;
    company: string;
    stage?: LeadStage;
    value: number;
    source?: LeadSource;
    notes?: string;
    lastActivityAt?: string;
  },
  actor = "human:operator"
): { lead: Lead; created: boolean; receipt: GovernanceReceipt } {
  const state = getState();
  const normalizedEmail = input.email.trim().toLowerCase();
  const existing = state.leads.find(
    (l) =>
      (input.id && l.id === input.id) ||
      l.email.toLowerCase() === normalizedEmail
  );

  const stage: LeadStage =
    input.stage && LEAD_STAGES.includes(input.stage)
      ? input.stage
      : existing?.stage ?? "new";
  const source: LeadSource =
    input.source && LEAD_SOURCES.includes(input.source)
      ? input.source
      : existing?.source ?? "Organic";
  const value = Math.max(0, Math.round(Number(input.value) || 0));

  if (existing) {
    const prevStage = existing.stage;
    existing.name = input.name.trim() || existing.name;
    existing.email = normalizedEmail || existing.email;
    existing.company = input.company.trim() || existing.company;
    existing.stage = stage;
    existing.value = value;
    existing.source = source;
    if (input.notes !== undefined) existing.notes = input.notes.trim();
    existing.lastActivityAt = input.lastActivityAt ?? new Date().toISOString();
    if (stage === "won" && !existing.stripeCustomerId) {
      existing.stripeCustomerId = `cus_Amos${existing.id.replace(/\D/g, "")}`;
    }

    const receipt = addReceipt({
      action: prevStage !== stage ? "lead.stage_advanced" : "lead.updated",
      actor,
      targetId: existing.id,
      summary:
        prevStage !== stage
          ? `Moved ${existing.company} (${existing.name}) from ${prevStage} to ${stage} ($${existing.value.toLocaleString()}).`
          : `Updated lead ${existing.company} (${existing.name}, $${existing.value.toLocaleString()}).`,
      policy: stage === "won" ? "STRIPE_ATTRIBUTION_SYNC" : "CRM_WRITE_AUDIT",
      status: stage === "won" ? "approved" : "logged",
    });

    return { lead: existing, created: false, receipt };
  }

  const now = new Date().toISOString();
  const id = nextId("lead");
  const lead: Lead = {
    id,
    name: input.name.trim(),
    email: normalizedEmail,
    company: input.company.trim(),
    stage,
    value,
    source,
    lastActivityAt: input.lastActivityAt ?? now,
    notes: (input.notes ?? "").trim(),
    stripeCustomerId:
      stage === "won" ? `cus_Amos${id.replace(/\D/g, "")}` : undefined,
    createdAt: now,
  };

  state.leads.unshift(lead);
  const receipt = addReceipt({
    action: "lead.created",
    actor,
    targetId: lead.id,
    summary: `Created lead ${lead.name} (${lead.company}, $${lead.value.toLocaleString()}, ${lead.source}) in stage ${lead.stage}.`,
    policy: "CRM_WRITE_AUDIT",
    status: "logged",
  });

  return { lead, created: true, receipt };
}

export function patchLead(
  input: {
    id: string;
    stage?: LeadStage;
    advanceStage?: boolean;
    value?: number;
    source?: LeadSource;
    notes?: string;
  },
  actor = "human:operator"
): { lead: Lead; receipt: GovernanceReceipt } | null {
  const state = getState();
  const lead = state.leads.find((l) => l.id === input.id);
  if (!lead) return null;

  const prevStage = lead.stage;
  let targetStage = lead.stage;

  if (input.advanceStage) {
    const next = getNextStage(lead.stage);
    if (next) targetStage = next;
  } else if (input.stage && LEAD_STAGES.includes(input.stage)) {
    targetStage = input.stage;
  }

  lead.stage = targetStage;
  if (input.value !== undefined && Number.isFinite(Number(input.value))) {
    lead.value = Math.max(0, Math.round(Number(input.value)));
  }
  if (input.source && LEAD_SOURCES.includes(input.source)) {
    lead.source = input.source;
  }
  if (input.notes !== undefined) {
    lead.notes = input.notes.trim();
  }
  lead.lastActivityAt = new Date().toISOString();

  if (lead.stage === "won" && !lead.stripeCustomerId) {
    lead.stripeCustomerId = `cus_Amos${lead.id.replace(/\D/g, "")}`;
  }

  const stageChanged = prevStage !== lead.stage;
  const receipt = addReceipt({
    action: stageChanged ? "lead.stage_advanced" : "lead.updated",
    actor,
    targetId: lead.id,
    summary: stageChanged
      ? `Advanced ${lead.company} from ${prevStage} → ${lead.stage} ($${lead.value.toLocaleString()})${
          lead.stage === "won" && lead.stripeCustomerId
            ? ` · Stripe Connect ${lead.stripeCustomerId}`
            : ""
        }.`
      : `Updated lead ${lead.company} ($${lead.value.toLocaleString()}).`,
    policy:
      lead.stage === "won" ? "STRIPE_ATTRIBUTION_SYNC" : "CRM_WRITE_AUDIT",
    status: lead.stage === "won" ? "approved" : "logged",
  });

  return { lead, receipt };
}

export function listCampaigns(): Campaign[] {
  return [...getState().campaigns];
}

export function draftCampaign(
  input: {
    name: string;
    subject: string;
    bodyPreview: string;
    segment: CampaignSegment;
    senderDomain?: string;
    createdBy?: "ai_agent" | "human_operator";
  },
  actor?: string
): { campaign: Campaign; receipt: GovernanceReceipt } {
  const state = getState();
  const segment: CampaignSegment = CAMPAIGN_SEGMENTS.includes(input.segment)
    ? input.segment
    : "all_leads";
  const recipientCount = getLeadsForSegment(segment).length;
  const createdBy = input.createdBy ?? "human_operator";

  // GOVERNANCE RAIL: Every campaign MUST enter pending_approval.
  // Never auto-send unapproved blasts, regardless of caller inputs.
  const campaign: Campaign = {
    id: nextId("cmp"),
    name: input.name.trim(),
    subject: input.subject.trim(),
    bodyPreview: input.bodyPreview.trim(),
    segment,
    recipientCount,
    senderDomain: (input.senderDomain || DEFAULT_SES_DOMAIN).trim(),
    status: "pending_approval",
    createdBy,
    createdAt: new Date().toISOString(),
  };

  state.campaigns.unshift(campaign);

  const receipt = addReceipt({
    action: "campaign.drafted",
    actor:
      actor ?? (createdBy === "ai_agent" ? "agent:amos-growth" : "human:operator"),
    targetId: campaign.id,
    summary: `Drafted campaign '${campaign.name}' for segment ${campaign.segment} (${campaign.recipientCount} recipients). Parked in pending_approval — human click required to send.`,
    policy: "SES_APPROVAL_GATE_V1",
    status: "logged",
  });

  return { campaign, receipt };
}

export function reviewCampaign(input: {
  id: string;
  action: "approve" | "reject";
  approvedBy?: string;
}):
  | { ok: true; campaign: Campaign; receipt: GovernanceReceipt }
  | { ok: false; code: number; error: string } {
  const state = getState();
  const campaign = state.campaigns.find((c) => c.id === input.id);
  if (!campaign) {
    return { ok: false, code: 404, error: `Campaign '${input.id}' not found.` };
  }
  if (campaign.status !== "pending_approval") {
    return {
      ok: false,
      code: 409,
      error: `Campaign '${campaign.id}' is already '${campaign.status}' and cannot be re-processed.`,
    };
  }

  const reviewer = (input.approvedBy || "human:operator").trim();
  const now = new Date().toISOString();

  // Re-evaluate live segment count at send time
  campaign.recipientCount = getLeadsForSegment(campaign.segment).length;
  campaign.approvedBy = reviewer;
  campaign.approvedAt = now;

  if (input.action === "approve") {
    campaign.status = "approved_sent";
    const receipt = addReceipt({
      action: "campaign.approved_sent",
      actor: reviewer,
      targetId: campaign.id,
      summary: `Human approved & dispatched '${campaign.name}' to ${campaign.recipientCount} recipients in ${campaign.segment} via ${campaign.senderDomain}.`,
      policy: "SES_APPROVAL_GATE_V1",
      status: "approved",
    });
    campaign.receiptId = receipt.id;
    return { ok: true, campaign, receipt };
  }

  campaign.status = "rejected";
  const receipt = addReceipt({
    action: "campaign.rejected",
    actor: reviewer,
    targetId: campaign.id,
    summary: `Human rejected campaign '${campaign.name}' (${campaign.segment}). Blocked from SES dispatch.`,
    policy: "SES_APPROVAL_GATE_V1",
    status: "blocked",
  });
  campaign.receiptId = receipt.id;
  return { ok: true, campaign, receipt };
}

export function getFunnelMetrics(): FunnelMetrics {
  const { leads, campaigns } = getState();

  const stageBreakdown: StageBreakdown[] = LEAD_STAGES.map((stage) => {
    const items = leads.filter((l) => l.stage === stage);
    return {
      stage,
      count: items.length,
      value: items.reduce((sum, l) => sum + l.value, 0),
    };
  });

  const wonLeads = leads.filter((l) => l.stage === "won");
  const openLeads = leads.filter((l) => l.stage !== "won");

  const wonMrr = wonLeads.reduce((sum, l) => sum + l.value, 0);
  const openPipelineValue = openLeads.reduce((sum, l) => sum + l.value, 0);
  const totalPipelineValue = wonMrr + openPipelineValue;
  const winRate =
    leads.length > 0 ? Math.round((wonLeads.length / leads.length) * 1000) / 10 : 0;

  const attribution: AttributionRow[] = LEAD_SOURCES.map((source) => {
    const srcLeads = leads.filter((l) => l.source === source);
    const srcProposals = srcLeads.filter((l) => l.stage === "proposal");
    const srcWon = srcLeads.filter((l) => l.stage === "won");
    const pipelineValue = srcLeads
      .filter((l) => l.stage !== "won")
      .reduce((sum, l) => sum + l.value, 0);
    const attributedMrr = srcWon.reduce((sum, l) => sum + l.value, 0);
    const conversionRate =
      srcLeads.length > 0
        ? Math.round((srcWon.length / srcLeads.length) * 1000) / 10
        : 0;
    const avgDealValue =
      srcWon.length > 0 ? Math.round(attributedMrr / srcWon.length) : 0;

    return {
      source,
      leads: srcLeads.length,
      proposals: srcProposals.length,
      won: srcWon.length,
      conversionRate,
      pipelineValue,
      attributedMrr,
      avgDealValue,
    };
  });

  return {
    totalLeads: leads.length,
    openPipelineValue,
    wonMrr,
    totalPipelineValue,
    winRate,
    pendingApprovals: campaigns.filter((c) => c.status === "pending_approval")
      .length,
    sentCampaigns: campaigns.filter((c) => c.status === "approved_sent").length,
    quiet30dCount: getLeadsForSegment("quiet_30d").length,
    proposalsOpenCount: getLeadsForSegment("proposals_open").length,
    stageBreakdown,
    attribution,
  };
}
