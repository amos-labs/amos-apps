"use client";

import { useState } from "react";
import { Calculator, TrendingUp, ArrowUpRight, CheckCircle2 } from "lucide-react";
import { formatDollars } from "../lib/format.ts";

interface RoiCalculatorProps {
  checkoutUrl: string;
}

export default function RoiCalculator({ checkoutUrl }: RoiCalculatorProps) {
  const [avgJobSize, setAvgJobSize] = useState(11500);
  const [overdueCount, setOverdueCount] = useState(7);
  const [recoveryRatePct, setRecoveryRatePct] = useState(35);
  const [selectedPlan, setSelectedPlan] = useState<"starter" | "pro">("starter");

  const planCost = selectedPlan === "starter" ? 99 : 199;
  const totalAtRisk = avgJobSize * overdueCount;
  const estimatedRecovered = Math.round(totalAtRisk * (recoveryRatePct / 100));
  const roiMultiple = Math.max(1, Math.round(estimatedRecovered / planCost));
  const netMonthlyGain = Math.max(0, estimatedRecovered - planCost);

  return (
    <section
      aria-label="Interactive Recovery ROI Calculator"
      className="rounded-2xl border border-slate-800 bg-[#0d1323] p-5 sm:p-6 shadow-xl shadow-black/25"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center">
            <Calculator className="h-4 w-4 text-indigo-400" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-white">
              Contractor Recovery ROI Calculator
            </h2>
            <p className="text-xs text-slate-400">
              Model monthly cash unlocked from unclosed bids &amp; overdue invoices
            </p>
          </div>
        </div>

        <div className="inline-flex rounded-lg border border-slate-800 bg-slate-900/90 p-1 text-xs self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setSelectedPlan("starter")}
            className={`px-3 py-1 rounded-md font-medium transition-colors cursor-pointer ${
              selectedPlan === "starter"
                ? "bg-indigo-600 text-white"
                : "text-slate-400 hover:text-white"
            }`}
          >
            Starter $99/mo
          </button>
          <button
            type="button"
            onClick={() => setSelectedPlan("pro")}
            className={`px-3 py-1 rounded-md font-medium transition-colors cursor-pointer ${
              selectedPlan === "pro"
                ? "bg-indigo-600 text-white"
                : "text-slate-400 hover:text-white"
            }`}
          >
            Pro Shop $199/mo
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        <div className="lg:col-span-7 space-y-5">
          <div>
            <div className="flex items-center justify-between text-xs mb-2">
              <label htmlFor="avg-job-slider" className="text-slate-300 font-medium">
                Average Contractor Job Size
              </label>
              <span className="font-mono font-semibold text-indigo-300 tabular-nums">
                {formatDollars(avgJobSize)}
              </span>
            </div>
            <input
              id="avg-job-slider"
              type="range"
              min={1500}
              max={35000}
              step={500}
              value={avgJobSize}
              onChange={(e) => setAvgJobSize(Number(e.target.value))}
              className="amos-slider w-full"
            />
            <div className="flex justify-between text-[11px] text-slate-500 mt-1">
              <span>$1,500 (service call)</span>
              <span>$14k (residential roof)</span>
              <span>$35,000 (commercial HVAC)</span>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-2">
              <label htmlFor="overdue-count-slider" className="text-slate-300 font-medium">
                Overdue Invoices &amp; Stale Estimates Sitting Open
              </label>
              <span className="font-mono font-semibold text-indigo-300 tabular-nums">
                {overdueCount} open jobs
              </span>
            </div>
            <input
              id="overdue-count-slider"
              type="range"
              min={2}
              max={25}
              step={1}
              value={overdueCount}
              onChange={(e) => setOverdueCount(Number(e.target.value))}
              className="amos-slider w-full"
            />
            <div className="flex justify-between text-[11px] text-slate-500 mt-1">
              <span>2 jobs</span>
              <span>12 jobs</span>
              <span>25 jobs</span>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-2">
              <label htmlFor="recovery-rate-slider" className="text-slate-300 font-medium">
                30-Day Owner-Approved Nudge Recovery Rate
              </label>
              <span className="font-mono font-semibold text-emerald-300 tabular-nums">
                {recoveryRatePct}%
              </span>
            </div>
            <input
              id="recovery-rate-slider"
              type="range"
              min={15}
              max={65}
              step={5}
              value={recoveryRatePct}
              onChange={(e) => setRecoveryRatePct(Number(e.target.value))}
              className="amos-slider w-full"
            />
            <div className="flex justify-between text-[11px] text-slate-500 mt-1">
              <span>15% conservative</span>
              <span>35% field-service avg</span>
              <span>65% high-touch</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-indigo-500/25 bg-gradient-to-br from-indigo-950/60 via-slate-900/90 to-slate-950 p-5 space-y-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Cash Sitting Uncollected</span>
            <span className="font-mono text-slate-200 tabular-nums">
              {formatDollars(totalAtRisk)}
            </span>
          </div>

          <div className="border-t border-slate-800/80 pt-3">
            <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-400 mb-1">
              <TrendingUp className="h-3.5 w-3.5" />
              Estimated Monthly Cash Recovered
            </div>
            <div className="text-3xl font-bold tracking-tight text-white tabular-nums">
              {formatDollars(estimatedRecovered)}
              <span className="text-xs font-normal text-slate-400 ml-1.5">/ mo</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <div className="rounded-lg bg-slate-900/90 border border-slate-800 p-2.5">
              <div className="text-[11px] text-slate-400">ROI vs ${planCost}/mo</div>
              <div className="text-lg font-semibold text-indigo-300 tabular-nums">
                {roiMultiple}x
              </div>
            </div>
            <div className="rounded-lg bg-slate-900/90 border border-slate-800 p-2.5">
              <div className="text-[11px] text-slate-400">Net Cash Lift</div>
              <div className="text-lg font-semibold text-emerald-300 tabular-nums">
                {formatDollars(netMonthlyGain)}
              </div>
            </div>
          </div>

          <ul className="space-y-1.5 text-xs text-slate-300 pt-1">
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span>1 recovered invoice covers 10+ years of Starter</span>
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span>QuickBooks + Stripe links + owner-approved SMS/SES</span>
            </li>
          </ul>

          <a
            href={checkoutUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2.5 text-sm font-medium text-white shadow-lg shadow-indigo-600/25 transition-colors"
          >
            <span>
              Launch {selectedPlan === "starter" ? "Starter ($99/mo)" : "Pro Shop ($199/mo)"}
            </span>
            <ArrowUpRight className="h-4 w-4" />
          </a>
        </div>
      </div>
    </section>
  );
}
