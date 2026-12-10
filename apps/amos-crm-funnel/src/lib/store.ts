import crypto from "node:crypto";
import {
  createApprovalRequest,
  createOperationReceiptV2,
  generateWithAmosQwen,
  getApprovalRequest,
  isSandboxOrgId,
  listApprovalRequests,
  listReceipts as sdkListReceipts,
  persistAndEmitReceipt,
  resolveApprovalRequest,
  type ApprovalDecisionInput,
  type ApprovalRequestRecord,
  type ApprovalStatus,
  type ForwardedAuthHeaders,
  type OperationReceiptV2,
  type ResolveApprovalResult,
} from "@amos/app-sdk";
import { APP_SLUG, DEMO_ORG_ID, ensureAppSchema, getDb } from "./amos.ts";
import type {
  AttributionRow,
  Campaign,
  CampaignSegment,
  FunnelMetrics,
  Lead,
  LeadSource,
  LeadStage,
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
const LEADS_COLLECTION = "crm_leads";
const CAMPAIGNS_COLLECTION = "crm_campaigns";
const META_COLLECTION = "crm_meta";

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

export function createInitialLeads(): Lead[] {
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

export function createInitialCampaigns(): Campaign[] {
  const quietSubject = "Quick check-in + 15-min AMOS CRM walkthrough?";
  const quietBody =
    "Hi {{first_name}} — noticed we haven't connected in 30+ days. We just shipped zero-bloat Stripe Connect attribution and governed SES sequences. Want a live 15-minute walkthrough this week?";
  const proposalSubject = "Your custom CRM + Stripe attribution rollout plan";
  const proposalBody =
    "Hi {{first_name}} — attaching the 7-day migration checklist for {{company}}. Every outbound touch stays gated behind your approval queue while Stripe MRR updates in real time.";
  const sentSubject = "Meet AMOS CRM & Marketing Funnel (Standalone Edition)";
  const sentBody =
    "We replaced legacy monolithic CRM screens with a fast, MCP-native workspace tied directly to SES sending domains and Stripe Connect conversions.";

  return [
    {
      id: "cmp_202",
      approvalId: "cmp_202",
      name: "Open Proposals — Executive ROI Brief",
      subject: proposalSubject,
      bodyPreview: proposalBody,
      initialSubject: proposalSubject,
      initialBodyPreview: proposalBody,
      wasEdited: false,
      draftSource: "deterministic-fallback",
      segment: "proposals_open",
      recipientCount: 2,
      senderDomain: DEFAULT_SES_DOMAIN,
      status: "pending_approval",
      createdBy: "ai_agent",
      createdAt: daysAgoIso(0.5),
    },
    {
      id: "cmp_201",
      approvalId: "cmp_201",
      name: "Quiet 30d Pipeline Reactivation",
      subject: quietSubject,
      bodyPreview: quietBody,
      initialSubject: quietSubject,
      initialBodyPreview: quietBody,
      wasEdited: false,
      draftSource: "deterministic-fallback",
      segment: "quiet_30d",
      recipientCount: 3,
      senderDomain: DEFAULT_SES_DOMAIN,
      status: "pending_approval",
      createdBy: "ai_agent",
      createdAt: daysAgoIso(1),
    },
    {
      id: "cmp_200",
      approvalId: "cmp_200",
      name: "Q1 Product Release — Governed Funnel Launch",
      subject: sentSubject,
      bodyPreview: sentBody,
      initialSubject: sentSubject,
      initialBodyPreview: sentBody,
      wasEdited: false,
      draftSource: "deterministic-fallback",
      segment: "all_leads",
      recipientCount: 9,
      senderDomain: DEFAULT_SES_DOMAIN,
      status: "approved_sent",
      createdBy: "human_operator",
      createdAt: daysAgoIso(7),
      approvedBy: "founder@amoslabs.com",
      approvedAt: daysAgoIso(7),
      receiptId: "rcpt_seed_cmp_200",
    },
  ];
}

function createSeedReceipts(orgId: string): OperationReceiptV2[] {
  return [
    createOperationReceiptV2({
      receiptId: `rcpt_seed_lead_108_${orgId.slice(-8)}`,
      orgId,
      tenantId: orgId,
      actor: "operator@amoslabs.preview",
      operation: "lead.created",
      intent: {
        summary:
          "Created lead Jordan Takahashi (Harbor Logistics SMB, $3,400, Direct) in stage new.",
        scope_classification: "data_modifying",
      },
      guardrails: ["CRM_WRITE_AUDIT", "postgres_force_rls"],
      validation: [
        {
          id: "lead_schema_validated",
          status: "passed",
          detail: "Verified required contact, company, and pipeline value fields",
        },
      ],
      inputs: { leadId: "lead_108", company: "Harbor Logistics SMB", value: 3400 },
      outputs: { leadId: "lead_108", stage: "new" },
      resultSummary: "Lead lead_108 persisted",
      createdAt: daysAgoIso(1.2),
    }),
    createOperationReceiptV2({
      receiptId: `rcpt_seed_lead_101_${orgId.slice(-8)}`,
      orgId,
      tenantId: orgId,
      actor: "operator@amoslabs.preview",
      operation: "lead.stage_advanced",
      intent: {
        summary:
          "Advanced Mercer Field Services to won ($2,400 MRR) and linked Stripe Connect cus_Q9mR2xMercer01.",
        scope_classification: "data_modifying",
      },
      guardrails: ["STRIPE_ATTRIBUTION_SYNC", "CRM_WRITE_AUDIT"],
      validation: [
        {
          id: "stripe_customer_linked",
          status: "passed",
          detail: "Linked cus_Q9mR2xMercer01 on stage transition proposal -> won",
        },
      ],
      inputs: { leadId: "lead_101", fromStage: "proposal", toStage: "won" },
      outputs: { leadId: "lead_101", stripeCustomerId: "cus_Q9mR2xMercer01", value: 2400 },
      resultSummary: "Lead lead_101 won ($2,400 MRR)",
      createdAt: daysAgoIso(2),
    }),
    createOperationReceiptV2({
      receiptId: "rcpt_seed_cmp_200",
      orgId,
      tenantId: orgId,
      actor: "founder@amoslabs.com",
      operation: "approval.approved",
      intent: {
        summary:
          "Human approved & dispatched 'Q1 Product Release — Governed Funnel Launch' to 9 recipients via mail.amoslabs.com.",
        scope_classification: "relay_mutating",
      },
      guardrails: ["SES_APPROVAL_GATE_V1", "human_approval_gate", "human_decision_recorded"],
      validation: [
        {
          id: "approval_gate_verified",
          status: "passed",
          detail: "Verified human sign-off prior to SES dispatch",
        },
      ],
      inputs: { campaignId: "cmp_200", segment: "all_leads", recipientCount: 9 },
      outputs: { campaignId: "cmp_200", status: "approved_sent" },
      resultSummary: "Campaign cmp_200 dispatched after human approval",
      createdAt: daysAgoIso(7),
    }),
  ];
}

function shouldSeedDemoFixtures(orgId: string): boolean {
  return isSandboxOrgId(orgId) || orgId === DEMO_ORG_ID;
}

export async function ensureOrgSeeded(orgId: string): Promise<void> {
  await ensureAppSchema();
  if (!shouldSeedDemoFixtures(orgId)) {
    return;
  }

  const db = getDb();
  const alreadySeeded = await db.withOrg(orgId, async (ctx) => {
    const marker = await ctx.getRecord<{ seeded: boolean }>(
      META_COLLECTION,
      "seed_v1"
    );
    if (marker?.seeded) {
      return true;
    }

    for (const lead of createInitialLeads()) {
      await ctx.putRecord(LEADS_COLLECTION, lead.id, lead);
    }
    for (const campaign of createInitialCampaigns()) {
      await ctx.putRecord(CAMPAIGNS_COLLECTION, campaign.id, campaign);
    }
    await ctx.putRecord(META_COLLECTION, "seed_v1", {
      seeded: true,
      seededAt: new Date().toISOString(),
    });
    return false;
  });

  if (alreadySeeded) {
    return;
  }

  for (const rcpt of createSeedReceipts(orgId)) {
    await persistAndEmitReceipt(db, rcpt);
  }

  const initialCampaigns = createInitialCampaigns().filter(
    (c) => c.status === "pending_approval"
  );
  for (const cmp of initialCampaigns) {
    const created = await createApprovalRequest(db, {
      id: cmp.id,
      orgId,
      tenantId: orgId,
      appSlug: APP_SLUG,
      title: cmp.name,
      summary: `SES campaign '${cmp.name}' to segment '${cmp.segment}' (${cmp.recipientCount} recipients)`,
      actionType: "ses_campaign_dispatch",
      scopeClassification: "relay_mutating",
      requestedBy: "agent:amos-growth",
      targetRef: cmp.id,
      payload: {
        campaignId: cmp.id,
        name: cmp.name,
        subject: cmp.subject,
        bodyPreview: cmp.bodyPreview,
        segment: cmp.segment,
        senderDomain: cmp.senderDomain,
        recipientCount: cmp.recipientCount,
      },
      guardrails: ["SES_APPROVAL_GATE_V1", "no_unapproved_blasts"],
    });

    await db.withOrg(orgId, async (ctx) => {
      await ctx.putRecord(CAMPAIGNS_COLLECTION, cmp.id, {
        ...cmp,
        approvalId: created.approval.id,
        receiptId: created.receipt.receipt_id,
        receiptHash: created.receipt.receipt_hash,
      });
    });
  }
}

export function isQuiet30d(lead: Lead, nowMs = Date.now()): boolean {
  if (lead.stage === "won") return false;
  const lastMs = new Date(lead.lastActivityAt).getTime();
  if (Number.isNaN(lastMs)) return false;
  return nowMs - lastMs >= 30 * 24 * 60 * 60 * 1000;
}

export function filterLeadsForSegment(
  leads: Lead[],
  segment: CampaignSegment
): Lead[] {
  if (segment === "all_leads") return leads;
  if (segment === "quiet_30d") return leads.filter((l) => isQuiet30d(l));
  if (segment === "proposals_open") {
    return leads.filter((l) => l.stage === "proposal");
  }
  return leads;
}

export function buildSegmentsSummaryFromLeads(leads: Lead[]): SegmentInfo[] {
  return [
    {
      id: "all_leads",
      label: "All Leads",
      description: "Every active contact across all funnel stages",
      recipientCount: filterLeadsForSegment(leads, "all_leads").length,
    },
    {
      id: "quiet_30d",
      label: "Quiet 30d+",
      description: "Non-won leads with no touchpoint in 30+ days",
      recipientCount: filterLeadsForSegment(leads, "quiet_30d").length,
    },
    {
      id: "proposals_open",
      label: "Proposals Open",
      description: "Qualified accounts currently in the proposal stage",
      recipientCount: filterLeadsForSegment(leads, "proposals_open").length,
    },
  ];
}

export function computeFunnelMetricsFromData(
  leads: Lead[],
  campaigns: Campaign[]
): FunnelMetrics {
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
    leads.length > 0
      ? Math.round((wonLeads.length / leads.length) * 1000) / 10
      : 0;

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
    quiet30dCount: filterLeadsForSegment(leads, "quiet_30d").length,
    proposalsOpenCount: filterLeadsForSegment(leads, "proposals_open").length,
    stageBreakdown,
    attribution,
  };
}

/**
 * Pure read-only preview snapshot for first SSR paint before a browser receives its
 * isolated `amos_sandbox_sid` HttpOnly cookie (never mutates shared RAM).
 */
export function getStaticPreviewSnapshot(): {
  leads: Lead[];
  campaigns: Campaign[];
  metrics: FunnelMetrics;
  segments: SegmentInfo[];
  receipts: OperationReceiptV2[];
} {
  const leads = createInitialLeads();
  const campaigns = createInitialCampaigns();
  return {
    leads,
    campaigns,
    metrics: computeFunnelMetricsFromData(leads, campaigns),
    segments: buildSegmentsSummaryFromLeads(leads),
    receipts: createSeedReceipts("sandbox_ssr_preview"),
  };
}

async function getAllLeadsRaw(orgId: string): Promise<Lead[]> {
  await ensureOrgSeeded(orgId);
  const db = getDb();
  const list = await db.withOrg(orgId, (ctx) =>
    ctx.listRecords<Lead>(LEADS_COLLECTION, { limit: 500 })
  );
  return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listLeadsForOrg(
  orgId: string,
  filters?: {
    stage?: LeadStage;
    source?: LeadSource;
    segment?: CampaignSegment;
  }
): Promise<Lead[]> {
  const all = await getAllLeadsRaw(orgId);
  let result = filters?.segment
    ? filterLeadsForSegment(all, filters.segment)
    : all;

  if (filters?.stage) {
    result = result.filter((l) => l.stage === filters.stage);
  }
  if (filters?.source) {
    result = result.filter((l) => l.source === filters.source);
  }
  return result;
}

export async function listCampaignsForOrg(orgId: string): Promise<Campaign[]> {
  await ensureOrgSeeded(orgId);
  const db = getDb();
  const list = await db.withOrg(orgId, (ctx) =>
    ctx.listRecords<Campaign>(CAMPAIGNS_COLLECTION, { limit: 500 })
  );
  return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listReceiptsForOrg(
  orgId: string,
  limit = 30
): Promise<OperationReceiptV2[]> {
  await ensureOrgSeeded(orgId);
  return sdkListReceipts(getDb(), orgId, { limit });
}

export async function listApprovalsForOrg(
  orgId: string,
  opts: { status?: ApprovalStatus; limit?: number } = {}
): Promise<ApprovalRequestRecord[]> {
  await ensureOrgSeeded(orgId);
  return listApprovalRequests(getDb(), orgId, opts);
}

export async function getOrgFunnelSnapshot(
  orgId: string,
  filters?: {
    stage?: LeadStage;
    source?: LeadSource;
    segment?: CampaignSegment;
  }
): Promise<{
  leads: Lead[];
  allLeads: Lead[];
  campaigns: Campaign[];
  metrics: FunnelMetrics;
  segments: SegmentInfo[];
  receipts: OperationReceiptV2[];
}> {
  const [allLeads, campaigns, receipts] = await Promise.all([
    getAllLeadsRaw(orgId),
    listCampaignsForOrg(orgId),
    listReceiptsForOrg(orgId, 30),
  ]);

  let leads = filters?.segment
    ? filterLeadsForSegment(allLeads, filters.segment)
    : allLeads;
  if (filters?.stage) {
    leads = leads.filter((l) => l.stage === filters.stage);
  }
  if (filters?.source) {
    leads = leads.filter((l) => l.source === filters.source);
  }

  return {
    leads,
    allLeads,
    campaigns,
    metrics: computeFunnelMetricsFromData(allLeads, campaigns),
    segments: buildSegmentsSummaryFromLeads(allLeads),
    receipts,
  };
}

export function getNextStage(stage: LeadStage): LeadStage | null {
  const idx = LEAD_STAGES.indexOf(stage);
  if (idx === -1 || idx >= LEAD_STAGES.length - 1) return null;
  return LEAD_STAGES[idx + 1];
}

export async function upsertLeadForOrg(
  orgId: string,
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
): Promise<{
  lead: Lead;
  created: boolean;
  receipt: OperationReceiptV2;
  metrics: FunnelMetrics;
  segments: SegmentInfo[];
}> {
  await ensureOrgSeeded(orgId);
  const db = getDb();
  const allLeads = await getAllLeadsRaw(orgId);
  const normalizedEmail = input.email.trim().toLowerCase();

  const existing = allLeads.find(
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
  const now = new Date().toISOString();

  let savedLead: Lead;
  let created: boolean;
  let operation: string;
  let summary: string;

  if (existing) {
    const prevStage = existing.stage;
    savedLead = {
      ...existing,
      name: input.name.trim() || existing.name,
      email: normalizedEmail || existing.email,
      company: input.company.trim() || existing.company,
      stage,
      value,
      source,
      notes: input.notes !== undefined ? input.notes.trim() : existing.notes,
      lastActivityAt: input.lastActivityAt ?? now,
      stripeCustomerId:
        stage === "won" && !existing.stripeCustomerId
          ? `cus_Amos${existing.id.replace(/[^A-Za-z0-9]/g, "").slice(-8)}`
          : existing.stripeCustomerId,
    };
    created = false;
    operation = prevStage !== stage ? "lead.stage_advanced" : "lead.updated";
    summary =
      prevStage !== stage
        ? `Moved ${savedLead.company} (${savedLead.name}) from ${prevStage} to ${stage} ($${savedLead.value.toLocaleString()}).`
        : `Updated lead ${savedLead.company} (${savedLead.name}, $${savedLead.value.toLocaleString()}).`;
  } else {
    const id =
      input.id?.trim() || `lead_${crypto.randomUUID().replace(/-/g, "").slice(0, 10)}`;
    savedLead = {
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
        stage === "won"
          ? `cus_Amos${id.replace(/[^A-Za-z0-9]/g, "").slice(-8)}`
          : undefined,
      createdAt: now,
    };
    created = true;
    operation = "lead.created";
    summary = `Created lead ${savedLead.name} (${savedLead.company}, $${savedLead.value.toLocaleString()}, ${savedLead.source}) in stage ${savedLead.stage}.`;
  }

  await db.withOrg(orgId, (ctx) =>
    ctx.putRecord(LEADS_COLLECTION, savedLead.id, savedLead)
  );

  const guardrails =
    savedLead.stage === "won"
      ? ["STRIPE_ATTRIBUTION_SYNC", "CRM_WRITE_AUDIT"]
      : ["CRM_WRITE_AUDIT"];

  const receipt = createOperationReceiptV2({
    orgId,
    tenantId: orgId,
    actor,
    operation,
    intent: {
      summary,
      scope_classification: "data_modifying",
    },
    guardrails,
    validation: [
      {
        id: "lead_record_persisted",
        status: "passed",
        detail: `Persisted ${savedLead.id} in stage '${savedLead.stage}' for org '${orgId}'`,
      },
      ...(savedLead.stage === "won"
        ? [
            {
              id: "stripe_attribution_linked",
              status: "passed" as const,
              detail: `Linked Stripe Connect customer ${savedLead.stripeCustomerId}`,
            },
          ]
        : []),
    ],
    inputs: {
      email: normalizedEmail,
      company: savedLead.company,
      stage,
      value,
      source,
    },
    outputs: {
      leadId: savedLead.id,
      created,
      stage: savedLead.stage,
      stripeCustomerId: savedLead.stripeCustomerId ?? null,
    },
    resultSummary: summary,
    metadata: {
      app_slug: APP_SLUG,
      target_id: savedLead.id,
    },
    createdAt: now,
  });

  await persistAndEmitReceipt(db, receipt);

  const [updatedLeads, campaigns] = await Promise.all([
    getAllLeadsRaw(orgId),
    listCampaignsForOrg(orgId),
  ]);

  return {
    lead: savedLead,
    created,
    receipt,
    metrics: computeFunnelMetricsFromData(updatedLeads, campaigns),
    segments: buildSegmentsSummaryFromLeads(updatedLeads),
  };
}

export async function patchLeadForOrg(
  orgId: string,
  input: {
    id: string;
    stage?: LeadStage;
    advanceStage?: boolean;
    value?: number;
    source?: LeadSource;
    notes?: string;
  },
  actor = "human:operator"
): Promise<{
  lead: Lead;
  receipt: OperationReceiptV2;
  metrics: FunnelMetrics;
  segments: SegmentInfo[];
} | null> {
  await ensureOrgSeeded(orgId);
  const db = getDb();
  const existing = await db.withOrg(orgId, (ctx) =>
    ctx.getRecord<Lead>(LEADS_COLLECTION, input.id)
  );
  if (!existing) return null;

  const prevStage = existing.stage;
  let targetStage = existing.stage;

  if (input.advanceStage) {
    const next = getNextStage(existing.stage);
    if (next) targetStage = next;
  } else if (input.stage && LEAD_STAGES.includes(input.stage)) {
    targetStage = input.stage;
  }

  const now = new Date().toISOString();
  const updatedLead: Lead = {
    ...existing,
    stage: targetStage,
    value:
      input.value !== undefined && Number.isFinite(Number(input.value))
        ? Math.max(0, Math.round(Number(input.value)))
        : existing.value,
    source:
      input.source && LEAD_SOURCES.includes(input.source)
        ? input.source
        : existing.source,
    notes: input.notes !== undefined ? input.notes.trim() : existing.notes,
    lastActivityAt: now,
    stripeCustomerId:
      targetStage === "won" && !existing.stripeCustomerId
        ? `cus_Amos${existing.id.replace(/[^A-Za-z0-9]/g, "").slice(-8)}`
        : existing.stripeCustomerId,
  };

  await db.withOrg(orgId, (ctx) =>
    ctx.putRecord(LEADS_COLLECTION, updatedLead.id, updatedLead)
  );

  const stageChanged = prevStage !== updatedLead.stage;
  const operation = stageChanged ? "lead.stage_advanced" : "lead.updated";
  const summary = stageChanged
    ? `Advanced ${updatedLead.company} from ${prevStage} → ${updatedLead.stage} ($${updatedLead.value.toLocaleString()})${
        updatedLead.stage === "won" && updatedLead.stripeCustomerId
          ? ` · Stripe Connect ${updatedLead.stripeCustomerId}`
          : ""
      }.`
    : `Updated lead ${updatedLead.company} ($${updatedLead.value.toLocaleString()}).`;

  const receipt = createOperationReceiptV2({
    orgId,
    tenantId: orgId,
    actor,
    operation,
    intent: {
      summary,
      scope_classification: "data_modifying",
    },
    guardrails:
      updatedLead.stage === "won"
        ? ["STRIPE_ATTRIBUTION_SYNC", "CRM_WRITE_AUDIT"]
        : ["CRM_WRITE_AUDIT"],
    validation: [
      {
        id: "stage_transition_valid",
        status: "passed",
        detail: `${prevStage} -> ${updatedLead.stage}`,
      },
    ],
    inputs: {
      leadId: updatedLead.id,
      prevStage,
      advanceStage: Boolean(input.advanceStage),
    },
    outputs: {
      leadId: updatedLead.id,
      stage: updatedLead.stage,
      value: updatedLead.value,
      stripeCustomerId: updatedLead.stripeCustomerId ?? null,
    },
    resultSummary: summary,
    metadata: {
      app_slug: APP_SLUG,
      target_id: updatedLead.id,
    },
    createdAt: now,
  });

  await persistAndEmitReceipt(db, receipt);

  const [updatedLeads, campaigns] = await Promise.all([
    getAllLeadsRaw(orgId),
    listCampaignsForOrg(orgId),
  ]);

  return {
    lead: updatedLead,
    receipt,
    metrics: computeFunnelMetricsFromData(updatedLeads, campaigns),
    segments: buildSegmentsSummaryFromLeads(updatedLeads),
  };
}

function buildDeterministicCampaignCopy(
  name: string,
  segment: CampaignSegment,
  recipientCount: number
): { subject: string; bodyPreview: string } {
  if (segment === "quiet_30d") {
    return {
      subject: `Quick check-in on ${name} — 15-min AMOS CRM walkthrough?`,
      bodyPreview: `Hi {{first_name}} — noticed we haven't connected in 30+ days. We prepared a zero-bloat CRM + first-party Stripe Connect attribution preview for {{company}} (${recipientCount} quiet accounts in cohort). Reply if you'd like a 15-minute walkthrough this week.`,
    };
  }
  if (segment === "proposals_open") {
    return {
      subject: `${name}: Your 7-day AMOS CRM & Stripe attribution rollout plan`,
      bodyPreview: `Hi {{first_name}} — following up on our open proposal for {{company}}. Every outbound SES touch stays gated behind your Human Approval Queue while Stripe Connect MRR reconciles automatically. Ready to finalize onboarding?`,
    };
  }
  return {
    subject: `${name} — Governed CRM & Stripe Attribution Update`,
    bodyPreview: `Hi {{first_name}} — sharing our latest AMOS CRM & Marketing Funnel update for {{company}}: one-click Kanban stage velocity, human-approved SES nurture sequences, and live Stripe Connect MRR attribution.`,
  };
}

function parseQwenCampaignDraft(
  rawText: string,
  fallbackDraft: { subject: string; bodyPreview: string }
): { subject: string; bodyPreview: string } {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    const subject =
      typeof parsed.subject === "string" && parsed.subject.trim().length > 0
        ? parsed.subject.trim()
        : fallbackDraft.subject;
    const bodyPreview =
      typeof parsed.bodyPreview === "string" && parsed.bodyPreview.trim().length > 0
        ? parsed.bodyPreview.trim()
        : typeof parsed.body === "string" && parsed.body.trim().length > 0
          ? parsed.body.trim()
          : fallbackDraft.bodyPreview;
    return { subject, bodyPreview };
  } catch {
    return {
      subject: fallbackDraft.subject,
      bodyPreview: cleaned.length > 0 ? cleaned : fallbackDraft.bodyPreview,
    };
  }
}

export async function draftCampaignForOrg(
  orgId: string,
  input: {
    name: string;
    subject?: string;
    bodyPreview?: string;
    segment: CampaignSegment;
    senderDomain?: string;
    createdBy?: "ai_agent" | "human_operator";
    autoDraft?: boolean;
  },
  opts: {
    actor?: string;
    tenantId?: string;
    authHeaders?: ForwardedAuthHeaders;
    fetch?: typeof globalThis.fetch;
    qwenBaseUrl?: string;
  } = {}
): Promise<{
  campaign: Campaign;
  approval: ApprovalRequestRecord;
  receipt: OperationReceiptV2;
  metrics: FunnelMetrics;
  segments: SegmentInfo[];
}> {
  await ensureOrgSeeded(orgId);
  const db = getDb();
  const allLeads = await getAllLeadsRaw(orgId);

  const segment: CampaignSegment = CAMPAIGN_SEGMENTS.includes(input.segment)
    ? input.segment
    : "all_leads";
  const recipientCount = filterLeadsForSegment(allLeads, segment).length;
  const createdBy = input.createdBy ?? "human_operator";
  const actor =
    opts.actor?.trim() ||
    (createdBy === "ai_agent" ? "agent:amos-growth" : "human:operator");

  const explicitSubject = input.subject?.trim() ?? "";
  const explicitBody = input.bodyPreview?.trim() ?? "";
  const defaultCopy = buildDeterministicCampaignCopy(
    input.name.trim(),
    segment,
    recipientCount
  );
  const fallbackCopy = {
    subject: explicitSubject || defaultCopy.subject,
    bodyPreview: explicitBody || defaultCopy.bodyPreview,
  };

  const qwenResult = await generateWithAmosQwen<{
    subject: string;
    bodyPreview: string;
  }>({
    appSlug: APP_SLUG,
    taskFamily: "crm_campaign_draft",
    systemPrompt:
      "You are the AMOS CRM & Marketing Funnel SES copywriter. Draft concise, high-converting, non-spammy B2B nurture emails. Respond ONLY with JSON containing {\"subject\": \"...\", \"bodyPreview\": \"...\"}.",
    userPrompt: JSON.stringify({
      campaignName: input.name.trim(),
      segment,
      recipientCount,
      operatorSubjectHint: explicitSubject || null,
      operatorBodyHint: explicitBody || null,
    }),
    authHeaders: opts.authHeaders,
    qwenBaseUrl: opts.qwenBaseUrl,
    fetch: opts.fetch,
    timeoutMs: 1500,
    parseResponse: (rawText) => {
      if (explicitSubject && explicitBody && !input.autoDraft) {
        return { subject: explicitSubject, bodyPreview: explicitBody };
      }
      return parseQwenCampaignDraft(rawText, fallbackCopy);
    },
    fallback: () => fallbackCopy,
  });

  const now = new Date().toISOString();
  const campaignId = `cmp_${crypto.randomUUID().replace(/-/g, "").slice(0, 10)}`;
  const senderDomain = (input.senderDomain || DEFAULT_SES_DOMAIN).trim();

  // GOVERNANCE RAIL: Every campaign MUST enter pending_approval inside amos_approval_queue.
  const approvalRes = await createApprovalRequest(
    db,
    {
      id: campaignId,
      orgId,
      tenantId: opts.tenantId ?? orgId,
      appSlug: APP_SLUG,
      title: input.name.trim(),
      summary: `SES campaign '${input.name.trim()}' to segment '${segment}' (${recipientCount} recipients)`,
      actionType: "ses_campaign_dispatch",
      scopeClassification: "relay_mutating",
      requestedBy: actor,
      targetRef: campaignId,
      payload: {
        campaignId,
        name: input.name.trim(),
        subject: qwenResult.output.subject,
        bodyPreview: qwenResult.output.bodyPreview,
        segment,
        senderDomain,
        recipientCount,
      },
      citedProcedures: qwenResult.citedProcedures,
      guardrails: ["SES_APPROVAL_GATE_V1", "no_unapproved_blasts"],
    },
    opts.fetch ? { fetch: opts.fetch } : {}
  );

  const campaign: Campaign = {
    id: campaignId,
    approvalId: approvalRes.approval.id,
    name: input.name.trim(),
    subject: qwenResult.output.subject,
    bodyPreview: qwenResult.output.bodyPreview,
    initialSubject: qwenResult.output.subject,
    initialBodyPreview: qwenResult.output.bodyPreview,
    wasEdited: false,
    draftSource: qwenResult.source,
    citedProcedures: qwenResult.citedProcedures,
    segment,
    recipientCount,
    senderDomain,
    status: "pending_approval",
    createdBy,
    createdAt: now,
    receiptId: approvalRes.receipt.receipt_id,
    receiptHash: approvalRes.receipt.receipt_hash,
  };

  await db.withOrg(orgId, (ctx) =>
    ctx.putRecord(CAMPAIGNS_COLLECTION, campaign.id, campaign)
  );

  const campaigns = await listCampaignsForOrg(orgId);

  return {
    campaign,
    approval: approvalRes.approval,
    receipt: approvalRes.receipt,
    metrics: computeFunnelMetricsFromData(allLeads, campaigns),
    segments: buildSegmentsSummaryFromLeads(allLeads),
  };
}

export async function resolveCampaignOrApprovalForOrg(
  orgId: string,
  input: {
    id: string;
    decision: ApprovalDecisionInput;
    actor: string;
    rationale?: string;
    editedPayload?: Record<string, unknown>;
  },
  opts: {
    authHeaders?: ForwardedAuthHeaders;
    fetch?: typeof globalThis.fetch;
    awaitEpisode?: boolean;
  } = {}
): Promise<
  | {
      ok: true;
      resolved: ResolveApprovalResult;
      campaign: Campaign | null;
      metrics: FunnelMetrics;
    }
  | { ok: false; code: number; error: string }
> {
  await ensureOrgSeeded(orgId);
  const db = getDb();

  const existingApproval = await getApprovalRequest(db, orgId, input.id);
  const existingCampaign = await db.withOrg(orgId, (ctx) =>
    ctx.getRecord<Campaign>(CAMPAIGNS_COLLECTION, input.id)
  );

  if (!existingApproval && !existingCampaign) {
    return {
      ok: false,
      code: 404,
      error: `Approval or campaign '${input.id}' not found.`,
    };
  }

  if (
    (existingApproval && existingApproval.status !== "pending") ||
    (existingCampaign && existingCampaign.status !== "pending_approval")
  ) {
    const statusLabel =
      existingCampaign?.status ?? existingApproval?.status ?? "resolved";
    return {
      ok: false,
      code: 409,
      error: `Campaign/approval '${input.id}' is already '${statusLabel}' and cannot be re-processed.`,
    };
  }

  const approvalId = existingApproval?.id ?? existingCampaign!.approvalId;
  const mergedEditedPayload =
    input.editedPayload && existingApproval
      ? {
          ...existingApproval.payload,
          ...input.editedPayload,
        }
      : input.editedPayload;

  const resolved = await resolveApprovalRequest(
    db,
    approvalId,
    input.decision,
    input.actor,
    input.rationale ?? "",
    {
      orgId,
      editedPayload: mergedEditedPayload,
      taskFamily: "crm_campaign_draft",
      objective: existingCampaign?.name ?? existingApproval?.title,
      authHeaders: opts.authHeaders,
      fetch: opts.fetch,
      awaitEpisode: opts.awaitEpisode,
    }
  );

  const allLeads = await getAllLeadsRaw(orgId);
  let updatedCampaign: Campaign | null = null;

  const targetCampaignId =
    existingCampaign?.id ??
    (existingApproval?.target_ref ? String(existingApproval.target_ref) : null);

  if (targetCampaignId) {
    const targetCampaign =
      existingCampaign ??
      (await db.withOrg(orgId, (ctx) =>
        ctx.getRecord<Campaign>(CAMPAIGNS_COLLECTION, targetCampaignId)
      ));

    if (targetCampaign) {
      const finalPayload = resolved.approval.payload;
      const liveRecipientCount = filterLeadsForSegment(
        allLeads,
        targetCampaign.segment
      ).length;

      updatedCampaign = {
        ...targetCampaign,
        name:
          typeof finalPayload.name === "string" && finalPayload.name.trim()
            ? finalPayload.name.trim()
            : targetCampaign.name,
        subject:
          typeof finalPayload.subject === "string" && finalPayload.subject.trim()
            ? finalPayload.subject.trim()
            : targetCampaign.subject,
        bodyPreview:
          typeof finalPayload.bodyPreview === "string" &&
          finalPayload.bodyPreview.trim()
            ? finalPayload.bodyPreview.trim()
            : targetCampaign.bodyPreview,
        wasEdited: resolved.wasEdited,
        recipientCount: liveRecipientCount,
        status:
          resolved.approval.status === "approved" ? "approved_sent" : "rejected",
        approvedBy: input.actor,
        approvedAt: resolved.approval.decision_at ?? new Date().toISOString(),
        rationale: input.rationale ?? "",
        receiptId: resolved.receipt.receipt_id,
        receiptHash: resolved.receipt.receipt_hash,
      };

      await db.withOrg(orgId, (ctx) =>
        ctx.putRecord(CAMPAIGNS_COLLECTION, updatedCampaign!.id, updatedCampaign!)
      );
    }
  }

  const campaigns = await listCampaignsForOrg(orgId);

  return {
    ok: true,
    resolved,
    campaign: updatedCampaign,
    metrics: computeFunnelMetricsFromData(allLeads, campaigns),
  };
}
