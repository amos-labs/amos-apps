import { APP_CONFIG, db } from "../lib/amos.ts";

export default function HomePage() {
  return (
    <main className="mx-auto max-w-4xl px-6 py-16">
      <div className="mb-8 inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
        <span>AMOS Governed App</span>
        <span>·</span>
        <span>storageMode: {db.storageMode}</span>
        <span>·</span>
        <span>amos.receipt.v2</span>
      </div>

      <h1 className="text-4xl font-semibold tracking-tight text-white">
        {APP_CONFIG.name}
      </h1>
      <p className="mt-4 text-lg text-slate-300">{APP_CONFIG.description}</p>

      <section className="mt-10 grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
            API &amp; Governance Endpoints
          </h2>
          <ul className="mt-3 space-y-2 text-sm text-slate-200">
            <li>
              <code className="text-emerald-300">GET /api/health</code> — Live status &amp; truthful storage mode
            </li>
            <li>
              <code className="text-emerald-300">POST /api/mcp</code> — Authenticated JSON-RPC 2.0 MCP server
            </li>
            <li>
              <code className="text-emerald-300">GET / POST / PATCH /api/approvals</code> — Portfolio Inbox approval queue
            </li>
            <li>
              <code className="text-emerald-300">GET /api/receipts</code> — Canonical OperationReceipt v2 ledger
            </li>
          </ul>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
            Agent Discovery
          </h2>
          <ul className="mt-3 space-y-2 text-sm text-slate-200">
            <li>
              <a className="text-sky-300 underline" href="/.well-known/agent.json">
                /.well-known/agent.json
              </a>{" "}
              — Machine-readable Agent Card
            </li>
            <li>
              <a className="text-sky-300 underline" href="/llms.txt">
                /llms.txt
              </a>{" "}
              — Human &amp; AI orientation sheet
            </li>
          </ul>
        </div>
      </section>
    </main>
  );
}
