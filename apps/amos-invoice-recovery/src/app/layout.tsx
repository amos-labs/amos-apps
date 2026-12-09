import type { Metadata } from "next";
import { ShieldCheck, Sparkles, ArrowUpRight, Bot } from "lucide-react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Estimate & Invoice Recovery Desk — AMOS Micro-Business",
  description:
    "Recover $15k–$80k sitting in stale contractor estimates and 15/30/60-day overdue invoices with owner-approved SMS & email nudges and immutable receipts.",
};

const CHECKOUT_URL =
  process.env.NEXT_PUBLIC_STRIPE_CHECKOUT_URL ||
  "https://marketplace.amoslabs.com/apps/amos-invoice-recovery";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-[#060913] text-slate-100">
        <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#060913]/90 backdrop-blur-md">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-500/25 shrink-0">
                <ShieldCheck className="h-5 w-5 text-white" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-sm sm:text-base tracking-tight text-white truncate">
                    Estimate &amp; Invoice Recovery Desk
                  </span>
                  <span className="hidden md:inline-flex items-center gap-1 rounded-full bg-indigo-500/15 border border-indigo-400/25 px-2 py-0.5 text-[11px] font-medium text-indigo-300">
                    <Sparkles className="h-3 w-3" />
                    AMOS Managed
                  </span>
                </div>
                <p className="text-xs text-slate-400 truncate hidden sm:block">
                  Contractor AR &amp; Stale Estimate Recovery · QuickBooks / Stripe / SMS &amp; SES Ready
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <nav
                aria-label="Agent discovery"
                className="hidden lg:flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1.5 text-xs text-slate-400"
              >
                <Bot className="h-3.5 w-3.5 text-indigo-400 mr-0.5" />
                <a
                  href="/.well-known/agent.json"
                  className="hover:text-indigo-300 transition-colors font-mono"
                >
                  agent.json
                </a>
                <span className="text-slate-700">·</span>
                <a
                  href="/llms.txt"
                  className="hover:text-indigo-300 transition-colors font-mono"
                >
                  llms.txt
                </a>
                <span className="text-slate-700">·</span>
                <a
                  href="/agent-context.md"
                  className="hover:text-indigo-300 transition-colors font-mono"
                >
                  agent-context.md
                </a>
              </nav>

              <a
                href={CHECKOUT_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2 text-xs sm:text-sm font-medium text-white shadow-sm shadow-indigo-500/30 transition-colors"
              >
                <span>Start $99/mo</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </header>

        <main className="flex-1">{children}</main>

        <footer className="border-t border-slate-800/80 bg-[#050811] py-8 mt-12">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div>
              <p className="text-sm font-medium text-slate-200">
                Estimate &amp; Invoice Recovery Desk{" "}
                <span className="text-slate-500 font-mono text-xs ml-1">
                  amos-invoice-recovery v1.0.0
                </span>
              </p>
              <p className="text-xs text-slate-400 mt-1">
                Starter $99/mo · Pro Shop $199/mo via Stripe Connect · Owner-approved outreach with immutable SHA-256 receipts.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-400">
              <a
                href="/.well-known/agent.json"
                className="font-mono hover:text-indigo-300 transition-colors"
              >
                /.well-known/agent.json
              </a>
              <a
                href="/llms.txt"
                className="font-mono hover:text-indigo-300 transition-colors"
              >
                /llms.txt
              </a>
              <a
                href="/agent-context.md"
                className="font-mono hover:text-indigo-300 transition-colors"
              >
                /agent-context.md
              </a>
              <a
                href="/api/mcp"
                className="font-mono hover:text-indigo-300 transition-colors"
              >
                /api/mcp
              </a>
              <span className="text-slate-700 hidden sm:inline">|</span>
              <a
                href="https://amoslabs.com"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-white transition-colors"
              >
                AMOS Labs
              </a>
              <a
                href="https://marketplace.amoslabs.com"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-white transition-colors"
              >
                Marketplace
              </a>
              <a
                href="https://github.com/amos-labs/.github/blob/main/WHITEPAPER.md"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-white transition-colors"
              >
                Whitepaper
              </a>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
