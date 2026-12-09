"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowUpRight,
  Bot,
  Building2,
  CheckCircle2,
  Clock,
  DollarSign,
  ExternalLink,
  FileCheck2,
  FileText,
  Mail,
  MessageSquare,
  PhoneMissed,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  TrendingUp,
  Trophy,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import type {
  ApprovalDraft,
  Channel,
  Opportunity,
  OpportunityStatus,
  OpportunityType,
  WinbackSnapshot,
} from "@/lib/types";

interface WinbackDashboardProps {
  initialSnapshot: WinbackSnapshot;
  checkoutUrl: string;
}

const LOCATION_PRESETS = [
  "Apex Roofing — North Dallas",
  "BrightSmile Dental — Austin",
  "Summit HVAC — Plano",
  "Lumina MedSpa — Frisco",
];

function formatUsd(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function StatusBadge({ status }: { status: OpportunityStatus }) {
  const styles: Record<OpportunityStatus, string> = {
    new: "bg-slate-800 text-slate-200 border-slate-700",
    drafted: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    sent: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
    won: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    skipped: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  };
  const labels: Record<OpportunityStatus, string> = {
    new: "Ready",
    drafted: "Awaiting Approval",
    sent: "Approved & Sent",
    won: "Won",
    skipped: "Skipped",
  };

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[status]}`}
    >
      {status === "won" && <CheckCircle2 className="h-3 w-3" />}
      {status === "drafted" && <Clock className="h-3 w-3" />}
      {labels[status]}
    </span>
  );
}

export default function WinbackDashboard({
  initialSnapshot,
  checkoutUrl,
}: WinbackDashboardProps) {
  const [snapshot, setSnapshot] = useState<WinbackSnapshot>(initialSnapshot);
  const [activeTab, setActiveTab] = useState<OpportunityType>("completed_job");
  const [selectedLocation, setSelectedLocation] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [draftEdits, setDraftEdits] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(
    null
  );

  // Add Record modal state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [formType, setFormType] = useState<OpportunityType>("missed_call");
  const [formCustomerName, setFormCustomerName] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formLocation, setFormLocation] = useState(LOCATION_PRESETS[0]);
  const [formServiceType, setFormServiceType] = useState("");
  const [formAmountUsd, setFormAmountUsd] = useState("2400");
  const [formAgeDays, setFormAgeDays] = useState("30");
  const [formResponseSpeedSec, setFormResponseSpeedSec] = useState("22");
  const [formGoogleReviewUrl, setFormGoogleReviewUrl] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [formAutoQueue, setFormAutoQueue] = useState(true);
  const [formChannel, setFormChannel] = useState<Channel>("sms");
  const [isSubmittingModal, setIsSubmittingModal] = useState(false);

  function showToast(kind: "success" | "error", text: string) {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((current) => (current?.text === text ? null : current));
    }, 5000);
  }

  async function refreshSnapshot() {
    const res = await fetch("/api/opportunities", { cache: "no-store" });
    if (!res.ok) throw new Error("Failed to refresh dashboard data");
    const data = (await res.json()) as WinbackSnapshot;
    setSnapshot(data);
  }

  async function handleQueueMessage(
    opp: Opportunity,
    channel: Channel,
    offerSummary?: string
  ) {
    setBusyId(`${opp.id}:${channel}`);
    try {
      const res = await fetch("/api/opportunities", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "queue_message",
          opportunityId: opp.id,
          channel,
          offerSummary,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not draft message");
      await refreshSnapshot();
      showToast(
        "success",
        `Staged ${channel.toUpperCase()} draft for ${opp.customerName} in the Owner Approval Queue.`
      );
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Failed to draft message");
    } finally {
      setBusyId(null);
    }
  }

  async function handleApproveDraft(draft: ApprovalDraft) {
    setBusyId(draft.id);
    try {
      const editedBody = draftEdits[draft.id] ?? draft.body;
      const res = await fetch("/api/opportunities", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "approve_send",
          draftId: draft.id,
          editedBody,
          actor: "Location Owner",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not approve draft");
      await refreshSnapshot();
      showToast(
        "success",
        `Receipt ${data.receipt?.id} logged — ${draft.channel.toUpperCase()} approved & sent to ${draft.customerName}.`
      );
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Approval failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSkipDraft(draft: ApprovalDraft) {
    setBusyId(draft.id);
    try {
      const res = await fetch("/api/opportunities", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "skip_draft",
          draftId: draft.id,
          actor: "Location Owner",
          reason: "Owner chose not to send outreach",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not skip draft");
      await refreshSnapshot();
      showToast(
        "success",
        `Skipped ${draft.customerName} — no customer message sent (${data.receipt?.id}).`
      );
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Skip failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkWon(opp: Opportunity) {
    setBusyId(`${opp.id}:won`);
    try {
      const res = await fetch("/api/opportunities", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "mark_won",
          opportunityId: opp.id,
          reviewRating: opp.type === "completed_job" ? 5 : undefined,
          actor: "Location Owner",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not mark won");
      await refreshSnapshot();
      showToast(
        "success",
        opp.type === "completed_job"
          ? `Recorded 5-star Google review won for ${opp.customerName}!`
          : `Recorded ${formatUsd(opp.amountUsd)} won for ${opp.customerName}!`
      );
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreateRecord(e: React.FormEvent) {
    e.preventDefault();
    setIsSubmittingModal(true);
    try {
      const res = await fetch("/api/opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: formType,
          customerName: formCustomerName,
          phone: formPhone,
          email: formEmail || undefined,
          businessLocation: formLocation,
          serviceType: formServiceType,
          amountUsd: Number(formAmountUsd) || 0,
          ageDays:
            formType === "dead_quote"
              ? Number(formAgeDays) || 30
              : formType === "completed_job"
                ? 1
                : 0,
          responseSpeedSec:
            formType === "missed_call" ? Number(formResponseSpeedSec) || 24 : undefined,
          googleReviewUrl:
            formType === "completed_job" && formGoogleReviewUrl
              ? formGoogleReviewUrl
              : undefined,
          notes: formNotes || undefined,
          autoQueueDraft: formAutoQueue,
          channel: formChannel,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not add record");
      await refreshSnapshot();
      setActiveTab(formType);
      setIsAddModalOpen(false);
      setFormCustomerName("");
      setFormPhone("");
      setFormEmail("");
      setFormServiceType("");
      setFormNotes("");
      setFormGoogleReviewUrl("");
      showToast(
        "success",
        formAutoQueue
          ? `Added ${data.opportunity.customerName} and queued ${formChannel.toUpperCase()} draft for approval.`
          : `Added ${data.opportunity.customerName} to ${formType.replace("_", " ")} queue.`
      );
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Failed to create record");
    } finally {
      setIsSubmittingModal(false);
    }
  }

  function openModalForType(type: OpportunityType) {
    setFormType(type);
    setIsAddModalOpen(true);
  }

  const locations = useMemo(() => {
    const set = new Set<string>(LOCATION_PRESETS);
    for (const opp of snapshot.opportunities) {
      set.add(opp.businessLocation);
    }
    return Array.from(set);
  }, [snapshot.opportunities]);

  const countsByType = useMemo(() => {
    const filteredByLoc =
      selectedLocation === "all"
        ? snapshot.opportunities
        : snapshot.opportunities.filter((o) => o.businessLocation === selectedLocation);
    return {
      completed_job: filteredByLoc.filter((o) => o.type === "completed_job").length,
      dead_quote: filteredByLoc.filter((o) => o.type === "dead_quote").length,
      missed_call: filteredByLoc.filter((o) => o.type === "missed_call").length,
    };
  }, [snapshot.opportunities, selectedLocation]);

  const visibleOpportunities = useMemo(() => {
    return snapshot.opportunities.filter((opp) => {
      if (opp.type !== activeTab) return false;
      if (selectedLocation !== "all" && opp.businessLocation !== selectedLocation) {
        return false;
      }
      if (statusFilter !== "all" && opp.status !== statusFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${opp.customerName} ${opp.serviceType} ${opp.businessLocation} ${opp.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [snapshot.opportunities, activeTab, selectedLocation, statusFilter, searchQuery]);

  const pendingDrafts = useMemo(() => {
    return snapshot.drafts.filter((d) => {
      if (d.status !== "pending_approval") return false;
      if (selectedLocation !== "all" && d.businessLocation !== selectedLocation) {
        return false;
      }
      return true;
    });
  }, [snapshot.drafts, selectedLocation]);

  const visibleReceipts = useMemo(() => {
    const filtered =
      selectedLocation === "all"
        ? snapshot.receipts
        : snapshot.receipts.filter((r) => r.businessLocation === selectedLocation);
    return filtered.slice(0, 12);
  }, [snapshot.receipts, selectedLocation]);

  const { scorecard } = snapshot;

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#060913]/90 backdrop-blur-md">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-lg shadow-indigo-500/20">
              <Sparkles className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-semibold tracking-tight text-white">
                  Win-Back Engine
                </h1>
                <span className="hidden sm:inline-flex items-center gap-1 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-300">
                  AMOS Standalone
                </span>
              </div>
              <p className="text-xs text-slate-400">
                5-Star Google Reviews • 30-Day Dead Quotes • Missed-Call Text-Back
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="hidden lg:flex items-center gap-2 mr-1 text-xs text-slate-400">
              <a
                href="/.well-known/agent.json"
                className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-900/70 px-2 py-1 hover:border-indigo-500/50 hover:text-indigo-300 transition-colors"
              >
                <Bot className="h-3.5 w-3.5" />
                agent.json
              </a>
              <a
                href="/llms.txt"
                className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-900/70 px-2 py-1 hover:border-indigo-500/50 hover:text-indigo-300 transition-colors"
              >
                llms.txt
              </a>
              <a
                href="/agent-context.md"
                className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-900/70 px-2 py-1 hover:border-indigo-500/50 hover:text-indigo-300 transition-colors"
              >
                <FileText className="h-3.5 w-3.5" />
                runbook
              </a>
            </div>

            <div className="relative flex items-center">
              <Building2 className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
              <select
                aria-label="Filter by business location"
                value={selectedLocation}
                onChange={(e) => setSelectedLocation(e.target.value)}
                className="rounded-lg border border-slate-700/80 bg-slate-900 pl-8 pr-7 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
              >
                <option value="all">All Locations ({scorecard.locationCount})</option>
                {locations.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => openModalForType(activeTab)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-500 transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Record
            </button>

            <a
              href={checkoutUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors"
            >
              <span>$79/mo per location</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-6 space-y-6">
        {/* Toast notification */}
        {toast && (
          <div
            role="status"
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
              toast.kind === "success"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                : "border-rose-500/30 bg-rose-500/10 text-rose-200"
            }`}
          >
            <div className="flex items-center gap-2">
              {toast.kind === "success" ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
              ) : (
                <XCircle className="h-4 w-4 text-rose-400 shrink-0" />
              )}
              <span>{toast.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-slate-400 hover:text-white cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Monday Pipeline Scorecard Header */}
        <section aria-label="Monday Pipeline Scorecard">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-indigo-400" />
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
                Monday Pipeline Scorecard
              </h2>
              <span className="rounded-md bg-slate-800/80 px-2 py-0.5 text-[11px] text-slate-400">
                Roofing • Dental • HVAC • MedSpa
              </span>
            </div>
            <button
              type="button"
              onClick={() => refreshSnapshot()}
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh live stats
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-400">
                  Reviews Requested / Won
                </span>
                <div className="rounded-lg bg-amber-500/15 p-1.5 text-amber-400">
                  <Star className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-2.5 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-white">
                  {scorecard.reviewsRequested} / {scorecard.reviewsWon}
                </span>
                <span className="text-xs font-medium text-emerald-400">5★ verified</span>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Direct Google review SMS &amp; email links
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-400">
                  Dead Quotes Revived ($)
                </span>
                <div className="rounded-lg bg-emerald-500/15 p-1.5 text-emerald-400">
                  <DollarSign className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-2.5 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-white">
                  {formatUsd(scorecard.deadQuotesRevivedUsd)}
                </span>
                <span className="text-xs text-slate-400">
                  ({scorecard.deadQuotesRevivedCount} closed)
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                {formatUsd(scorecard.deadQuotesPipelineUsd)} active 30-day quote pipeline
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-400">
                  Missed Calls Saved
                </span>
                <div className="rounded-lg bg-indigo-500/15 p-1.5 text-indigo-400">
                  <PhoneMissed className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-2.5 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-white">
                  {scorecard.missedCallsSaved} / {scorecard.missedCallsTotal}
                </span>
                <span className="inline-flex items-center gap-0.5 text-xs font-medium text-indigo-300">
                  <Zap className="h-3 w-3" />
                  {scorecard.avgMissedCallResponseSec}s avg
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Sub-30s instant text-back SLA
              </p>
            </div>

            <div
              className={`rounded-2xl border p-4 shadow-sm ${
                scorecard.messagesAwaitingApproval > 0
                  ? "border-amber-500/40 bg-amber-500/[0.07]"
                  : "border-slate-800/90 bg-slate-900/75"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-300">
                  Messages Awaiting Approval
                </span>
                <div className="rounded-lg bg-amber-500/20 p-1.5 text-amber-300">
                  <ShieldCheck className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-2.5 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-white">
                  {scorecard.messagesAwaitingApproval}
                </span>
                <span className="text-xs text-slate-400">
                  • {scorecard.totalApprovedSent} receipts logged
                </span>
              </div>
              <p className="mt-1 text-xs text-amber-200/80">
                100% owner-governed — zero unapproved sends
              </p>
            </div>
          </div>
        </section>

        {/* Main Split Workspace: Queues (Left) + Governed Approval Queue & Receipts (Right) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left 7 Columns: Three Tabbed Queues */}
          <section className="lg:col-span-7 space-y-4">
            {/* Queue Tabs */}
            <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 p-1.5 grid grid-cols-1 sm:grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => setActiveTab("completed_job")}
                className={`flex items-center justify-between sm:justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === "completed_job"
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
                    : "text-slate-300 hover:bg-slate-800/80 hover:text-white"
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Star className="h-3.5 w-3.5" />
                  Completed Jobs → Reviews
                </span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] ${
                    activeTab === "completed_job"
                      ? "bg-white/20 text-white"
                      : "bg-slate-800 text-slate-400"
                  }`}
                >
                  {countsByType.completed_job}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("dead_quote")}
                className={`flex items-center justify-between sm:justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === "dead_quote"
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
                    : "text-slate-300 hover:bg-slate-800/80 hover:text-white"
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <DollarSign className="h-3.5 w-3.5" />
                  30-Day Dead Quotes
                </span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] ${
                    activeTab === "dead_quote"
                      ? "bg-white/20 text-white"
                      : "bg-slate-800 text-slate-400"
                  }`}
                >
                  {countsByType.dead_quote}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("missed_call")}
                className={`flex items-center justify-between sm:justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === "missed_call"
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
                    : "text-slate-300 hover:bg-slate-800/80 hover:text-white"
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <PhoneMissed className="h-3.5 w-3.5" />
                  Missed Calls → Text-Back
                </span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] ${
                    activeTab === "missed_call"
                      ? "bg-white/20 text-white"
                      : "bg-slate-800 text-slate-400"
                  }`}
                >
                  {countsByType.missed_call}
                </span>
              </button>
            </div>

            {/* Search & Status Filter */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search customer, service, or notes..."
                  className="w-full rounded-xl border border-slate-800 bg-slate-900/80 pl-9 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-2">
                <select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-2 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="all">All Statuses</option>
                  <option value="new">Ready</option>
                  <option value="drafted">Awaiting Approval</option>
                  <option value="sent">Approved &amp; Sent</option>
                  <option value="won">Won</option>
                  <option value="skipped">Skipped</option>
                </select>

                <button
                  type="button"
                  onClick={() => openModalForType(activeTab)}
                  className="inline-flex items-center gap-1 rounded-xl border border-indigo-500/40 bg-indigo-500/10 px-3 py-2 text-xs font-medium text-indigo-300 hover:bg-indigo-500/20 transition-colors cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New{" "}
                  {activeTab === "completed_job"
                    ? "Job"
                    : activeTab === "dead_quote"
                      ? "Quote"
                      : "Missed Call"}
                </button>
              </div>
            </div>

            {/* Opportunity Cards */}
            <div className="space-y-3">
              {visibleOpportunities.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-8 text-center">
                  <p className="text-sm font-medium text-slate-300">
                    No records match your current filter.
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Clear your filter or add a new opportunity record to queue outreach.
                  </p>
                </div>
              ) : (
                visibleOpportunities.map((opp) => (
                  <article
                    key={opp.id}
                    className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4 hover:border-slate-700 transition-colors"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-white">
                            {opp.customerName}
                          </h3>
                          <StatusBadge status={opp.status} />
                          {opp.type === "dead_quote" && (
                            <span className="rounded-md bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-300">
                              {opp.ageDays}d old quote
                            </span>
                          )}
                          {opp.type === "missed_call" && opp.responseSpeedSec && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-indigo-500/15 px-2 py-0.5 text-[11px] font-medium text-indigo-300">
                              <Zap className="h-3 w-3" />
                              {opp.responseSpeedSec}s text-back
                            </span>
                          )}
                          {opp.type === "completed_job" && (
                            <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                              Completed {opp.ageDays}d ago
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-medium text-indigo-300">
                          {opp.serviceType}
                        </p>
                        <p className="text-xs text-slate-400">
                          {opp.businessLocation} • {opp.phone} • {opp.email}
                        </p>
                      </div>

                      <div className="text-right">
                        <div className="text-base font-bold text-white">
                          {formatUsd(opp.amountUsd)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {opp.type === "completed_job"
                            ? "Completed job"
                            : opp.type === "dead_quote"
                              ? "Quote value"
                              : "Est. lead value"}
                        </div>
                      </div>
                    </div>

                    <p className="mt-2.5 rounded-lg bg-slate-950/60 border border-slate-800/70 px-3 py-2 text-xs text-slate-300">
                      {opp.notes}
                    </p>

                    {opp.type === "completed_job" && opp.googleReviewUrl && (
                      <div className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-400">
                        <ExternalLink className="h-3 w-3 text-amber-400 shrink-0" />
                        <span className="truncate">
                          Google Review URL:{" "}
                          <span className="text-slate-300 font-mono">
                            {opp.googleReviewUrl}
                          </span>
                        </span>
                      </div>
                    )}

                    {/* Action buttons */}
                    <div className="mt-3.5 pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {opp.type === "completed_job" && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === `${opp.id}:sms`}
                              onClick={() => handleQueueMessage(opp, "sms")}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600/90 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors cursor-pointer"
                            >
                              <MessageSquare className="h-3.5 w-3.5" />
                              Draft Review SMS
                            </button>
                            <button
                              type="button"
                              disabled={busyId === `${opp.id}:email`}
                              onClick={() => handleQueueMessage(opp, "email")}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50 transition-colors cursor-pointer"
                            >
                              <Mail className="h-3.5 w-3.5" />
                              Draft Review Email
                            </button>
                          </>
                        )}

                        {opp.type === "dead_quote" && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === `${opp.id}:sms`}
                              onClick={() =>
                                handleQueueMessage(
                                  opp,
                                  "sms",
                                  "priority install window + $250 loyalty credit"
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600/90 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors cursor-pointer"
                            >
                              <MessageSquare className="h-3.5 w-3.5" />
                              Draft Win-Back SMS
                            </button>
                            <button
                              type="button"
                              disabled={busyId === `${opp.id}:email`}
                              onClick={() =>
                                handleQueueMessage(
                                  opp,
                                  "email",
                                  "original price lock + $250 loyalty credit through Friday"
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50 transition-colors cursor-pointer"
                            >
                              <Mail className="h-3.5 w-3.5" />
                              Draft Win-Back Email
                            </button>
                          </>
                        )}

                        {opp.type === "missed_call" && (
                          <button
                            type="button"
                            disabled={busyId === `${opp.id}:sms`}
                            onClick={() => handleQueueMessage(opp, "sms")}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600/90 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors cursor-pointer"
                          >
                            <Zap className="h-3.5 w-3.5" />
                            Draft Instant Text-Back
                          </button>
                        )}
                      </div>

                      {opp.status !== "won" && (
                        <button
                          type="button"
                          disabled={busyId === `${opp.id}:won`}
                          onClick={() => handleMarkWon(opp)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 transition-colors cursor-pointer"
                        >
                          <Trophy className="h-3.5 w-3.5" />
                          {opp.type === "completed_job"
                            ? "Mark 5★ Review Won"
                            : opp.type === "dead_quote"
                              ? "Mark Quote Revived"
                              : "Mark Lead Saved"}
                        </button>
                      )}
                    </div>
                  </article>
                ))
              )}
            </div>
          </section>

          {/* Right 5 Columns: Governed Approval Queue + Immutable Receipt Log */}
          <aside className="lg:col-span-5 space-y-5">
            {/* Human Approval Queue */}
            <div className="rounded-2xl border border-indigo-500/30 bg-slate-900/90 overflow-hidden shadow-lg shadow-indigo-950/30">
              <div className="border-b border-slate-800 bg-gradient-to-r from-indigo-950/70 via-slate-900 to-slate-900 px-4 py-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-5 w-5 text-indigo-400" />
                    <div>
                      <h2 className="text-sm font-semibold text-white">
                        Human Approval Queue
                      </h2>
                      <p className="text-[11px] text-slate-400">
                        Owner gate — zero customer SMS/email fires without your click
                      </p>
                    </div>
                  </div>
                  <span className="rounded-full bg-amber-500/20 border border-amber-500/30 px-2.5 py-0.5 text-xs font-semibold text-amber-300">
                    {pendingDrafts.length} pending
                  </span>
                </div>
              </div>

              <div className="p-4 space-y-3.5 max-h-[540px] overflow-y-auto">
                {pendingDrafts.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/50 p-6 text-center">
                    <CheckCircle2 className="mx-auto h-6 w-6 text-emerald-400/80" />
                    <p className="mt-2 text-xs font-medium text-slate-300">
                      Approval queue is clear!
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Click any &ldquo;Draft&rdquo; button on the left or invoke MCP tools to stage new outreach.
                    </p>
                  </div>
                ) : (
                  pendingDrafts.map((draft) => {
                    const currentBody = draftEdits[draft.id] ?? draft.body;
                    return (
                      <div
                        key={draft.id}
                        className="rounded-xl border border-slate-800 bg-slate-950/75 p-3.5 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase ${
                                draft.channel === "sms"
                                  ? "bg-indigo-500/20 text-indigo-300"
                                  : "bg-sky-500/20 text-sky-300"
                              }`}
                            >
                              {draft.channel === "sms" ? (
                                <MessageSquare className="h-3 w-3" />
                              ) : (
                                <Mail className="h-3 w-3" />
                              )}
                              {draft.channel}
                            </span>
                            <span className="text-xs font-semibold text-white">
                              {draft.customerName}
                            </span>
                          </div>

                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                              draft.requestedBy === "amos_mcp"
                                ? "bg-violet-500/20 text-violet-300"
                                : "bg-slate-800 text-slate-400"
                            }`}
                          >
                            {draft.requestedBy === "amos_mcp" ? "AMOS MCP" : "Operator"}
                          </span>
                        </div>

                        <div className="text-[11px] text-slate-400 flex flex-wrap items-center justify-between gap-1">
                          <span>To: {draft.destination}</span>
                          <span>{draft.businessLocation}</span>
                        </div>

                        {draft.subject && (
                          <div className="text-xs text-slate-200 bg-slate-900/90 border border-slate-800 rounded-lg px-2.5 py-1.5">
                            <span className="text-slate-500 mr-1.5">Subject:</span>
                            {draft.subject}
                          </div>
                        )}

                        <textarea
                          aria-label={`Edit drafted message for ${draft.customerName}`}
                          rows={draft.channel === "email" ? 5 : 3}
                          value={currentBody}
                          onChange={(e) =>
                            setDraftEdits((prev) => ({
                              ...prev,
                              [draft.id]: e.target.value,
                            }))
                          }
                          className="w-full rounded-lg border border-slate-800 bg-slate-900/80 p-2.5 text-xs leading-relaxed text-slate-200 focus:border-indigo-500 focus:outline-none"
                        />

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <button
                            type="button"
                            disabled={busyId === draft.id}
                            onClick={() => handleSkipDraft(draft)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-rose-500/50 hover:text-rose-300 disabled:opacity-50 transition-colors cursor-pointer"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Skip
                          </button>

                          <button
                            type="button"
                            disabled={busyId === draft.id}
                            onClick={() => handleApproveDraft(draft)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500 disabled:opacity-50 transition-colors cursor-pointer"
                          >
                            <Send className="h-3.5 w-3.5" />
                            Approve &amp; Send
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Immutable Receipt Log */}
            <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 overflow-hidden">
              <div className="border-b border-slate-800 px-4 py-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileCheck2 className="h-4 w-4 text-emerald-400" />
                  <h2 className="text-sm font-semibold text-white">
                    Governed Receipt Log
                  </h2>
                </div>
                <span className="text-[11px] text-slate-400">
                  {snapshot.receipts.length} events
                </span>
              </div>

              <div className="divide-y divide-slate-800/80 max-h-[360px] overflow-y-auto">
                {visibleReceipts.map((rcpt) => (
                  <div key={rcpt.id} className="px-4 py-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[11px] text-indigo-300">
                          {rcpt.id}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                            rcpt.action === "approved_and_sent"
                              ? "bg-emerald-500/15 text-emerald-300"
                              : rcpt.action === "marked_won"
                                ? "bg-amber-500/15 text-amber-300"
                                : rcpt.action === "draft_skipped"
                                  ? "bg-rose-500/15 text-rose-300"
                                  : "bg-slate-800 text-slate-300"
                          }`}
                        >
                          {rcpt.action.replace(/_/g, " ")}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-500">
                        {formatTimestamp(rcpt.timestamp)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300">{rcpt.summary}</p>
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>
                        {rcpt.customerName} • {rcpt.actor}
                      </span>
                      {rcpt.revenueImpactUsd !== undefined && (
                        <span className="font-semibold text-emerald-400">
                          +{formatUsd(rcpt.revenueImpactUsd)}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </aside>
        </div>
      </main>

      {/* Footer with Agent Discovery & AMOS Ecosystem Links */}
      <footer className="mt-10 border-t border-slate-800/90 bg-slate-950/70">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 text-xs text-slate-400">
          <div>
            <p className="font-medium text-slate-200">
              Review, Quote &amp; Missed-Call Win-Back Engine (
              <span className="font-mono text-indigo-300">amos-winback-engine</span>)
            </p>
            <p className="mt-0.5 text-slate-500">
              AMOS Labs Standalone Micro-Business • $79/mo per location • SES/SMS Approval
              Queue &amp; JSON-RPC 2.0 MCP
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <a
              href="/.well-known/agent.json"
              className="hover:text-indigo-300 transition-colors"
            >
              /.well-known/agent.json
            </a>
            <a href="/llms.txt" className="hover:text-indigo-300 transition-colors">
              /llms.txt
            </a>
            <a
              href="/agent-context.md"
              className="hover:text-indigo-300 transition-colors"
            >
              /agent-context.md
            </a>
            <a href="/api/mcp" className="hover:text-indigo-300 transition-colors">
              /api/mcp
            </a>
            <a href="/api/health" className="hover:text-indigo-300 transition-colors">
              /api/health
            </a>
            <span className="text-slate-700">|</span>
            <a
              href="https://amoslabs.com"
              target="_blank"
              rel="noreferrer"
              className="hover:text-white transition-colors"
            >
              amoslabs.com
            </a>
            <a
              href="https://marketplace.amoslabs.com"
              target="_blank"
              rel="noreferrer"
              className="hover:text-white transition-colors"
            >
              AMOS Marketplace
            </a>
          </div>
        </div>
      </footer>

      {/* Add Record Modal */}
      {isAddModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-record-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
              <div>
                <h2 id="add-record-title" className="text-base font-semibold text-white">
                  Add Win-Back Record
                </h2>
                <p className="text-xs text-slate-400">
                  Log a completed job, 30-day dead quote, or missed-call lead.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateRecord} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Queue Type
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ["completed_job", "Completed Job"],
                      ["dead_quote", "30-Day Quote"],
                      ["missed_call", "Missed Call"],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setFormType(val)}
                      className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                        formType === val
                          ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                          : "border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Customer Name *
                  </label>
                  <input
                    required
                    value={formCustomerName}
                    onChange={(e) => setFormCustomerName(e.target.value)}
                    placeholder="Jordan Alvarez"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Phone Number *
                  </label>
                  <input
                    required
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="+1 (214) 555-0190"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    placeholder="jordan@example.com"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Business Location *
                  </label>
                  <select
                    value={formLocation}
                    onChange={(e) => setFormLocation(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                  >
                    {locations.map((loc) => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Service Type / Inquiry *
                </label>
                <input
                  required
                  value={formServiceType}
                  onChange={(e) => setFormServiceType(e.target.value)}
                  placeholder={
                    formType === "completed_job"
                      ? "Roof Storm Restoration & Gutter Guard"
                      : formType === "dead_quote"
                        ? "5-Ton Variable Speed Heat Pump Install"
                        : "Emergency AC Breakdown — Same-Day Dispatch"
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Job / Quote Value (USD)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={formAmountUsd}
                    onChange={(e) => setFormAmountUsd(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                {formType === "dead_quote" && (
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Quote Age (Days)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={formAgeDays}
                      onChange={(e) => setFormAgeDays(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                )}

                {formType === "missed_call" && (
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Text-Back Speed (Seconds)
                    </label>
                    <input
                      type="number"
                      min={5}
                      value={formResponseSpeedSec}
                      onChange={(e) => setFormResponseSpeedSec(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                )}

                {formType === "completed_job" && (
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Direct Google Review URL
                    </label>
                    <input
                      value={formGoogleReviewUrl}
                      onChange={(e) => setFormGoogleReviewUrl(e.target.value)}
                      placeholder="https://g.page/r/.../review"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Context for personalized SMS/email outreach..."
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formAutoQueue}
                    onChange={(e) => setFormAutoQueue(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-800 text-indigo-600"
                  />
                  Auto-stage draft into Owner Approval Queue
                </label>

                {formAutoQueue && (
                  <select
                    aria-label="Draft channel"
                    value={formChannel}
                    onChange={(e) => setFormChannel(e.target.value as Channel)}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200"
                  >
                    <option value="sms">SMS Draft</option>
                    <option value="email">Email Draft</option>
                  </select>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingModal}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 cursor-pointer"
                >
                  {isSubmittingModal ? "Saving..." : "Save Record"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
