"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  Building2,
  CheckCircle2,
  Clock,
  DollarSign,
  Edit3,
  ExternalLink,
  FileCheck2,
  FileSearch,
  FileText,
  Filter,
  Gavel,
  History,
  Layers,
  Lock,
  Plus,
  Radar,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  X,
  XCircle,
} from "lucide-react";
import type {
  GoNoGoBrief,
  Jurisdiction,
  OperationReceipt,
  RfpOpportunity,
  WorkspaceState,
} from "../lib/store.ts";

interface Props {
  initialState: WorkspaceState;
  stripeCheckoutUrl: string;
  referenceNowMs: number;
  defaultDeadlineDate: string;
}

const JURISDICTION_STYLES: Record<
  Jurisdiction,
  { label: string; badge: string }
> = {
  federal: {
    label: "Federal",
    badge: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
  },
  state: {
    label: "State",
    badge: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  },
  municipal: {
    label: "Municipal",
    badge: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  },
  county: {
    label: "County",
    badge: "bg-violet-500/15 text-violet-300 border-violet-500/30",
  },
  regional: {
    label: "Regional",
    badge: "bg-teal-500/15 text-teal-300 border-teal-500/30",
  },
};

const STAGE_STYLES: Record<
  RfpOpportunity["stage"],
  { label: string; cls: string }
> = {
  discovered: {
    label: "Discovered",
    cls: "bg-slate-800 text-slate-300 border-slate-700",
  },
  monitoring: {
    label: "Monitoring",
    cls: "bg-sky-500/10 text-sky-300 border-sky-500/30",
  },
  evidence_ready: {
    label: "Evidence Ready",
    cls: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
  },
  brief_pending_approval: {
    label: "Brief Pending Approval",
    cls: "bg-amber-500/15 text-amber-300 border-amber-500/40",
  },
  bid_dispatched: {
    label: "Bid Dispatched",
    cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
  },
  archived_no_go: {
    label: "Archived No-Go",
    cls: "bg-slate-800/80 text-slate-400 border-slate-700",
  },
};

function formatCurrency(val: number): string {
  if (val >= 1_000_000) {
    return `$${(val / 1_000_000).toFixed(2)}M`;
  }
  if (val >= 1_000) {
    return `$${Math.round(val / 1_000)}K`;
  }
  return `$${val.toLocaleString()}`;
}

function getDaysRemaining(isoDate: string, referenceNowMs: number): number {
  const diff = new Date(isoDate).getTime() - referenceNowMs;
  return Math.max(0, Math.ceil(diff / (24 * 60 * 60 * 1000)));
}

function formatShortTime(isoDate: string): string {
  try {
    return new Date(isoDate).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return isoDate;
  }
}

export default function RfpRadarDesk({
  initialState,
  stripeCheckoutUrl,
  referenceNowMs,
  defaultDeadlineDate,
}: Props) {
  const [workspace, setWorkspace] = useState<WorkspaceState>(initialState);
  const [sessionMode, setSessionMode] = useState<"sandbox" | "authenticated">(
    initialState.mode ?? "sandbox"
  );
  const [activeTab, setActiveTab] = useState<"radar" | "approvals">("radar");
  const [selectedRfpId, setSelectedRfpId] = useState<string | null>(
    initialState.rfps[0]?.id ?? null
  );
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);

  // Edit before Approve state for pending Go/No-Go briefs
  const [editingBriefIds, setEditingBriefIds] = useState<
    Record<string, boolean>
  >({});
  const [briefEdits, setBriefEdits] = useState<
    Record<
      string,
      {
        recommendation: GoNoGoBrief["recommendation"];
        executiveSummary: string;
        proposedCaptureLead: string;
        estimatedBidEffortHours: string;
        winThemesText: string;
      }
    >
  >({});

  useEffect(() => {
    let active = true;
    fetch("/api/rfps", {
      cache: "no-store",
      credentials: "same-origin",
    })
      .then((res) =>
        res.ok
          ? (res.json() as Promise<WorkspaceState & { ok?: boolean }>)
          : null
      )
      .then((data) => {
        if (!active || !data || !data.rfps) return;
        setWorkspace(data);
        if (data.mode) {
          setSessionMode(data.mode);
        }
      })
      .catch(() => {
        // SSR snapshot remains active if offline
      });
    return () => {
      active = false;
    };
  }, []);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [jurisdictionFilter, setJurisdictionFilter] = useState<string>("all");
  const [stageFilter, setStageFilter] = useState<string>("all");
  const [onlyAmendments, setOnlyAmendments] = useState<boolean>(false);

  // Action loading & toast state
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    kind: "success" | "warning" | "error";
    title: string;
    detail: string;
  } | null>(null);

  // Principal decision notes keyed by brief ID
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>(
    {}
  );

  // Add Solicitation Modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [formState, setFormState] = useState({
    title: "",
    agency: "",
    noticeId: "",
    jurisdiction: "federal" as Jurisdiction,
    sourcePortal: "SAM.gov",
    naicsCode: "541512",
    naicsLabel: "Computer Systems Design Services",
    setAside: "Small Business Set-Aside",
    estimatedValueUsd: "1250000",
    fitScore: "87",
    responseDeadline: defaultDeadlineDate,
    summary: "",
  });

  function showToast(
    kind: "success" | "warning" | "error",
    title: string,
    detail: string
  ) {
    setToast({ kind, title, detail });
    setTimeout(() => {
      setToast((prev) => (prev?.title === title ? null : prev));
    }, 5500);
  }

  const filteredRfps = useMemo(() => {
    return workspace.rfps.filter((rfp) => {
      if (
        jurisdictionFilter !== "all" &&
        rfp.jurisdiction !== jurisdictionFilter
      ) {
        return false;
      }
      if (stageFilter !== "all" && rfp.stage !== stageFilter) {
        return false;
      }
      if (onlyAmendments && !rfp.hasUnreviewedAmendment) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const hay =
          `${rfp.title} ${rfp.agency} ${rfp.naicsCode} ${rfp.noticeId} ${rfp.naicsLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    workspace.rfps,
    jurisdictionFilter,
    stageFilter,
    onlyAmendments,
    searchQuery,
  ]);

  const selectedRfp: RfpOpportunity | null = useMemo(() => {
    if (!selectedRfpId) return workspace.rfps[0] ?? null;
    return (
      workspace.rfps.find((r) => r.id === selectedRfpId) ??
      workspace.rfps[0] ??
      null
    );
  }, [workspace.rfps, selectedRfpId]);

  const pendingBriefs = useMemo(
    () => workspace.briefs.filter((b) => b.status === "pending_approval"),
    [workspace.briefs]
  );

  const decidedBriefs = useMemo(
    () => workspace.briefs.filter((b) => b.status !== "pending_approval"),
    [workspace.briefs]
  );

  async function runPatchAction(
    payload: Record<string, unknown>,
    key: string,
    successTitle: string
  ) {
    setBusyKey(key);
    try {
      const res = await fetch("/api/rfps", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Action failed");
      }
      if (data.mode) {
        setSessionMode(data.mode);
      }
      if (data.workspace) {
        setWorkspace(data.workspace);
      }
      if (data.discoveredRfp?.id) {
        setSelectedRfpId(data.discoveredRfp.id);
      }
      const receipt: OperationReceipt | undefined = data.receipt;
      showToast(
        payload.action === "dispatch_rfp_research" ? "warning" : "success",
        successTitle,
        receipt
          ? `${receipt.id} · ${receipt.details}`
          : "Workspace synchronized."
      );
      return data;
    } catch (err) {
      showToast(
        "error",
        "Operation Failed",
        err instanceof Error ? err.message : "Unexpected error"
      );
      return null;
    } finally {
      setBusyKey(null);
    }
  }

  async function handleAddSolicitation(e: React.FormEvent) {
    e.preventDefault();
    setBusyKey("add_solicitation");
    try {
      const res = await fetch("/api/rfps", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...formState,
          estimatedValueUsd: Number(formState.estimatedValueUsd),
          fitScore: Number(formState.fitScore),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to add solicitation");
      }
      if (data.mode) {
        setSessionMode(data.mode);
      }
      setWorkspace(data.workspace);
      setSelectedRfpId(data.rfp.id);
      setDrawerOpen(true);
      setAddModalOpen(false);
      setFormState({
        title: "",
        agency: "",
        noticeId: "",
        jurisdiction: "federal",
        sourcePortal: "SAM.gov",
        naicsCode: "541512",
        naicsLabel: "Computer Systems Design Services",
        setAside: "Small Business Set-Aside",
        estimatedValueUsd: "1250000",
        fitScore: "87",
        responseDeadline: defaultDeadlineDate,
        summary: "",
      });
      showToast(
        "success",
        "Solicitation Tracked",
        `${data.receipt.id} · Added ${data.rfp.noticeId} to AMOS RFP Radar.`
      );
    } catch (err) {
      showToast(
        "error",
        "Could Not Track Solicitation",
        err instanceof Error ? err.message : "Validation error"
      );
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur-md">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-indigo-700 shadow-lg shadow-indigo-500/20 ring-1 ring-indigo-400/30">
                <Radar className="h-5 w-5 text-white" />
              </div>
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h1 className="text-base sm:text-lg font-semibold tracking-tight text-white">
                    AMOS RFP Radar
                  </h1>
                  <span className="inline-flex items-center gap-1 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-medium text-indigo-300">
                    <Sparkles className="h-3 w-3" />
                    Bid-Prep Desk
                  </span>
                  {sessionMode === "sandbox" ? (
                    <span
                      data-testid="sandbox-session-pill"
                      className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-200"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse" />
                      Live Sandbox · Isolated Session
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                      <Lock className="h-3 w-3" />
                      Authenticated RLS Workspace
                    </span>
                  )}
                  <span className="hidden md:inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    11 AMOS rfp_research MCP Tools Linked
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  GovCon, Municipal &amp; Enterprise Solicitation Radar ·
                  Human-Gated Go/No-Go Dispatch
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  runPatchAction(
                    { action: "poll_rfp_search" },
                    "poll_rfp_search",
                    "Opportunity Radar Poll Complete"
                  )
                }
                disabled={busyKey === "poll_rfp_search"}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-indigo-500/50 hover:bg-slate-800 disabled:opacity-50 transition"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-indigo-400 ${
                    busyKey === "poll_rfp_search" ? "animate-spin" : ""
                  }`}
                />
                Poll Search Radar
              </button>

              <button
                type="button"
                onClick={() => setAddModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm shadow-indigo-600/30 hover:bg-indigo-500 transition"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Solicitation
              </button>

              <a
                href={stripeCheckoutUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 transition"
              >
                <span>$199/mo · $399/mo</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>

          {/* Agent Discovery Strip */}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-2 text-[11px] text-slate-400">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-slate-500">
                <Bot className="h-3.5 w-3.5 text-indigo-400" />
                Agent-Readable Discovery:
              </span>
              <a
                href="/.well-known/agent.json"
                target="_blank"
                rel="noopener noreferrer"
                className="rounded border border-slate-800 bg-slate-900/90 px-2 py-0.5 font-mono text-indigo-300 hover:border-indigo-500/50"
              >
                /.well-known/agent.json
              </a>
              <a
                href="/llms.txt"
                target="_blank"
                rel="noopener noreferrer"
                className="rounded border border-slate-800 bg-slate-900/90 px-2 py-0.5 font-mono text-indigo-300 hover:border-indigo-500/50"
              >
                /llms.txt
              </a>
              <a
                href="/agent-context.md"
                target="_blank"
                rel="noopener noreferrer"
                className="rounded border border-slate-800 bg-slate-900/90 px-2 py-0.5 font-mono text-indigo-300 hover:border-indigo-500/50"
              >
                /agent-context.md
              </a>
              <a
                href="/api/mcp"
                target="_blank"
                rel="noopener noreferrer"
                className="rounded border border-slate-800 bg-slate-900/90 px-2 py-0.5 font-mono text-emerald-300 hover:border-emerald-500/50"
              >
                MCP: /api/mcp
              </a>
            </div>
            <div className="flex items-center gap-1.5 text-amber-300/90">
              <Lock className="h-3 w-3" />
              <span>
                Principal Gate Active: Zero autonomous external bid submissions
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Toast Banner */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-md rounded-xl border border-slate-700 bg-slate-900/95 p-4 shadow-2xl backdrop-blur">
          <div className="flex items-start gap-3">
            {toast.kind === "success" && (
              <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
            )}
            {toast.kind === "warning" && (
              <ShieldAlert className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
            )}
            {toast.kind === "error" && (
              <XCircle className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-white">{toast.title}</p>
              <p className="mt-1 text-xs text-slate-300 leading-relaxed break-words">
                {toast.detail}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-slate-500 hover:text-slate-300"
              aria-label="Dismiss notification"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* KPI Strip */}
        <section
          aria-label="Key Performance Indicators"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">
                Active Matched RFPs
              </span>
              <Radar className="h-4 w-4 text-indigo-400" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-white">
                {workspace.kpis.activeMatchedRfps}
              </span>
              <span className="text-xs text-emerald-400 font-medium">
                Avg Fit {workspace.kpis.averageFitScore}/100
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              {workspace.kpis.evidenceCollectedCount}/
              {workspace.kpis.evidenceTotalCount} SOW &amp; compliance packets
              hashed
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">
                Open Amendments Flagged
              </span>
              <AlertTriangle
                className={`h-4 w-4 ${
                  workspace.kpis.openAmendmentsFlagged > 0
                    ? "text-amber-400"
                    : "text-emerald-400"
                }`}
              />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-white">
                {workspace.kpis.openAmendmentsFlagged}
              </span>
              <span className="text-xs text-amber-300 font-medium">
                {workspace.kpis.openAmendmentsFlagged > 0
                  ? "Unreviewed scope deltas"
                  : "All amendments acknowledged"}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Watched by <code className="text-slate-300">rfp_amendment_monitor</code>
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">
                Est. Pipeline Value
              </span>
              <DollarSign className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-white">
                {formatCurrency(workspace.kpis.estimatedPipelineValueUsd)}
              </span>
              <span className="text-xs text-slate-400">
                {workspace.kpis.dispatchedBids} dispatched
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Federal, state, municipal &amp; cooperative ceilings
            </p>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab("approvals")}
            className={`text-left rounded-xl border p-4 shadow-sm transition ${
              workspace.kpis.briefsAwaitingApproval > 0
                ? "border-amber-500/50 bg-amber-500/10 hover:bg-amber-500/15"
                : "border-slate-800 bg-slate-900/80 hover:border-slate-700"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-amber-200/90">
                Go/No-Go Briefs Awaiting Approval
              </span>
              <Gavel className="h-4 w-4 text-amber-400" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-white">
                {workspace.kpis.briefsAwaitingApproval}
              </span>
              <span className="text-xs font-medium text-amber-300">
                Click to review queue →
              </span>
            </div>
            <p className="mt-1 text-[11px] text-amber-200/70">
              Principal sign-off required before bid dispatch
            </p>
          </button>
        </section>

        {/* 4 Deterministic AMOS Automation Templates Strip */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-indigo-400" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                AMOS Managed Platform · 4 Deterministic Automation Templates
              </h2>
            </div>
            <span className="text-[11px] text-slate-500">
              Every template execution emits an immutable SHA-256 OperationReceipt
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {workspace.templates.map((tpl) => (
              <div
                key={tpl.id}
                className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 flex flex-col justify-between gap-2"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <code className="text-[11px] font-semibold text-indigo-300 truncate">
                      {tpl.id}
                    </code>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        tpl.governanceMode === "queues_human_approval"
                          ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                          : "bg-emerald-500/10 text-emerald-300 border border-emerald-500/20"
                      }`}
                    >
                      {tpl.governanceMode === "queues_human_approval"
                        ? "Human-Gated"
                        : "Auto Read-Only"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs font-medium text-slate-200">
                    {tpl.label}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400 leading-snug">
                    {tpl.description}
                  </p>
                </div>
                <div className="flex items-center justify-between border-t border-slate-800/80 pt-2 text-[10px] text-slate-500">
                  <span>{tpl.runsCount} runs</span>
                  <span>Last: {formatShortTime(tpl.lastRunAt)}</span>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Primary Workspace Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("radar")}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${
                activeTab === "radar"
                  ? "bg-indigo-600 text-white shadow-sm shadow-indigo-600/30"
                  : "bg-slate-900 text-slate-300 border border-slate-800 hover:border-slate-700"
              }`}
            >
              <Radar className="h-4 w-4" />
              Matched RFP Radar Board
              <span className="rounded-full bg-black/25 px-2 py-0.5 text-xs">
                {workspace.rfps.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("approvals")}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${
                activeTab === "approvals"
                  ? "bg-indigo-600 text-white shadow-sm shadow-indigo-600/30"
                  : "bg-slate-900 text-slate-300 border border-slate-800 hover:border-slate-700"
              }`}
            >
              <ShieldCheck className="h-4 w-4" />
              Go/No-Go Approval Queue &amp; Receipts
              {pendingBriefs.length > 0 && (
                <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-bold text-slate-950">
                  {pendingBriefs.length}
                </span>
              )}
            </button>
          </div>

          {activeTab === "radar" && selectedRfp && (
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-3 py-1.5 text-xs font-medium text-indigo-300"
            >
              <FileSearch className="h-3.5 w-3.5" />
              Inspect Selected RFP
            </button>
          )}
        </div>

        {/* TAB 1: MATCHED RFP RADAR BOARD + AMENDMENT & EVIDENCE DRAWER */}
        {activeTab === "radar" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Filter Bar + Solicitation List */}
            <div className="lg:col-span-7 space-y-4">
              {/* Filter Bar */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3.5 space-y-3">
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search SAM.gov title, agency, NAICS code, or notice ID..."
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <select
                    aria-label="Filter by capture stage"
                    value={stageFilter}
                    onChange={(e) => setStageFilter(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="all">All Stages</option>
                    <option value="discovered">Discovered</option>
                    <option value="monitoring">Monitoring</option>
                    <option value="evidence_ready">Evidence Ready</option>
                    <option value="brief_pending_approval">
                      Brief Pending Approval
                    </option>
                    <option value="bid_dispatched">Bid Dispatched</option>
                    <option value="archived_no_go">Archived No-Go</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Filter className="h-3.5 w-3.5 text-slate-500 mr-1" />
                    {(
                      [
                        "all",
                        "federal",
                        "state",
                        "municipal",
                        "county",
                        "regional",
                      ] as const
                    ).map((jur) => (
                      <button
                        key={jur}
                        type="button"
                        onClick={() => setJurisdictionFilter(jur)}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-medium capitalize transition ${
                          jurisdictionFilter === jur
                            ? "bg-indigo-600 text-white"
                            : "bg-slate-950 text-slate-400 border border-slate-800 hover:text-slate-200"
                        }`}
                      >
                        {jur}
                      </button>
                    ))}
                  </div>

                  <label className="inline-flex items-center gap-1.5 text-[11px] text-amber-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={onlyAmendments}
                      onChange={(e) => setOnlyAmendments(e.target.checked)}
                      className="rounded border-slate-700 bg-slate-950 text-amber-500 focus:ring-amber-500"
                    />
                    Open Amendments Only
                  </label>
                </div>
              </div>

              {/* RFP Cards */}
              <div className="space-y-3">
                {filteredRfps.length === 0 ? (
                  <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-8 text-center">
                    <p className="text-sm font-medium text-slate-300">
                      No solicitations match the current filters.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery("");
                        setJurisdictionFilter("all");
                        setStageFilter("all");
                        setOnlyAmendments(false);
                      }}
                      className="mt-3 text-xs font-medium text-indigo-400 hover:text-indigo-300"
                    >
                      Reset all filters
                    </button>
                  </div>
                ) : (
                  filteredRfps.map((rfp) => {
                    const isSelected = selectedRfp?.id === rfp.id;
                    const daysLeft = getDaysRemaining(
                      rfp.responseDeadline,
                      referenceNowMs
                    );
                    const collected = rfp.evidenceChecklist.filter(
                      (e) => e.status === "collected"
                    ).length;
                    const total = rfp.evidenceChecklist.length;
                    const jMeta = JURISDICTION_STYLES[rfp.jurisdiction];
                    const sMeta = STAGE_STYLES[rfp.stage];

                    return (
                      <div
                        key={rfp.id}
                        onClick={() => {
                          setSelectedRfpId(rfp.id);
                          setDrawerOpen(true);
                        }}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            setSelectedRfpId(rfp.id);
                            setDrawerOpen(true);
                          }
                        }}
                        className={`group rounded-xl border p-4 transition cursor-pointer ${
                          isSelected
                            ? "border-indigo-500/80 bg-slate-900 shadow-lg shadow-indigo-950/40 ring-1 ring-indigo-500/30"
                            : "border-slate-800 bg-slate-900/75 hover:border-slate-700 hover:bg-slate-900"
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${jMeta.badge}`}
                              >
                                {jMeta.label}
                              </span>
                              <span
                                className={`rounded border px-2 py-0.5 text-[10px] font-medium ${sMeta.cls}`}
                              >
                                {sMeta.label}
                              </span>
                              <span className="rounded bg-slate-950 px-2 py-0.5 font-mono text-[10px] text-slate-400 border border-slate-800">
                                NAICS {rfp.naicsCode}
                              </span>
                              {rfp.hasUnreviewedAmendment && (
                                <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                                  <AlertTriangle className="h-3 w-3" />
                                  Amendment Alert
                                </span>
                              )}
                            </div>

                            <h3 className="text-sm sm:text-base font-semibold text-white group-hover:text-indigo-200 transition">
                              {rfp.title}
                            </h3>
                            <p className="flex items-center gap-1.5 text-xs text-slate-400">
                              <Building2 className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                              <span className="truncate">{rfp.agency}</span>
                              <span className="text-slate-600">·</span>
                              <span className="font-mono text-[11px] text-slate-500">
                                {rfp.noticeId}
                              </span>
                            </p>
                          </div>

                          {/* Fit Score & Value */}
                          <div className="flex sm:flex-col items-end gap-2 shrink-0">
                            <div className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1">
                              <span className="text-[10px] uppercase tracking-wider text-slate-500">
                                Fit
                              </span>
                              <span
                                className={`text-sm font-bold ${
                                  rfp.fitScore >= 88
                                    ? "text-emerald-400"
                                    : rfp.fitScore >= 78
                                      ? "text-indigo-300"
                                      : "text-amber-300"
                                }`}
                              >
                                {rfp.fitScore}
                              </span>
                              <span className="text-[10px] text-slate-600">
                                /100
                              </span>
                            </div>
                            <span className="text-sm font-semibold text-slate-100">
                              {formatCurrency(rfp.estimatedValueUsd)}
                            </span>
                          </div>
                        </div>

                        {/* Metadata Footer Row */}
                        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 pt-3">
                          <div className="flex flex-wrap items-center gap-3 text-xs">
                            <span
                              className={`inline-flex items-center gap-1 font-medium ${
                                daysLeft <= 10
                                  ? "text-rose-400"
                                  : daysLeft <= 16
                                    ? "text-amber-300"
                                    : "text-slate-300"
                              }`}
                            >
                              <Clock className="h-3.5 w-3.5" />
                              {daysLeft}d left
                            </span>

                            <span className="inline-flex items-center gap-1 text-slate-400">
                              <FileCheck2 className="h-3.5 w-3.5 text-indigo-400" />
                              Evidence: {collected}/{total}
                            </span>

                            <span className="hidden sm:inline text-slate-500">
                              {rfp.setAside}
                            </span>
                          </div>

                          <div
                            className="flex items-center gap-1.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                runPatchAction(
                                  {
                                    action: "collect_rfp_notice_evidence",
                                    rfpId: rfp.id,
                                  },
                                  `ev-${rfp.id}`,
                                  "Evidence Packet Collected"
                                )
                              }
                              disabled={busyKey === `ev-${rfp.id}`}
                              className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-indigo-500/60 hover:text-indigo-200 disabled:opacity-50 transition"
                            >
                              {busyKey === `ev-${rfp.id}`
                                ? "Collecting..."
                                : "Collect Evidence"}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                runPatchAction(
                                  {
                                    action: "dispatch_rfp_research",
                                    rfpId: rfp.id,
                                  },
                                  `brief-${rfp.id}`,
                                  "Go/No-Go Brief Parked for Principal Approval"
                                )
                              }
                              disabled={busyKey === `brief-${rfp.id}`}
                              className="rounded-md bg-indigo-600/90 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 transition"
                            >
                              {busyKey === `brief-${rfp.id}`
                                ? "Compiling..."
                                : "Queue Go/No-Go"}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right: Docked Amendment & Evidence Drawer (also overlays on mobile when drawerOpen) */}
            <div
              className={`${
                drawerOpen
                  ? "fixed inset-0 z-40 bg-slate-950/80 backdrop-blur-sm p-4 overflow-y-auto lg:static lg:inset-auto lg:z-auto lg:bg-transparent lg:backdrop-blur-none lg:p-0"
                  : "hidden lg:block"
              } lg:col-span-5`}
            >
              {selectedRfp ? (
                <aside className="rounded-xl border border-slate-800 bg-slate-900/95 shadow-2xl lg:sticky lg:top-28 overflow-hidden">
                  {/* Drawer Header */}
                  <div className="border-b border-slate-800 bg-slate-950/80 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 text-[11px] font-mono text-indigo-300">
                          <span>{selectedRfp.id}</span>
                          <span className="text-slate-600">·</span>
                          <span>{selectedRfp.noticeId}</span>
                        </div>
                        <h2 className="mt-1 text-base font-semibold text-white leading-snug">
                          {selectedRfp.title}
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-400">
                          {selectedRfp.agency} · {selectedRfp.sourcePortal}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDrawerOpen(false)}
                        className="lg:hidden rounded-lg border border-slate-800 p-1.5 text-slate-400 hover:text-white"
                        aria-label="Close inspector drawer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <p className="mt-3 text-xs text-slate-300 leading-relaxed">
                      {selectedRfp.summary}
                    </p>

                    {/* Deterministic AMOS Template Actions Bar */}
                    <div className="mt-3.5 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          runPatchAction(
                            {
                              action: "recheck_rfp_notices",
                              rfpId: selectedRfp.id,
                            },
                            `recheck-${selectedRfp.id}`,
                            "Amendment Recheck Executed"
                          )
                        }
                        disabled={busyKey === `recheck-${selectedRfp.id}`}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-[11px] font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-200 disabled:opacity-50 transition"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 text-amber-400 ${
                            busyKey === `recheck-${selectedRfp.id}`
                              ? "animate-spin"
                              : ""
                          }`}
                        />
                        recheck_rfp_notices
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          runPatchAction(
                            {
                              action: "collect_rfp_notice_evidence",
                              rfpId: selectedRfp.id,
                            },
                            `collect-drawer-${selectedRfp.id}`,
                            "Evidence Monitor Executed"
                          )
                        }
                        disabled={
                          busyKey === `collect-drawer-${selectedRfp.id}`
                        }
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-[11px] font-medium text-slate-200 hover:border-indigo-500/50 hover:text-indigo-200 disabled:opacity-50 transition"
                      >
                        <FileCheck2 className="h-3.5 w-3.5 text-indigo-400" />
                        collect_rfp_evidence
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          runPatchAction(
                            { action: "poll_rfp_search" },
                            "poll-drawer",
                            "Opportunity Radar Polled"
                          )
                        }
                        disabled={busyKey === "poll-drawer"}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-[11px] font-medium text-slate-200 hover:border-sky-500/50 hover:text-sky-200 disabled:opacity-50 transition"
                      >
                        <Radar className="h-3.5 w-3.5 text-sky-400" />
                        poll_rfp_search
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          const res = await runPatchAction(
                            {
                              action: "dispatch_rfp_research",
                              rfpId: selectedRfp.id,
                            },
                            `dispatch-drawer-${selectedRfp.id}`,
                            "Go/No-Go Brief Queued for Principal Approval"
                          );
                          if (res?.ok) {
                            setActiveTab("approvals");
                            setDrawerOpen(false);
                          }
                        }}
                        disabled={
                          busyKey === `dispatch-drawer-${selectedRfp.id}`
                        }
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-2 text-[11px] font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 transition"
                      >
                        <Send className="h-3.5 w-3.5" />
                        dispatch_rfp_research
                      </button>
                    </div>
                  </div>

                  {/* Drawer Body */}
                  <div className="max-h-[68vh] overflow-y-auto p-4 space-y-5">
                    {/* Fit Rationale */}
                    <div>
                      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                        Fit Score Analysis ({selectedRfp.fitScore}/100 · NAICS{" "}
                        {selectedRfp.naicsCode})
                      </h3>
                      <ul className="space-y-1.5">
                        {selectedRfp.fitRationale.map((point, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-2 text-xs text-slate-300"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
                            <span>{point}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Amendments Section */}
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          Notice Amendments ({selectedRfp.amendments.length})
                        </h3>
                        {selectedRfp.hasUnreviewedAmendment && (
                          <span className="text-[10px] font-semibold text-amber-300">
                            Action Required
                          </span>
                        )}
                      </div>

                      {selectedRfp.amendments.length === 0 ? (
                        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-500">
                          No amendments posted yet. Run{" "}
                          <code className="text-slate-300">
                            recheck_rfp_notices
                          </code>{" "}
                          to check for portal deltas.
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {selectedRfp.amendments.map((amd) => (
                            <div
                              key={amd.id}
                              className={`rounded-lg border p-3 ${
                                amd.acknowledged
                                  ? "border-slate-800 bg-slate-950/60"
                                  : "border-amber-500/40 bg-amber-500/5"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-semibold text-white">
                                    {amd.amendmentNumber}
                                  </span>
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                      amd.impactLevel === "high"
                                        ? "bg-rose-500/20 text-rose-300"
                                        : amd.impactLevel === "medium"
                                          ? "bg-amber-500/20 text-amber-300"
                                          : "bg-slate-800 text-slate-300"
                                    }`}
                                  >
                                    {amd.impactLevel}
                                  </span>
                                  {amd.deadlineShiftDays && (
                                    <span className="text-[10px] text-emerald-300">
                                      +{amd.deadlineShiftDays}d shift
                                    </span>
                                  )}
                                </div>
                                {!amd.acknowledged ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      runPatchAction(
                                        {
                                          action: "acknowledge_amendment",
                                          rfpId: selectedRfp.id,
                                          amendmentId: amd.id,
                                        },
                                        `ack-${amd.id}`,
                                        "Amendment Acknowledged"
                                      )
                                    }
                                    disabled={busyKey === `ack-${amd.id}`}
                                    className="rounded bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-slate-950 hover:bg-amber-400 transition"
                                  >
                                    Acknowledge
                                  </button>
                                ) : (
                                  <span className="text-[10px] text-emerald-400">
                                    Reviewed
                                  </span>
                                )}
                              </div>
                              <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                                {amd.summary}
                              </p>
                              <p className="mt-1 text-[10px] text-slate-500">
                                Issued {formatShortTime(amd.issuedAt)}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Evidence Packet Checklist */}
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          SOW / PWS Evidence Packets (
                          {
                            selectedRfp.evidenceChecklist.filter(
                              (e) => e.status === "collected"
                            ).length
                          }
                          /{selectedRfp.evidenceChecklist.length})
                        </h3>
                      </div>
                      <div className="space-y-2">
                        {selectedRfp.evidenceChecklist.map((item) => (
                          <div
                            key={item.id}
                            className="rounded-lg border border-slate-800 bg-slate-950/70 p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <FileText
                                  className={`h-3.5 w-3.5 shrink-0 ${
                                    item.status === "collected"
                                      ? "text-emerald-400"
                                      : "text-slate-500"
                                  }`}
                                />
                                <span className="text-xs font-medium text-slate-200 truncate">
                                  {item.filename}
                                </span>
                              </div>
                              <span
                                className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                                  item.status === "collected"
                                    ? "bg-emerald-500/15 text-emerald-300"
                                    : item.status === "pending"
                                      ? "bg-amber-500/15 text-amber-300"
                                      : "bg-rose-500/15 text-rose-300"
                                }`}
                              >
                                {item.status}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center gap-2 text-[10px] text-slate-500 font-mono">
                              <span>{item.docType}</span>
                              {item.sizeKb && <span>· {item.sizeKb} KB</span>}
                              {item.sha256Short && (
                                <span>· sha256:{item.sha256Short}</span>
                              )}
                            </div>
                            {item.extractedKeyPoints.length > 0 && (
                              <ul className="mt-2 space-y-1 border-t border-slate-800/80 pt-2">
                                {item.extractedKeyPoints.map((kp, i) => (
                                  <li
                                    key={i}
                                    className="text-[11px] text-slate-300 leading-snug"
                                  >
                                    • {kp}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Template Run History */}
                    <div>
                      <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                        <History className="h-3.5 w-3.5" />
                        Template Execution Log
                      </h3>
                      <div className="space-y-1.5">
                        {selectedRfp.templateHistory.map((h, i) => (
                          <div
                            key={i}
                            className="rounded border border-slate-800/80 bg-slate-950/60 px-2.5 py-2 text-[11px]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <code className="text-indigo-300">
                                {h.template}
                              </code>
                              <span className="text-[10px] text-slate-500">
                                {formatShortTime(h.ranAt)}
                              </span>
                            </div>
                            <p className="mt-0.5 text-slate-400">{h.summary}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </aside>
              ) : (
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 text-center text-xs text-slate-500">
                  Select a solicitation to inspect amendments and SOW evidence
                  packets.
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: GO/NO-GO APPROVAL QUEUE & IMMUTABLE RECEIPT LOG */}
        {activeTab === "approvals" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Pending & Decided Go/No-Go Briefs */}
            <div className="lg:col-span-7 space-y-5">
              {/* Governance Rail Callout */}
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex items-start gap-3">
                <Lock className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-sm font-semibold text-amber-200">
                    AMOS Human-in-the-Loop Governance Rail Enforced
                  </h2>
                  <p className="mt-1 text-xs text-amber-100/80 leading-relaxed">
                    AI research agents automatically monitor SAM.gov &amp;
                    municipal portals, hash SOW attachments, and synthesize
                    Go/No-Go briefs—but <strong>never</strong> allocate bid
                    resources or submit externally. Every brief remains in{" "}
                    <code className="rounded bg-amber-950/60 px-1 py-0.5 text-amber-200">
                      pending_approval
                    </code>{" "}
                    until a principal authorizes <strong>Approve Bid Dispatch</strong>{" "}
                    or <strong>No-Go Archive</strong>, emitting an immutable{" "}
                    <code className="rounded bg-amber-950/60 px-1 py-0.5 text-amber-200">
                      OperationReceipt
                    </code>
                    .
                  </p>
                </div>
              </div>

              {/* Pending Approval Queue */}
              <div className="space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Pending Principal Sign-Off ({pendingBriefs.length})
                </h3>

                {pendingBriefs.length === 0 ? (
                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-8 text-center">
                    <ShieldCheck className="mx-auto h-8 w-8 text-emerald-400 mb-2" />
                    <p className="text-sm font-medium text-white">
                      Approval Queue Clear
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      Trigger <code>dispatch_rfp_research</code> from the Radar
                      Board to compile a new Go/No-Go brief.
                    </p>
                  </div>
                ) : (
                  pendingBriefs.map((brief: GoNoGoBrief) => {
                    const isEditing = Boolean(editingBriefIds[brief.id]);
                    const editState = briefEdits[brief.id] ?? {
                      recommendation: brief.recommendation,
                      executiveSummary: brief.executiveSummary,
                      proposedCaptureLead: brief.proposedCaptureLead,
                      estimatedBidEffortHours: String(
                        brief.estimatedBidEffortHours
                      ),
                      winThemesText: brief.winThemes.join("\n"),
                    };
                    const parsedWinThemes = editState.winThemesText
                      .split("\n")
                      .map((line) => line.trim())
                      .filter(Boolean);
                    const parsedHours =
                      Number(editState.estimatedBidEffortHours) ||
                      brief.estimatedBidEffortHours;
                    const isModified =
                      editState.recommendation !== brief.recommendation ||
                      editState.executiveSummary.trim() !==
                        brief.executiveSummary.trim() ||
                      editState.proposedCaptureLead.trim() !==
                        brief.proposedCaptureLead.trim() ||
                      parsedHours !== brief.estimatedBidEffortHours ||
                      parsedWinThemes.join("|") !== brief.winThemes.join("|");

                    return (
                      <div
                        key={brief.id}
                        className="rounded-xl border border-amber-500/30 bg-slate-900/90 p-5 shadow-lg space-y-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-[11px] text-indigo-300">
                                {brief.id}
                              </span>
                              <span
                                className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                                  editState.recommendation === "GO"
                                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                                    : editState.recommendation ===
                                        "CONDITIONAL_GO"
                                      ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                                      : "bg-rose-500/20 text-rose-300 border border-rose-500/40"
                                }`}
                              >
                                AI Rec:{" "}
                                {editState.recommendation.replace("_", " ")}
                              </span>
                              <span className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                                pending_approval
                              </span>
                              {isModified && (
                                <span className="rounded border border-indigo-500/40 bg-indigo-500/20 px-2 py-0.5 text-[10px] font-semibold text-indigo-200">
                                  Edited
                                </span>
                              )}
                            </div>
                            <h4 className="mt-1.5 text-base font-semibold text-white">
                              {brief.rfpTitle}
                            </h4>
                            <p className="text-xs text-slate-400">
                              {brief.agency} · {brief.noticeId}
                            </p>
                          </div>

                          <div className="flex flex-col items-end gap-1.5">
                            <div className="text-right">
                              <p className="text-base font-bold text-white">
                                {formatCurrency(brief.estimatedValueUsd)}
                              </p>
                              <p className="text-xs text-emerald-400 font-medium">
                                Fit {brief.fitScore}/100 · {parsedHours}h est.
                                bid effort
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                const nextOpen = !editingBriefIds[brief.id];
                                setEditingBriefIds((prev) => ({
                                  ...prev,
                                  [brief.id]: nextOpen,
                                }));
                                if (nextOpen && !briefEdits[brief.id]) {
                                  setBriefEdits((prev) => ({
                                    ...prev,
                                    [brief.id]: editState,
                                  }));
                                }
                              }}
                              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                                isEditing
                                  ? "border-indigo-500/60 bg-indigo-500/20 text-indigo-200"
                                  : "border-slate-700 bg-slate-950 text-slate-300 hover:border-indigo-500/40 hover:text-indigo-200"
                              }`}
                            >
                              <Edit3 className="h-3 w-3" />
                              {isEditing
                                ? "Done Editing"
                                : "Edit before Approve"}
                            </button>
                          </div>
                        </div>

                        {isEditing ? (
                          <div className="space-y-3 rounded-xl border border-indigo-500/35 bg-slate-950/80 p-3.5">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
                                Edit Go/No-Go Brief (Preference Pair Recorded on
                                Approve)
                              </span>
                              {isModified && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setBriefEdits((prev) => ({
                                      ...prev,
                                      [brief.id]: {
                                        recommendation: brief.recommendation,
                                        executiveSummary:
                                          brief.initialExecutiveSummary ??
                                          brief.executiveSummary,
                                        proposedCaptureLead:
                                          brief.proposedCaptureLead,
                                        estimatedBidEffortHours: String(
                                          brief.estimatedBidEffortHours
                                        ),
                                        winThemesText:
                                          brief.winThemes.join("\n"),
                                      },
                                    }))
                                  }
                                  className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  Reset to AI Draft
                                </button>
                              )}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                              <div>
                                <label className="block text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                                  Recommendation
                                </label>
                                <select
                                  aria-label={`Recommendation for ${brief.id}`}
                                  value={editState.recommendation}
                                  onChange={(e) =>
                                    setBriefEdits((prev) => ({
                                      ...prev,
                                      [brief.id]: {
                                        ...editState,
                                        recommendation: e.target
                                          .value as GoNoGoBrief["recommendation"],
                                      },
                                    }))
                                  }
                                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
                                >
                                  <option value="GO">GO</option>
                                  <option value="CONDITIONAL_GO">
                                    CONDITIONAL GO
                                  </option>
                                  <option value="NO_GO">NO GO</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                                  Capture Lead
                                </label>
                                <input
                                  type="text"
                                  aria-label={`Capture lead for ${brief.id}`}
                                  value={editState.proposedCaptureLead}
                                  onChange={(e) =>
                                    setBriefEdits((prev) => ({
                                      ...prev,
                                      [brief.id]: {
                                        ...editState,
                                        proposedCaptureLead: e.target.value,
                                      },
                                    }))
                                  }
                                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                                  Bid Effort (Hours)
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  aria-label={`Bid effort hours for ${brief.id}`}
                                  value={editState.estimatedBidEffortHours}
                                  onChange={(e) =>
                                    setBriefEdits((prev) => ({
                                      ...prev,
                                      [brief.id]: {
                                        ...editState,
                                        estimatedBidEffortHours: e.target.value,
                                      },
                                    }))
                                  }
                                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
                                />
                              </div>
                            </div>

                            <div>
                              <label className="block text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                                Executive Summary
                              </label>
                              <textarea
                                rows={3}
                                aria-label={`Executive summary for ${brief.id}`}
                                value={editState.executiveSummary}
                                onChange={(e) =>
                                  setBriefEdits((prev) => ({
                                    ...prev,
                                    [brief.id]: {
                                      ...editState,
                                      executiveSummary: e.target.value,
                                    },
                                  }))
                                }
                                className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-xs leading-relaxed text-slate-100 focus:border-indigo-500 focus:outline-none"
                              />
                            </div>

                            <div>
                              <label className="block text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                                Win Themes (one per line)
                              </label>
                              <textarea
                                rows={3}
                                aria-label={`Win themes for ${brief.id}`}
                                value={editState.winThemesText}
                                onChange={(e) =>
                                  setBriefEdits((prev) => ({
                                    ...prev,
                                    [brief.id]: {
                                      ...editState,
                                      winThemesText: e.target.value,
                                    },
                                  }))
                                }
                                className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-xs leading-relaxed text-slate-100 focus:border-indigo-500 focus:outline-none"
                              />
                            </div>
                          </div>
                        ) : (
                          <>
                            <p className="text-xs text-slate-200 leading-relaxed bg-slate-950/70 rounded-lg border border-slate-800 p-3">
                              {editState.executiveSummary}
                            </p>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                                <h5 className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400 mb-1.5">
                                  Win Themes
                                </h5>
                                <ul className="space-y-1">
                                  {(parsedWinThemes.length > 0
                                    ? parsedWinThemes
                                    : brief.winThemes
                                  ).map((wt, i) => (
                                    <li
                                      key={i}
                                      className="text-xs text-slate-300"
                                    >
                                      • {wt}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                                <h5 className="text-[11px] font-semibold uppercase tracking-wider text-amber-400 mb-1.5">
                                  Compliance &amp; Bid Risks
                                </h5>
                                <ul className="space-y-1">
                                  {brief.complianceRisks.map((cr, i) => (
                                    <li
                                      key={i}
                                      className="text-xs text-slate-300"
                                    >
                                      • {cr}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            </div>
                          </>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                          <span>
                            Proposed Capture Lead:{" "}
                            <strong className="text-slate-200">
                              {editState.proposedCaptureLead}
                            </strong>
                          </span>
                          <span>
                            Compiled by <code>{brief.createdBy}</code> ·{" "}
                            {formatShortTime(brief.createdAt)}
                          </span>
                        </div>

                        {/* Principal Decision Controls */}
                        <div className="border-t border-slate-800 pt-3.5 space-y-2.5">
                          <input
                            type="text"
                            value={decisionNotes[brief.id] ?? ""}
                            onChange={(e) =>
                              setDecisionNotes((prev) => ({
                                ...prev,
                                [brief.id]: e.target.value,
                              }))
                            }
                            placeholder="Optional principal authorization note (recorded in OperationReceipt v2)..."
                            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                          />
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                runPatchAction(
                                  {
                                    action: "archive_brief",
                                    briefId: brief.id,
                                    decidedBy: "Managing Principal",
                                    decisionNote:
                                      decisionNotes[brief.id] || "",
                                  },
                                  `archive-${brief.id}`,
                                  "Archived as No-Go (OperationReceipt v2 Emitted)"
                                )
                              }
                              disabled={busyKey === `archive-${brief.id}`}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 transition"
                            >
                              <XCircle className="h-4 w-4" />
                              No-Go Archive
                            </button>

                            <button
                              type="button"
                              onClick={async () => {
                                const res = await runPatchAction(
                                  {
                                    action: "approve_brief",
                                    briefId: brief.id,
                                    decidedBy: "Managing Principal",
                                    decisionNote:
                                      decisionNotes[brief.id] || "",
                                    ...(isModified
                                      ? {
                                          editedPayload: {
                                            recommendation:
                                              editState.recommendation,
                                            executiveSummary:
                                              editState.executiveSummary.trim(),
                                            proposedCaptureLead:
                                              editState.proposedCaptureLead.trim(),
                                            estimatedBidEffortHours:
                                              parsedHours,
                                            winThemes:
                                              parsedWinThemes.length > 0
                                                ? parsedWinThemes
                                                : brief.winThemes,
                                          },
                                        }
                                      : {}),
                                  },
                                  `approve-${brief.id}`,
                                  isModified
                                    ? "Edited Brief Approved & Dispatched (OperationReceipt v2)"
                                    : "Bid Dispatch Approved (OperationReceipt v2)"
                                );
                                if (res?.ok) {
                                  setEditingBriefIds((prev) => ({
                                    ...prev,
                                    [brief.id]: false,
                                  }));
                                }
                              }}
                              disabled={busyKey === `approve-${brief.id}`}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-emerald-600/30 hover:bg-emerald-500 disabled:opacity-50 transition"
                            >
                              <CheckCircle2 className="h-4 w-4" />
                              {isModified
                                ? "Approve Edited Brief"
                                : "Approve Bid Dispatch"}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Decided Briefs History */}
              {decidedBriefs.length > 0 && (
                <div className="space-y-3 pt-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Finalized Principal Decisions ({decidedBriefs.length})
                  </h3>
                  {decidedBriefs.map((brief) => (
                    <div
                      key={brief.id}
                      className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] text-slate-400">
                            {brief.id}
                          </span>
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                              brief.status === "approved_dispatched"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-slate-800 text-slate-400"
                            }`}
                          >
                            {brief.status === "approved_dispatched"
                              ? "Approved · Bid Dispatched"
                              : "Archived No-Go"}
                          </span>
                          {brief.receiptId && (
                            <span className="font-mono text-[10px] text-indigo-300">
                              {brief.receiptId}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-sm font-semibold text-slate-200">
                          {brief.rfpTitle}
                        </p>
                        {brief.decisionNote && (
                          <p className="mt-0.5 text-xs text-slate-400">
                            Note: {brief.decisionNote}
                          </p>
                        )}
                      </div>
                      <div className="text-right text-[11px] text-slate-500">
                        <p>{brief.decidedBy}</p>
                        {brief.decidedAt && (
                          <p>{formatShortTime(brief.decidedAt)}</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Right: Immutable OperationReceipt Log */}
            <div className="lg:col-span-5">
              <div className="rounded-xl border border-slate-800 bg-slate-900/90 overflow-hidden">
                <div className="border-b border-slate-800 bg-slate-950/90 p-4 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Terminal className="h-4 w-4 text-emerald-400" />
                    <div>
                      <h3 className="text-sm font-semibold text-white">
                        Immutable OperationReceipt Log
                      </h3>
                      <p className="text-[11px] text-slate-400">
                        Cryptographically checksummed AMOS governance audit trail
                      </p>
                    </div>
                  </div>
                  <span className="rounded-full bg-slate-800 px-2.5 py-0.5 font-mono text-[11px] text-slate-300">
                    {workspace.receipts.length}
                  </span>
                </div>

                <div className="max-h-[70vh] overflow-y-auto divide-y divide-slate-800/80">
                  {workspace.receipts.map((rcpt) => (
                    <div key={rcpt.id} className="p-3.5 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-indigo-300">
                          {rcpt.id}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            rcpt.governanceStatus === "human_approved"
                              ? "bg-emerald-500/15 text-emerald-300"
                              : rcpt.governanceStatus === "queued_for_approval"
                                ? "bg-amber-500/15 text-amber-300"
                                : rcpt.governanceStatus ===
                                    "human_rejected_archived"
                                  ? "bg-rose-500/15 text-rose-300"
                                  : "bg-slate-800 text-slate-300"
                          }`}
                        >
                          {rcpt.governanceStatus}
                        </span>
                      </div>
                      <p className="text-xs font-medium text-slate-100">
                        {rcpt.targetTitle}
                      </p>
                      <p className="text-[11px] text-slate-400 leading-relaxed">
                        {rcpt.details}
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 font-mono text-[10px] text-slate-500">
                        <span>
                          {rcpt.amosTemplate} · {rcpt.actor}
                        </span>
                        <span>{rcpt.checksum}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Pricing & AMOS Ecosystem Footer */}
      <footer className="mt-12 border-t border-slate-800/90 bg-slate-950/90">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 space-y-6">
          <div className="rounded-xl border border-indigo-500/30 bg-gradient-to-r from-indigo-950/60 via-slate-900 to-slate-900 p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
                AMOS Marketplace · Stripe Connect Billing
              </span>
              <h3 className="mt-1 text-base font-semibold text-white">
                Deploy Dedicated RFP Radar &amp; Bid-Prep Desk for Your Capture
                Team
              </h3>
              <p className="mt-1 text-xs text-slate-300">
                <strong>$199/mo Growth</strong> (up to 40 tracked NAICS/state
                feeds, daily amendment diffs, SOW packet extraction) ·{" "}
                <strong>$399/mo GovCon &amp; Enterprise</strong> (unlimited
                SAM.gov &amp; municipal portals, custom 11-tool AMOS MCP bridge,
                multi-principal approval receipts).
              </p>
            </div>
            <a
              href={stripeCheckoutUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-indigo-600/30 hover:bg-indigo-500 transition"
            >
              Subscribe via Stripe Connect
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
            <div className="flex flex-wrap items-center gap-4">
              <span className="font-semibold text-slate-300">
                amos-rfp-radar v1.0.0
              </span>
              <a
                href="/.well-known/agent.json"
                className="hover:text-indigo-300 transition"
              >
                agent.json
              </a>
              <a href="/llms.txt" className="hover:text-indigo-300 transition">
                llms.txt
              </a>
              <a
                href="/agent-context.md"
                className="hover:text-indigo-300 transition"
              >
                agent-context.md
              </a>
              <a href="/api/health" className="hover:text-indigo-300 transition">
                /api/health
              </a>
              <a href="/api/mcp" className="hover:text-indigo-300 transition">
                /api/mcp
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <a
                href="https://amoslabs.com"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-slate-200 transition"
              >
                AMOS Labs
              </a>
              <a
                href="https://marketplace.amoslabs.com"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-slate-200 transition"
              >
                AMOS Marketplace
              </a>
              <a
                href="https://github.com/amos-labs/.github/blob/main/WHITEPAPER.md"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-slate-200 transition"
              >
                AMOS Whitepaper
              </a>
            </div>
          </div>
        </div>
      </footer>

      {/* Add Solicitation Modal */}
      {addModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-rfp-modal-title"
        >
          <div className="w-full max-w-xl rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/80 px-5 py-4">
              <div>
                <h2
                  id="add-rfp-modal-title"
                  className="text-base font-semibold text-white"
                >
                  Track New RFP Solicitation
                </h2>
                <p className="text-xs text-slate-400">
                  Registers notice with AMOS amendment &amp; SOW evidence
                  monitors (POST /api/rfps)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={handleAddSolicitation}
              className="p-5 space-y-3.5 max-h-[80vh] overflow-y-auto"
            >
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Solicitation Title *
                </label>
                <input
                  required
                  type="text"
                  value={formState.title}
                  onChange={(e) =>
                    setFormState({ ...formState, title: e.target.value })
                  }
                  placeholder="e.g., Statewide Cloud Records Management & Audit Platform"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Issuing Agency *
                  </label>
                  <input
                    required
                    type="text"
                    value={formState.agency}
                    onChange={(e) =>
                      setFormState({ ...formState, agency: e.target.value })
                    }
                    placeholder="e.g., Texas Dept. of Information Resources"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Notice / Solicitation ID
                  </label>
                  <input
                    type="text"
                    value={formState.noticeId}
                    onChange={(e) =>
                      setFormState({ ...formState, noticeId: e.target.value })
                    }
                    placeholder="e.g., SAM-2026-DIR-044"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Jurisdiction
                  </label>
                  <select
                    value={formState.jurisdiction}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        jurisdiction: e.target.value as Jurisdiction,
                      })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="federal">Federal</option>
                    <option value="state">State</option>
                    <option value="municipal">Municipal</option>
                    <option value="county">County</option>
                    <option value="regional">Regional</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    NAICS Code *
                  </label>
                  <input
                    required
                    type="text"
                    value={formState.naicsCode}
                    onChange={(e) =>
                      setFormState({ ...formState, naicsCode: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Source Portal
                  </label>
                  <input
                    type="text"
                    value={formState.sourcePortal}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        sourcePortal: e.target.value,
                      })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Est. Value (USD) *
                  </label>
                  <input
                    required
                    type="number"
                    min="1000"
                    step="1000"
                    value={formState.estimatedValueUsd}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        estimatedValueUsd: e.target.value,
                      })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Fit Score (0–100)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={formState.fitScore}
                    onChange={(e) =>
                      setFormState({ ...formState, fitScore: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Response Deadline
                  </label>
                  <input
                    type="date"
                    value={formState.responseDeadline}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        responseDeadline: e.target.value,
                      })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Solicitation Scope Summary
                </label>
                <textarea
                  rows={3}
                  value={formState.summary}
                  onChange={(e) =>
                    setFormState({ ...formState, summary: e.target.value })
                  }
                  placeholder="Key SOW deliverables, security mandates, or bonding requirements..."
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-800 pt-3">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === "add_solicitation"}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  {busyKey === "add_solicitation"
                    ? "Registering..."
                    : "Track Solicitation"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
