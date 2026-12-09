"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCode2,
  FileText,
  Printer,
  ShieldCheck,
  X,
} from "lucide-react";
import type { RenewalBinder } from "@/lib/types";

interface RenewalBinderDrawerProps {
  binder: RenewalBinder;
  onClose: () => void;
}

export default function RenewalBinderDrawer({
  binder,
  onClose,
}: RenewalBinderDrawerProps) {
  const { license } = binder;

  function triggerDownload(content: string, filename: string, mimeType: string) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/80 backdrop-blur-sm">
      <div className="print-only-binder relative flex h-full w-full max-w-3xl flex-col border-l border-slate-800 bg-[#0b1120] shadow-2xl">
        {/* Top Action Bar (hidden when printing) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-[#0d1323] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-300">
              <FileText className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                Audit-Ready Renewal Binder
              </h2>
              <p className="text-xs font-mono text-slate-400">
                {binder.binderId} &middot; {binder.integrityHash}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                triggerDownload(
                  binder.markdown,
                  `${binder.binderId}.md`,
                  "text/markdown;charset=utf-8"
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors"
            >
              <Download className="h-3.5 w-3.5 text-indigo-300" />
              Markdown
            </button>
            <button
              type="button"
              onClick={() =>
                triggerDownload(
                  JSON.stringify(binder, null, 2),
                  `${binder.binderId}.json`,
                  "application/json;charset=utf-8"
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors"
            >
              <FileCode2 className="h-3.5 w-3.5 text-emerald-300" />
              JSON Packet
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Binder
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
              aria-label="Close binder"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable Document Content */}
        <div className="flex-1 overflow-y-auto p-6 sm:p-8 space-y-6">
          {/* Header Attestation Banner */}
          <div
            className={`rounded-2xl border p-5 ${
              binder.auditReady
                ? "border-emerald-500/35 bg-emerald-500/10"
                : "border-amber-500/35 bg-amber-500/10"
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                {binder.auditReady ? (
                  <ShieldCheck className="h-6 w-6 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="h-6 w-6 text-amber-400 shrink-0 mt-0.5" />
                )}
                <div>
                  <span
                    className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold tracking-wider uppercase ${
                      binder.auditReady
                        ? "bg-emerald-500/20 text-emerald-200"
                        : "bg-amber-500/20 text-amber-200"
                    }`}
                  >
                    {binder.auditReady
                      ? "AUDIT READY — COMPLIANT"
                      : "ACTION REQUIRED — CE GAP OPEN"}
                  </span>
                  <h3 className="mt-1.5 text-xl font-bold text-white">
                    {license.holderName}
                  </h3>
                  <p className="text-sm text-slate-300">
                    {license.state} {license.credentialTitle} &middot; {license.boardName}
                  </p>
                </div>
              </div>
              <div className="text-right font-mono text-xs text-slate-300">
                <div>License #: {license.licenseNumber}</div>
                <div>Expires: {license.expirationDate}</div>
                <div>Board Fee: ${license.renewalFeeUsd}</div>
              </div>
            </div>
          </div>

          {/* Summary Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">
                Verified Hours
              </div>
              <div className="mt-1 text-xl font-bold text-white tabular-nums">
                {license.completedTotalHours} / {license.requiredTotalHours}h
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">
                Missing Hours
              </div>
              <div
                className={`mt-1 text-xl font-bold tabular-nums ${
                  license.effectiveMissingHours > 0 ? "text-amber-300" : "text-emerald-300"
                }`}
              >
                {license.effectiveMissingHours}h
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">
                Renewal Window
              </div>
              <div
                className={`mt-1 text-xl font-bold tabular-nums ${
                  license.daysUntilExpiration < 0
                    ? "text-rose-300"
                    : license.daysUntilExpiration <= 60
                    ? "text-amber-300"
                    : "text-slate-100"
                }`}
              >
                {license.daysUntilExpiration < 0
                  ? `${Math.abs(license.daysUntilExpiration)}d late`
                  : `${license.daysUntilExpiration}d left`}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">
                Integrity Receipt
              </div>
              <div className="mt-1 text-sm font-mono font-semibold text-indigo-300 truncate">
                {binder.integrityHash}
              </div>
            </div>
          </div>

          {/* Mandatory Specialty & Ethics Checklist */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
              Mandatory State Ethics &amp; Specialty Topic Verification
            </h4>
            {license.topicGaps.length === 0 ? (
              <p className="text-sm text-slate-400">
                No specialty sub-topic restrictions recorded for this cycle.
              </p>
            ) : (
              <div className="space-y-2.5">
                {license.topicGaps.map((topic) => (
                  <div
                    key={topic.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-slate-950/60 px-4 py-3"
                  >
                    <div className="flex items-start gap-2.5">
                      {topic.satisfied ? (
                        <CheckCircle2 className="h-4.5 w-4.5 text-emerald-400 mt-0.5 shrink-0" />
                      ) : (
                        <AlertTriangle className="h-4.5 w-4.5 text-amber-400 mt-0.5 shrink-0" />
                      )}
                      <div>
                        <div className="text-sm font-medium text-white">
                          {topic.topic}
                        </div>
                        <div className="text-xs text-slate-400">
                          {topic.description}
                        </div>
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          topic.satisfied
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-amber-500/15 text-amber-200"
                        }`}
                      >
                        {topic.completedHours} / {topic.requiredHours}h{" "}
                        {topic.satisfied ? "Satisfied" : `(Missing ${topic.remainingHours}h)`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Verified Certificate Ledger */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
              Verified Certificate Ledger ({license.credits.length} Certificates)
            </h4>
            {license.credits.length === 0 ? (
              <p className="text-sm text-slate-400">
                No certificates logged for the current cycle yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 uppercase tracking-wider">
                      <th className="pb-2 pr-3">Date</th>
                      <th className="pb-2 pr-3">Course Title</th>
                      <th className="pb-2 pr-3">Provider / Accreditor</th>
                      <th className="pb-2 pr-3">Cert #</th>
                      <th className="pb-2 text-right">Hours</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {license.credits.map((credit) => (
                      <tr key={credit.id}>
                        <td className="py-2.5 pr-3 font-mono text-slate-300 whitespace-nowrap">
                          {credit.completedDate}
                        </td>
                        <td className="py-2.5 pr-3 font-medium text-white">
                          {credit.title}
                        </td>
                        <td className="py-2.5 pr-3 text-slate-300">
                          <div>{credit.provider}</div>
                          <div className="text-[11px] text-slate-400">
                            {credit.accreditor}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-indigo-300 whitespace-nowrap">
                          {credit.certificateNumber}
                        </td>
                        <td className="py-2.5 text-right font-semibold text-white tabular-nums">
                          {credit.hours.toFixed(1)}h
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Recommended Next Steps & Footer Attestation */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2.5">
              Audit Attestation &amp; Recommended Next Steps
            </h4>
            <ul className="space-y-1.5 text-sm text-slate-200 list-disc pl-5">
              {binder.recommendedNextSteps.map((step, idx) => (
                <li key={idx}>{step}</li>
              ))}
            </ul>
            <div className="mt-4 pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
              <span>Generated: {new Date(binder.generatedAt).toLocaleString()}</span>
              <span>AMOS CEU &amp; License Renewal Concierge &middot; Receipt {binder.integrityHash}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
