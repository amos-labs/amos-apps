"use client";

import Link from "next/link";
import {
  Bot,
  ExternalLink,
  FileText,
  Scale,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

interface AppHeaderProps {
  activePath: "/" | "/intake";
  stripeCheckoutUrl: string;
  pendingApprovalCount?: number;
  sessionMode?: "sandbox" | "authenticated";
}

export function AppHeader({
  activePath,
  stripeCheckoutUrl,
  pendingApprovalCount = 0,
  sessionMode = "sandbox",
}: AppHeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <Link href="/" className="flex items-center gap-3 group">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-400/30 bg-indigo-500/15 text-indigo-300 shadow-inner shadow-indigo-500/20 transition group-hover:border-indigo-400/60 group-hover:bg-indigo-500/25">
              <Scale className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold tracking-tight text-slate-50 sm:text-base">
                  Law Firm Intake &amp; Matter Desk
                </span>
                <span className="hidden rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-indigo-300 sm:inline-flex">
                  AMOS Legal Ops
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Vanguard &amp; Sterling LLP · Partner-Governed Intake &amp; Retainers
              </p>
            </div>
          </Link>
        </div>

        <nav className="flex flex-wrap items-center gap-2">
          <Link
            href="/"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              activePath === "/"
                ? "border border-indigo-500/40 bg-indigo-500/15 text-indigo-200"
                : "border border-transparent text-slate-300 hover:border-slate-700 hover:bg-slate-900 hover:text-white"
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Matter Desk
            {pendingApprovalCount > 0 && (
              <span className="ml-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500/20 px-1 text-[10px] font-semibold text-amber-300">
                {pendingApprovalCount}
              </span>
            )}
          </Link>

          <Link
            href="/intake"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              activePath === "/intake"
                ? "border border-indigo-500/40 bg-indigo-500/15 text-indigo-200"
                : "border border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700 hover:text-white"
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            Public Intake Portal
          </Link>

          <div className="hidden h-5 w-px bg-slate-800 md:block" />

          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
              sessionMode === "authenticated"
                ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
                : "border-amber-500/35 bg-amber-500/10 text-amber-200"
            }`}
            title={
              sessionMode === "authenticated"
                ? "Scoped to your verified AMOS firm tenant (PostgreSQL FORCE RLS)"
                : "Isolated per-visitor sandbox session (changes do not affect other visitors)"
            }
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                sessionMode === "authenticated" ? "bg-emerald-400" : "bg-amber-400"
              }`}
            />
            {sessionMode === "authenticated"
              ? "Firm RLS · Authenticated"
              : "Live Sandbox · Isolated Session"}
          </span>

          <a
            href="/.well-known/agent.json"
            target="_blank"
            rel="noreferrer"
            className="hidden items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/60 px-2.5 py-1.5 text-[11px] font-mono text-slate-300 transition hover:border-indigo-500/40 hover:text-indigo-200 lg:inline-flex"
            title="Machine-readable AMOS Agent Card"
          >
            <Bot className="h-3.5 w-3.5 text-indigo-400" />
            agent.json
          </a>

          <a
            href="/llms.txt"
            target="_blank"
            rel="noreferrer"
            className="hidden items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/60 px-2.5 py-1.5 text-[11px] font-mono text-slate-300 transition hover:border-indigo-500/40 hover:text-indigo-200 xl:inline-flex"
            title="AI & Human orientation guide"
          >
            llms.txt
          </a>

          <a
            href={stripeCheckoutUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm shadow-indigo-950 transition hover:bg-indigo-500"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Deploy for Your Firm</span>
            <ExternalLink className="h-3 w-3 opacity-80" />
          </a>
        </nav>
      </div>
    </header>
  );
}
