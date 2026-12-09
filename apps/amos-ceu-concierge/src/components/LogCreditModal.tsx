"use client";

import { useState } from "react";
import { Award, CheckCircle2, X } from "lucide-react";
import type { LicenseWithMetrics } from "@/lib/types";

interface LogCreditModalProps {
  licenses: LicenseWithMetrics[];
  defaultLicenseId?: string;
  onClose: () => void;
  onSuccess: () => Promise<void>;
}

export default function LogCreditModal({
  licenses,
  defaultLicenseId,
  onClose,
  onSuccess,
}: LogCreditModalProps) {
  const [licenseId, setLicenseId] = useState(
    defaultLicenseId || licenses[0]?.id || ""
  );
  const [title, setTitle] = useState("");
  const [provider, setProvider] = useState("");
  const [accreditor, setAccreditor] = useState("");
  const [certificateNumber, setCertificateNumber] = useState("");
  const [completedDate, setCompletedDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [hours, setHours] = useState("2");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeLicense = licenses.find((l) => l.id === licenseId);

  function toggleTag(tagId: string) {
    setSelectedTags((prev) =>
      prev.includes(tagId) ? prev.filter((t) => t !== tagId) : [...prev, tagId]
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/licenses/credits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          licenseId,
          title,
          provider,
          accreditor: accreditor || undefined,
          certificateNumber: certificateNumber || undefined,
          completedDate,
          hours: Number(hours),
          topicTags: selectedTags.length > 0 ? selectedTags : ["general-elective"],
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to log CE certificate.");
      }
      await onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unexpected error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-xl rounded-2xl border border-slate-800 bg-[#0d1323] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-300">
              <Award className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">
                Log Completed CE Certificate
              </h2>
              <p className="text-xs text-slate-400">
                POST /api/licenses/credits &middot; Real-time gap &amp; audit recalculation
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-200">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
              Licensed Professional
            </label>
            <select
              value={licenseId}
              onChange={(e) => {
                setLicenseId(e.target.value);
                setSelectedTags([]);
              }}
              className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              required
            >
              {licenses.map((lic) => (
                <option key={lic.id} value={lic.id}>
                  {lic.holderName} &mdash; {lic.state} {lic.credentialTitle} ({lic.effectiveMissingHours}h gap)
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                Course / Certificate Title *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Texas Nursing Jurisprudence & Ethics Update"
                className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                Credit Hours *
              </label>
              <input
                type="number"
                step="0.5"
                min="0.5"
                max="100"
                required
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-slate-100 tabular-nums focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                CE Provider *
              </label>
              <input
                type="text"
                required
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                placeholder="e.g., Texas Nurses Association / NASBA"
                className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                Accreditor
              </label>
              <input
                type="text"
                value={accreditor}
                onChange={(e) => setAccreditor(e.target.value)}
                placeholder="e.g., ANCC, NASBA, FREC, TDLR"
                className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                Certificate Serial #
              </label>
              <input
                type="text"
                value={certificateNumber}
                onChange={(e) => setCertificateNumber(e.target.value)}
                placeholder="Auto-generated if blank"
                className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                Completion Date
              </label>
              <input
                type="date"
                value={completedDate}
                onChange={(e) => setCompletedDate(e.target.value)}
                className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          {activeLicense && activeLicense.topicGaps.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                  Apply Toward Mandatory Board Topics
                </span>
                <span className="text-[11px] text-slate-400">
                  Select all satisfied by this certificate
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {activeLicense.topicGaps.map((topic) => {
                  const active = selectedTags.includes(topic.id);
                  return (
                    <button
                      key={topic.id}
                      type="button"
                      onClick={() => toggleTag(topic.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all ${
                        active
                          ? "border-indigo-400 bg-indigo-500/20 text-indigo-100"
                          : topic.satisfied
                          ? "border-emerald-500/25 bg-emerald-500/5 text-emerald-300/80 hover:border-emerald-500/40"
                          : "border-amber-500/35 bg-amber-500/10 text-amber-200 hover:border-amber-400"
                      }`}
                    >
                      {active && <CheckCircle2 className="h-3.5 w-3.5 text-indigo-300" />}
                      <span>{topic.topic}</span>
                      <span className="opacity-75">
                        ({topic.satisfied ? "Met" : `-${topic.remainingHours}h`})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500 disabled:opacity-50 transition-colors"
            >
              {submitting ? "Verifying & Recalculating..." : "Verify & Log Credit"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
