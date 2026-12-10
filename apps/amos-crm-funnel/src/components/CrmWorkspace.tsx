"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowRight,
  BarChart3,
  Bot,
  CheckCircle2,
  Clock,
  CreditCard,
  Edit3,
  ExternalLink,
  FileCode2,
  Filter,
  Kanban,
  Mail,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  TrendingUp,
  UserCheck,
  Users,
  Wand2,
  X,
  XCircle,
} from "lucide-react";
import type {
  AmosSessionMode,
  Campaign,
  CampaignSegment,
  FunnelMetrics,
  Lead,
  LeadSource,
  LeadStage,
  OperationReceiptV2,
  SegmentInfo,
} from "@/lib/types";

type ActiveTab = "pipeline" | "campaigns" | "attribution";

interface CrmWorkspaceProps {
  initialLeads: Lead[];
  initialCampaigns: Campaign[];
  initialMetrics: FunnelMetrics;
  initialSegments: SegmentInfo[];
  initialReceipts: OperationReceiptV2[];
  initialMode: AmosSessionMode;
  needsSessionInit?: boolean;
  checkoutUrl: string;
}

const STAGE_META: Record<
  LeadStage,
  { label: string; nextLabel: string | null; badgeClass: string; dotClass: string }
> = {
  new: {
    label: "New",
    nextLabel: "Advance → Contacted",
    badgeClass: "bg-sky-500/15 text-sky-300 border-sky-500/30",
    dotClass: "bg-sky-400",
  },
  contacted: {
    label: "Contacted",
    nextLabel: "Advance → Proposal",
    badgeClass: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
    dotClass: "bg-indigo-400",
  },
  proposal: {
    label: "Proposal",
    nextLabel: "Close Won (Stripe)",
    badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    dotClass: "bg-amber-400",
  },
  won: {
    label: "Won",
    nextLabel: null,
    badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    dotClass: "bg-emerald-400",
  },
};

const SOURCE_STYLES: Record<LeadSource, string> = {
  Organic: "bg-emerald-500/10 text-emerald-300 border-emerald-500/30",
  "X/LinkedIn": "bg-violet-500/10 text-violet-300 border-violet-500/30",
  Referral: "bg-amber-500/10 text-amber-300 border-amber-500/30",
  Direct: "bg-sky-500/10 text-sky-300 border-sky-500/30",
};

const STAGES: LeadStage[] = ["new", "contacted", "proposal", "won"];
const SOURCES: LeadSource[] = ["Organic", "X/LinkedIn", "Referral", "Direct"];

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(amount);
}

function daysSince(isoDate: string): number {
  const diffMs = Date.now() - new Date(isoDate).getTime();
  return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}

function formatShortTime(isoDate: string): string {
  try {
    return new Date(isoDate).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return isoDate;
  }
}

export function CrmWorkspace({
  initialLeads,
  initialCampaigns,
  initialMetrics,
  initialSegments,
  initialReceipts,
  initialMode,
  needsSessionInit = false,
  checkoutUrl,
}: CrmWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<ActiveTab>("pipeline");
  const [sessionMode, setSessionMode] = useState<AmosSessionMode>(initialMode);
  const [leads, setLeads] = useState<Lead[]>(initialLeads);
  const [campaigns, setCampaigns] = useState<Campaign[]>(initialCampaigns);
  const [metrics, setMetrics] = useState<FunnelMetrics>(initialMetrics);
  const [segments, setSegments] = useState<SegmentInfo[]>(initialSegments);
  const [receipts, setReceipts] =
    useState<OperationReceiptV2[]>(initialReceipts);

  const [sourceFilter, setSourceFilter] = useState<LeadSource | "All">("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [showAddLead, setShowAddLead] = useState(false);

  // Edit before Approve state
  const [editingCampaignId, setEditingCampaignId] = useState<string | null>(
    null
  );
  const [editDraft, setEditDraft] = useState<{
    subject: string;
    bodyPreview: string;
    rationale: string;
  }>({
    subject: "",
    bodyPreview: "",
    rationale: "",
  });

  const [busyId, setBusyId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [toast, setToast] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Add Lead form state
  const [leadForm, setLeadForm] = useState({
    name: "",
    email: "",
    company: "",
    value: "2200",
    source: "Organic" as LeadSource,
    stage: "new" as LeadStage,
    notes: "",
  });

  // Draft Campaign form state
  const [campaignForm, setCampaignForm] = useState({
    name: "",
    segment: "quiet_30d" as CampaignSegment,
    subject: "",
    bodyPreview: "",
    createdBy: "ai_agent" as "ai_agent" | "human_operator",
  });

  const showToast = (type: "success" | "error", text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  async function refreshAll() {
    setIsRefreshing(true);
    try {
      // Sequential first call ensures amos_sandbox_sid cookie is minted once before parallel fetches
      const leadsRes = await fetch("/api/leads", { cache: "no-store" });
      if (leadsRes.ok) {
        const data = await leadsRes.json();
        if (data.mode) setSessionMode(data.mode);
        setLeads(data.leads);
        setMetrics(data.metrics);
        setSegments(data.segments);
        setReceipts(data.receipts);
      }
      const campaignsRes = await fetch("/api/campaigns", { cache: "no-store" });
      if (campaignsRes.ok) {
        const data = await campaignsRes.json();
        if (data.mode) setSessionMode(data.mode);
        setCampaigns(data.campaigns);
        setSegments(data.segments);
        setMetrics(data.metrics);
        setReceipts(data.receipts);
      }
    } finally {
      setIsRefreshing(false);
    }
  }

  useEffect(() => {
    if (!needsSessionInit) return;
    let active = true;
    (async () => {
      const leadsRes = await fetch("/api/leads", { cache: "no-store" });
      if (!active || !leadsRes.ok) return;
      const leadsData = await leadsRes.json();
      if (!active) return;
      if (leadsData.mode) setSessionMode(leadsData.mode);
      setLeads(leadsData.leads);
      setMetrics(leadsData.metrics);
      setSegments(leadsData.segments);
      setReceipts(leadsData.receipts);

      const cmpRes = await fetch("/api/campaigns", { cache: "no-store" });
      if (!active || !cmpRes.ok) return;
      const cmpData = await cmpRes.json();
      if (!active) return;
      if (cmpData.mode) setSessionMode(cmpData.mode);
      setCampaigns(cmpData.campaigns);
      setMetrics(cmpData.metrics);
      setSegments(cmpData.segments);
      setReceipts(cmpData.receipts);
    })();
    return () => {
      active = false;
    };
  }, [needsSessionInit]);

  function openEditBeforeApprove(cmp: Campaign) {
    if (editingCampaignId === cmp.id) {
      setEditingCampaignId(null);
      return;
    }
    setEditingCampaignId(cmp.id);
    setEditDraft({
      subject: cmp.subject,
      bodyPreview: cmp.bodyPreview,
      rationale: "Refined copy prior to SES dispatch",
    });
  }

  async function handleAddLead(e: React.FormEvent) {
    e.preventDefault();
    setBusyId("add_lead");
    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: leadForm.name,
          email: leadForm.email,
          company: leadForm.company,
          value: Number(leadForm.value) || 0,
          source: leadForm.source,
          stage: leadForm.stage,
          notes: leadForm.notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "Could not add lead.");
        return;
      }
      if (data.mode) setSessionMode(data.mode);

      setLeads((prev) => {
        const exists = prev.some((l) => l.id === data.lead.id);
        return exists
          ? prev.map((l) => (l.id === data.lead.id ? data.lead : l))
          : [data.lead, ...prev];
      });
      setMetrics(data.metrics);
      setSegments(data.segments);
      if (data.receipt) {
        setReceipts((prev) => [data.receipt, ...prev].slice(0, 30));
      }
      setLeadForm({
        name: "",
        email: "",
        company: "",
        value: "2200",
        source: "Organic",
        stage: "new",
        notes: "",
      });
      setShowAddLead(false);
      showToast(
        "success",
        `${data.created ? "Added" : "Updated"} ${data.lead.company} · SHA-256 Receipt ${data.receipt?.receipt_id}`
      );
    } catch {
      showToast("error", "Network error while saving lead.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleAdvanceLead(lead: Lead) {
    setBusyId(lead.id);
    try {
      const res = await fetch("/api/leads", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: lead.id, advanceStage: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "Could not advance lead stage.");
        return;
      }
      if (data.mode) setSessionMode(data.mode);
      setLeads((prev) =>
        prev.map((l) => (l.id === data.lead.id ? data.lead : l))
      );
      setMetrics(data.metrics);
      setSegments(data.segments);
      if (data.receipt) {
        setReceipts((prev) => [data.receipt, ...prev].slice(0, 30));
      }
      showToast(
        "success",
        `${data.lead.company} advanced to ${STAGE_META[data.lead.stage as LeadStage].label} · Receipt ${data.receipt?.receipt_id}`
      );
    } catch {
      showToast("error", "Network error while advancing lead.");
    } finally {
      setBusyId(null);
    }
  }

  async function submitCampaignDraft(autoDraft = false) {
    const campaignName =
      campaignForm.name.trim() ||
      (campaignForm.segment === "quiet_30d"
        ? "Quiet 30d+ Pipeline Reactivation"
        : campaignForm.segment === "proposals_open"
          ? "Open Proposals — Executive ROI Follow-up"
          : "AMOS Governed Funnel Update");

    setBusyId(autoDraft ? "qwen_draft" : "draft_campaign");
    try {
      const res = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...campaignForm,
          name: campaignName,
          autoDraft,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "Could not draft campaign.");
        return;
      }
      if (data.mode) setSessionMode(data.mode);
      setCampaigns((prev) => [data.campaign, ...prev]);
      setMetrics(data.metrics);
      setSegments(data.segments);
      if (data.receipt) {
        setReceipts((prev) => [data.receipt, ...prev].slice(0, 30));
      }
      setCampaignForm({
        name: "",
        segment: campaignForm.segment,
        subject: "",
        bodyPreview: "",
        createdBy: campaignForm.createdBy,
      });
      showToast(
        "success",
        `Campaign '${data.campaign.name}' parked in Approval Queue (${data.campaign.recipientCount} recipients).`
      );
    } catch {
      showToast("error", "Network error while drafting campaign.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDraftCampaign(e: React.FormEvent) {
    e.preventDefault();
    await submitCampaignDraft(false);
  }

  async function handleReviewCampaign(
    campaign: Campaign,
    action: "approve" | "reject",
    withEdits = false
  ) {
    setBusyId(campaign.id);
    try {
      const payloadBody: Record<string, unknown> = {
        id: campaign.approvalId || campaign.id,
        decision: action === "approve" ? "approved" : "denied",
        rationale: withEdits
          ? editDraft.rationale.trim() || "Edited copy before SES approval"
          : action === "approve"
            ? "Approved for SES dispatch"
            : "Rejected from SES dispatch",
      };

      if (withEdits && action === "approve") {
        payloadBody.editedPayload = {
          subject: editDraft.subject.trim() || campaign.subject,
          bodyPreview: editDraft.bodyPreview.trim() || campaign.bodyPreview,
        };
      }

      const res = await fetch("/api/approvals", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payloadBody),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "Could not update campaign.");
        return;
      }
      if (data.mode) setSessionMode(data.mode);
      if (data.campaign) {
        setCampaigns((prev) =>
          prev.map((c) => (c.id === data.campaign.id ? data.campaign : c))
        );
      }
      if (data.metrics) setMetrics(data.metrics);
      if (data.receipt) {
        setReceipts((prev) => [data.receipt, ...prev].slice(0, 30));
      }
      if (editingCampaignId === campaign.id) {
        setEditingCampaignId(null);
      }
      showToast(
        "success",
        action === "approve"
          ? `Approved${data.wasEdited ? " (with human edits)" : ""} & dispatched '${campaign.name}' · Receipt ${data.receipt?.receipt_id}`
          : `Rejected '${campaign.name}' · Receipt ${data.receipt?.receipt_id}`
      );
    } catch {
      showToast("error", "Network error while reviewing campaign.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleMcpSmokeCheck() {
    setBusyId("mcp_check");
    try {
      const res = await fetch("/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "ui-probe-1",
          method: "tools/call",
          params: {
            name: "get_funnel_metrics",
            arguments: {},
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        showToast("error", data.error?.message || "MCP call failed.");
        return;
      }
      await refreshAll();
      showToast(
        "success",
        `MCP JSON-RPC 2.0 OK · Live MRR ${formatCurrency(
          data.result?.structuredContent?.metrics?.wonMrr ?? metrics.wonMrr
        )}`
      );
    } catch {
      showToast("error", "MCP endpoint unreachable.");
    } finally {
      setBusyId(null);
    }
  }

  const filteredLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return leads.filter((lead) => {
      if (sourceFilter !== "All" && lead.source !== sourceFilter) return false;
      if (!q) return true;
      return (
        lead.name.toLowerCase().includes(q) ||
        lead.company.toLowerCase().includes(q) ||
        lead.email.toLowerCase().includes(q) ||
        lead.notes.toLowerCase().includes(q)
      );
    });
  }, [leads, sourceFilter, searchQuery]);

  const pendingCampaigns = useMemo(
    () => campaigns.filter((c) => c.status === "pending_approval"),
    [campaigns]
  );
  const resolvedCampaigns = useMemo(
    () => campaigns.filter((c) => c.status !== "pending_approval"),
    [campaigns]
  );
  const wonLeads = useMemo(
    () => leads.filter((l) => l.stage === "won"),
    [leads]
  );

  const selectedSegmentInfo = segments.find(
    (s) => s.id === campaignForm.segment
  );

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/85 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-500/25">
              <Sparkles className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base sm:text-lg font-semibold tracking-tight text-slate-50">
                  AMOS CRM &amp; Marketing Funnel
                </h1>
                <span className="hidden sm:inline-flex items-center rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-medium text-indigo-300">
                  Standalone App
                </span>
                {sessionMode === "sandbox" ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    Live Sandbox · Isolated Session
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
                    Authenticated · Org RLS
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400">
                Governed CRM · Human-Approved SES Studio · First-Party Stripe Attribution
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="hidden lg:flex items-center gap-1.5 text-xs text-slate-400 mr-2">
              <a
                href="/.well-known/agent.json"
                target="_blank"
                rel="noreferrer"
                className="px-2 py-1 rounded-md hover:bg-slate-800/80 hover:text-indigo-300 transition-colors"
              >
                agent.json
              </a>
              <span className="text-slate-700">/</span>
              <a
                href="/llms.txt"
                target="_blank"
                rel="noreferrer"
                className="px-2 py-1 rounded-md hover:bg-slate-800/80 hover:text-indigo-300 transition-colors"
              >
                llms.txt
              </a>
              <span className="text-slate-700">/</span>
              <a
                href="/agent-context.md"
                target="_blank"
                rel="noreferrer"
                className="px-2 py-1 rounded-md hover:bg-slate-800/80 hover:text-indigo-300 transition-colors"
              >
                agent-context.md
              </a>
            </div>

            <button
              type="button"
              onClick={refreshAll}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition-colors disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`}
              />
              Sync
            </button>

            <a
              href={checkoutUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-500/20 transition-colors"
            >
              <span>Included with AMOS · $79/mo</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>

        {/* Sub-bar: Connected AMOS Rails */}
        <div className="border-t border-slate-800/60 bg-slate-950/60">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Receipts: <strong className="text-slate-200 font-medium">amos.receipt.v2 (SHA-256)</strong>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                SES Domain: <strong className="text-slate-200 font-medium">mail.amoslabs.com</strong>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Stripe Connect: <strong className="text-slate-200 font-medium">First-Party Live</strong>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-400" />
                MCP Endpoint: <code className="text-indigo-300">POST /api/mcp</code>
              </span>
            </div>
            <span className="inline-flex items-center gap-1 text-amber-300/90">
              <ShieldCheck className="h-3.5 w-3.5" />
              Governance Rail: Edit-before-Approve &amp; human sign-off required
            </span>
          </div>
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-md">
          <div
            className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm shadow-2xl backdrop-blur-md ${
              toast.type === "success"
                ? "border-emerald-500/40 bg-slate-900/95 text-emerald-200"
                : "border-rose-500/40 bg-slate-900/95 text-rose-200"
            }`}
          >
            {toast.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            ) : (
              <ShieldAlert className="h-4 w-4 text-rose-400 shrink-0" />
            )}
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="ml-2 text-slate-400 hover:text-white"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* KPI Strip */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Open Pipeline Value</span>
              <TrendingUp className="h-4 w-4 text-indigo-400" />
            </div>
            <div className="mt-2 text-2xl font-bold tracking-tight text-white tabular-nums">
              {formatCurrency(metrics.openPipelineValue)}
            </div>
            <div className="mt-1 text-xs text-slate-400">
              {metrics.totalLeads - wonLeads.length} active deals ·{" "}
              <span className="text-indigo-300">
                {metrics.proposalsOpenCount} in proposal
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Attributed Stripe MRR</span>
              <CreditCard className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-2 text-2xl font-bold tracking-tight text-emerald-400 tabular-nums">
              {formatCurrency(metrics.wonMrr)}
            </div>
            <div className="mt-1 text-xs text-slate-400">
              {wonLeads.length} Stripe Connect conversions
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Funnel Win Rate</span>
              <Users className="h-4 w-4 text-sky-400" />
            </div>
            <div className="mt-2 text-2xl font-bold tracking-tight text-white tabular-nums">
              {metrics.winRate}%
            </div>
            <div className="mt-1 text-xs text-slate-400">
              {metrics.totalLeads} total leads ·{" "}
              <span className="text-amber-300">
                {metrics.quiet30dCount} quiet 30d+
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab("campaigns")}
            className={`text-left rounded-xl border p-4 transition-all ${
              metrics.pendingApprovals > 0
                ? "border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/15"
                : "border-slate-800 bg-slate-900/80 hover:border-slate-700"
            }`}
          >
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>Pending Human Approvals</span>
              <ShieldCheck
                className={`h-4 w-4 ${
                  metrics.pendingApprovals > 0
                    ? "text-amber-400"
                    : "text-emerald-400"
                }`}
              />
            </div>
            <div
              className={`mt-2 text-2xl font-bold tracking-tight tabular-nums ${
                metrics.pendingApprovals > 0 ? "text-amber-300" : "text-white"
              }`}
            >
              {metrics.pendingApprovals}
            </div>
            <div className="mt-1 text-xs text-slate-300/80">
              {metrics.pendingApprovals > 0
                ? "Click to Edit before Approve & send →"
                : `${metrics.sentCampaigns} governed campaigns sent`}
            </div>
          </button>
        </section>

        {/* Workspace Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <nav className="flex flex-wrap items-center gap-2" aria-label="Workspace tabs">
            <button
              type="button"
              onClick={() => setActiveTab("pipeline")}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
                activeTab === "pipeline"
                  ? "bg-indigo-600 text-white shadow-sm shadow-indigo-500/30"
                  : "bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800 hover:text-white"
              }`}
            >
              <Kanban className="h-4 w-4" />
              Pipeline &amp; Leads
              <span className="rounded-full bg-black/25 px-2 py-0.5 text-xs tabular-nums">
                {leads.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("campaigns")}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
                activeTab === "campaigns"
                  ? "bg-indigo-600 text-white shadow-sm shadow-indigo-500/30"
                  : "bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800 hover:text-white"
              }`}
            >
              <Mail className="h-4 w-4" />
              Campaign Studio &amp; Approval Gate
              {metrics.pendingApprovals > 0 && (
                <span className="rounded-full bg-amber-400/20 border border-amber-400/40 px-2 py-0.5 text-xs text-amber-200 tabular-nums">
                  {metrics.pendingApprovals} pending
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("attribution")}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
                activeTab === "attribution"
                  ? "bg-indigo-600 text-white shadow-sm shadow-indigo-500/30"
                  : "bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800 hover:text-white"
              }`}
            >
              <BarChart3 className="h-4 w-4" />
              Attribution &amp; Revenue
            </button>
          </nav>

          {activeTab === "pipeline" && (
            <button
              type="button"
              onClick={() => setShowAddLead((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors"
            >
              {showAddLead ? (
                <>
                  <X className="h-4 w-4" /> Close Form
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" /> Add Lead
                </>
              )}
            </button>
          )}
        </div>

        {/* TAB 1: PIPELINE & LEADS */}
        {activeTab === "pipeline" && (
          <section className="space-y-5">
            {/* Add Lead Form */}
            {showAddLead && (
              <form
                onSubmit={handleAddLead}
                className="rounded-xl border border-indigo-500/35 bg-slate-900/95 p-5 shadow-xl space-y-4"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-white">
                      Add New Lead to AMOS Pipeline
                    </h2>
                    <p className="text-xs text-slate-400">
                      Persists via <code>POST /api/leads</code> and emits a canonical SHA-256 OperationReceipt v2.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-slate-300">
                      Contact Name *
                    </span>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Morgan Ellis"
                      value={leadForm.name}
                      onChange={(e) =>
                        setLeadForm((f) => ({ ...f, name: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-slate-300">
                      Work Email *
                    </span>
                    <input
                      type="email"
                      required
                      placeholder="morgan@acmeops.com"
                      value={leadForm.email}
                      onChange={(e) =>
                        setLeadForm((f) => ({ ...f, email: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-slate-300">
                      Company *
                    </span>
                    <input
                      type="text"
                      required
                      placeholder="Acme Field Ops"
                      value={leadForm.company}
                      onChange={(e) =>
                        setLeadForm((f) => ({ ...f, company: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-slate-300">
                      Deal / MRR Value (USD) *
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={50}
                      required
                      value={leadForm.value}
                      onChange={(e) =>
                        setLeadForm((f) => ({ ...f, value: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white tabular-nums focus:border-indigo-500 focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-slate-300">
                      Source Attribution
                    </span>
                    <select
                      value={leadForm.source}
                      onChange={(e) =>
                        setLeadForm((f) => ({
                          ...f,
                          source: e.target.value as LeadSource,
                        }))
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                    >
                      {SOURCES.map((src) => (
                        <option key={src} value={src}>
                          {src}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-slate-300">
                      Initial Stage
                    </span>
                    <select
                      value={leadForm.stage}
                      onChange={(e) =>
                        setLeadForm((f) => ({
                          ...f,
                          stage: e.target.value as LeadStage,
                        }))
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                    >
                      {STAGES.map((st) => (
                        <option key={st} value={st}>
                          {STAGE_META[st].label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-300">
                    Qualification Notes
                  </span>
                  <input
                    type="text"
                    placeholder="Context from discovery call, referral partner, or inbound intent..."
                    value={leadForm.notes}
                    onChange={(e) =>
                      setLeadForm((f) => ({ ...f, notes: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                </label>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAddLead(false)}
                    className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busyId === "add_lead"}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {busyId === "add_lead" ? "Saving..." : "Save Lead"}
                  </button>
                </div>
              </form>
            )}

            {/* Filter Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-xs text-slate-400 mr-1">
                  <Filter className="h-3.5 w-3.5" /> Source:
                </span>
                {(["All", ...SOURCES] as const).map((src) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setSourceFilter(src)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                      sourceFilter === src
                        ? "bg-indigo-500/20 text-indigo-200 border border-indigo-500/40"
                        : "bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200"
                    }`}
                  >
                    {src}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="h-3.5 w-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search company, contact, notes..."
                  className="w-full rounded-lg border border-slate-800 bg-slate-900/90 pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            {/* 4-Stage Kanban Board */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
              {STAGES.map((stage) => {
                const stageLeads = filteredLeads.filter(
                  (l) => l.stage === stage
                );
                const stageValue = stageLeads.reduce(
                  (sum, l) => sum + l.value,
                  0
                );
                const meta = STAGE_META[stage];

                return (
                  <div
                    key={stage}
                    className="flex flex-col rounded-xl border border-slate-800/90 bg-slate-900/50 overflow-hidden"
                  >
                    <div className="flex items-center justify-between px-3.5 py-3 border-b border-slate-800 bg-slate-900/90">
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-2 w-2 rounded-full ${meta.dotClass}`}
                        />
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                          {meta.label}
                        </h3>
                        <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-300 tabular-nums">
                          {stageLeads.length}
                        </span>
                      </div>
                      <span className="text-xs font-semibold text-slate-300 tabular-nums">
                        {formatCurrency(stageValue)}
                      </span>
                    </div>

                    <div className="p-3 space-y-3 flex-1">
                      {stageLeads.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-slate-800 p-5 text-center text-xs text-slate-500">
                          No leads in {meta.label.toLowerCase()}
                        </div>
                      ) : (
                        stageLeads.map((lead) => {
                          const ageDays = daysSince(lead.lastActivityAt);
                          const isQuiet = lead.stage !== "won" && ageDays >= 30;
                          const isBusy = busyId === lead.id;

                          return (
                            <article
                              key={lead.id}
                              className="rounded-lg border border-slate-800 bg-slate-950/90 p-3.5 space-y-2.5 hover:border-slate-700 transition-colors"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <h4 className="text-sm font-semibold text-white truncate">
                                    {lead.company}
                                  </h4>
                                  <p className="text-xs text-slate-400 truncate">
                                    {lead.name} · {lead.email}
                                  </p>
                                </div>
                                <span className="shrink-0 text-sm font-bold text-emerald-400 tabular-nums">
                                  {formatCurrency(lead.value)}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                                    SOURCE_STYLES[lead.source]
                                  }`}
                                >
                                  {lead.source}
                                </span>

                                {isQuiet && (
                                  <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                                    <Clock className="h-3 w-3" />
                                    Quiet {ageDays}d
                                  </span>
                                )}

                                {lead.stripeCustomerId && (
                                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-mono text-emerald-300">
                                    <CreditCard className="h-3 w-3" />
                                    {lead.stripeCustomerId}
                                  </span>
                                )}
                              </div>

                              {lead.notes && (
                                <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed">
                                  {lead.notes}
                                </p>
                              )}

                              <div className="pt-1 border-t border-slate-800/80 flex items-center justify-between gap-2">
                                <span className="text-[11px] text-slate-500">
                                  {ageDays === 0
                                    ? "Active today"
                                    : `${ageDays}d ago`}
                                </span>

                                {meta.nextLabel ? (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleAdvanceLead(lead)}
                                    className="inline-flex items-center gap-1 rounded-md bg-indigo-600/20 hover:bg-indigo-600 border border-indigo-500/40 px-2.5 py-1 text-[11px] font-semibold text-indigo-200 hover:text-white transition-colors disabled:opacity-50"
                                  >
                                    {isBusy ? "Updating..." : meta.nextLabel}
                                    <ArrowRight className="h-3 w-3" />
                                  </button>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    Stripe Attributed
                                  </span>
                                )}
                              </div>
                            </article>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* TAB 2: CAMPAIGN STUDIO & APPROVAL GATE */}
        {activeTab === "campaigns" && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Campaign Draft Studio */}
            <div className="lg:col-span-5 space-y-4">
              <form
                onSubmit={handleDraftCampaign}
                className="rounded-xl border border-slate-800 bg-slate-900/80 p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                      <Send className="h-4 w-4 text-indigo-400" />
                      Draft SES Nurture Campaign
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Compose targeted outbound sequences via AMOS Qwen4 or custom copy.
                    </p>
                  </div>
                </div>

                {/* Governance Notice Banner */}
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 flex items-start gap-2.5 text-xs text-amber-200">
                  <ShieldCheck className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <strong className="font-semibold">
                      Human Approval Gate Enforced:
                    </strong>{" "}
                    Every campaign enters{" "}
                    <code className="text-amber-100 bg-amber-500/20 px-1 rounded">
                      pending_approval
                    </code>{" "}
                    with inline <strong>Edit before Approve</strong> preference learning.
                  </div>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-300">
                    Campaign Name *
                  </span>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Spring Reactivation — Quiet Accounts"
                    value={campaignForm.name}
                    onChange={(e) =>
                      setCampaignForm((f) => ({ ...f, name: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                </label>

                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-slate-300">
                    Target Segment *
                  </span>
                  <div className="grid grid-cols-1 gap-2">
                    {segments.map((seg) => {
                      const selected = campaignForm.segment === seg.id;
                      return (
                        <button
                          key={seg.id}
                          type="button"
                          onClick={() =>
                            setCampaignForm((f) => ({ ...f, segment: seg.id }))
                          }
                          className={`text-left rounded-lg border p-2.5 transition-colors flex items-center justify-between gap-2 ${
                            selected
                              ? "border-indigo-500 bg-indigo-500/15 text-white"
                              : "border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700"
                          }`}
                        >
                          <div>
                            <div className="text-xs font-semibold flex items-center gap-2">
                              <span>{seg.label}</span>
                              <code className="text-[10px] text-slate-400">
                                {seg.id}
                              </code>
                            </div>
                            <p className="text-[11px] text-slate-400">
                              {seg.description}
                            </p>
                          </div>
                          <span className="shrink-0 rounded-full bg-slate-800 px-2.5 py-0.5 text-xs font-semibold text-indigo-300 tabular-nums">
                            {seg.recipientCount} leads
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-300">
                    Subject Line *
                  </span>
                  <input
                    type="text"
                    required
                    placeholder="Quick note on your AMOS CRM rollout"
                    value={campaignForm.subject}
                    onChange={(e) =>
                      setCampaignForm((f) => ({ ...f, subject: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-300">
                    Email Body Preview *
                  </span>
                  <textarea
                    required
                    rows={4}
                    placeholder="Hi {{first_name}} — sharing a 2-minute summary of how first-party Stripe Connect attribution replaces spreadsheet reporting..."
                    value={campaignForm.bodyPreview}
                    onChange={(e) =>
                      setCampaignForm((f) => ({
                        ...f,
                        bodyPreview: e.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                </label>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busyId === "qwen_draft"}
                    onClick={() => submitCampaignDraft(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-500/15 hover:bg-violet-500/25 px-3 py-2 text-xs font-semibold text-violet-200 transition-colors disabled:opacity-50"
                  >
                    <Wand2 className="h-3.5 w-3.5 text-violet-300" />
                    {busyId === "qwen_draft"
                      ? "Drafting..."
                      : "AI Draft with AMOS Qwen"}
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setCampaignForm((f) => ({
                          ...f,
                          createdBy:
                            f.createdBy === "ai_agent"
                              ? "human_operator"
                              : "ai_agent",
                        }))
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-[11px] font-medium text-slate-200 hover:border-indigo-500"
                    >
                      {campaignForm.createdBy === "ai_agent" ? (
                        <>
                          <Bot className="h-3 w-3 text-indigo-400" /> AI Agent
                        </>
                      ) : (
                        <>
                          <UserCheck className="h-3 w-3 text-emerald-400" /> Human
                        </>
                      )}
                    </button>

                    <button
                      type="submit"
                      disabled={busyId === "draft_campaign"}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-50"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {busyId === "draft_campaign"
                        ? "Parking..."
                        : `Park (${selectedSegmentInfo?.recipientCount ?? 0})`}
                    </button>
                  </div>
                </div>
              </form>
            </div>

            {/* Right: Human Approval Queue + Dispatch History */}
            <div className="lg:col-span-7 space-y-5">
              {/* Pending Approval Queue */}
              <div className="rounded-xl border border-amber-500/35 bg-slate-900/80 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-800 bg-amber-500/10 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-amber-400" />
                    <h2 className="text-sm font-semibold text-amber-200">
                      Human Approval Queue
                    </h2>
                  </div>
                  <span className="rounded-full bg-amber-500/20 border border-amber-500/40 px-2.5 py-0.5 text-xs font-semibold text-amber-200 tabular-nums">
                    {pendingCampaigns.length} awaiting decision
                  </span>
                </div>

                <div className="p-4 space-y-3">
                  {pendingCampaigns.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-800 p-8 text-center">
                      <CheckCircle2 className="h-7 w-7 text-emerald-400 mx-auto mb-2" />
                      <p className="text-sm font-medium text-slate-200">
                        Approval queue is clear
                      </p>
                      <p className="text-xs text-slate-400 mt-1">
                        Draft a new campaign on the left or invoke MCP{" "}
                        <code>draft_campaign</code> to queue an outbound send.
                      </p>
                    </div>
                  ) : (
                    pendingCampaigns.map((cmp) => {
                      const isBusy = busyId === cmp.id;
                      const isEditing = editingCampaignId === cmp.id;

                      return (
                        <article
                          key={cmp.id}
                          className="rounded-xl border border-slate-800 bg-slate-950/90 p-4 space-y-3"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-sm font-semibold text-white">
                                  {cmp.name}
                                </h3>
                                <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-300">
                                  pending_approval
                                </span>
                                <span className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                                  {cmp.createdBy === "ai_agent" ? (
                                    <>
                                      <Bot className="h-3 w-3 text-indigo-400" /> AI Agent
                                    </>
                                  ) : (
                                    <>
                                      <UserCheck className="h-3 w-3 text-emerald-400" /> Human
                                    </>
                                  )}
                                </span>
                              </div>
                              {!isEditing && (
                                <p className="text-xs text-indigo-300 mt-1">
                                  Subject:{" "}
                                  <span className="text-slate-200">
                                    {cmp.subject}
                                  </span>
                                </p>
                              )}
                            </div>
                            <span className="text-xs font-semibold text-slate-300 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 tabular-nums">
                              {cmp.recipientCount} recipients ·{" "}
                              <code>{cmp.segment}</code>
                            </span>
                          </div>

                          {isEditing ? (
                            <div className="rounded-lg border border-indigo-500/40 bg-slate-900/90 p-3.5 space-y-3">
                              <div className="flex items-center justify-between text-xs text-indigo-300 font-medium">
                                <span>
                                  Edit before Approve — captures (initial_draft, final_output) learning episode
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setEditingCampaignId(null)}
                                  className="text-slate-400 hover:text-white"
                                >
                                  Cancel
                                </button>
                              </div>
                              <label className="block space-y-1">
                                <span className="text-[11px] font-medium text-slate-300">
                                  Edited Subject Line
                                </span>
                                <input
                                  type="text"
                                  value={editDraft.subject}
                                  onChange={(e) =>
                                    setEditDraft((d) => ({
                                      ...d,
                                      subject: e.target.value,
                                    }))
                                  }
                                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
                                />
                              </label>
                              <label className="block space-y-1">
                                <span className="text-[11px] font-medium text-slate-300">
                                  Edited Email Body
                                </span>
                                <textarea
                                  rows={3}
                                  value={editDraft.bodyPreview}
                                  onChange={(e) =>
                                    setEditDraft((d) => ({
                                      ...d,
                                      bodyPreview: e.target.value,
                                    }))
                                  }
                                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
                                />
                              </label>
                              <label className="block space-y-1">
                                <span className="text-[11px] font-medium text-slate-300">
                                  Reviewer Rationale
                                </span>
                                <input
                                  type="text"
                                  value={editDraft.rationale}
                                  onChange={(e) =>
                                    setEditDraft((d) => ({
                                      ...d,
                                      rationale: e.target.value,
                                    }))
                                  }
                                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
                                />
                              </label>
                            </div>
                          ) : (
                            <p className="text-xs text-slate-400 bg-slate-900/70 border border-slate-800/80 rounded-lg p-3 leading-relaxed">
                              {cmp.bodyPreview}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                            <span className="text-[11px] text-slate-500">
                              SES Domain:{" "}
                              <code className="text-slate-300">
                                {cmp.senderDomain}
                              </code>{" "}
                              · Drafted {formatShortTime(cmp.createdAt)}
                            </span>

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => openEditBeforeApprove(cmp)}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                                  isEditing
                                    ? "border-indigo-400 bg-indigo-500/20 text-indigo-100"
                                    : "border-slate-700 bg-slate-900 hover:border-indigo-500/50 text-slate-200"
                                }`}
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                Edit before Approve
                              </button>

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  handleReviewCampaign(cmp, "reject", false)
                                }
                                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-300 transition-colors disabled:opacity-50"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Reject
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  handleReviewCampaign(cmp, "approve", isEditing)
                                }
                                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {isBusy
                                  ? "Dispatching..."
                                  : isEditing
                                    ? "Save Edits & Approve"
                                    : "Approve & Send"}
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Governed Send History */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/80 overflow-hidden">
                <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Governed Campaign History &amp; SES Receipts
                  </h3>
                  <span className="text-xs text-slate-400 tabular-nums">
                    {resolvedCampaigns.length} completed
                  </span>
                </div>
                <div className="divide-y divide-slate-800/80">
                  {resolvedCampaigns.map((cmp) => (
                    <div
                      key={cmp.id}
                      className="p-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-white">
                            {cmp.name}
                          </span>
                          {cmp.status === "approved_sent" ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                              approved_sent
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 border border-rose-500/30 px-2 py-0.5 text-[10px] font-semibold text-rose-300">
                              rejected
                            </span>
                          )}
                          {cmp.wasEdited && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 px-2 py-0.5 text-[10px] font-semibold text-indigo-300">
                              edited before approve
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400">
                          {cmp.subject} · <code>{cmp.segment}</code> (
                          {cmp.recipientCount} leads)
                        </p>
                      </div>

                      <div className="text-right text-[11px] text-slate-400 space-y-0.5">
                        {cmp.receiptId && (
                          <div className="font-mono text-indigo-300">
                            Receipt: {cmp.receiptId}
                          </div>
                        )}
                        <div>
                          By {cmp.approvedBy || "operator"} ·{" "}
                          {cmp.approvedAt ? formatShortTime(cmp.approvedAt) : ""}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* TAB 3: ATTRIBUTION & REVENUE DASHBOARD */}
        {activeTab === "attribution" && (
          <section className="space-y-6">
            {/* First-Party Source Attribution Table */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/80 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                    <BarChart3 className="h-4 w-4 text-indigo-400" />
                    First-Party Source Attribution &amp; Stripe Connect MRR
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Real-time revenue attribution computed directly from AMOS CRM stages and linked Stripe Connect conversions.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300 tabular-nums">
                  Total Won MRR: {formatCurrency(metrics.wonMrr)}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="px-5 py-3">Source Channel</th>
                      <th className="px-4 py-3 text-right">Leads</th>
                      <th className="px-4 py-3 text-right">Open Proposals</th>
                      <th className="px-4 py-3 text-right">Stripe Won</th>
                      <th className="px-4 py-3 text-right">Win Rate</th>
                      <th className="px-4 py-3 text-right">Open Pipeline</th>
                      <th className="px-4 py-3 text-right">Attributed MRR</th>
                      <th className="px-5 py-3 w-44">MRR Share</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 text-sm">
                    {metrics.attribution.map((row) => {
                      const sharePct =
                        metrics.wonMrr > 0
                          ? Math.round((row.attributedMrr / metrics.wonMrr) * 100)
                          : 0;
                      return (
                        <tr
                          key={row.source}
                          className="hover:bg-slate-800/30 transition-colors"
                        >
                          <td className="px-5 py-3.5">
                            <span
                              className={`inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-semibold ${
                                SOURCE_STYLES[row.source]
                              }`}
                            >
                              {row.source}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-right text-slate-200 tabular-nums">
                            {row.leads}
                          </td>
                          <td className="px-4 py-3.5 text-right text-amber-300 tabular-nums">
                            {row.proposals}
                          </td>
                          <td className="px-4 py-3.5 text-right text-emerald-300 font-medium tabular-nums">
                            {row.won}
                          </td>
                          <td className="px-4 py-3.5 text-right text-slate-300 tabular-nums">
                            {row.conversionRate}%
                          </td>
                          <td className="px-4 py-3.5 text-right text-slate-300 tabular-nums">
                            {formatCurrency(row.pipelineValue)}
                          </td>
                          <td className="px-4 py-3.5 text-right font-semibold text-emerald-400 tabular-nums">
                            {formatCurrency(row.attributedMrr)}
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-2 rounded-full bg-slate-800 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-400"
                                  style={{ width: `${sharePct}%` }}
                                />
                              </div>
                              <span className="text-xs text-slate-400 w-9 text-right tabular-nums">
                                {sharePct}%
                              </span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Bottom Grid: Funnel Breakdown + Stripe Connect Conversions */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Stage Funnel Breakdown */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Pipeline Value by Funnel Stage
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Advance leads in Pipeline &amp; Leads to watch attribution update live.
                  </p>
                </div>

                <div className="space-y-3.5">
                  {metrics.stageBreakdown.map((item) => {
                    const pct =
                      metrics.totalPipelineValue > 0
                        ? Math.round(
                            (item.value / metrics.totalPipelineValue) * 100
                          )
                        : 0;
                    const meta = STAGE_META[item.stage];
                    return (
                      <div key={item.stage} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-2 font-medium text-slate-200">
                            <span
                              className={`h-2 w-2 rounded-full ${meta.dotClass}`}
                            />
                            {meta.label}
                            <span className="text-slate-500">
                              ({item.count} {item.count === 1 ? "deal" : "deals"})
                            </span>
                          </span>
                          <span className="font-semibold text-slate-200 tabular-nums">
                            {formatCurrency(item.value)} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2.5 rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${meta.dotClass}`}
                            style={{ width: `${Math.max(pct, 2)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Stripe Connect Conversion Ledger */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-white">
                      Stripe Connect Conversion Ledger
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Verified won accounts reconciled against Stripe customer records.
                    </p>
                  </div>
                  <CreditCard className="h-4 w-4 text-emerald-400" />
                </div>

                <div className="divide-y divide-slate-800/80">
                  {wonLeads.map((lead) => (
                    <div
                      key={lead.id}
                      className="py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-white truncate">
                          {lead.company}
                        </div>
                        <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2 mt-0.5">
                          <span className="font-mono text-emerald-300/90">
                            {lead.stripeCustomerId || "cus_pending"}
                          </span>
                          <span>·</span>
                          <span>{lead.source}</span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-sm font-bold text-emerald-400 tabular-nums">
                          {formatCurrency(lead.value)}/mo
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {lead.name}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* LIVE AMOS GOVERNANCE & OPERATIONRECEIPTV2 LOG */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/75 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ReceiptText className="h-4 w-4 text-indigo-400" />
              <h2 className="text-sm font-semibold text-white">
                Canonical OperationReceipt v2 Ledger (SHA-256)
              </h2>
              <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300 tabular-nums">
                {receipts.length} receipts
              </span>
            </div>

            <button
              type="button"
              onClick={handleMcpSmokeCheck}
              disabled={busyId === "mcp_check"}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/35 bg-indigo-500/10 hover:bg-indigo-500/20 px-3 py-1.5 text-xs font-medium text-indigo-200 transition-colors disabled:opacity-50"
            >
              <Terminal className="h-3.5 w-3.5" />
              {busyId === "mcp_check"
                ? "Calling MCP..."
                : "Test MCP get_funnel_metrics"}
            </button>
          </div>

          <div className="divide-y divide-slate-800/70 max-h-72 overflow-y-auto">
            {receipts.map((rcpt) => (
              <div
                key={rcpt.receipt_id}
                className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-slate-800/25"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <span
                    className={`mt-0.5 inline-flex h-2 w-2 rounded-full shrink-0 ${
                      rcpt.derived_verdict === "verified"
                        ? "bg-emerald-400"
                        : "bg-rose-400"
                    }`}
                  />
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-slate-200 leading-snug">
                      {rcpt.intent?.summary || rcpt.result_summary}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                      <span className="font-mono text-indigo-300/90">
                        {rcpt.receipt_id}
                      </span>
                      <span>·</span>
                      <span className="font-mono text-emerald-300/90">
                        sha256:{rcpt.receipt_hash.slice(0, 14)}…
                      </span>
                      <span>·</span>
                      <span>Actor: {rcpt.actor}</span>
                      <span>·</span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                        {rcpt.operation}
                      </span>
                    </div>
                  </div>
                </div>
                <span className="text-[11px] text-slate-500 shrink-0 tabular-nums">
                  {formatShortTime(rcpt.created_at)}
                </span>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Footer with Agent-Readable & Ecosystem Links */}
      <footer className="border-t border-slate-800/80 bg-slate-950/90 mt-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-400">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-slate-200 font-medium">
              <Activity className="h-3.5 w-3.5 text-indigo-400" />
              AMOS CRM &amp; Marketing Funnel (`amos-crm-funnel` v1.0.0)
            </div>
            <p className="text-slate-500">
              Included with AMOS · $79/mo standalone commercial license · Built for AI-operated micro-businesses.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <a
              href="/.well-known/agent.json"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 hover:text-indigo-300 transition-colors"
            >
              <FileCode2 className="h-3.5 w-3.5" />
              /.well-known/agent.json
            </a>
            <a
              href="/llms.txt"
              target="_blank"
              rel="noreferrer"
              className="hover:text-indigo-300 transition-colors"
            >
              /llms.txt
            </a>
            <a
              href="/agent-context.md"
              target="_blank"
              rel="noreferrer"
              className="hover:text-indigo-300 transition-colors"
            >
              /agent-context.md
            </a>
            <a
              href="/api/health"
              target="_blank"
              rel="noreferrer"
              className="hover:text-indigo-300 transition-colors"
            >
              /api/health
            </a>
            <span className="text-slate-700">|</span>
            <a
              href="https://amoslabs.com"
              target="_blank"
              rel="noreferrer"
              className="hover:text-white transition-colors"
            >
              AMOS Labs
            </a>
            <a
              href="https://marketplace.amoslabs.com"
              target="_blank"
              rel="noreferrer"
              className="hover:text-white transition-colors"
            >
              Marketplace
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
