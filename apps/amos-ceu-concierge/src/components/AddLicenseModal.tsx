"use client";

import { useState } from "react";
import { PlusCircle, X } from "lucide-react";
import { PROFESSIONS, type Profession } from "@/lib/types";

interface AddLicenseModalProps {
  onClose: () => void;
  onSuccess: () => Promise<void>;
}

const PROFESSION_PRESETS: Record<
  Profession,
  {
    credentialTitle: string;
    boardName: string;
    requiredTotalHours: string;
    mandatoryTopic: string;
    mandatoryHours: string;
    renewalFeeUsd: string;
  }
> = {
  Nursing: {
    credentialTitle: "Registered Nurse (RN)",
    boardName: "Texas Board of Nursing (BON)",
    requiredTotalHours: "20",
    mandatoryTopic: "Nursing Jurisprudence & Ethics",
    mandatoryHours: "2",
    renewalFeeUsd: "73",
  },
  CPA: {
    credentialTitle: "Certified Public Accountant (CPA)",
    boardName: "State Board of Accountancy",
    requiredTotalHours: "40",
    mandatoryTopic: "Board-Approved CPA Ethics",
    mandatoryHours: "4",
    renewalFeeUsd: "180",
  },
  "Real Estate": {
    credentialTitle: "Licensed Real Estate Salesperson",
    boardName: "State Real Estate Commission",
    requiredTotalHours: "14",
    mandatoryTopic: "Core Law & Fair Housing Ethics",
    mandatoryHours: "3",
    renewalFeeUsd: "75",
  },
  Insurance: {
    credentialTitle: "Life & Health Insurance Producer",
    boardName: "State Department of Insurance",
    requiredTotalHours: "24",
    mandatoryTopic: "Insurance Ethics",
    mandatoryHours: "3",
    renewalFeeUsd: "150",
  },
  Trades: {
    credentialTitle: "Master Electrician / HVAC Contractor",
    boardName: "Dept. of Licensing & Regulation",
    requiredTotalHours: "8",
    mandatoryTopic: "Code Compliance & Workplace Safety",
    mandatoryHours: "4",
    renewalFeeUsd: "65",
  },
};

export default function AddLicenseModal({ onClose, onSuccess }: AddLicenseModalProps) {
  const [profession, setProfession] = useState<Profession>("Nursing");
  const [holderName, setHolderName] = useState("");
  const [holderEmail, setHolderEmail] = useState("");
  const [organization, setOrganization] = useState("");
  const [state, setState] = useState("TX");
  const [credentialTitle, setCredentialTitle] = useState(
    PROFESSION_PRESETS.Nursing.credentialTitle
  );
  const [boardName, setBoardName] = useState(PROFESSION_PRESETS.Nursing.boardName);
  const [licenseNumber, setLicenseNumber] = useState("");
  const [expirationDate, setExpirationDate] = useState(() =>
    new Date(Date.now() + 1000 * 60 * 60 * 24 * 45).toISOString().slice(0, 10)
  );
  const [requiredTotalHours, setRequiredTotalHours] = useState(
    PROFESSION_PRESETS.Nursing.requiredTotalHours
  );
  const [mandatoryTopic, setMandatoryTopic] = useState(
    PROFESSION_PRESETS.Nursing.mandatoryTopic
  );
  const [mandatoryHours, setMandatoryHours] = useState(
    PROFESSION_PRESETS.Nursing.mandatoryHours
  );
  const [renewalFeeUsd, setRenewalFeeUsd] = useState(
    PROFESSION_PRESETS.Nursing.renewalFeeUsd
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleProfessionChange(next: Profession) {
    setProfession(next);
    const preset = PROFESSION_PRESETS[next];
    setCredentialTitle(preset.credentialTitle);
    setBoardName(preset.boardName);
    setRequiredTotalHours(preset.requiredTotalHours);
    setMandatoryTopic(preset.mandatoryTopic);
    setMandatoryHours(preset.mandatoryHours);
    setRenewalFeeUsd(preset.renewalFeeUsd);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const mandatoryTopics =
        mandatoryTopic.trim() && Number(mandatoryHours) > 0
          ? [
              {
                topic: mandatoryTopic.trim(),
                requiredHours: Number(mandatoryHours),
              },
            ]
          : [];

      const res = await fetch("/api/licenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          holderName,
          holderEmail,
          organization: organization || "Independent Practice",
          profession,
          credentialTitle,
          state,
          boardName,
          licenseNumber,
          expirationDate,
          requiredTotalHours: Number(requiredTotalHours),
          renewalFeeUsd: Number(renewalFeeUsd),
          mandatoryTopics,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to add license.");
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
      <div className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-[#0d1323] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
              <PlusCircle className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">
                Enroll Professional License
              </h2>
              <p className="text-xs text-slate-400">
                POST /api/licenses &middot; Adds automated gap tracking &amp; renewal monitoring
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
              Profession Category
            </label>
            <div className="flex flex-wrap gap-2">
              {PROFESSIONS.map((prof) => (
                <button
                  key={prof}
                  type="button"
                  onClick={() => handleProfessionChange(prof)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    profession === prof
                      ? "border-indigo-400 bg-indigo-500/20 text-indigo-100"
                      : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600"
                  }`}
                >
                  {prof}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                License Holder Name *
              </label>
              <input
                type="text"
                required
                value={holderName}
                onChange={(e) => setHolderName(e.target.value)}
                placeholder="e.g., Jordan Reyes, RN"
                className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                Work Email *
              </label>
              <input
                type="email"
                required
                value={holderEmail}
                onChange={(e) => setHolderEmail(e.target.value)}
                placeholder="jordan.reyes@clinic.example"
                className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                Clinic / Firm / Practice
              </label>
              <input
                type="text"
                value={organization}
                onChange={(e) => setOrganization(e.target.value)}
                placeholder="e.g., Metro Surgical Associates"
                className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                State (2-Letter) *
              </label>
              <input
                type="text"
                required
                maxLength={2}
                value={state}
                onChange={(e) => setState(e.target.value.toUpperCase())}
                placeholder="TX"
                className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-slate-100 uppercase focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                Credential Title *
              </label>
              <input
                type="text"
                required
                value={credentialTitle}
                onChange={(e) => setCredentialTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                Licensing Board *
              </label>
              <input
                type="text"
                required
                value={boardName}
                onChange={(e) => setBoardName(e.target.value)}
                className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                License Number *
              </label>
              <input
                type="text"
                required
                value={licenseNumber}
                onChange={(e) => setLicenseNumber(e.target.value)}
                placeholder="e.g., TX-RN-774921"
                className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                Expiration Date *
              </label>
              <input
                type="date"
                required
                value={expirationDate}
                onChange={(e) => setExpirationDate(e.target.value)}
                className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                Required CE Hours *
              </label>
              <input
                type="number"
                min="1"
                max="200"
                required
                value={requiredTotalHours}
                onChange={(e) => setRequiredTotalHours(e.target.value)}
                className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-slate-100 tabular-nums focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium uppercase tracking-wider text-indigo-300 mb-1.5">
                Mandatory Ethics / Specialty Topic
              </label>
              <input
                type="text"
                value={mandatoryTopic}
                onChange={(e) => setMandatoryTopic(e.target.value)}
                placeholder="e.g., Nursing Jurisprudence & Ethics"
                className="w-full rounded-xl border border-slate-700/80 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium uppercase tracking-wider text-indigo-300 mb-1.5">
                  Topic Hrs
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={mandatoryHours}
                  onChange={(e) => setMandatoryHours(e.target.value)}
                  className="w-full rounded-xl border border-slate-700/80 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 tabular-nums focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                  Fee ($)
                </label>
                <input
                  type="number"
                  min="0"
                  value={renewalFeeUsd}
                  onChange={(e) => setRenewalFeeUsd(e.target.value)}
                  className="w-full rounded-xl border border-slate-700/80 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 tabular-nums focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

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
              className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white shadow-lg shadow-emerald-600/20 hover:bg-emerald-500 disabled:opacity-50 transition-colors"
            >
              {submitting ? "Enrolling..." : "Enroll License"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
