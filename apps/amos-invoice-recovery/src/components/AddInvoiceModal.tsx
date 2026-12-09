"use client";

import { useState } from "react";
import { X, FilePlus2 } from "lucide-react";
import type { RecordType, TradeType } from "../lib/recovery-store.ts";

interface AddInvoiceModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    customerName: string;
    contactName: string;
    contactEmail: string;
    contactPhone: string;
    trade: TradeType;
    jobTitle: string;
    amountDollars: number;
    daysAging: number;
    recordType: RecordType;
  }) => Promise<void>;
}

export default function AddInvoiceModal({
  open,
  onClose,
  onSubmit,
}: AddInvoiceModalProps) {
  const [recordType, setRecordType] = useState<RecordType>("invoice");
  const [customerName, setCustomerName] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [trade, setTrade] = useState<TradeType>("roofing");
  const [jobTitle, setJobTitle] = useState("");
  const [amountDollars, setAmountDollars] = useState("12500");
  const [daysAging, setDaysAging] = useState("32");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const parsedAmount = Number(amountDollars);
    const parsedDays = Number(daysAging);
    if (!customerName.trim() || !contactName.trim() || !jobTitle.trim()) {
      setError("Please fill in customer name, contact name, and job scope.");
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError("Amount must be greater than $0.");
      return;
    }
    if (!Number.isFinite(parsedDays) || parsedDays < 1) {
      setError("Days aging must be at least 1.");
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        customerName: customerName.trim(),
        contactName: contactName.trim(),
        contactEmail: contactEmail.trim() || "accounts@customer.example.com",
        contactPhone: contactPhone.trim() || "+1-512-555-0199",
        trade,
        jobTitle: jobTitle.trim(),
        amountDollars: parsedAmount,
        daysAging: parsedDays,
        recordType,
      });
      setCustomerName("");
      setContactName("");
      setContactEmail("");
      setContactPhone("");
      setJobTitle("");
      setAmountDollars("12500");
      setDaysAging("32");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save record.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-invoice-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-[#0d1323] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-indigo-500/15 border border-indigo-400/25 flex items-center justify-center">
              <FilePlus2 className="h-4 w-4 text-indigo-400" />
            </div>
            <div>
              <h3 id="add-invoice-title" className="text-sm font-semibold text-white">
                Add Overdue Invoice or Stale Estimate
              </h3>
              <p className="text-xs text-slate-400">
                Auto-classifies aging bucket and generates a Stripe payment/approval link
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setRecordType("invoice")}
              className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                recordType === "invoice"
                  ? "border-indigo-500 bg-indigo-500/15 text-indigo-200"
                  : "border-slate-800 bg-slate-900/70 text-slate-400 hover:text-white"
              }`}
            >
              Overdue Invoice (15/30/60d+)
            </button>
            <button
              type="button"
              onClick={() => setRecordType("estimate")}
              className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                recordType === "estimate"
                  ? "border-indigo-500 bg-indigo-500/15 text-indigo-200"
                  : "border-slate-800 bg-slate-900/70 text-slate-400 hover:text-white"
              }`}
            >
              Stale Estimate (Unclosed Bid)
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Customer / Property *
              </label>
              <input
                type="text"
                required
                placeholder="e.g., Westgate Retail Center"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Primary Contact *
              </label>
              <input
                type="text"
                required
                placeholder="e.g., Jordan Alvarez"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Job Description / Scope *
            </label>
            <input
              type="text"
              required
              placeholder="e.g., Commercial TPO Tear-Off & Roof Drain Rework"
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Trade
              </label>
              <select
                value={trade}
                onChange={(e) => setTrade(e.target.value as TradeType)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              >
                <option value="roofing">Roofing</option>
                <option value="hvac">HVAC</option>
                <option value="plumbing">Plumbing</option>
                <option value="electrical">Electrical</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Amount (USD) *
              </label>
              <input
                type="number"
                min={50}
                step={50}
                required
                value={amountDollars}
                onChange={(e) => setAmountDollars(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white tabular-nums focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                {recordType === "estimate" ? "Days Unclosed *" : "Days Overdue *"}
              </label>
              <input
                type="number"
                min={1}
                max={365}
                required
                value={daysAging}
                onChange={(e) => setDaysAging(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white tabular-nums focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Contact Email
              </label>
              <input
                type="email"
                placeholder="billing@customer.com"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Contact Mobile (SMS)
              </label>
              <input
                type="tel"
                placeholder="+1-512-555-0199"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 px-4 py-2 text-xs font-medium text-white shadow-sm cursor-pointer"
            >
              {submitting ? "Adding..." : "Add to Recovery Desk"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
