import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { AMOS_CORE_SCHEMA_SQL, createAmosDb } from "../dist/esm/index.js";

test("file-dev store persists durably across instances, isolates orgs, and rolls back on errors", async () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "amos-sdk-db-"));
  const storePath = path.join(tmpDir, "dev-store.json");

  try {
    const db1 = createAmosDb({ fallbackFilePath: storePath, databaseUrl: "" });
    assert.equal(db1.storageMode, "file-dev");
    assert.equal(db1.databaseConfigured, false);
    await db1.ensureSchema();

    const health = await db1.health({ service: "test-app", version: "1.2.3" });
    assert.equal(health.ok, true);
    assert.equal(health.storageMode, "file-dev");
    assert.equal(health.databaseConfigured, false);
    assert.equal(health.receiptSchema, "amos.receipt.v2");

    await db1.withOrg("org_a", async (ctx) => {
      await ctx.putRecord("matters", "m1", { title: "Org A Matter" });
    });

    await db1.withOrg("org_b", async (ctx) => {
      await ctx.putRecord("matters", "m1", { title: "Org B Matter" });
    });

    // Error inside withOrg must NOT persist partial mutation
    await assert.rejects(
      () =>
        db1.withOrg("org_a", async (ctx) => {
          await ctx.putRecord("matters", "m_rolled_back", { title: "Should not persist" });
          throw new Error("Simulated failure");
        }),
      /Simulated failure/
    );

    // Reload from disk in a fresh DB instance
    const db2 = createAmosDb({ fallbackFilePath: storePath, databaseUrl: "" });
    const orgAMatters = await db2.withOrg("org_a", (ctx) => ctx.listRecords("matters"));
    const orgBMatters = await db2.withOrg("org_b", (ctx) => ctx.listRecords("matters"));

    assert.equal(orgAMatters.length, 1);
    assert.equal(orgAMatters[0].title, "Org A Matter");
    assert.equal(orgBMatters.length, 1);
    assert.equal(orgBMatters[0].title, "Org B Matter");

    // Empty orgId rejected
    await assert.rejects(() => db2.withOrg("   ", async () => {}), /orgId must be a non-empty/);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("postgres mode executes FORCE RLS schema bootstrap and withOrg transaction lifecycle", async () => {
  const executed = [];
  let releasedCount = 0;

  const mockClient = {
    async query(text, params) {
      executed.push({ scope: "client", text, params });
      if (text.includes("SELECT data FROM amos_kv_records")) {
        return { rows: [{ data: { hello: "rls" } }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {
      releasedCount += 1;
    },
  };

  const mockPool = {
    async connect() {
      return mockClient;
    },
    async query(text, params) {
      executed.push({ scope: "pool", text, params });
      return { rows: [{ ok: 1 }], rowCount: 1 };
    },
    async end() {
      executed.push({ scope: "pool", text: "END" });
    },
  };

  const db = createAmosDb({ pool: mockPool });
  assert.equal(db.storageMode, "postgres");
  assert.equal(db.databaseConfigured, true);

  await db.ensureSchema("CREATE TABLE IF NOT EXISTS custom_items (id TEXT PRIMARY KEY);");
  assert.equal(executed[0].scope, "pool");
  assert.equal(executed[0].text, AMOS_CORE_SCHEMA_SQL);
  assert.match(AMOS_CORE_SCHEMA_SQL, /FORCE ROW LEVEL SECURITY/);
  assert.match(AMOS_CORE_SCHEMA_SQL, /current_setting\('app\.current_org_id', true\)/);
  assert.equal(executed[1].text, "CREATE TABLE IF NOT EXISTS custom_items (id TEXT PRIMARY KEY);");

  const value = await db.withOrg("org_prod_99", async (ctx) => {
    assert.equal(ctx.storageMode, "postgres");
    return ctx.getRecord("widgets", "w1");
  });

  assert.deepEqual(value, { hello: "rls" });
  const clientSqls = executed.filter((e) => e.scope === "client");
  assert.equal(clientSqls[0].text, "BEGIN");
  assert.equal(clientSqls[1].text, "SELECT set_config('app.current_org_id', $1, true)");
  assert.deepEqual(clientSqls[1].params, ["org_prod_99"]);
  assert.match(clientSqls[2].text, /SELECT data FROM amos_kv_records/);
  assert.equal(clientSqls[3].text, "COMMIT");
  assert.equal(releasedCount, 1);

  // Error path must ROLLBACK and release client
  await assert.rejects(
    () =>
      db.withOrg("org_prod_99", async () => {
        throw new Error("Boom inside tx");
      }),
    /Boom inside tx/
  );

  const afterErrClientSqls = executed.filter((e) => e.scope === "client");
  assert.equal(afterErrClientSqls.at(-1).text, "ROLLBACK");
  assert.equal(releasedCount, 2);

  // Health check pings Postgres
  const health = await db.health({ service: "prod-app", version: "2.0.0" });
  assert.equal(health.ok, true);
  assert.equal(health.storageMode, "postgres");
  assert.equal(health.databaseConfigured, true);

  await db.close();
});
