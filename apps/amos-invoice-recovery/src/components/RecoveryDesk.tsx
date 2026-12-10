"use client";

import { useEffect, useState, useMemo } from "react";
import {
  AlertTriangle,
  FileClock,
  DollarSign,
  Inbox,
  Plus,
  Send,
  CheckCircle2,
  Search,
  Sparkles,
  Wrench,
  Flame,
  Droplets,
  Zap,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import type {
  AgingBucket,
  RecordType,
  StoreSnapshot,
  TradeType,
} from "../lib/recovery-store.ts";
import { formatCurrency } from "../lib/format.ts";
import ApprovalQueuePanel from "./ApprovalQueuePanel.tsx";
import RoiCalculator from "./RoiCalculator.tsx";
import AddInvoiceModal from "./AddInvoiceModal.tsx";

interface RecoveryDeskProps {
  initialSnapshot: StoreSnapshot;
  checkoutUrl: string;
}

type BucketFilter = "active" | AgingBucket | "recovered" | "all";

const TRADE_BADGE: Record<
  TradeType,
  { label: string; style: string; icon: typeof Wrench }
> = {
  roofing: {
    label: "Roofing",
    style: "bg-indigo-500/15 text-indigo-300 border-indigo-400/30",
    icon: Wrench,
  },
  hvac: {
    label: "HVAC",
    style: "bg-sky-500/15 text-sky-300 border-sky-400/30",
    icon: Flame,
  },
  plumbing: {
    label: "Plumbing",
    style: "bg-cyan-500/15 text-cyan-300 border-cyan-400/30",
    icon: Droplets,
  },
  electrical: {
    label: "Electrical",
    style: "bg-amber-500/15 text-amber-300 border-amber-400/30",
    icon: Zap,
  },
};

const BUCKET_BADGE: Record<AgingBucket, { label: string; style: string }> = {
  "15d": {
    label: "15d Overdue",
    style: "bg-sky-500/15 text-sky-300 border-sky-400/30",
  },
  "30d": {
    label: "30d Overdue",
    style: "bg-amber-500/15 text-amber-300 border-amber-400/30",
  },
  "60d+": {
    label: "60d+ Critical",
    style: "bg-rose-500/15 text-rose-300 border-rose-400/35",
  },
  stale_estimate: {
    label: "Stale Estimate",
    style: "bg-violet-500/15 text-violet-300 border-violet-400/30",
  },
};

export default function RecoveryDesk({
  initialSnapshot,
  checkoutUrl,
}: RecoveryDeskProps) {
  const [snapshot, setSnapshot] = useState<StoreSnapshot>(initialSnapshot);
  const [bucketFilter, setBucketFilter] = useState<BucketFilter>("active");
  const [tradeFilter, setTradeFilter] = useState<TradeType | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [sessionMode, setSessionMode] = useState<"sandbox" | "authenticated">("sandbox");
  const [toast, setToast] = useState<{
    tone: "success" | "info" | "error";
    message: string;
  } | null>(null);

  function getErrorMessage(data: { error?: string | { message?: string } }, fallback: string): string {
    if (typeof data.error === "string" && data.error) return data.error;
    if (data.error && typeof data.error === "object" && typeof data.error.message === "string") {
      return data.error.message;
    }
    return fallback;
  }

  function showToast(tone: "success" | "info" | "error", message: string) {
    setToast({ tone, message });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  }

  async function refreshSnapshot() {
    const res = await fetch("/api/invoices", { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as StoreSnapshot & {
        mode?: "sandbox" | "authenticated";
      };
      if (data.mode === "authenticated" || data.mode === "sandbox") {
        setSessionMode(data.mode);
      }
      setSnapshot(data);
    }
  }

  useEffect(() => {
    let cancelled = false;
    fetch("/api/invoices", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        if (data.mode === "authenticated" || data.mode === "sandbox") {
          setSessionMode(data.mode);
        }
        setSnapshot(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleAddInvoice(payload: {
    customerName: string;
    contactName: string;
    contactEmail: string;
    contactPhone: string;
    trade: TradeType;
    jobTitle: string;
    amountDollars: number;
    daysAging: number;
    recordType: RecordType;
  }) {
    const res = await fetch("/api/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(getErrorMessage(data, "Unable to create record."));
    }
    setSnapshot(data.snapshot);
    showToast(
      "success",
      `Added ${data.record.id} (${data.record.customerName}) and logged receipt ${data.receipt.hash}.`
    );
  }

  async function handleDraftNudge(invoiceId: string) {
    setBusyId(invoiceId);
    try {
      const res = await fetch("/api/invoices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "draft_nudge", invoiceId }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", getErrorMessage(data, "Failed to draft recovery nudge."));
        return;
      }
      setSnapshot(data.snapshot);
      showToast(
        "info",
        `Drafted ${data.nudge.channel.toUpperCase()} nudge (${data.nudge.id}) for ${invoiceId} — awaiting your approval in the queue.`
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleApproveNudge(
    nudgeId: string,
    edited?: { subject?: string; body?: string }
  ) {
    setBusyId(nudgeId);
    try {
      const res = await fetch("/api/invoices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "approve_nudge",
          nudgeId,
          ...(edited?.subject ? { editedSubject: edited.subject } : {}),
          ...(edited?.body ? { editedBody: edited.body } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", getErrorMessage(data, "Failed to approve nudge."));
        return;
      }
      if (data.mode === "authenticated" || data.mode === "sandbox") {
        setSessionMode(data.mode);
      }
      setSnapshot(data.snapshot);
      showToast(
        "success",
        `Approved${data.wasEdited ? " (with owner edits)" : ""} & dispatched ${data.nudge.channel.toUpperCase()} reminder to ${data.nudge.customerName} (${data.receipt.hash}).`
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleEditNudge(
    nudgeId: string,
    updates: { subject: string; body: string }
  ) {
    setBusyId(nudgeId);
    try {
      const res = await fetch("/api/invoices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "edit_nudge",
          nudgeId,
          subject: updates.subject,
          body: updates.body,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", getErrorMessage(data, "Failed to save draft edit."));
        return;
      }
      setSnapshot(data.snapshot);
      showToast("info", `Saved edits to ${nudgeId} (${data.receipt.hash}).`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleRejectNudge(nudgeId: string, reason: string) {
    setBusyId(nudgeId);
    try {
      const res = await fetch("/api/invoices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reject_nudge", nudgeId, reason }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", getErrorMessage(data, "Failed to reject draft."));
        return;
      }
      setSnapshot(data.snapshot);
      showToast("info", `Rejected draft ${nudgeId} (${data.receipt.hash}).`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkPaid(invoiceId: string) {
    setBusyId(`paid:${invoiceId}`);
    try {
      const res = await fetch("/api/invoices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "mark_paid", invoiceId }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", getErrorMessage(data, "Failed to mark recovered."));
        return;
      }
      setSnapshot(data.snapshot);
      showToast(
        "success",
        `Recovered ${formatCurrency(data.record.amountCents)} from ${data.record.customerName}! Receipt ${data.receipt.hash}.`
      );
    } finally {
      setBusyId(null);
    }
  }

  const pendingByInvoice = useMemo(() => {
    const map = new Map<string, number>();
    for (const n of snapshot.nudges) {
      if (n.status === "pending_approval") {
        map.set(n.invoiceId, (map.get(n.invoiceId) ?? 0) + 1);
      }
    }
    return map;
  }, [snapshot.nudges]);

  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return snapshot.invoices.filter((rec) => {
      if (bucketFilter === "active" && rec.status === "recovered") return false;
      if (bucketFilter === "recovered" && rec.status !== "recovered") return false;
      if (
        bucketFilter !== "active" &&
        bucketFilter !== "recovered" &&
        bucketFilter !== "all"
      ) {
        if (rec.status === "recovered" || rec.bucket !== bucketFilter) {
          return false;
        }
      }
      if (tradeFilter !== "all" && rec.trade !== tradeFilter) return false;
      if (q) {
        const hay = `${rec.id} ${rec.customerName} ${rec.contactName} ${rec.jobTitle} ${rec.trade}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [snapshot.invoices, bucketFilter, tradeFilter, searchQuery]);

  const { metrics } = snapshot;

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-40 max-w-md rounded-xl border px-4 py-3 text-xs sm:text-sm shadow-2xl backdrop-blur-md ${
            toast.tone === "success"
              ? "border-emerald-500/40 bg-emerald-950/90 text-emerald-100"
              : toast.tone === "error"
                ? "border-rose-500/40 bg-rose-950/90 text-rose-100"
                : "border-indigo-500/40 bg-indigo-950/90 text-indigo-100"
          }`}
        >
          {toast.message}
        </div>
      )}

      {/* Hero / Operator Status Strip */}
      <div className="rounded-2xl border border-slate-800 bg-gradient-to-r from-[#0d1428] via-[#101833] to-[#0d1323] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              QuickBooks + Stripe Links + SMS/SES Ready · MCP Endpoint Live
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                sessionMode === "authenticated"
                  ? "border-emerald-400/35 bg-emerald-500/10 text-emerald-200"
                  : "border-amber-400/35 bg-amber-500/10 text-amber-200"
              }`}
              title={
                sessionMode === "authenticated"
                  ? "Scoped to your verified AMOS contractor shop (PostgreSQL FORCE RLS)"
                  : "Isolated per-visitor sandbox session (changes do not affect other visitors)"
              }
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  sessionMode === "authenticated" ? "bg-emerald-400" : "bg-amber-400"
                }`}
              />
              {sessionMode === "authenticated"
                ? "Shop RLS · Authenticated"
                : "Live Sandbox · Isolated Session"}
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
            Turn Unclosed Bids &amp; Aging Contractor Invoices Into Collected Cash
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
            Built for roofing, HVAC, plumbing, and electrical shops with $15k–$80k sitting in 15/30/60-day AR and stale estimates. AMOS drafts the follow-ups; you approve with one click.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-lg shadow-indigo-600/25 transition-colors cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Add Invoice / Estimate
          </button>
          <a
            href="#approval-queue"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/80 hover:bg-slate-800 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-slate-200 transition-colors"
          >
            <Inbox className="h-4 w-4 text-amber-400" />
            Approval Queue ({metrics.pendingApprovalsCount})
          </a>
        </div>
      </div>

      {/* KPI Strip */}
      <section
        aria-label="Recovery KPIs"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
      >
        <div className="rounded-2xl border border-slate-800 bg-[#0d1323] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Total Overdue</span>
            <AlertTriangle className="h-4 w-4 text-rose-400" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-white tabular-nums">
            {formatCurrency(metrics.totalOverdueCents)}
          </div>
          <p className="mt-1.5 text-xs text-slate-400">
            <span className="text-rose-300 font-medium tabular-nums">
              {formatCurrency(metrics.buckets["60d+"].amountCents)}
            </span>{" "}
            in 60d+ critical · {metrics.overdueCount} open invoices
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-[#0d1323] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Stale Estimates</span>
            <FileClock className="h-4 w-4 text-violet-400" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-white tabular-nums">
            {formatCurrency(metrics.staleEstimatesCents)}
          </div>
          <p className="mt-1.5 text-xs text-slate-400">
            {metrics.staleEstimateCount} unclosed bids ready for crew-slot follow-up
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-emerald-950/35 to-[#0d1323] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-emerald-300/90">
            <span>Recovered This Month</span>
            <DollarSign className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-emerald-300 tabular-nums">
            {formatCurrency(metrics.recoveredThisMonthCents)}
          </div>
          <p className="mt-1.5 text-xs text-slate-300">
            {metrics.recoveredCount} jobs collected ·{" "}
            <span className="text-emerald-300 font-semibold tabular-nums">
              {metrics.starterRoiMultiple}x
            </span>{" "}
            Starter plan ROI
          </p>
        </div>

        <div className="rounded-2xl border border-amber-500/25 bg-[#0d1323] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-amber-300/90">
            <span>Awaiting Owner Approval</span>
            <Sparkles className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-white tabular-nums">
            {metrics.pendingApprovalsCount}
            <span className="text-sm font-normal text-slate-400 ml-2">
              drafts
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-400">
            {metrics.dispatchedCount} sent · {metrics.receiptsCount} immutable receipts
          </p>
        </div>
      </section>

      {/* Aging Receivables & Stale Estimates Table */}
      <section
        aria-label="Aging Receivables and Stale Estimates"
        className="rounded-2xl border border-slate-800 bg-[#0d1323] shadow-xl shadow-black/25 overflow-hidden"
      >
        <div className="border-b border-slate-800 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-white">
                Aging Receivables &amp; Stale Estimates
              </h2>
              <p className="text-xs text-slate-400">
                Filter by aging bucket, draft tailored SMS/email nudges, or mark settled jobs recovered
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={refreshSnapshot}
                title="Refresh snapshot"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs text-slate-300 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Sync
              </button>
              <button
                type="button"
                onClick={() => setModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Record
              </button>
            </div>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "active", label: "All Active" },
                  { id: "15d", label: `15d (${metrics.buckets["15d"].count})` },
                  { id: "30d", label: `30d (${metrics.buckets["30d"].count})` },
                  { id: "60d+", label: `60d+ (${metrics.buckets["60d+"].count})` },
                  {
                    id: "stale_estimate",
                    label: `Stale Estimates (${metrics.buckets.stale_estimate.count})`,
                  },
                  { id: "recovered", label: `Recovered (${metrics.recoveredCount})` },
                ] as { id: BucketFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setBucketFilter(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    bucketFilter === tab.id
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "bg-slate-900/90 text-slate-400 border border-slate-800 hover:text-white"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:w-56">
                <Search className="h-3.5 w-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search customer, job, ID..."
                  className="w-full rounded-lg border border-slate-800 bg-slate-900/90 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <select
                aria-label="Filter by trade"
                value={tradeFilter}
                onChange={(e) =>
                  setTradeFilter(e.target.value as TradeType | "all")
                }
                className="rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
              >
                <option value="all">All Trades</option>
                <option value="roofing">Roofing</option>
                <option value="hvac">HVAC</option>
                <option value="plumbing">Plumbing</option>
                <option value="electrical">Electrical</option>
              </select>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800/80 bg-slate-950/40 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="py-3 px-4">Job &amp; Customer</th>
                <th className="py-3 px-3">Trade</th>
                <th className="py-3 px-3">Bucket / Age</th>
                <th className="py-3 px-3 text-right">Amount</th>
                <th className="py-3 px-4 text-right">Recovery Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-sm">
              {filteredInvoices.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="py-10 px-4 text-center text-xs text-slate-400"
                  >
                    No records match the current filter. Try switching buckets or adding a new invoice/estimate.
                  </td>
                </tr>
              ) : (
                filteredInvoices.map((rec) => {
                  const tradeMeta = TRADE_BADGE[rec.trade];
                  const TradeIcon = tradeMeta.icon;
                  const bucketMeta = BUCKET_BADGE[rec.bucket];
                  const queuedCount = pendingByInvoice.get(rec.id) ?? 0;
                  const isDrafting = busyId === rec.id;
                  const isMarkingPaid = busyId === `paid:${rec.id}`;

                  return (
                    <tr
                      key={rec.id}
                      className="hover:bg-slate-900/50 transition-colors"
                    >
                      <td className="py-3.5 px-4 max-w-md">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-indigo-300">
                            {rec.id}
                          </span>
                          <span className="font-medium text-white">
                            {rec.customerName}
                          </span>
                          {queuedCount > 0 && (
                            <span className="inline-flex items-center rounded-full bg-amber-500/15 border border-amber-400/30 px-2 py-0.5 text-[10px] font-medium text-amber-200">
                              {queuedCount} queued
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-300 mt-0.5 line-clamp-1">
                          {rec.jobTitle}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 mt-1">
                          <span>{rec.contactName}</span>
                          <span>{rec.contactPhone}</span>
                          <span className="font-mono">{rec.quickbooksRef}</span>
                        </div>
                      </td>

                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${tradeMeta.style}`}
                        >
                          <TradeIcon className="h-3 w-3" />
                          {tradeMeta.label}
                        </span>
                      </td>

                      <td className="py-3.5 px-3 whitespace-nowrap">
                        {rec.status === "recovered" ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                              <CheckCircle2 className="h-3 w-3" />
                              Recovered
                            </span>
                            {rec.paymentReference && (
                              <div className="text-[11px] font-mono text-slate-500">
                                {rec.paymentReference}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-0.5">
                            <span
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${bucketMeta.style}`}
                            >
                              {bucketMeta.label}
                            </span>
                            <div className="text-[11px] text-slate-400 tabular-nums">
                              {rec.daysAging} days{" "}
                              {rec.recordType === "estimate"
                                ? "unclosed"
                                : "past due"}
                            </div>
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-3 text-right whitespace-nowrap">
                        <div className="font-semibold text-white tabular-nums">
                          {formatCurrency(rec.amountCents)}
                        </div>
                        <a
                          href={rec.paymentLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 text-[11px] text-indigo-400 hover:text-indigo-300 mt-0.5"
                        >
                          <span>Stripe link</span>
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {rec.status === "recovered" ? (
                          <span className="text-xs text-emerald-400/90 font-medium">
                            Settled
                          </span>
                        ) : (
                          <div className="inline-flex items-center justify-end gap-2">
                            <button
                              type="button"
                              disabled={isDrafting || isMarkingPaid}
                              onClick={() => handleDraftNudge(rec.id)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600/90 hover:bg-indigo-500 disabled:opacity-50 px-3 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer"
                            >
                              <Send className="h-3 w-3" />
                              {isDrafting ? "Drafting..." : "Draft Recovery Nudge"}
                            </button>
                            <button
                              type="button"
                              disabled={isDrafting || isMarkingPaid}
                              onClick={() => handleMarkPaid(rec.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-50 px-2.5 py-1.5 text-xs font-medium text-emerald-300 transition-colors cursor-pointer"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {isMarkingPaid ? "Saving..." : "Mark Paid"}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Owner Approval Queue & Immutable Receipt Log */}
      <ApprovalQueuePanel
        nudges={snapshot.nudges}
        receipts={snapshot.receipts}
        busyId={busyId}
        onApprove={handleApproveNudge}
        onEdit={handleEditNudge}
        onReject={handleRejectNudge}
      />

      {/* Interactive Recovery ROI Calculator */}
      <RoiCalculator checkoutUrl={checkoutUrl} />

      <AddInvoiceModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleAddInvoice}
      />
    </div>
  );
}
