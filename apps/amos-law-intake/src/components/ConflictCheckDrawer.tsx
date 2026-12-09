"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileSignature,
  Loader2,
  Receipt,
  SearchCheck,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import type { IntakeRecord } from "../lib/store.ts";

interface ConflictCheckDrawerProps {
  intake: IntakeRecord | null;
  onClose: () => void;
  onRunConflictCheck: (
    intakeId: string,
    opposingPartyOverride?: string
  ) => Promise<void>;
  onClearWaiver: (
    intakeId: string,
    partnerName: string,
    waiverNotes: string
  ) => Promise<void>;
  onQueueEngagement: (intakeId: string) => Promise<void>;
}

export function ConflictCheckDrawer({
  intake,
  onClose,
  onRunConflictCheck,
  onClearWaiver,
  onQueueEngagement,
}: ConflictCheckDrawerProps) {
  const [opposingPartyInput, setOpposingPartyInput] = useState(
    intake?.opposingParty ?? ""
  );
  const [partnerName, setPartnerName] = useState("David Sterling, Esq.");
  const [waiverNotes, setWaiverNotes] = useState(
    "Verified 2024 handbook audit matter had zero overlapping confidential info; written informed consent obtained per ABA Model Rule 1.9."
  );
  const [busyAction, setBusyAction] = useState<string | null>(null);

  if (!intake) return null;

  const check = intake.conflictCheck;
  const isClear =
    check?.status === "clear" || check?.status === "cleared_with_waiver";
  const isFlagged = check?.status === "potential_conflict";

  async function handleRun() {
    if (!intake) return;
    setBusyAction("run");
    try {
      await onRunConflictCheck(intake.id, opposingPartyInput);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleWaiver() {
    if (!intake) return;
    setBusyAction("waiver");
    try {
      await onClearWaiver(intake.id, partnerName, waiverNotes);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleQueue() {
    if (!intake) return;
    setBusyAction("queue");
    try {
      await onQueueEngagement(intake.id);
      onClose();
    } finally {
      setBusyAction(null);
    }
  }

  const checklistSteps = [
    {
      label: "Prospective Client & Entity Screening",
      detail: intake.companyName
        ? `${intake.clientName} · ${intake.companyName}`
        : intake.clientName,
      done: Boolean(check),
    },
    {
      label: "Adverse / Opposing Party Database Match",
      detail: intake.opposingParty,
      done: Boolean(check),
    },
    {
      label: "Former Matter & Related Entity Cross-Check",
      detail: check
        ? `${check.databaseSizeChecked} firm records scanned (${check.checkId})`
        : "Pending automated scan across 418+ active & closed firm records",
      done: Boolean(check),
    },
    {
      label: "Conflict Clearance & Timestamped Bar Receipt",
      detail: check
        ? isClear
          ? `Cleared · Receipt ${check.receiptId}`
          : `Hold: ${check.matches.length} match(es) require partner screening`
        : "Receipt issued automatically upon execution",
      done: isClear,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Conflict-Check Checklist"
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-slate-800 bg-slate-950 shadow-2xl">
        <div className="flex items-start justify-between border-b border-slate-800 px-6 py-5">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded bg-indigo-500/15 px-2 py-0.5 font-mono text-xs font-semibold text-indigo-300">
                {intake.matterNumber}
              </span>
              <span className="text-xs text-slate-400">{intake.practiceArea}</span>
            </div>
            <h2 className="mt-1.5 text-lg font-semibold text-white">
              Conflict-of-Interest Checklist &amp; Screening
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {intake.matterTitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-800 p-1.5 text-slate-400 transition hover:border-slate-700 hover:text-white"
            aria-label="Close drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* Status Banner */}
          {check ? (
            <div
              className={`rounded-xl border p-4 ${
                isClear
                  ? "border-emerald-500/30 bg-emerald-500/10"
                  : "border-rose-500/40 bg-rose-500/10"
              }`}
            >
              <div className="flex items-start gap-3">
                {isClear ? (
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                ) : (
                  <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p
                      className={`text-sm font-semibold ${
                        isClear ? "text-emerald-200" : "text-rose-200"
                      }`}
                    >
                      {check.status === "clear"
                        ? "Conflict Check Cleared — 0 Matches Found"
                        : check.status === "cleared_with_waiver"
                          ? "Cleared with Signed Partner Conflict Waiver"
                          : `Potential Conflict Detected (${check.matches.length} Match${check.matches.length > 1 ? "es" : ""})`}
                    </p>
                    <span className="inline-flex items-center gap-1 rounded-md border border-slate-700/80 bg-slate-900/80 px-2 py-0.5 font-mono text-[11px] text-slate-200">
                      <Receipt className="h-3 w-3 text-indigo-400" />
                      {check.receiptId}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-300">
                    Run by <span className="font-medium text-white">{check.runBy}</span> on{" "}
                    {new Date(check.runAt).toLocaleString()} · Screened{" "}
                    {check.databaseSizeChecked} firm records.
                  </p>
                  {check.waiverNotes && (
                    <p className="mt-2 rounded-lg border border-emerald-500/20 bg-slate-950/60 p-2.5 text-xs text-emerald-200">
                      <strong className="font-semibold">Partner Waiver ({check.waiverApprovedBy}):</strong>{" "}
                      {check.waiverNotes}
                    </p>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
                <div>
                  <p className="text-sm font-semibold text-amber-200">
                    Conflict Check Not Yet Run
                  </p>
                  <p className="mt-1 text-xs text-amber-100/80">
                    State Bar rules require screening both the prospective client and opposing party before sending an engagement agreement or collecting trust retainers.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Opposing Party Input & One-Click Execute */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <label
              htmlFor="conflict-opposing-party"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-400"
            >
              Opposing / Adverse Party to Screen
            </label>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input
                id="conflict-opposing-party"
                type="text"
                value={opposingPartyInput}
                onChange={(e) => setOpposingPartyInput(e.target.value)}
                placeholder="Enter opposing party, landlord, employer, or counterparty..."
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleRun}
                disabled={busyAction !== null}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-60"
              >
                {busyAction === "run" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <SearchCheck className="h-4 w-4" />
                )}
                <span>{check ? "Re-Run Conflict Check" : "Run Conflict Check"}</span>
              </button>
            </div>
            <p className="mt-2 text-[11px] text-slate-400">
              Screens active clients, closed matters, opposing parties, and related entities; writes an immutable timestamped AMOS OperationReceipt.
            </p>
          </div>

          {/* 4-Step Legal Checklist */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Bar Compliance Checklist
            </h3>
            <div className="mt-3 space-y-2.5">
              {checklistSteps.map((step, index) => (
                <div
                  key={step.label}
                  className="flex items-start gap-3 rounded-xl border border-slate-800/90 bg-slate-900/40 p-3.5"
                >
                  <div
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                      step.done
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {step.done ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : (
                      index + 1
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-100">{step.label}</p>
                    <p className="mt-0.5 text-xs text-slate-400">{step.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Potential Conflict Matches + Partner Waiver */}
          {check && check.matches.length > 0 && (
            <div className="space-y-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-rose-300">
                Matched Firm Records ({check.matches.length})
              </h3>
              {check.matches.map((match) => (
                <div
                  key={`${match.matterRef}-${match.matchedEntity}`}
                  className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-white">
                      {match.matchedEntity}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-rose-500/20 px-2 py-0.5 text-[11px] font-semibold uppercase text-rose-200">
                        {match.severity} severity
                      </span>
                      <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                        {match.matterRef}
                      </span>
                    </div>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                    {match.notes}
                  </p>
                </div>
              ))}

              {isFlagged && (
                <div className="rounded-xl border border-slate-700 bg-slate-900/70 p-4">
                  <h4 className="text-sm font-semibold text-white">
                    Partner Conflict Waiver Sign-Off (Model Rule 1.9)
                  </h4>
                  <p className="mt-1 text-xs text-slate-400">
                    Only a supervising partner may clear a flagged conflict by logging informed written consent or an ethical screen.
                  </p>
                  <div className="mt-3 space-y-3">
                    <div>
                      <label className="block text-xs text-slate-400">
                        Approving Partner
                      </label>
                      <input
                        type="text"
                        value={partnerName}
                        onChange={(e) => setPartnerName(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400">
                        Waiver &amp; Screening Basis
                      </label>
                      <textarea
                        rows={2}
                        value={waiverNotes}
                        onChange={(e) => setWaiverNotes(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleWaiver}
                      disabled={busyAction !== null}
                      className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-600/20 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-600/30 disabled:opacity-50"
                    >
                      {busyAction === "waiver" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="h-3.5 w-3.5" />
                      )}
                      Record Partner Conflict Waiver &amp; Clear
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 bg-slate-900/70 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white"
          >
            Close Checklist
          </button>
          <button
            type="button"
            onClick={handleQueue}
            disabled={busyAction !== null || isFlagged}
            title={
              isFlagged
                ? "Clear or waive the flagged conflict before queueing an engagement letter"
                : "Draft engagement letter into Partner Approval Queue"
            }
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyAction === "queue" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileSignature className="h-3.5 w-3.5" />
            )}
            <span>Queue Engagement Letter for Partner Approval</span>
          </button>
        </div>
      </div>
    </div>
  );
}
