"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Award,
  Bell,
  BookOpenCheck,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileCheck2,
  FileText,
  Mail,
  Plus,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  XCircle,
} from "lucide-react";
import {
  PROFESSIONS,
  type ApprovalItem,
  type ComplianceSummary,
  type LicenseStatus,
  type LicenseWithMetrics,
  type ReceiptLogEntry,
  type RenewalBinder,
} from "@/lib/types";
import LogCreditModal from "./LogCreditModal";
import AddLicenseModal from "./AddLicenseModal";
import RenewalBinderDrawer from "./RenewalBinderDrawer";

export interface DashboardPayload {
  licenses: LicenseWithMetrics[];
  summary: ComplianceSummary;
  approvals: ApprovalItem[];
  receipts: ReceiptLogEntry[];
}

interface ConciergeDashboardProps {
  initialData: DashboardPayload;
  checkoutUrl: string;
}

const STATUS_BADGE_STYLES: Record<
  LicenseStatus,
  { label: string; className: string; dotClass: string }
> = {
  compliant: {
    label: "compliant",
    className:
      "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
    dotClass: "bg-emerald-400",
  },
  at_risk: {
    label: "at_risk",
    className:
      "border-amber-500/35 bg-amber-500/15 text-amber-200",
    dotClass: "bg-amber-400",
  },
  overdue: {
    label: "overdue",
    className:
      "border-rose-500/40 bg-rose-500/15 text-rose-200",
    dotClass: "bg-rose-400",
  },
};

export default function ConciergeDashboard({
  initialData,
  checkoutUrl,
}: ConciergeDashboardProps) {
  const [data, setData] = useState<DashboardPayload>(initialData);
  const [selectedProfession, setSelectedProfession] = useState<string>("All");
  const [selectedStatus, setSelectedStatus] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [logCreditForId, setLogCreditForId] = useState<string | null>(null);
  const [showAddLicense, setShowAddLicense] = useState(false);
  const [activeBinder, setActiveBinder] = useState<RenewalBinder | null>(null);
  const [loadingBinderId, setLoadingBinderId] = useState<string | null>(null);
  const [busyApprovalId, setBusyApprovalId] = useState<string | null>(null);
  const [busyQueueLicenseId, setBusyQueueLicenseId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  function showToast(message: string) {
    setToast(message);
    window.setTimeout(() => {
      setToast((curr) => (curr === message ? null : curr));
    }, 4000);
  }

  async function refreshState() {
    const res = await fetch("/api/licenses", { cache: "no-store" });
    if (!res.ok) return;
    const next = await res.json();
    if (next.ok) {
      setData({
        licenses: next.licenses,
        summary: next.summary,
        approvals: next.approvals,
        receipts: next.receipts,
      });
    }
  }

  async function openBinder(licenseId: string) {
    setLoadingBinderId(licenseId);
    try {
      const res = await fetch(
        `/api/licenses/binder?licenseId=${encodeURIComponent(licenseId)}`,
        { cache: "no-store" }
      );
      const payload = await res.json();
      if (res.ok && payload.ok) {
        setActiveBinder(payload.binder);
        await refreshState();
      }
    } finally {
      setLoadingBinderId(null);
    }
  }

  async function handleApprovalDecision(
    approvalId: string,
    action: "approve_reminder" | "reject_reminder"
  ) {
    setBusyApprovalId(approvalId);
    try {
      const res = await fetch("/api/licenses", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          approvalId,
          decidedBy: "Compliance Admin",
        }),
      });
      const payload = await res.json();
      if (res.ok && payload.ok) {
        await refreshState();
        showToast(
          action === "approve_reminder"
            ? "Renewal reminder approved & dispatched — receipt recorded."
            : "Draft reminder rejected — receipt recorded."
        );
      }
    } finally {
      setBusyApprovalId(null);
    }
  }

  async function handleQueueReminder(licenseId: string, holderName: string) {
    setBusyQueueLicenseId(licenseId);
    try {
      const res = await fetch("/api/licenses", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "queue_reminder",
          licenseId,
        }),
      });
      const payload = await res.json();
      if (res.ok && payload.ok) {
        await refreshState();
        showToast(`Drafted reminder for ${holderName} in the Human Approval Queue.`);
      }
    } finally {
      setBusyQueueLicenseId(null);
    }
  }

  const professionCounts = useMemo(() => {
    const counts: Record<string, number> = { All: data.licenses.length };
    for (const prof of PROFESSIONS) {
      counts[prof] = data.licenses.filter((l) => l.profession === prof).length;
    }
    return counts;
  }, [data.licenses]);

  const filteredLicenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return data.licenses.filter((lic) => {
      if (selectedProfession !== "All" && lic.profession !== selectedProfession) {
        return false;
      }
      if (selectedStatus !== "all" && lic.status !== selectedStatus) {
        return false;
      }
      if (q) {
        const haystack = [
          lic.holderName,
          lic.licenseNumber,
          lic.state,
          lic.boardName,
          lic.credentialTitle,
          lic.organization,
          lic.profession,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [data.licenses, selectedProfession, selectedStatus, searchQuery]);

  const pendingApprovals = useMemo(
    () => data.approvals.filter((a) => a.status === "pending_approval"),
    [data.approvals]
  );

  const decidedApprovals = useMemo(
    () => data.approvals.filter((a) => a.status !== "pending_approval"),
    [data.approvals]
  );

  return (
    <>
      <div className="no-print flex min-h-screen flex-col">
        {/* Top Navigation */}
        <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#060913]/85 backdrop-blur-md">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-lg shadow-indigo-500/25">
                <ShieldCheck className="h-5 w-5 text-white" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-base font-bold tracking-tight text-white">
                    CEU &amp; License Renewal Concierge
                  </span>
                  <span className="hidden sm:inline-flex items-center rounded-full border border-indigo-500/35 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
                    AMOS Standalone
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  Multi-State CE Gap Engine &middot; Human-Approved Staff Outreach &middot; MCP Native
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <nav className="hidden md:flex items-center gap-3 text-xs text-slate-400 mr-1">
                <a
                  href="/.well-known/agent.json"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-indigo-300 transition-colors"
                >
                  agent.json
                </a>
                <a
                  href="/llms.txt"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-indigo-300 transition-colors"
                >
                  llms.txt
                </a>
                <a
                  href="/agent-context.md"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-indigo-300 transition-colors"
                >
                  agent-context.md
                </a>
              </nav>

              <a
                href="#approval-queue"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-200 hover:border-indigo-500/50 transition-colors"
              >
                <Bell className="h-3.5 w-3.5 text-amber-300" />
                Approvals
                {pendingApprovals.length > 0 && (
                  <span className="ml-0.5 inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-amber-500/20 px-1.5 text-[11px] font-bold text-amber-200 tabular-nums">
                    {pendingApprovals.length}
                  </span>
                )}
              </a>

              <a
                href={checkoutUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500 transition-colors"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Start Plan &middot; $29/mo
                <ExternalLink className="h-3 w-3 opacity-80" />
              </a>
            </div>
          </div>
        </header>

        {/* Live Toast Notification */}
        {toast && (
          <div className="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-slate-900/95 px-4 py-3 text-sm text-emerald-200 shadow-2xl">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>{toast}</span>
          </div>
        )}

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 space-y-6">
          {/* Command Header & Primary Actions */}
          <section className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 rounded-2xl border border-slate-800/80 bg-[#0d1323]/90 p-5 sm:p-6">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300 mb-3">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Zero-Lapse Compliance Loop Active across {data.summary.statesCovered} States
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Never Miss a State License Renewal or Mandatory Ethics Audit
              </h1>
              <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                Track RN/NP, CPA, Real Estate, Insurance, and Licensed Trade continuing education
                deficits in real time. Every outbound staff reminder pauses in the{" "}
                <span className="text-indigo-300 font-medium">AMOS Human Approval Queue</span>{" "}
                before sending, and every completed certificate updates your printable audit binder instantly.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setLogCreditForId(data.licenses[0]?.id ?? "")}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500 transition-colors"
              >
                <Award className="h-4 w-4" />
                Log Completed Certificate
              </button>
              <button
                type="button"
                onClick={() => setShowAddLicense(true)}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-semibold text-slate-100 hover:border-indigo-500/60 hover:bg-slate-800 transition-colors"
              >
                <Plus className="h-4 w-4 text-emerald-400" />
                Add License
              </button>
            </div>
          </section>

          {/* KPI Strip */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-slate-800/80 bg-[#0d1323] p-5">
              <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wider text-slate-400">
                <span>Tracked Licenses</span>
                <BookOpenCheck className="h-4 w-4 text-indigo-400" />
              </div>
              <div className="mt-2.5 flex items-baseline gap-2">
                <span className="text-3xl font-bold text-white tabular-nums">
                  {data.summary.trackedLicenses}
                </span>
                <span className="text-xs text-slate-400">
                  across {data.summary.statesCovered} states
                </span>
              </div>
              <div className="mt-2 text-xs text-slate-400">
                {data.summary.compliantCount} compliant &middot; {data.summary.atRiskCount} at risk
                {data.summary.overdueCount > 0 ? ` · ${data.summary.overdueCount} overdue` : ""}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800/80 bg-[#0d1323] p-5">
              <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wider text-slate-400">
                <span>Expiring &lt; 60 Days</span>
                <Clock className="h-4 w-4 text-amber-400" />
              </div>
              <div className="mt-2.5 flex items-baseline gap-2">
                <span className="text-3xl font-bold text-amber-300 tabular-nums">
                  {data.summary.expiringWithin60Days}
                </span>
                {data.summary.overdueCount > 0 && (
                  <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-xs font-semibold text-rose-300">
                    +{data.summary.overdueCount} overdue
                  </span>
                )}
              </div>
              <div className="mt-2 text-xs text-slate-400">
                Automated 60 / 30 / 14-day escalation cadence
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800/80 bg-[#0d1323] p-5">
              <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wider text-slate-400">
                <span>Total Missing CE Hours</span>
                <ShieldAlert className="h-4 w-4 text-rose-400" />
              </div>
              <div className="mt-2.5 flex items-baseline gap-2">
                <span className="text-3xl font-bold text-white tabular-nums">
                  {data.summary.totalMissingCeHours}h
                </span>
                <span className="text-xs text-amber-300 tabular-nums">
                  ({data.summary.mandatorySpecialtyGapHours}h mandatory ethics/specialty)
                </span>
              </div>
              <div className="mt-2 text-xs text-slate-400">
                Recalculates live on every logged certificate
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800/80 bg-[#0d1323] p-5">
              <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wider text-slate-400">
                <span>Audit-Ready Binders</span>
                <FileCheck2 className="h-4 w-4 text-emerald-400" />
              </div>
              <div className="mt-2.5 flex items-baseline gap-2">
                <span className="text-3xl font-bold text-emerald-300 tabular-nums">
                  {data.summary.auditReadyBinders}
                </span>
                <span className="text-sm text-slate-400 tabular-nums">
                  / {data.summary.trackedLicenses} ready
                </span>
              </div>
              <div className="mt-2 text-xs text-slate-400">
                Printable board packets + JSON/Markdown exports
              </div>
            </div>
          </section>

          {/* Filter Pills + Search Bar */}
          <section className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {["All", ...PROFESSIONS].map((prof) => {
                const active = selectedProfession === prof;
                return (
                  <button
                    key={prof}
                    type="button"
                    onClick={() => setSelectedProfession(prof)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-all ${
                      active
                        ? "border-indigo-400 bg-indigo-500/20 text-indigo-100 shadow-sm shadow-indigo-500/20"
                        : "border-slate-800 bg-[#0d1323] text-slate-300 hover:border-slate-700 hover:text-white"
                    }`}
                  >
                    <span>{prof}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[10px] tabular-nums ${
                        active ? "bg-indigo-400/25 text-indigo-100" : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {professionCounts[prof] ?? 0}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                aria-label="Filter by status"
                className="rounded-xl border border-slate-800 bg-[#0d1323] px-3 py-2 text-xs font-medium text-slate-200 focus:border-indigo-500 focus:outline-none"
              >
                <option value="all">All Statuses</option>
                <option value="overdue">Overdue Only</option>
                <option value="at_risk">At Risk Only</option>
                <option value="compliant">Compliant Only</option>
              </select>

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search holder, state, license #..."
                  className="w-56 sm:w-64 rounded-xl border border-slate-800 bg-[#0d1323] pl-8 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>
          </section>

          {/* License & CEU Gap Matrix */}
          <section className="rounded-2xl border border-slate-800/80 bg-[#0d1323] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-white">
                  License &amp; CEU Gap Matrix
                </h2>
                <p className="text-xs text-slate-400">
                  Sorted by urgency &middot; Showing {filteredLicenses.length} of{" "}
                  {data.licenses.length} tracked credentials
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1 text-[11px] font-mono text-slate-400">
                <Terminal className="h-3 w-3 text-indigo-400" />
                MCP: /api/mcp (4 tools)
              </span>
            </div>

            {filteredLicenses.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-400">
                No licenses match your current filters. Try switching profession pills or clearing the search box.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {filteredLicenses.map((lic) => {
                  const statusStyle = STATUS_BADGE_STYLES[lic.status];
                  const isOverdue = lic.daysUntilExpiration < 0;
                  const isUrgent = lic.daysUntilExpiration <= 30 && lic.daysUntilExpiration >= 0;

                  return (
                    <div
                      key={lic.id}
                      className="p-5 hover:bg-slate-900/40 transition-colors"
                    >
                      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                        {/* Left: Professional & License Identity */}
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-base font-semibold text-white">
                              {lic.holderName}
                            </span>
                            <span className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-indigo-300">
                              {lic.state}
                            </span>
                            <span className="rounded-md bg-slate-800/90 px-2 py-0.5 text-[11px] font-medium text-slate-300">
                              {lic.profession}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${statusStyle.className}`}
                            >
                              <span className={`h-1.5 w-1.5 rounded-full ${statusStyle.dotClass}`} />
                              {statusStyle.label}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                            <span className="text-slate-200 font-medium">
                              {lic.credentialTitle}
                            </span>
                            <span>&middot;</span>
                            <span>{lic.boardName}</span>
                            <span>&middot;</span>
                            <span className="font-mono text-slate-300">
                              {lic.licenseNumber}
                            </span>
                            <span>&middot;</span>
                            <span>{lic.organization}</span>
                          </div>

                          {/* Mandatory Specialty / Ethics Topic Gaps */}
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            {lic.topicGaps.map((gap) => (
                              <span
                                key={gap.id}
                                title={gap.description}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                                  gap.satisfied
                                    ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300"
                                    : "border-amber-500/35 bg-amber-500/10 text-amber-200"
                                }`}
                              >
                                {gap.satisfied ? (
                                  <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                                ) : (
                                  <AlertTriangle className="h-3 w-3 text-amber-400" />
                                )}
                                <span>{gap.topic}:</span>
                                <span className="font-semibold tabular-nums">
                                  {gap.satisfied
                                    ? `${gap.completedHours}/${gap.requiredHours}h`
                                    : `Missing ${gap.remainingHours}h`}
                                </span>
                              </span>
                            ))}
                          </div>
                        </div>

                        {/* Middle: Hours Progress + Expiration Countdown */}
                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-5 shrink-0">
                          <div className="w-48">
                            <div className="flex items-center justify-between text-xs mb-1.5">
                              <span className="font-semibold text-white tabular-nums">
                                {lic.completedTotalHours} / {lic.requiredTotalHours} hrs
                              </span>
                              <span
                                className={`font-medium tabular-nums ${
                                  lic.effectiveMissingHours > 0
                                    ? "text-amber-300"
                                    : "text-emerald-300"
                                }`}
                              >
                                {lic.effectiveMissingHours > 0
                                  ? `${lic.effectiveMissingHours}h gap`
                                  : "Complete"}
                              </span>
                            </div>
                            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${
                                  lic.auditReady
                                    ? "bg-emerald-400"
                                    : lic.status === "overdue"
                                    ? "bg-rose-500"
                                    : "bg-indigo-400"
                                }`}
                                style={{ width: `${lic.completionPercent}%` }}
                              />
                            </div>
                            <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                              <span>{lic.credits.length} verified certs</span>
                              <span className="tabular-nums">{lic.completionPercent}%</span>
                            </div>
                          </div>

                          <div className="w-28 text-left sm:text-right">
                            <div
                              className={`text-sm font-bold tabular-nums ${
                                isOverdue
                                  ? "text-rose-300"
                                  : isUrgent
                                  ? "text-amber-300"
                                  : "text-slate-100"
                              }`}
                            >
                              {isOverdue
                                ? `${Math.abs(lic.daysUntilExpiration)}d overdue`
                                : `${lic.daysUntilExpiration}d left`}
                            </div>
                            <div className="text-[11px] font-mono text-slate-400">
                              {lic.expirationDate}
                            </div>
                          </div>

                          {/* Row Actions */}
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setLogCreditForId(lic.id)}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-3 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/25 transition-colors"
                            >
                              <Award className="h-3.5 w-3.5" />
                              Log Credit
                            </button>

                            {!lic.auditReady && (
                              <button
                                type="button"
                                disabled={busyQueueLicenseId === lic.id}
                                onClick={() => handleQueueReminder(lic.id, lic.holderName)}
                                title="Draft automated staff reminder email in Human Approval Queue"
                                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-200 disabled:opacity-50 transition-colors"
                              >
                                <Mail className="h-3.5 w-3.5" />
                                Remind
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={loadingBinderId === lic.id}
                              onClick={() => openBinder(lic.id)}
                              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                                lic.auditReady
                                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
                                  : "border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500"
                              }`}
                            >
                              <FileText className="h-3.5 w-3.5" />
                              {loadingBinderId === lic.id ? "Loading..." : "Binder"}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* AMOS Governance Split: Human Approval Queue + Live Receipt Log */}
          <section
            id="approval-queue"
            className="grid grid-cols-1 lg:grid-cols-12 gap-5"
          >
            {/* Left: Human Approval Queue */}
            <div className="lg:col-span-7 rounded-2xl border border-slate-800/80 bg-[#0d1323] overflow-hidden flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300">
                    <Send className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-white">
                      AMOS Human Approval Queue &mdash; Staff Renewal Reminders
                    </h2>
                    <p className="text-xs text-slate-400">
                      AI concierge drafts emails automatically; human sign-off required before external delivery
                    </p>
                  </div>
                </div>
                <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-xs font-semibold text-amber-200 tabular-nums">
                  {pendingApprovals.length} pending
                </span>
              </div>

              <div className="p-5 space-y-3.5 flex-1">
                {pendingApprovals.length === 0 ? (
                  <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-6 text-center">
                    <CheckCircle2 className="h-6 w-6 text-emerald-400 mx-auto mb-2" />
                    <p className="text-sm font-medium text-emerald-200">
                      All outbound staff reminders reviewed
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      Click &ldquo;Remind&rdquo; on any at-risk or overdue license above to draft a new compliance email.
                    </p>
                  </div>
                ) : (
                  pendingApprovals.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-slate-800 bg-slate-900/75 p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                                item.riskLevel === "high"
                                  ? "bg-rose-500/20 text-rose-200"
                                  : item.riskLevel === "medium"
                                  ? "bg-amber-500/20 text-amber-200"
                                  : "bg-indigo-500/20 text-indigo-200"
                              }`}
                            >
                              {item.riskLevel} risk
                            </span>
                            <span className="text-xs font-medium text-slate-300">
                              To: {item.recipientName}{" "}
                              <span className="text-slate-500">&lt;{item.recipientEmail}&gt;</span>
                            </span>
                          </div>
                          <h3 className="mt-1 text-sm font-semibold text-white">
                            {item.subject}
                          </h3>
                        </div>
                      </div>

                      <p className="rounded-lg border border-slate-800/80 bg-slate-950/70 p-3 text-xs text-slate-300 leading-relaxed">
                        {item.bodyPreview}
                      </p>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <span className="text-[11px] text-slate-400 flex items-center gap-1.5">
                          <AlertCircle className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
                          {item.rationale}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={busyApprovalId === item.id}
                            onClick={() =>
                              handleApprovalDecision(item.id, "reject_reminder")
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-rose-500/50 hover:text-rose-200 disabled:opacity-50 transition-colors"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Reject
                          </button>
                          <button
                            type="button"
                            disabled={busyApprovalId === item.id}
                            onClick={() =>
                              handleApprovalDecision(item.id, "approve_reminder")
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 transition-colors"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Approve &amp; Send
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}

                {decidedApprovals.length > 0 && (
                  <div className="pt-2 border-t border-slate-800/80">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                      Recently Decided ({decidedApprovals.length})
                    </div>
                    <div className="space-y-1.5">
                      {decidedApprovals.slice(0, 4).map((item) => (
                        <div
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/60 bg-slate-950/50 px-3 py-2 text-xs"
                        >
                          <span className="text-slate-300 truncate max-w-md">
                            {item.recipientName} &mdash; {item.subject}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                              item.status === "approved_sent"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-slate-800 text-slate-400"
                            }`}
                          >
                            {item.status === "approved_sent" ? "Approved & Sent" : "Rejected"}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Right: Live Audit Receipt Log */}
            <div className="lg:col-span-5 rounded-2xl border border-slate-800/80 bg-[#0d1323] overflow-hidden flex flex-col">
              <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-300">
                    <ShieldCheck className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-white">
                      Immutable Receipt &amp; Audit Log
                    </h2>
                    <p className="text-xs text-slate-400">
                      Every credit, binder, and outbound decision is cryptographically hashed
                    </p>
                  </div>
                </div>
              </div>

              <div className="p-4 space-y-2.5 max-h-[460px] overflow-y-auto">
                {data.receipts.map((rec) => (
                  <div
                    key={rec.id}
                    className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-3.5 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center rounded bg-indigo-500/15 px-2 py-0.5 text-[10px] font-mono font-semibold text-indigo-300">
                        {rec.action}
                      </span>
                      <span className="font-mono text-[11px] text-emerald-300/90">
                        {rec.receiptHash}
                      </span>
                    </div>
                    <div className="text-xs font-medium text-white">
                      {rec.target}
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {rec.details}
                    </p>
                    <div className="flex items-center justify-between pt-1 text-[10px] text-slate-500 font-mono">
                      <span>{rec.actor}</span>
                      <span>{new Date(rec.timestamp).toLocaleTimeString()}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Pricing Banner */}
          <section className="rounded-2xl border border-indigo-500/30 bg-gradient-to-r from-indigo-950/60 via-[#0d1323] to-violet-950/50 p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-5">
            <div className="space-y-1.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                AMOS Managed Platform &middot; Stripe Connect Billing
              </div>
              <h2 className="text-xl font-bold text-white">
                $29/mo Individual &middot; $149/mo Firm / Clinic (Up to 25 Licenses)
              </h2>
              <p className="text-sm text-slate-300 max-w-2xl">
                Includes unlimited CE certificate ingestion, multi-state mandatory ethics rulesets,
                printable audit binders, MCP agent automation, and human-in-the-loop staff reminder queues.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <a
                href={checkoutUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500 transition-colors"
              >
                Activate Subscription
                <ExternalLink className="h-4 w-4" />
              </a>
            </div>
          </section>
        </main>

        {/* Footer with Mandatory Agent-Readable Links */}
        <footer className="mt-10 border-t border-slate-800/80 bg-[#050811]">
          <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 text-xs text-slate-400">
            <div>
              <span className="font-semibold text-slate-200">
                amos-ceu-concierge
              </span>{" "}
              v1.0.0 &mdash; Built on the{" "}
              <a
                href="https://amoslabs.com"
                target="_blank"
                rel="noreferrer"
                className="text-indigo-300 hover:underline"
              >
                AMOS Labs
              </a>{" "}
              standalone micro-business runtime.
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <a
                href="/.well-known/agent.json"
                target="_blank"
                rel="noreferrer"
                className="hover:text-white transition-colors font-mono"
              >
                /.well-known/agent.json
              </a>
              <a
                href="/llms.txt"
                target="_blank"
                rel="noreferrer"
                className="hover:text-white transition-colors font-mono"
              >
                /llms.txt
              </a>
              <a
                href="/agent-context.md"
                target="_blank"
                rel="noreferrer"
                className="hover:text-white transition-colors font-mono"
              >
                /agent-context.md
              </a>
              <a
                href="/api/mcp"
                target="_blank"
                rel="noreferrer"
                className="hover:text-white transition-colors font-mono"
              >
                /api/mcp
              </a>
              <a
                href="/api/health"
                target="_blank"
                rel="noreferrer"
                className="hover:text-white transition-colors font-mono"
              >
                /api/health
              </a>
              <a
                href="https://marketplace.amoslabs.com"
                target="_blank"
                rel="noreferrer"
                className="text-indigo-300 hover:underline"
              >
                AMOS Marketplace
              </a>
            </div>
          </div>
        </footer>
      </div>

      {/* Modals & Drawers */}
      {logCreditForId !== null && (
        <LogCreditModal
          licenses={data.licenses}
          defaultLicenseId={logCreditForId}
          onClose={() => setLogCreditForId(null)}
          onSuccess={async () => {
            await refreshState();
            showToast("CE certificate verified & gap hours recalculated.");
          }}
        />
      )}

      {showAddLicense && (
        <AddLicenseModal
          onClose={() => setShowAddLicense(false)}
          onSuccess={async () => {
            await refreshState();
            showToast("New license enrolled in compliance tracker.");
          }}
        />
      )}

      {activeBinder && (
        <RenewalBinderDrawer
          binder={activeBinder}
          onClose={() => setActiveBinder(null)}
        />
      )}
    </>
  );
}
