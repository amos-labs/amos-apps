"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Loader2,
  Lock,
  Receipt,
  Scale,
  ShieldCheck,
} from "lucide-react";
import type { IntakeRecord, OperationReceipt, PracticeArea, Urgency } from "../lib/store.ts";
import { AppHeader } from "./AppHeader.tsx";

interface PublicIntakePortalProps {
  stripeCheckoutUrl: string;
  retainerPreview?: {
    matter: string;
    retainerUsd: string;
  } | null;
}

const PRACTICE_AREAS: PracticeArea[] = [
  "Commercial Litigation",
  "Real Estate & Leasing",
  "Estate Planning",
  "Employment Defense",
  "Corporate & Formation",
  "Intellectual Property",
];

export function PublicIntakePortal({
  stripeCheckoutUrl,
  retainerPreview = null,
}: PublicIntakePortalProps) {
  const [clientName, setClientName] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [practiceArea, setPracticeArea] = useState<PracticeArea>("Real Estate & Leasing");
  const [opposingParty, setOpposingParty] = useState("");
  const [urgency, setUrgency] = useState<Urgency>("high");
  const [summary, setSummary] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{
    intake: IntakeRecord;
    receipt: OperationReceipt;
  } | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/intakes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientName,
          clientEmail,
          companyName: companyName || undefined,
          clientPhone: clientPhone || undefined,
          practiceArea,
          opposingParty: opposingParty || "None / Non-Adversarial",
          urgency,
          summary,
          source: "public_portal",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        const errMsg =
          typeof data.error === "string"
            ? data.error
            : data.error?.message || "Unable to submit intake request";
        throw new Error(errMsg);
      }
      setConfirmation({
        intake: data.intake,
        receipt: data.receipt,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Submission failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader activePath="/intake" stripeCheckoutUrl={stripeCheckoutUrl} />

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-6 flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 transition hover:text-indigo-300"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Firm Triage Dashboard
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-medium text-emerald-300">
            <Lock className="h-3 w-3" />
            Confidential Prospective Client Portal
          </span>
        </div>

        {retainerPreview && (
          <div className="mb-6 rounded-2xl border border-indigo-500/40 bg-indigo-950/40 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-mono text-xs font-semibold text-indigo-300">
                  CLIENT IOLTA TRUST RETAINER PORTAL · {retainerPreview.matter}
                </p>
                <h2 className="mt-1 text-base font-bold text-white">
                  Trust Retainer Deposit: ${Number(retainerPreview.retainerUsd || 0).toLocaleString("en-US")}
                </h2>
                <p className="mt-1 text-xs text-slate-300">
                  Sandbox preview of Vanguard &amp; Sterling LLP&apos;s dedicated client trust retainer checkout (isolated from the firm&apos;s AMOS SaaS subscription). Configure <code className="text-indigo-200">NEXT_PUBLIC_FIRM_RETAINER_CHECKOUT_URL</code> to connect your firm&apos;s live Stripe Connect IOLTA link.
                </p>
              </div>
              <span className="rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200">
                Client Retainer Link Verified
              </span>
            </div>
          </div>
        )}

        {!confirmation ? (
          <div className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-900/75 shadow-2xl">
            {/* Firm Banner */}
            <div className="border-b border-slate-800 bg-gradient-to-r from-indigo-950/70 via-slate-900 to-slate-950 px-6 py-7 sm:px-8">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-indigo-400/30 bg-indigo-500/15 text-indigo-300">
                  <Scale className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                    Vanguard &amp; Sterling LLP · New Matter Inquiry
                  </p>
                  <h1 className="text-xl font-bold text-white sm:text-2xl">
                    Prospective Client Intake &amp; Conflict Screening
                  </h1>
                </div>
              </div>
              <p className="mt-3 max-w-2xl text-xs leading-relaxed text-slate-300">
                Submit your matter details below. Your inquiry is routed straight to the supervising practice partner for mandatory Bar conflict-of-interest screening and engagement agreement preparation.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5 px-6 py-7 sm:px-8">
              {error && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
                  {error}
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="intake-name"
                    className="block text-xs font-semibold text-slate-200"
                  >
                    Full Name *
                  </label>
                  <input
                    id="intake-name"
                    required
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    placeholder="Alex Rivera"
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="intake-email"
                    className="block text-xs font-semibold text-slate-200"
                  >
                    Email Address *
                  </label>
                  <input
                    id="intake-email"
                    required
                    type="email"
                    value={clientEmail}
                    onChange={(e) => setClientEmail(e.target.value)}
                    placeholder="alex@brightpathstudio.com"
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="intake-company"
                    className="block text-xs font-semibold text-slate-200"
                  >
                    Company / Entity (Optional)
                  </label>
                  <input
                    id="intake-company"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="Brightpath Design Studio LLC"
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="intake-phone"
                    className="block text-xs font-semibold text-slate-200"
                  >
                    Phone Number (Optional)
                  </label>
                  <input
                    id="intake-phone"
                    value={clientPhone}
                    onChange={(e) => setClientPhone(e.target.value)}
                    placeholder="(415) 555-0194"
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="intake-area"
                    className="block text-xs font-semibold text-slate-200"
                  >
                    Practice Area *
                  </label>
                  <select
                    id="intake-area"
                    value={practiceArea}
                    onChange={(e) => setPracticeArea(e.target.value as PracticeArea)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
                  >
                    {PRACTICE_AREAS.map((area) => (
                      <option key={area} value={area}>
                        {area}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="intake-urgency"
                    className="block text-xs font-semibold text-slate-200"
                  >
                    Matter Urgency *
                  </label>
                  <select
                    id="intake-urgency"
                    value={urgency}
                    onChange={(e) => setUrgency(e.target.value as Urgency)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="standard">Standard (Response within 1–2 business days)</option>
                    <option value="high">High (Active deadline within 14 days)</option>
                    <option value="urgent">Urgent (Court filing / notice deadline &lt; 7 days)</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="intake-opposing"
                  className="block text-xs font-semibold text-slate-200"
                >
                  Opposing Party / Counterparty Name (For Mandatory Conflict Check)
                </label>
                <input
                  id="intake-opposing"
                  value={opposingParty}
                  onChange={(e) => setOpposingParty(e.target.value)}
                  placeholder="e.g., Pacific Coast Development Corp or 'None' for estate planning"
                  className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-400">
                  Used strictly to verify that our firm does not represent an adverse party before reviewing privileged details.
                </p>
              </div>

              <div>
                <label
                  htmlFor="intake-summary"
                  className="block text-xs font-semibold text-slate-200"
                >
                  Brief Matter Summary *
                </label>
                <textarea
                  id="intake-summary"
                  required
                  rows={4}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Briefly describe your legal issue, key dates or deadlines, and the outcome you are seeking..."
                  className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-[11px] leading-relaxed text-slate-400">
                <strong className="text-slate-200">Notice:</strong> Submitting this intake form does not create an attorney-client relationship. Representation begins only after our conflict check clears, a partner approves and delivers an engagement letter, and any required trust retainer is received.
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <span className="text-xs text-slate-400">
                  Powered by AMOS Law Firm Intake &amp; Matter Desk
                </span>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-950/70 transition hover:bg-indigo-500 disabled:opacity-60"
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-4 w-4" />
                  )}
                  <span>Submit Confidential Intake</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </form>
          </div>
        ) : (
          /* Confirmation + Stripe Retainer Link Step */
          <div className="overflow-hidden rounded-3xl border border-emerald-500/30 bg-slate-900/85 shadow-2xl">
            <div className="border-b border-slate-800 bg-emerald-500/10 px-6 py-7 sm:px-8">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-7 w-7 shrink-0 text-emerald-400" />
                <div>
                  <span className="font-mono text-xs font-semibold text-emerald-300">
                    INTAKE LOGGED · {confirmation.intake.matterNumber}
                  </span>
                  <h1 className="mt-1 text-2xl font-bold text-white">
                    Intake Received &amp; Queued for Conflict Screening
                  </h1>
                  <p className="mt-1.5 text-sm text-slate-300">
                    Thank you, <strong>{confirmation.intake.clientName}</strong>. Your inquiry has been added directly to{" "}
                    <strong>{confirmation.intake.assignedAttorney}</strong>&apos;s live triage board.
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-6 px-6 py-7 sm:px-8">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4">
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">
                    Matter Reference
                  </p>
                  <p className="mt-1 font-mono text-sm font-bold text-indigo-300">
                    {confirmation.intake.matterNumber}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4">
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">
                    Intake Receipt ID
                  </p>
                  <p className="mt-1 flex items-center gap-1.5 font-mono text-sm font-bold text-emerald-300">
                    <Receipt className="h-3.5 w-3.5" />
                    {confirmation.receipt.id}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4">
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">
                    Est. Trust Retainer
                  </p>
                  <p className="mt-1 text-sm font-bold text-white">
                    $
                    {(confirmation.intake.estimatedRetainerCents / 100).toLocaleString(
                      "en-US"
                    )}
                  </p>
                </div>
              </div>

              {/* Stripe Retainer Link Step */}
              <div className="rounded-2xl border border-indigo-500/35 bg-gradient-to-br from-indigo-950/60 to-slate-950 p-6">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-300">
                      <CreditCard className="h-4 w-4" />
                      Step 2: Stripe Connect Retainer Link (Ready Post-Clearance)
                    </div>
                    <h2 className="mt-1.5 text-base font-semibold text-white">
                      Pre-Generated Matter Retainer Checkout
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-slate-300">
                      Once your conflict check against{" "}
                      <strong>{confirmation.intake.opposingParty}</strong> clears and a partner approves your engagement letter, you can complete your trust retainer securely via Stripe Connect.
                    </p>
                  </div>
                  <a
                    href={confirmation.intake.stripeRetainerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-xs font-semibold text-white shadow-md transition hover:bg-indigo-500"
                  >
                    <span>Open Stripe Retainer Link</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-5">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmation(null);
                    setClientName("");
                    setClientEmail("");
                    setCompanyName("");
                    setClientPhone("");
                    setOpposingParty("");
                    setSummary("");
                  }}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white"
                >
                  Submit Another Inquiry
                </button>
                <Link
                  href="/"
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-500"
                >
                  <span>View Matter Live on Firm Triage Board</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
