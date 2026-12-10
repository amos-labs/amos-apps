"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowUpRight,
  Bot,
  Briefcase,
  Building2,
  CheckCircle2,
  Clock,
  DollarSign,
  ExternalLink,
  FileSignature,
  FileText,
  Gavel,
  Loader2,
  MailCheck,
  Plus,
  Receipt,
  Search,
  SearchCheck,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Store,
  XCircle,
} from "lucide-react";
import type {
  ApprovalItem,
  FirmMetrics,
  IntakeRecord,
  IntakeStage,
  OperationReceipt,
  WeeklyDigestSummary,
} from "../lib/store.ts";
import { AppHeader } from "./AppHeader.tsx";
import { ConflictCheckDrawer } from "./ConflictCheckDrawer.tsx";
import { NewIntakeModal } from "./NewIntakeModal.tsx";

export interface DashboardSnapshotData {
  intakes: IntakeRecord[];
  approvals: ApprovalItem[];
  receipts: OperationReceipt[];
  metrics: FirmMetrics;
  weeklyDigest: WeeklyDigestSummary;
}

interface LawIntakeDashboardProps {
  initialData: DashboardSnapshotData;
  stripeCheckoutUrl: string;
}

const STAGE_META: Record<
  IntakeStage,
  { label: string; badgeClass: string; dotClass: string }
> = {
  new: {
    label: "New Intake",
    badgeClass: "border-sky-500/30 bg-sky-500/10 text-sky-300",
    dotClass: "bg-sky-400",
  },
  conflict_check: {
    label: "Conflict Check",
    badgeClass: "border-amber-500/30 bg-amber-500/10 text-amber-300",
    dotClass: "bg-amber-400",
  },
  engagement_sent: {
    label: "Engagement Sent",
    badgeClass: "border-indigo-500/30 bg-indigo-500/10 text-indigo-300",
    dotClass: "bg-indigo-400",
  },
  retained: {
    label: "Retained",
    badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
    dotClass: "bg-emerald-400",
  },
  declined: {
    label: "Declined",
    badgeClass: "border-slate-700 bg-slate-800/70 text-slate-400",
    dotClass: "bg-slate-500",
  },
};

function formatUsd(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

export function LawIntakeDashboard({
  initialData,
  stripeCheckoutUrl,
}: LawIntakeDashboardProps) {
  const [data, setData] = useState<DashboardSnapshotData>(initialData);
  const [activeTab, setActiveTab] = useState<
    "triage" | "approvals" | "receipts" | "digest"
  >("triage");
  const [stageFilter, setStageFilter] = useState<"all" | IntakeStage>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedIntakeId, setSelectedIntakeId] = useState<string | null>(null);
  const [newIntakeOpen, setNewIntakeOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    kind: "success" | "warning" | "error";
    message: string;
  } | null>(null);
  const [partnerSigner, setPartnerSigner] = useState("David Sterling, Esq.");
  const [sessionMode, setSessionMode] = useState<"sandbox" | "authenticated">("sandbox");
  const [editingApprovalId, setEditingApprovalId] = useState<string | null>(null);
  const [editDrafts, setEditDrafts] = useState<
    Record<string, { subject: string; draftBody: string }>
  >({});

  function notify(kind: "success" | "warning" | "error", message: string) {
    setToast({ kind, message });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 5500);
  }

  async function refreshSnapshot() {
    const res = await fetch("/api/intakes", { cache: "no-store" });
    const json = await res.json();
    if (res.ok && json.ok) {
      if (json.mode === "authenticated" || json.mode === "sandbox") {
        setSessionMode(json.mode);
      }
      setData({
        intakes: json.intakes,
        approvals: json.approvals,
        receipts: json.receipts,
        metrics: json.metrics,
        weeklyDigest: json.weeklyDigest,
      });
    }
  }

  useEffect(() => {
    let cancelled = false;
    fetch("/api/intakes", { cache: "no-store" })
      .then((res) => res.json())
      .then((json) => {
        if (cancelled || !json?.ok) return;
        if (json.mode === "authenticated" || json.mode === "sandbox") {
          setSessionMode(json.mode);
        }
        setData({
          intakes: json.intakes,
          approvals: json.approvals,
          receipts: json.receipts,
          metrics: json.metrics,
          weeklyDigest: json.weeklyDigest,
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  async function patchAction(payload: Record<string, unknown>) {
    const res = await fetch("/api/intakes", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok || !json.ok) {
      const errMsg =
        typeof json.error === "string"
          ? json.error
          : json.error?.message || "Action failed";
      throw new Error(errMsg);
    }
    if (json.mode === "authenticated" || json.mode === "sandbox") {
      setSessionMode(json.mode);
    }
    if (json.snapshot) {
      setData({
        intakes: json.snapshot.intakes,
        approvals: json.snapshot.approvals,
        receipts: json.snapshot.receipts,
        metrics: json.snapshot.metrics,
        weeklyDigest: json.snapshot.weeklyDigest,
      });
    } else {
      await refreshSnapshot();
    }
    return json;
  }

  const filteredIntakes = useMemo(() => {
    return data.intakes.filter((item) => {
      if (stageFilter !== "all" && item.stage !== stageFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          item.clientName.toLowerCase().includes(q) ||
          item.matterNumber.toLowerCase().includes(q) ||
          item.matterTitle.toLowerCase().includes(q) ||
          item.opposingParty.toLowerCase().includes(q) ||
          item.practiceArea.toLowerCase().includes(q) ||
          (item.companyName?.toLowerCase().includes(q) ?? false)
        );
      }
      return true;
    });
  }, [data.intakes, stageFilter, searchQuery]);

  const selectedIntake = useMemo(
    () => data.intakes.find((i) => i.id === selectedIntakeId) ?? null,
    [data.intakes, selectedIntakeId]
  );

  const pendingApprovals = useMemo(
    () => data.approvals.filter((a) => a.status === "pending_approval"),
    [data.approvals]
  );

  const resolvedApprovals = useMemo(
    () => data.approvals.filter((a) => a.status !== "pending_approval"),
    [data.approvals]
  );

  async function handleRunConflictCheck(
    intakeId: string,
    opposingPartyOverride?: string
  ) {
    setBusyId(`conflict-${intakeId}`);
    try {
      const result = await patchAction({
        action: "run_conflict_check",
        intakeId,
        checkedBy: partnerSigner,
        opposingPartyOverride,
      });
      const status = result.conflictCheck?.status;
      if (status === "potential_conflict") {
        notify(
          "warning",
          `Potential conflict flagged (${result.receipt?.id}). Partner waiver required before engagement.`
        );
      } else {
        notify(
          "success",
          `Conflict check cleared (${result.receipt?.id}). Ready to draft engagement letter.`
        );
      }
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Conflict check failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleClearWaiver(
    intakeId: string,
    partnerName: string,
    waiverNotes: string
  ) {
    setBusyId(`waiver-${intakeId}`);
    try {
      const result = await patchAction({
        action: "clear_conflict_waiver",
        intakeId,
        partnerName,
        waiverNotes,
      });
      notify(
        "success",
        `Conflict waiver logged by ${partnerName} (Receipt ${result.receipt?.id}).`
      );
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Waiver logging failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleStageChange(intakeId: string, stage: IntakeStage) {
    setBusyId(`stage-${intakeId}`);
    try {
      const result = await patchAction({
        action: "transition_stage",
        intakeId,
        stage,
        actor: partnerSigner,
      });
      notify(
        "success",
        `Stage updated to ${STAGE_META[stage].label} (${result.receipt?.id}).`
      );
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Stage update failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleQueueEngagement(
    intakeId: string,
    actionType: "engagement_letter" | "retainer_followup" | "weekly_digest" = "engagement_letter"
  ) {
    setBusyId(`queue-${intakeId}`);
    try {
      const result = await patchAction({
        action: "queue_engagement_letter",
        intakeId,
        actionType,
        draftedBy: "AMOS Engagement Drafting Agent",
      });
      setActiveTab("approvals");
      notify(
        "success",
        `Draft placed in Partner Approval Queue (${result.receipt?.id}). Nothing sent externally until approved.`
      );
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Failed to queue draft");
    } finally {
      setBusyId(null);
    }
  }

  function toggleEditApproval(item: ApprovalItem) {
    if (editingApprovalId === item.id) {
      setEditingApprovalId(null);
      return;
    }
    setEditDrafts((prev) => ({
      ...prev,
      [item.id]: prev[item.id] ?? {
        subject: item.subject,
        draftBody: item.draftBody,
      },
    }));
    setEditingApprovalId(item.id);
  }

  async function handleApproveItem(approvalId: string) {
    setBusyId(`approve-${approvalId}`);
    try {
      const edited = editDrafts[approvalId];
      const result = await patchAction({
        action: "approve_item",
        approvalId,
        partnerName: partnerSigner,
        ...(edited
          ? {
              editedSubject: edited.subject,
              editedDraftBody: edited.draftBody,
            }
          : {}),
      });
      setEditingApprovalId((prev) => (prev === approvalId ? null : prev));
      notify(
        "success",
        `Approved${result.wasEdited ? " (with partner redlines)" : ""} & sent by ${partnerSigner}. OperationReceipt ${result.receipt?.id} recorded.`
      );
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Approval failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRejectItem(approvalId: string) {
    setBusyId(`reject-${approvalId}`);
    try {
      const result = await patchAction({
        action: "reject_item",
        approvalId,
        partnerName: partnerSigner,
        reason: "Partner requested manual redline before sending.",
      });
      notify("warning", `Draft rejected and logged (${result.receipt?.id}).`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Rejection failed");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader
        activePath="/"
        stripeCheckoutUrl={stripeCheckoutUrl}
        pendingApprovalCount={data.metrics.awaitingPartnerApproval}
        sessionMode={sessionMode}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {/* Toast notification */}
        {toast && (
          <div
            role="status"
            className={`mb-5 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium shadow-lg ${
              toast.kind === "success"
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-100"
                : toast.kind === "warning"
                  ? "border-amber-500/40 bg-amber-500/15 text-amber-100"
                  : "border-rose-500/40 bg-rose-500/15 text-rose-100"
            }`}
          >
            <div className="flex items-center gap-2">
              {toast.kind === "success" ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              ) : (
                <AlertCircle className="h-4 w-4 text-amber-400" />
              )}
              <span>{toast.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-slate-300 hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Top Control Bar */}
        <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-[11px] font-medium text-indigo-200">
              <ShieldCheck className="h-3.5 w-3.5 text-indigo-400" />
              <span>
                Human-in-the-Loop Governance Active · Zero Unapproved Client Emails
              </span>
            </div>
            <h1 className="mt-2.5 text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Client Intake Triage &amp; Matter Desk
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-400">
              Triage prospective clients, execute Bar conflict checks with timestamped receipts, approve AI-drafted engagement letters with Stripe Connect retainers, and review weekly open-matter digests.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/intake"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-indigo-500/50 hover:text-white"
            >
              <ExternalLink className="h-3.5 w-3.5 text-indigo-400" />
              Open Client Intake Portal
            </Link>
            <button
              type="button"
              onClick={() => setNewIntakeOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-indigo-950 transition hover:bg-indigo-500"
            >
              <Plus className="h-4 w-4" />
              New Matter Intake
            </button>
          </div>
        </section>

        {/* KPI Strip */}
        <section
          aria-label="Firm Intake Metrics"
          className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
                Active Intakes
              </span>
              <Briefcase className="h-4 w-4 text-sky-400" />
            </div>
            <div className="mt-2.5 flex items-baseline gap-2">
              <span className="text-3xl font-bold tracking-tight text-white">
                {data.metrics.activeIntakes}
              </span>
              <span className="text-xs text-slate-400">
                {data.metrics.urgentCount} urgent · {data.metrics.retainedCount} retained
              </span>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
                Pending Conflict Checks
              </span>
              <ShieldAlert className="h-4 w-4 text-amber-400" />
            </div>
            <div className="mt-2.5 flex items-baseline gap-2">
              <span className="text-3xl font-bold tracking-tight text-white">
                {data.metrics.pendingConflictChecks}
              </span>
              <span className="text-xs text-amber-300/90">
                Requires Bar screening
              </span>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
                Pending Retainers
              </span>
              <DollarSign className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-2.5 flex items-baseline gap-2">
              <span className="text-3xl font-bold tracking-tight text-white">
                {formatUsd(data.metrics.pendingRetainersCents)}
              </span>
              <span className="text-xs text-emerald-300/90">
                +{formatUsd(data.metrics.retainedValueCents)} retained
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab("approvals")}
            className="group rounded-2xl border border-amber-500/30 bg-gradient-to-br from-amber-500/10 to-slate-900/90 p-5 text-left shadow-sm transition hover:border-amber-400/60"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-amber-200/90">
                Awaiting Partner Approval
              </span>
              <Gavel className="h-4 w-4 text-amber-400 transition group-hover:scale-110" />
            </div>
            <div className="mt-2.5 flex items-baseline gap-2">
              <span className="text-3xl font-bold tracking-tight text-white">
                {data.metrics.awaitingPartnerApproval}
              </span>
              <span className="text-xs text-amber-300">
                Review drafts &amp; approve →
              </span>
            </div>
          </button>
        </section>

        {/* Primary Navigation Tabs */}
        <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("triage")}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                activeTab === "triage"
                  ? "bg-indigo-600 text-white shadow-sm shadow-indigo-950"
                  : "border border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700 hover:text-white"
              }`}
            >
              <Briefcase className="h-3.5 w-3.5" />
              Client Intake Triage Board
              <span className="rounded-full bg-black/25 px-1.5 py-0.5 text-[10px]">
                {data.intakes.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("approvals")}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                activeTab === "approvals"
                  ? "bg-indigo-600 text-white shadow-sm shadow-indigo-950"
                  : "border border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700 hover:text-white"
              }`}
            >
              <FileSignature className="h-3.5 w-3.5" />
              Partner Approval Queue
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                  pendingApprovals.length > 0
                    ? "bg-amber-400/20 text-amber-200"
                    : "bg-black/25 text-slate-300"
                }`}
              >
                {pendingApprovals.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("receipts")}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                activeTab === "receipts"
                  ? "bg-indigo-600 text-white shadow-sm shadow-indigo-950"
                  : "border border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700 hover:text-white"
              }`}
            >
              <Receipt className="h-3.5 w-3.5" />
              Operation Receipts
              <span className="rounded-full bg-black/25 px-1.5 py-0.5 text-[10px]">
                {data.receipts.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("digest")}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                activeTab === "digest"
                  ? "bg-indigo-600 text-white shadow-sm shadow-indigo-950"
                  : "border border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700 hover:text-white"
              }`}
            >
              <Store className="h-3.5 w-3.5" />
              Weekly Digest &amp; Marketplace
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span className="hidden sm:inline">Acting Partner:</span>
            <select
              aria-label="Acting Partner"
              value={partnerSigner}
              onChange={(e) => setPartnerSigner(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
            >
              <option value="David Sterling, Esq.">David Sterling, Esq.</option>
              <option value="Elena Vance, Esq.">Elena Vance, Esq.</option>
              <option value="Claire Holloway, Esq.">Claire Holloway, Esq.</option>
              <option value="Julian Brooks, Esq.">Julian Brooks, Esq.</option>
            </select>
          </div>
        </div>

        {/* TAB 1: CLIENT INTAKE TRIAGE BOARD */}
        {activeTab === "triage" && (
          <section className="mt-5 space-y-4">
            {/* Stage Filter Pills & Search */}
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { key: "all", label: `All Matters (${data.intakes.length})` },
                    { key: "new", label: `New (${data.metrics.stageCounts.new})` },
                    {
                      key: "conflict_check",
                      label: `Conflict Check (${data.metrics.stageCounts.conflict_check})`,
                    },
                    {
                      key: "engagement_sent",
                      label: `Engagement Sent (${data.metrics.stageCounts.engagement_sent})`,
                    },
                    {
                      key: "retained",
                      label: `Retained (${data.metrics.stageCounts.retained})`,
                    },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.key}
                    type="button"
                    onClick={() => setStageFilter(pill.key)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      stageFilter === pill.key
                        ? "border border-indigo-500/50 bg-indigo-500/20 text-indigo-100"
                        : "border border-slate-800 bg-slate-900/50 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full md:w-72">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search client, matter, opposing party..."
                  className="w-full rounded-xl border border-slate-800 bg-slate-900/80 py-2 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Intake Cards */}
            {filteredIntakes.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-10 text-center">
                <p className="text-sm font-medium text-slate-300">
                  No intakes match the current filter.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setStageFilter("all");
                    setSearchQuery("");
                  }}
                  className="mt-3 text-xs font-semibold text-indigo-400 hover:text-indigo-300"
                >
                  Reset filters
                </button>
              </div>
            ) : (
              <div className="grid gap-4">
                {filteredIntakes.map((intake) => {
                  const stageStyle = STAGE_META[intake.stage];
                  const conflictStatus = intake.conflictCheck?.status ?? "not_run";

                  return (
                    <article
                      key={intake.id}
                      className="rounded-2xl border border-slate-800/90 bg-slate-900/70 p-5 transition hover:border-slate-700"
                    >
                      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                        <div className="min-w-0 flex-1 space-y-2.5">
                          {/* Top Badges */}
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-300">
                              {intake.matterNumber}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${stageStyle.badgeClass}`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${stageStyle.dotClass}`}
                              />
                              {stageStyle.label}
                            </span>
                            <span className="rounded-full border border-slate-700/80 bg-slate-800/60 px-2.5 py-0.5 text-[11px] text-slate-300">
                              {intake.practiceArea}
                            </span>
                            {intake.urgency === "urgent" && (
                              <span className="rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-rose-200">
                                Urgent
                              </span>
                            )}
                            {intake.urgency === "high" && (
                              <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-200">
                                High Priority
                              </span>
                            )}
                          </div>

                          {/* Title & Client */}
                          <div>
                            <h2 className="text-base font-semibold text-white">
                              {intake.matterTitle}
                            </h2>
                            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                              <span className="font-medium text-slate-200">
                                {intake.clientName}
                                {intake.companyName ? ` · ${intake.companyName}` : ""}
                              </span>
                              <span>{intake.clientEmail}</span>
                              <span>Counsel: {intake.assignedAttorney}</span>
                            </div>
                          </div>

                          {/* Summary */}
                          <p className="text-xs leading-relaxed text-slate-300">
                            {intake.summary}
                          </p>

                          {/* Opposing Party & Conflict Badge */}
                          <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                            <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1 text-slate-300">
                              <Building2 className="h-3.5 w-3.5 text-slate-500" />
                              <span className="text-slate-400">Opposing:</span>{" "}
                              <strong className="font-medium text-slate-100">
                                {intake.opposingParty}
                              </strong>
                            </span>

                            {conflictStatus === "clear" ||
                            conflictStatus === "cleared_with_waiver" ? (
                              <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-medium text-emerald-300">
                                <ShieldCheck className="h-3.5 w-3.5" />
                                {conflictStatus === "cleared_with_waiver"
                                  ? "Conflict Waived & Cleared"
                                  : "Conflict Cleared"}{" "}
                                ({intake.conflictCheck?.receiptId})
                              </span>
                            ) : conflictStatus === "potential_conflict" ? (
                              <span className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 font-semibold text-rose-200">
                                <ShieldAlert className="h-3.5 w-3.5" />
                                Potential Conflict Flagged — Review Required
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 font-medium text-amber-200">
                                <Clock className="h-3.5 w-3.5" />
                                Conflict Check Pending
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Right Column: Retainer & Actions */}
                        <div className="flex shrink-0 flex-col justify-between gap-3 border-t border-slate-800 pt-3 lg:w-64 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
                          <div className="flex items-center justify-between lg:flex-col lg:items-end">
                            <span className="text-[11px] uppercase tracking-wider text-slate-400">
                              Est. Trust Retainer
                            </span>
                            <span className="text-lg font-bold text-white">
                              {formatUsd(intake.estimatedRetainerCents)}
                            </span>
                          </div>

                          <div className="flex flex-col gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedIntakeId(intake.id)}
                              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-2 text-xs font-semibold text-indigo-100 transition hover:bg-indigo-500/25"
                            >
                              <SearchCheck className="h-3.5 w-3.5" />
                              {intake.conflictCheck
                                ? "Inspect Conflict Checklist"
                                : "Run Conflict Check"}
                            </button>

                            <button
                              type="button"
                              disabled={
                                busyId === `queue-${intake.id}` ||
                                conflictStatus === "potential_conflict"
                              }
                              onClick={() =>
                                handleQueueEngagement(
                                  intake.id,
                                  intake.stage === "engagement_sent"
                                    ? "retainer_followup"
                                    : "engagement_letter"
                                )
                              }
                              title={
                                conflictStatus === "potential_conflict"
                                  ? "Clear flagged conflict before drafting engagement letter"
                                  : "Drafts into Partner Approval Queue — never auto-sends"
                              }
                              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-indigo-400/50 hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              {busyId === `queue-${intake.id}` ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <FileSignature className="h-3.5 w-3.5 text-indigo-400" />
                              )}
                              {intake.stage === "engagement_sent"
                                ? "Queue Retainer Follow-Up"
                                : "Queue Engagement Letter"}
                            </button>

                            <div className="flex items-center justify-between gap-2 pt-1">
                              <label
                                htmlFor={`stage-${intake.id}`}
                                className="text-[11px] text-slate-400"
                              >
                                Stage
                              </label>
                              <select
                                id={`stage-${intake.id}`}
                                value={intake.stage}
                                disabled={busyId === `stage-${intake.id}`}
                                onChange={(e) =>
                                  handleStageChange(
                                    intake.id,
                                    e.target.value as IntakeStage
                                  )
                                }
                                className="rounded-lg border border-slate-800 bg-slate-950 px-2 py-1 text-[11px] text-slate-200 focus:border-indigo-500 focus:outline-none"
                              >
                                <option value="new">New Intake</option>
                                <option value="conflict_check">Conflict Check</option>
                                <option value="engagement_sent">Engagement Sent</option>
                                <option value="retained">Retained</option>
                                <option value="declined">Declined</option>
                              </select>
                            </div>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 2: HUMAN PARTNER APPROVAL QUEUE */}
        {activeTab === "approvals" && (
          <section className="mt-5 space-y-6">
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <Gavel className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
                  <div>
                    <h2 className="text-sm font-semibold text-amber-100">
                      Mandatory Partner Approval Gate (AMOS Governance Rail)
                    </h2>
                    <p className="mt-0.5 text-xs text-amber-100/80">
                      AI-drafted engagement letters, Stripe retainer links, and client follow-ups remain strictly quarantined in{" "}
                      <code className="rounded bg-black/30 px-1 py-0.5 font-mono text-[11px]">
                        pending_approval
                      </code>{" "}
                      until a licensed partner clicks <strong>Approve &amp; Send</strong>. Every approval issues an immutable AMOS OperationReceipt.
                    </p>
                  </div>
                </div>
                <span className="rounded-lg border border-amber-400/30 bg-slate-950/70 px-3 py-1 font-mono text-xs text-amber-200">
                  {pendingApprovals.length} Pending Review
                </span>
              </div>
            </div>

            {pendingApprovals.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-10 text-center">
                <MailCheck className="mx-auto h-8 w-8 text-emerald-400" />
                <p className="mt-2 text-sm font-semibold text-white">
                  All Partner Approvals Cleared
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Queue a new engagement letter or retainer follow-up from the Intake Triage Board.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {pendingApprovals.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-amber-200">
                            pending_approval
                          </span>
                          <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-indigo-300">
                            {item.matterNumber}
                          </span>
                          <span className="text-xs text-slate-400">
                            Drafted by {item.draftedBy}
                          </span>
                        </div>
                        <h3 className="mt-2 text-base font-semibold text-white">
                          {item.subject}
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-400">
                          Recipient:{" "}
                          <span className="font-medium text-slate-200">
                            {item.clientName} &lt;{item.clientEmail}&gt;
                          </span>{" "}
                          · Retainer:{" "}
                          <span className="font-semibold text-emerald-300">
                            {formatUsd(item.retainerAmountCents)}
                          </span>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => toggleEditApproval(item)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/10 px-3.5 py-2 text-xs font-medium text-indigo-200 transition hover:bg-indigo-500/20 disabled:opacity-50"
                        >
                          <FileSignature className="h-3.5 w-3.5" />
                          {editingApprovalId === item.id
                            ? "Close Editor"
                            : "Edit before Approve"}
                        </button>
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => handleRejectItem(item.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:border-rose-500/40 hover:text-rose-200 disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Reject Draft
                        </button>
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => handleApproveItem(item.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:opacity-50"
                        >
                          {busyId === `approve-${item.id}` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Send className="h-3.5 w-3.5" />
                          )}
                          {editDrafts[item.id] ? "Approve Edited & Send" : "Approve & Send"}
                        </button>
                      </div>
                    </div>

                    {editingApprovalId === item.id ? (
                      <div className="mt-4 space-y-3 rounded-xl border border-indigo-500/35 bg-slate-950/95 p-4">
                        <div className="flex items-center justify-between text-[11px] text-indigo-300">
                          <span className="font-semibold">
                            Partner Redline Mode — Initial AI draft is preserved for preference learning
                          </span>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-300">
                            Subject Line
                          </label>
                          <input
                            type="text"
                            value={editDrafts[item.id]?.subject ?? item.subject}
                            onChange={(e) =>
                              setEditDrafts((prev) => ({
                                ...prev,
                                [item.id]: {
                                  subject: e.target.value,
                                  draftBody: prev[item.id]?.draftBody ?? item.draftBody,
                                },
                              }))
                            }
                            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-300">
                            Draft Body
                          </label>
                          <textarea
                            rows={9}
                            value={editDrafts[item.id]?.draftBody ?? item.draftBody}
                            onChange={(e) =>
                              setEditDrafts((prev) => ({
                                ...prev,
                                [item.id]: {
                                  subject: prev[item.id]?.subject ?? item.subject,
                                  draftBody: e.target.value,
                                },
                              }))
                            }
                            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 p-3 font-sans text-xs leading-relaxed text-slate-100 focus:border-indigo-500 focus:outline-none"
                          />
                        </div>
                      </div>
                    ) : (
                      <pre className="mt-4 max-h-64 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-800 bg-slate-950/90 p-4 font-sans text-xs leading-relaxed text-slate-200">
                        {editDrafts[item.id]?.draftBody ?? item.draftBody}
                      </pre>
                    )}

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                      <span className="inline-flex items-center gap-1.5">
                        Stripe Retainer Link:{" "}
                        <a
                          href={item.stripeRetainerUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="font-mono text-indigo-300 underline decoration-indigo-500/40 hover:text-indigo-200"
                        >
                          {item.stripeRetainerUrl}
                        </a>
                      </span>
                      <span>
                        Signing as <strong className="text-slate-200">{partnerSigner}</strong>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Resolved History */}
            {resolvedApprovals.length > 0 && (
              <div className="space-y-3 pt-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Recently Reviewed &amp; Dispatched ({resolvedApprovals.length})
                </h3>
                <div className="grid gap-3">
                  {resolvedApprovals.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800/80 bg-slate-900/40 px-4 py-3 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                              item.status === "approved_sent"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-rose-500/15 text-rose-300"
                            }`}
                          >
                            {item.status}
                          </span>
                          <span className="font-mono text-indigo-300">
                            {item.matterNumber}
                          </span>
                          <span className="font-medium text-slate-200">
                            {item.clientName}
                          </span>
                        </div>
                        <p className="mt-1 text-slate-400">{item.subject}</p>
                      </div>
                      <div className="text-right text-[11px] text-slate-400">
                        <p className="text-slate-300">
                          {item.reviewedBy} ·{" "}
                          {item.receiptId && (
                            <span className="font-mono text-indigo-300">
                              {item.receiptId}
                            </span>
                          )}
                        </p>
                        {item.reviewedAt && (
                          <p>{new Date(item.reviewedAt).toLocaleString()}</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* TAB 3: OPERATION RECEIPTS */}
        {activeTab === "receipts" && (
          <section className="mt-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-white">
                  AMOS Immutable Operation Receipts
                </h2>
                <p className="text-xs text-slate-400">
                  Every intake submission, conflict check, waiver clearance, and partner-approved dispatch is cryptographically timestamped for Bar auditability.
                </p>
              </div>
              <span className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-1 font-mono text-xs text-slate-300">
                {data.receipts.length} Receipts Logged
              </span>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60">
              <div className="divide-y divide-slate-800/80">
                {data.receipts.map((rcpt) => (
                  <div
                    key={rcpt.id}
                    className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-indigo-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-300">
                          {rcpt.id}
                        </span>
                        <span className="font-mono text-xs font-medium text-slate-200">
                          {rcpt.action}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            rcpt.governanceGate === "partner_approved"
                              ? "bg-emerald-500/15 text-emerald-300"
                              : rcpt.governanceGate === "conflict_verified"
                                ? "bg-amber-500/15 text-amber-300"
                                : "bg-slate-800 text-slate-300"
                          }`}
                        >
                          {rcpt.governanceGate}
                        </span>
                      </div>
                      <p className="text-xs font-medium text-slate-100">
                        {rcpt.targetLabel}
                      </p>
                      <p className="text-xs text-slate-400">{rcpt.summary}</p>
                    </div>
                    <div className="shrink-0 text-left text-[11px] text-slate-400 sm:text-right">
                      <p className="font-medium text-slate-200">{rcpt.actor}</p>
                      <p className="font-mono text-[10px] uppercase text-slate-500">
                        {rcpt.actorType}
                      </p>
                      <p className="mt-0.5">
                        {new Date(rcpt.timestamp).toLocaleString()}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* TAB 4: WEEKLY OPEN-MATTER DIGEST & MARKETPLACE */}
        {activeTab === "digest" && (
          <section className="mt-5 grid gap-6 lg:grid-cols-5">
            <div className="space-y-4 lg:col-span-3">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
                      Automated Partner Briefing
                    </span>
                    <h2 className="mt-1 text-lg font-semibold text-white">
                      Weekly Open-Matter Digest
                    </h2>
                    <p className="text-xs text-slate-400">
                      {data.weeklyDigest.periodLabel} · {data.weeklyDigest.totalOpenMatters} open pre-retained matters
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === "queue-firm-digest"}
                    onClick={() =>
                      handleQueueEngagement("firm-digest", "weekly_digest")
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
                  >
                    {busyId === "queue-firm-digest" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FileText className="h-3.5 w-3.5" />
                    )}
                    Queue Digest for Partner Approval
                  </button>
                </div>

                <pre className="mt-4 whitespace-pre-wrap rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-200">
                  {data.weeklyDigest.markdownSummary}
                </pre>
              </div>
            </div>

            <div className="space-y-4 lg:col-span-2">
              <div className="rounded-2xl border border-indigo-500/30 bg-gradient-to-br from-indigo-950/50 via-slate-900 to-slate-950 p-6">
                <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-200">
                  <Sparkles className="h-3 w-3" />
                  AMOS Managed Platform + Marketplace
                </div>
                <h3 className="mt-3 text-lg font-bold text-white">
                  Simple Pricing for Solo &amp; Small Firms
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                  Includes branded client intake portal, conflict-check registry, partner-governed engagement letters, Stripe Connect retainers, and MCP automation.
                </p>

                <div className="mt-4 space-y-2.5">
                  <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/80 px-4 py-3">
                    <div>
                      <p className="text-sm font-semibold text-white">Solo Attorney</p>
                      <p className="text-[11px] text-slate-400">1 attorney · unlimited intakes</p>
                    </div>
                    <span className="text-base font-bold text-indigo-300">$149/mo</span>
                  </div>
                  <div className="flex items-center justify-between rounded-xl border border-indigo-500/40 bg-indigo-500/10 px-4 py-3">
                    <div>
                      <p className="text-sm font-semibold text-white">Small Firm</p>
                      <p className="text-[11px] text-slate-300">
                        2–20 attorneys · multi-partner queues
                      </p>
                    </div>
                    <span className="text-base font-bold text-white">$299/mo</span>
                  </div>
                </div>

                <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-xs text-slate-300">
                  <strong className="text-white">Resell Proven Legal Workflows:</strong>{" "}
                  Package your firm&apos;s conflict checklists, practice-area intake scripts, and engagement templates as a reusable AMOS Marketplace kit for peer firms.
                </div>

                <a
                  href={stripeCheckoutUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-md transition hover:bg-indigo-500"
                >
                  <span>Activate Stripe Billing / View Marketplace Kit</span>
                  <ArrowUpRight className="h-4 w-4" />
                </a>
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Footer with Required Agent-Readable & Portal Links */}
      <footer className="mt-12 border-t border-slate-800/90 bg-slate-950/80">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-6 text-xs text-slate-400 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-semibold text-slate-200">
              amos-law-intake v1.0.0
            </span>
            <span>Solo $149/mo · Small Firm $299/mo</span>
            <a
              href="https://amoslabs.com"
              target="_blank"
              rel="noreferrer"
              className="hover:text-indigo-300"
            >
              AMOS Labs
            </a>
            <a
              href="https://marketplace.amoslabs.com"
              target="_blank"
              rel="noreferrer"
              className="hover:text-indigo-300"
            >
              AMOS Marketplace
            </a>
          </div>

          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
            <Link href="/intake" className="text-indigo-300 hover:text-indigo-200">
              /intake
            </Link>
            <a
              href="/.well-known/agent.json"
              className="inline-flex items-center gap-1 hover:text-indigo-300"
            >
              <Bot className="h-3 w-3" />
              /.well-known/agent.json
            </a>
            <a href="/llms.txt" className="hover:text-indigo-300">
              /llms.txt
            </a>
            <a href="/agent-context.md" className="hover:text-indigo-300">
              /agent-context.md
            </a>
            <a href="/api/health" className="hover:text-indigo-300">
              /api/health
            </a>
          </div>
        </div>
      </footer>

      <ConflictCheckDrawer
        key={selectedIntake?.id ?? "closed"}
        intake={selectedIntake}
        onClose={() => setSelectedIntakeId(null)}
        onRunConflictCheck={handleRunConflictCheck}
        onClearWaiver={handleClearWaiver}
        onQueueEngagement={(id) => handleQueueEngagement(id, "engagement_letter")}
      />

      <NewIntakeModal
        open={newIntakeOpen}
        onClose={() => setNewIntakeOpen(false)}
        onCreated={async () => {
          await refreshSnapshot();
          notify("success", "New matter intake added to the triage board.");
        }}
      />
    </div>
  );
}
