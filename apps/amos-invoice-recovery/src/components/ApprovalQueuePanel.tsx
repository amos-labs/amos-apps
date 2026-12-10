"use client";

import { useState } from "react";
import {
  ShieldAlert,
  Send,
  Pencil,
  XCircle,
  CheckCircle2,
  Mail,
  MessageSquare,
  FileCheck2,
  Lock,
  Save,
  Clock,
} from "lucide-react";
import type { AuditReceipt, RecoveryNudge } from "../lib/recovery-store.ts";
import { formatCurrency, formatTimestamp } from "../lib/format.ts";

interface ApprovalQueuePanelProps {
  nudges: RecoveryNudge[];
  receipts: AuditReceipt[];
  busyId: string | null;
  onApprove: (nudgeId: string, edited?: { subject?: string; body?: string }) => Promise<void>;
  onEdit: (nudgeId: string, updates: { subject: string; body: string }) => Promise<void>;
  onReject: (nudgeId: string, reason: string) => Promise<void>;
}

const TONE_LABELS: Record<RecoveryNudge["tone"], { label: string; style: string }> = {
  polite_15d: {
    label: "15d Polite Check-In",
    style: "bg-sky-500/15 text-sky-300 border-sky-400/30",
  },
  firm_30d: {
    label: "30d Payment Link",
    style: "bg-amber-500/15 text-amber-300 border-amber-400/30",
  },
  escalation_60d: {
    label: "60d+ Owner Escalation",
    style: "bg-rose-500/15 text-rose-300 border-rose-400/30",
  },
  estimate_followup: {
    label: "Estimate Follow-Up",
    style: "bg-violet-500/15 text-violet-300 border-violet-400/30",
  },
};

const ACTION_BADGE: Record<AuditReceipt["action"], { label: string; style: string }> = {
  invoice_created: {
    label: "RECORD ADDED",
    style: "bg-slate-700/70 text-slate-200 border-slate-600",
  },
  nudge_drafted: {
    label: "QUEUED FOR APPROVAL",
    style: "bg-indigo-500/15 text-indigo-300 border-indigo-400/30",
  },
  nudge_edited: {
    label: "OWNER EDITED",
    style: "bg-sky-500/15 text-sky-300 border-sky-400/30",
  },
  nudge_approved_dispatched: {
    label: "APPROVED & SENT",
    style: "bg-emerald-500/15 text-emerald-300 border-emerald-400/30",
  },
  nudge_rejected: {
    label: "REJECTED",
    style: "bg-rose-500/15 text-rose-300 border-rose-400/30",
  },
  invoice_recovered: {
    label: "CASH RECOVERED",
    style: "bg-emerald-500/20 text-emerald-200 border-emerald-400/40",
  },
};

export default function ApprovalQueuePanel({
  nudges,
  receipts,
  busyId,
  onApprove,
  onEdit,
  onReject,
}: ApprovalQueuePanelProps) {
  const [activeTab, setActiveTab] = useState<"queue" | "history" | "receipts">("queue");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftSubject, setDraftSubject] = useState("");
  const [draftBody, setDraftBody] = useState("");

  const pendingNudges = nudges.filter((n) => n.status === "pending_approval");
  const processedNudges = nudges.filter((n) => n.status !== "pending_approval");

  function startEditing(nudge: RecoveryNudge) {
    setEditingId(nudge.id);
    setDraftSubject(nudge.subject);
    setDraftBody(nudge.body);
  }

  async function saveEdit(nudgeId: string) {
    await onEdit(nudgeId, { subject: draftSubject, body: draftBody });
    setEditingId(null);
  }

  return (
    <section
      id="approval-queue"
      aria-label="Owner Approval Queue and Receipt Log"
      className="rounded-2xl border border-slate-800 bg-[#0d1323] shadow-xl shadow-black/25 overflow-hidden flex flex-col"
    >
      <div className="border-b border-slate-800 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center shrink-0">
            <ShieldAlert className="h-4 w-4 text-amber-300" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-white">
                Owner Approval Queue &amp; Receipt Log
              </h2>
              {pendingNudges.length > 0 && (
                <span className="inline-flex items-center rounded-full bg-amber-500/20 border border-amber-400/35 px-2 py-0.5 text-[11px] font-semibold text-amber-200 tabular-nums">
                  {pendingNudges.length} waiting
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              AI drafts reminders; zero SMS/emails send without your approval. Every decision emits a SHA-256 receipt.
            </p>
          </div>
        </div>

        <div className="inline-flex rounded-lg border border-slate-800 bg-slate-900/90 p-1 text-xs self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setActiveTab("queue")}
            className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
              activeTab === "queue"
                ? "bg-indigo-600 text-white"
                : "text-slate-400 hover:text-white"
            }`}
          >
            Pending ({pendingNudges.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("history")}
            className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
              activeTab === "history"
                ? "bg-indigo-600 text-white"
                : "text-slate-400 hover:text-white"
            }`}
          >
            Dispatched ({processedNudges.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("receipts")}
            className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
              activeTab === "receipts"
                ? "bg-indigo-600 text-white"
                : "text-slate-400 hover:text-white"
            }`}
          >
            Receipts ({receipts.length})
          </button>
        </div>
      </div>

      <div className="p-5 space-y-4">
        {activeTab === "queue" && (
          <>
            {pendingNudges.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-700/80 bg-slate-900/40 p-8 text-center">
                <CheckCircle2 className="h-8 w-8 text-emerald-400 mx-auto mb-2.5" />
                <p className="text-sm font-medium text-white">
                  Approval queue is clear
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  Click &ldquo;Draft Recovery Nudge&rdquo; on any overdue invoice or stale estimate above to stage an SMS or email draft here.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {pendingNudges.map((nudge) => {
                  const toneMeta = TONE_LABELS[nudge.tone];
                  const isEditing = editingId === nudge.id;
                  const isBusy = busyId === nudge.id;

                  return (
                    <article
                      key={nudge.id}
                      className="rounded-xl border border-slate-700/80 bg-[#11192e] p-4 flex flex-col justify-between gap-3.5"
                    >
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs text-indigo-300 font-semibold">
                                {nudge.invoiceId}
                              </span>
                              <span className="text-sm font-semibold text-white">
                                {nudge.customerName}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-xs text-slate-400 mt-0.5">
                              {nudge.channel === "sms" ? (
                                <MessageSquare className="h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <Mail className="h-3.5 w-3.5 text-sky-400" />
                              )}
                              <span className="uppercase font-medium text-slate-300">
                                {nudge.channel}
                              </span>
                              <span>to {nudge.recipient}</span>
                            </div>
                          </div>

                          <div className="flex flex-col items-end gap-1">
                            <span className="text-sm font-bold text-white tabular-nums">
                              {formatCurrency(nudge.amountCents)}
                            </span>
                            <span
                              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${toneMeta.style}`}
                            >
                              {toneMeta.label}
                            </span>
                          </div>
                        </div>

                        {isEditing ? (
                          <div className="space-y-2.5">
                            <div>
                              <label className="block text-[11px] text-slate-400 mb-1">
                                Subject / Header
                              </label>
                              <input
                                type="text"
                                value={draftSubject}
                                onChange={(e) => setDraftSubject(e.target.value)}
                                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-400 mb-1">
                                Message Copy
                              </label>
                              <textarea
                                rows={5}
                                value={draftBody}
                                onChange={(e) => setDraftBody(e.target.value)}
                                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 leading-relaxed focus:border-indigo-500 focus:outline-none"
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-3 space-y-1.5">
                            <div className="text-xs font-medium text-slate-200">
                              {nudge.subject}
                            </div>
                            <p className="text-xs text-slate-300 whitespace-pre-line leading-relaxed">
                              {nudge.body}
                            </p>
                          </div>
                        )}
                      </div>

                      <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                          <Lock className="h-3 w-3 text-amber-400" />
                          Drafted by <span className="font-mono text-slate-300">{nudge.draftedBy}</span>
                        </span>

                        <div className="flex items-center gap-2">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => saveEdit(nudge.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                              >
                                <Save className="h-3.5 w-3.5" />
                                Save Draft
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={async () => {
                                  await onApprove(nudge.id, {
                                    subject: draftSubject,
                                    body: draftBody,
                                  });
                                  setEditingId(null);
                                }}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                              >
                                <Send className="h-3.5 w-3.5" />
                                Approve Edited &amp; Dispatch
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => startEditing(nudge)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 hover:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-300 cursor-pointer"
                              >
                                <Pencil className="h-3 w-3" />
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  onReject(nudge.id, "Held by shop owner after review")
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-2.5 py-1.5 text-xs text-rose-300 cursor-pointer"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Reject
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => onApprove(nudge.id)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white shadow-sm shadow-emerald-600/25 cursor-pointer"
                              >
                                <Send className="h-3.5 w-3.5" />
                                {isBusy ? "Sending..." : "Approve & Dispatch"}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}

        {activeTab === "history" && (
          <div className="space-y-2.5">
            {processedNudges.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">
                No dispatched or rejected nudges yet.
              </p>
            ) : (
              processedNudges.map((nudge) => (
                <div
                  key={nudge.id}
                  className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-indigo-300">
                        {nudge.invoiceId}
                      </span>
                      <span className="text-sm font-medium text-white">
                        {nudge.customerName}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          nudge.status === "dispatched"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : nudge.status === "rejected"
                              ? "bg-rose-500/15 text-rose-300"
                              : "bg-slate-700 text-slate-300"
                        }`}
                      >
                        {nudge.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 truncate">
                      {nudge.channel.toUpperCase()} → {nudge.recipient} · {nudge.subject}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 text-xs text-slate-400 shrink-0">
                    {nudge.receiptHash && (
                      <span className="font-mono text-[11px] text-emerald-300/90 bg-emerald-500/10 border border-emerald-500/20 rounded px-2 py-0.5">
                        {nudge.receiptHash}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock className="h-3 w-3" />
                      {formatTimestamp(nudge.updatedAt)}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === "receipts" && (
          <div className="space-y-2">
            {receipts.map((receipt) => {
              const badge = ACTION_BADGE[receipt.action] ?? {
                label: receipt.action,
                style: "bg-slate-700/70 text-slate-200 border-slate-600",
              };
              return (
                <div
                  key={receipt.id}
                  className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-2.5"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <FileCheck2 className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
                      <span
                        className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide ${badge.style}`}
                      >
                        {badge.label}
                      </span>
                      <span className="font-mono text-xs text-slate-300">
                        {receipt.invoiceId}
                      </span>
                      <span className="text-xs text-slate-500">
                        by <span className="text-slate-300">{receipt.actor}</span>
                      </span>
                    </div>
                    <p className="text-xs text-slate-200">{receipt.summary}</p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <span
                      title="Immutable SHA-256 Receipt Digest"
                      className="font-mono text-[11px] text-indigo-300 bg-indigo-500/10 border border-indigo-400/25 rounded px-2 py-0.5"
                    >
                      {receipt.hash}
                    </span>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {formatTimestamp(receipt.timestamp)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
