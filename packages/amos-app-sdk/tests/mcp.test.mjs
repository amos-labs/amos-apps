import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import {
  buildAgentCard,
  buildLlmsTxt,
  createAmosDb,
  createMcpHandler,
  listReceipts,
  signAmosHs256Token,
  verifyOperationReceiptV2,
} from "../dist/esm/index.js";

function rpcRequest(body, headers = {}) {
  return new Request("https://app.amoslabs.test/api/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

test("MCP JSON-RPC 2.0 initialize, tools/list, auth enforcement, and automatic OperationReceipt v2 on writes", async () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "amos-sdk-mcp-"));
  const secret = "mcp-test-shared-secret";

  try {
    const db = createAmosDb({ fallbackFilePath: path.join(tmpDir, "store.json") });
    await db.ensureSchema();

    const mcp = createMcpHandler({
      appName: "Invoice Recovery Desk",
      appSlug: "amos-invoice-recovery",
      version: "2.0.0",
      db,
      auth: {
        sharedSecret: secret,
        allowDemoMode: false,
      },
      tools: [
        {
          name: "list_invoices",
          description: "List unpaid invoices",
          access: "read",
          inputSchema: { type: "object", properties: {} },
          handler: async () => ({ invoices: [{ id: "INV-1", amountCents: 45000 }] }),
        },
        {
          name: "create_invoice",
          description: "Create a new invoice record",
          access: "write",
          requiredEntitlement: "app.access",
          requiredScopes: ["invoices:write"],
          guardrails: ["org_scoped_write"],
          inputSchema: {
            type: "object",
            required: ["customer", "amountCents"],
            properties: {
              customer: { type: "string" },
              amountCents: { type: "number" },
            },
          },
          handler: async (args, ctx) => {
            if (args.fail) throw new Error("Simulated write validation error");
            const rec = { id: "INV-2", customer: args.customer, amountCents: args.amountCents };
            await ctx.db.withOrg(ctx.identity.orgId, (tx) => tx.putRecord("invoices", rec.id, rec));
            return { invoice: rec };
          },
        },
      ],
    });

    // GET discovery
    const getRes = await mcp.GET();
    assert.equal(getRes.status, 200);
    const getJson = await getRes.json();
    assert.equal(getJson.receipt_schema, "amos.receipt.v2");
    assert.equal(getJson.tools.length, 2);

    // initialize
    const initRes = await mcp.POST(rpcRequest({ jsonrpc: "2.0", id: 1, method: "initialize" }));
    assert.equal(initRes.status, 200);
    const initJson = await initRes.json();
    assert.equal(initJson.result.serverInfo.name, "amos-invoice-recovery");
    assert.equal(initJson.result.receiptSchema, "amos.receipt.v2");

    // tools/list
    const listRes = await mcp.POST(rpcRequest({ jsonrpc: "2.0", id: 2, method: "tools/list" }));
    const listJson = await listRes.json();
    assert.equal(listJson.result.tools.length, 2);
    assert.equal(listJson.result.tools[0].annotations.readOnlyHint, true);
    assert.equal(listJson.result.tools[1].annotations.readOnlyHint, false);

    // Read tool works without auth when requireAuthForReads is false
    const readRes = await mcp.POST(
      rpcRequest({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "list_invoices", arguments: {} },
      })
    );
    assert.equal(readRes.status, 200);
    const readJson = await readRes.json();
    assert.equal(readJson.result.isError, false);
    assert.equal(readJson.result.structuredContent.invoices.length, 1);

    // Write tool without auth -> HTTP 401 fail-closed!
    const unauthWrite = await mcp.POST(
      rpcRequest({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "create_invoice", arguments: { customer: "Acme", amountCents: 10000 } },
      })
    );
    assert.equal(unauthWrite.status, 401);
    const unauthJson = await unauthWrite.json();
    assert.equal(unauthJson.error.data.code, "UNAUTHENTICATED");

    // Write tool missing entitlement -> HTTP 403
    const noEntToken = signAmosHs256Token(
      { org_id: "org_1", sub: "u_1", entitlements: [], scopes: ["invoices:write"] },
      secret
    );
    const noEntRes = await mcp.POST(
      rpcRequest(
        {
          jsonrpc: "2.0",
          id: 5,
          method: "tools/call",
          params: { name: "create_invoice", arguments: { customer: "Acme", amountCents: 10000 } },
        },
        { Authorization: `Bearer ${noEntToken}` }
      )
    );
    assert.equal(noEntRes.status, 403);
    assert.equal((await noEntRes.json()).error.data.code, "ENTITLEMENT_REQUIRED");

    // Write tool missing scope -> HTTP 403
    const noScopeToken = signAmosHs256Token(
      { org_id: "org_1", sub: "u_1", entitlements: ["app.access"], scopes: ["read"] },
      secret
    );
    const noScopeRes = await mcp.POST(
      rpcRequest(
        {
          jsonrpc: "2.0",
          id: 6,
          method: "tools/call",
          params: { name: "create_invoice", arguments: { customer: "Acme", amountCents: 10000 } },
        },
        { Authorization: `Bearer ${noScopeToken}` }
      )
    );
    assert.equal(noScopeRes.status, 403);
    assert.equal((await noScopeRes.json()).error.data.code, "INSUFFICIENT_SCOPE");

    // Valid authenticated write -> succeeds + emits & persists canonical OperationReceipt v2
    const validToken = signAmosHs256Token(
      {
        org_id: "org_1",
        sub: "u_1",
        email: "ops@acme.test",
        entitlements: ["app.access"],
        scopes: ["invoices:write"],
      },
      secret
    );
    const okWriteRes = await mcp.POST(
      rpcRequest(
        {
          jsonrpc: "2.0",
          id: 7,
          method: "tools/call",
          params: { name: "create_invoice", arguments: { customer: "Acme", amountCents: 25000 } },
        },
        { "X-Amos-Identity": validToken }
      )
    );
    assert.equal(okWriteRes.status, 200);
    const okWriteJson = await okWriteRes.json();
    assert.equal(okWriteJson.result.isError, false);
    const receipt = okWriteJson.result.structuredContent.receipt;
    assert.equal(receipt.receipt_version, "2");
    assert.equal(receipt.operation, "mcp.tools.call.create_invoice");
    assert.equal(receipt.derived_verdict, "verified");
    assert.equal(verifyOperationReceiptV2(receipt).valid, true);

    // Failed write execution -> -32603 Internal MCP server error, no raw stack trace
    const failExecRes = await mcp.POST(
      rpcRequest(
        {
          jsonrpc: "2.0",
          id: 8,
          method: "tools/call",
          params: {
            name: "create_invoice",
            arguments: { customer: "Acme", amountCents: 0, fail: true },
          },
        },
        { "X-Amos-Identity": validToken }
      )
    );
    assert.equal(failExecRes.status, 500);
    const failExecJson = await failExecRes.json();
    assert.equal(failExecJson.id, 8);
    assert.equal(failExecJson.error.code, -32603);
    assert.equal(failExecJson.error.message, "Internal MCP server error");
    assert.equal(failExecJson.result, undefined);

    const persistedReceipts = await listReceipts(db, "org_1");
    assert.equal(persistedReceipts.length, 2);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("MCP explicit demo mode allows sandbox write and marks demo: true", async () => {
  const mcp = createMcpHandler({
    appName: "Sandbox App",
    version: "0.1.0",
    auth: { allowDemoMode: true },
    tools: [
      {
        name: "create_note",
        description: "Create a sandbox note",
        access: "write",
        inputSchema: { type: "object", properties: { text: { type: "string" } } },
        handler: async (args) => ({ note: args.text }),
      },
    ],
  });

  const res = await mcp.POST(
    rpcRequest({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "create_note", arguments: { text: "hello" } },
    })
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.result.structuredContent.demo, true);
  assert.equal(body.result.structuredContent.receipt.metadata.demo, true);
});

test("buildAgentCard and buildLlmsTxt include auth, mcp_endpoint, receipt_schema v2, and pricing", () => {
  const cfg = {
    name: "Law Firm Intake & Matter Desk",
    slug: "amos-law-intake",
    version: "1.1.0",
    description: "Governed client intake triage and conflict screening.",
    pricing: {
      summary: "$149/mo solo · $299/mo small firm",
      checkout_url: "https://marketplace.amoslabs.com/apps/law-firm-matter-kit",
    },
    tools: [
      { name: "list_intakes", description: "List intakes", access: "read" },
      { name: "create_intake", description: "Create intake", access: "write" },
    ],
  };

  const card = buildAgentCard(cfg);
  assert.equal(card.slug, "amos-law-intake");
  assert.equal(card.mcp_endpoint, "/api/mcp");
  assert.equal(card.receipt_schema, "amos.receipt.v2");
  assert.equal(card.auth.fail_closed, true);
  assert.equal(card.pricing.summary, "$149/mo solo · $299/mo small firm");

  const llms = buildLlmsTxt(cfg);
  assert.match(llms, /amos\.receipt\.v2/);
  assert.match(llms, /\/api\/mcp/);
  assert.match(llms, /\$149\/mo solo/);
  assert.match(llms, /X-Amos-Identity/);
});

test("CJS entry exports all SDK primitives cleanly", () => {
  const require = createRequire(import.meta.url);
  const cjs = require("../dist/cjs/index.js");
  assert.equal(typeof cjs.createAmosDb, "function");
  assert.equal(typeof cjs.verifyAmosRequest, "function");
  assert.equal(typeof cjs.requireEntitlement, "function");
  assert.equal(typeof cjs.createOperationReceiptV2, "function");
  assert.equal(typeof cjs.persistAndEmitReceipt, "function");
  assert.equal(typeof cjs.createApprovalRequest, "function");
  assert.equal(typeof cjs.resolveApprovalRequest, "function");
  assert.equal(typeof cjs.createMcpHandler, "function");
  assert.equal(typeof cjs.buildAgentCard, "function");
  assert.equal(typeof cjs.buildLlmsTxt, "function");
});
