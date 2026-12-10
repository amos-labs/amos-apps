"use client";

import { useState } from "react";
import { Loader2, Plus, X } from "lucide-react";
import type { PracticeArea, Urgency } from "../lib/store.ts";

interface NewIntakeModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => Promise<void>;
}

const PRACTICE_AREAS: PracticeArea[] = [
  "Commercial Litigation",
  "Real Estate & Leasing",
  "Estate Planning",
  "Employment Defense",
  "Corporate & Formation",
  "Intellectual Property",
];

export function NewIntakeModal({ open, onClose, onCreated }: NewIntakeModalProps) {
  const [clientName, setClientName] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [practiceArea, setPracticeArea] = useState<PracticeArea>("Commercial Litigation");
  const [matterTitle, setMatterTitle] = useState("");
  const [opposingParty, setOpposingParty] = useState("");
  const [urgency, setUrgency] = useState<Urgency>("high");
  const [retainerUsd, setRetainerUsd] = useState("6500");
  const [summary, setSummary] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const parsedUsd = Number(retainerUsd);
      const res = await fetch("/api/intakes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientName,
          clientEmail,
          companyName: companyName || undefined,
          practiceArea,
          matterTitle: matterTitle || undefined,
          opposingParty: opposingParty || undefined,
          urgency,
          estimatedRetainerCents:
            Number.isFinite(parsedUsd) && parsedUsd > 0
              ? Math.round(parsedUsd * 100)
              : undefined,
          summary,
          source: "phone_intake",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        const errMsg =
          typeof data.error === "string"
            ? data.error
            : data.error?.message || "Could not create intake";
        throw new Error(errMsg);
      }
      setClientName("");
      setClientEmail("");
      setCompanyName("");
      setMatterTitle("");
      setOpposingParty("");
      setSummary("");
      await onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save intake");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Log New Intake"
    >
      <div className="w-full max-w-xl rounded-2xl border border-slate-800 bg-slate-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-white">
              Log Phone or Referral Intake
            </h2>
            <p className="text-xs text-slate-400">
              Adds directly to the firm triage board and issues an intake receipt.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-800 p-1.5 text-slate-400 hover:text-white"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Client Full Name *
              </label>
              <input
                required
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="Jordan Ellis"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Client Email *
              </label>
              <input
                required
                type="email"
                value={clientEmail}
                onChange={(e) => setClientEmail(e.target.value)}
                placeholder="jellis@meridianbio.com"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Company / Organization
              </label>
              <input
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Meridian BioLabs LLC"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Practice Area *
              </label>
              <select
                value={practiceArea}
                onChange={(e) => setPracticeArea(e.target.value as PracticeArea)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              >
                {PRACTICE_AREAS.map((area) => (
                  <option key={area} value={area}>
                    {area}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-1">
              <label className="block text-xs font-medium text-slate-300">
                Urgency
              </label>
              <select
                value={urgency}
                onChange={(e) => setUrgency(e.target.value as Urgency)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              >
                <option value="standard">Standard</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
            <div className="sm:col-span-1">
              <label className="block text-xs font-medium text-slate-300">
                Est. Retainer (USD)
              </label>
              <input
                type="number"
                min={500}
                step={100}
                value={retainerUsd}
                onChange={(e) => setRetainerUsd(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-1">
              <label className="block text-xs font-medium text-slate-300">
                Opposing Party
              </label>
              <input
                value={opposingParty}
                onChange={(e) => setOpposingParty(e.target.value)}
                placeholder="For conflict check"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Matter Title
            </label>
            <input
              value={matterTitle}
              onChange={(e) => setMatterTitle(e.target.value)}
              placeholder="e.g., Commercial Supply Contract Breach & Demand Letter"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Matter Summary *
            </label>
            <textarea
              required
              rows={3}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Key facts, deadlines, opposing counsel if known..."
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              Add to Triage Board
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
