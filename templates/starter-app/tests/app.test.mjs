import test from "node:test";
import assert from "node:assert/strict";
import { signAmosHs256Token, verifyOperationReceiptV2 } from "@amos/app-sdk";
import { GET as healthGet } from "../src/app/api/health/route.ts";
import { POST as mcpPost } from "../src/app/api/mcp/route.ts";
import { PATCH as approvalsPatch, POST as approvalsPost, GET as approvalsGet } from "../src/app/api/approvals/route.ts";
import { GET as upGet, HEAD as upHead } from "../src/app/up/route.ts";
import { ensureAppSchema } from "../src/lib/amos.ts";
import path from "node:path";
import fs from "node:fs";

test("starter app health, fail-closed MCP write, receipt v2, and approval flow", async () => {
  process.env.AMOS_APP_SHARED_SECRET = "starter-test-secret";
  delete process.env.AMOS_DEMO_MODE;

  const healthRes = await healthGet();
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.ok, true);
  assert.equal(health.storageMode, "file-dev");
  assert.equal(health.receiptSchema, "amos.receipt.v2");

  // Unauthenticated MCP write fails closed with 401
  const unauthRes = await mcpPost(
    new Request("https://starter.test/api/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "create_item", arguments: { title: "Blocked item" } },
      }),
    })
  );
  assert.equal(unauthRes.status, 401);

  const token = signAmosHs256Token(
    {
      org_id: "org_starter_test",
      sub: "user_founder",
      email: "founder@starter.test",
      entitlements: ["app.access"],
    },
    process.env.AMOS_APP_SHARED_SECRET
  );

  // Authenticated MCP write emits verified OperationReceipt v2
  const writeRes = await mcpPost(
    new Request("https://starter.test/api/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Amos-Identity": token,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "queue_external_action",
          arguments: {
            title: "Send Proposal",
            summary: "Send customer proposal PDF",
            actionType: "send_proposal",
          },
        },
      }),
    })
  );
  assert.equal(writeRes.status, 200);
  const writeJson = await writeRes.json();
  assert.equal(writeJson.result.isError, false);
  const approvalId = writeJson.result.structuredContent.approval.id;
  assert.equal(verifyOperationReceiptV2(writeJson.result.structuredContent.receipt).valid, true);

  // Resolve approval via PATCH /api/approvals
  const approveRes = await approvalsPatch(
    new Request("https://starter.test/api/approvals", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        id: approvalId,
        decision: "approved",
        rationale: "Verified pricing and scope.",
      }),
    })
  );
  assert.equal(approveRes.status, 200);
  const approveJson = await approveRes.json();
  assert.equal(approveJson.approval.status, "approved");
  assert.equal(verifyOperationReceiptV2(approveJson.receipt).valid, true);
});

test("starter /up liveness route returns 200 plain-text ok (empty on HEAD)", async () => {
  process.env.AMOS_APP_SHARED_SECRET = "starter-test-secret";

  const getRes = await upGet();
  assert.equal(getRes.status, 200);
  assert.equal(getRes.headers.get("Content-Type"), "text/plain; charset=utf-8");
  assert.equal(getRes.headers.get("Cache-Control"), "no-store");
  assert.equal(await getRes.text(), "ok");

  const headRes = await upHead();
  assert.equal(headRes.status, 200);
  assert.equal(headRes.headers.get("Cache-Control"), "no-store");
  assert.equal(await headRes.text(), "");
});

test("starter next.config disables poweredByHeader and sets security headers", async () => {
  const mod = await import("../next.config.ts");
  const config = typeof mod.default === "function" ? mod.default({}) : mod.default;
  assert.equal(config.poweredByHeader, false);
  const entries = await config.headers();
  const entry = entries.find((h) => h.source === "/:path*");
  assert.ok(entry, "headers() must define /:path*");
  const hdr = Object.fromEntries(entry.headers.map((h) => [h.key, h.value]));
  assert.equal(hdr["X-Content-Type-Options"], "nosniff");
  assert.equal(hdr["Referrer-Policy"], "strict-origin-when-cross-origin");
  assert.equal(hdr["Permissions-Policy"], "camera=(), microphone=(), geolocation=()");
  assert.equal(hdr["Content-Security-Policy"], "frame-ancestors 'self' https://*.amoslabs.com");
  const src = fs.readFileSync(path.join(import.meta.dirname, "..", "next.config.ts"), "utf8");
  assert.match(src, /output:\s*["']standalone["']/);
});

test("starter ensureAppSchema retries after a transient schema rejection", async () => {
  // Re-import a fresh module instance to get a clean, unresolved schemaReadyPromise.
  const freshUrl = new URL("../src/lib/amos.ts?retry-test=" + Date.now(), import.meta.url).href;
  const mod = await import(freshUrl);
  const original = mod.db.ensureSchema.bind(mod.db);
  let calls = 0;
  mod.db.ensureSchema = async () => {
    calls += 1;
    if (calls === 1) throw new Error("transient schema failure");
    return original();
  };
  await assert.rejects(mod.ensureAppSchema(), /transient schema failure/);
  await mod.ensureAppSchema();
  assert.equal(calls, 2, "schema init must be retried after failure, not cached");
  mod.db.ensureSchema = original;
});

test("starter PATCH /api/approvals rejects unknown and prototype-key decisions with 400", async () => {
  process.env.AMOS_APP_SHARED_SECRET = "starter-test-secret";
  delete process.env.AMOS_DEMO_MODE;
  const token = signAmosHs256Token(
    {
      org_id: "org_starter_decision_test",
      sub: "user_founder",
      email: "founder@starter.test",
      entitlements: ["app.access"],
    },
    process.env.AMOS_APP_SHARED_SECRET
  );
  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };

  // Create a pending approval to target.
  const createReq = new Request("https://starter.test/api/approvals", {
    method: "POST",
    headers,
    body: JSON.stringify({ title: "T", summary: "S", actionType: "send_email" }),
  });
  const createOut = await approvalsPost(createReq);
  assert.equal(createOut.status, 201);
  const approvalId = (await createOut.json()).approval.id;

  const patch = (body) =>
    approvalsPatch(
      new Request("https://starter.test/api/approvals", {
        method: "PATCH",
        headers,
        body: typeof body === "string" ? body : JSON.stringify(body),
      })
    );

  const unknownRes = await patch({ id: approvalId, decision: "maybe" });
  assert.equal(unknownRes.status, 400);
  assert.equal((await unknownRes.json()).ok, false);

  const protoRes = await patch({ id: approvalId, decision: "constructor" });
  assert.equal(protoRes.status, 400);
  assert.equal((await protoRes.json()).ok, false);

  const missingRes = await patch({ id: approvalId });
  assert.equal(missingRes.status, 400);

  const arrayRes = await patch(["not", "an", "object"]);
  assert.equal(arrayRes.status, 400);

  const nullRes = await patch("null");
  assert.equal(nullRes.status, 400);

  // Approval must still be pending after the rejected decisions.
  const listRes = await approvalsGet(new Request("https://starter.test/api/approvals", { headers }));
  const listBody = await listRes.json();
  assert.equal(listBody.approvals.find((a) => a.id === approvalId).status, "pending");
});
