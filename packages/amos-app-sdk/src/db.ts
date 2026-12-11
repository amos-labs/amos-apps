import { mkdirSync, existsSync, readFileSync, writeFileSync, renameSync, appendFileSync } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import pg from "pg";
import {
  createSandboxLruStore,
  DEFAULT_SANDBOX_MAX_SESSIONS,
  DEFAULT_SANDBOX_TTL_MS,
  isSandboxOrgId,
} from "./sandbox.js";

const { Pool } = pg;

export type StorageMode = "postgres" | "file-dev";

export interface PgQueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number | null;
}

export interface PgClientLike {
  query<T = Record<string, unknown>>(
    text: string,
    params?: unknown[]
  ): Promise<PgQueryResult<T>>;
  release(err?: Error | boolean): void;
}

export interface PgPoolLike {
  connect(): Promise<PgClientLike>;
  query<T = Record<string, unknown>>(
    text: string,
    params?: unknown[]
  ): Promise<PgQueryResult<T>>;
  end(): Promise<void>;
}

export interface AmosDbOptions {
  /** PostgreSQL connection string. Defaults to process.env.DATABASE_URL. */
  databaseUrl?: string;
  /** Durable JSON file store path when DATABASE_URL is unset. */
  fallbackFilePath?: string;
  /** Optional pre-configured or mocked pg.Pool instance (primarily for testing or shared pools). */
  pool?: PgPoolLike;
  /** Optional SSL config passed to pg.Pool when databaseUrl is used. */
  ssl?: boolean | Record<string, unknown>;
  /** Max connections for pg.Pool (default 10). */
  maxConnections?: number;
  /** Idle timeout in ms for pg.Pool (default 30000). */
  idleTimeoutMillis?: number;
  /** Connection timeout in ms for pg.Pool (default 5000). */
  connectionTimeoutMillis?: number;
  /** PostgreSQL application_name for observability. */
  applicationName?: string;
  /** Max concurrent in-memory public sandbox sessions (default 250). */
  maxSandboxSessions?: number;
  /** TTL in ms for inactive public sandbox sessions (default 7200000 = 2 hours). */
  sandboxTtlMs?: number;
}

export interface AmosOrgContext {
  readonly orgId: string;
  readonly storageMode: StorageMode;
  /**
   * Execute parameterized SQL inside the org-scoped transaction (PostgreSQL mode).
   * In file-dev mode, throws an informative error instructing callers to use collection helpers or configure DATABASE_URL.
   */
  query<T = Record<string, unknown>>(
    text: string,
    params?: unknown[]
  ): Promise<PgQueryResult<T>>;
  /**
   * Store or update an org-scoped JSON record in a named collection.
   * Works transparently in both PostgreSQL (via RLS-protected `amos_kv_records`) and `file-dev` modes.
   */
  putRecord<T>(collection: string, id: string, data: T): Promise<T>;
  /**
   * Retrieve a single org-scoped JSON record by collection and id.
   */
  getRecord<T>(collection: string, id: string): Promise<T | null>;
  /**
   * List org-scoped JSON records in a collection (newest first by default).
   */
  listRecords<T>(
    collection: string,
    opts?: { limit?: number; offset?: number }
  ): Promise<T[]>;
  /**
   * Delete an org-scoped JSON record by collection and id.
   */
  deleteRecord(collection: string, id: string): Promise<boolean>;
  /**
   * Append a line to a durable NDJSON stream in file-dev mode (no-op in postgres mode where tables are canonical).
   */
  appendNdjson(streamName: string, entry: unknown): Promise<void>;
}

export interface AmosHealthMeta {
  service?: string;
  version?: string;
  mode?: "sandbox" | "authenticated";
  extra?: Record<string, unknown>;
}

export interface AmosHealthPayload {
  ok: boolean;
  service: string;
  version: string;
  mode: "sandbox" | "authenticated";
  storageMode: StorageMode;
  databaseConfigured: boolean;
  demoMode: boolean;
  activeSandboxSessions: number;
  maxSandboxSessions: number;
  receiptSchema: "amos.receipt.v2";
  timestamp: string;
  error?: string;
  [key: string]: unknown;
}

export interface AmosDb {
  readonly storageMode: StorageMode;
  readonly databaseConfigured: boolean;
  readonly fallbackFilePath: string | null;
  ensureSchema(customSql?: string): Promise<{ storageMode: StorageMode; applied: boolean }>;
  withOrg<T>(orgId: string, fn: (ctx: AmosOrgContext) => Promise<T>): Promise<T>;
  query<T = Record<string, unknown>>(
    text: string,
    params?: unknown[]
  ): Promise<PgQueryResult<T>>;
  health(meta?: AmosHealthMeta): Promise<AmosHealthPayload>;
  close(): Promise<void>;
}

/**
 * Idempotent PostgreSQL bootstrap DDL for AMOS SDK core tables with FORCE ROW LEVEL SECURITY.
 * Every table is partitioned by `org_id` and guarded by `current_setting('app.current_org_id', true)`.
 */
export const AMOS_CORE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS amos_operation_receipts (
  receipt_id TEXT PRIMARY KEY,
  receipt_version TEXT NOT NULL DEFAULT '2',
  receipt_hash TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  operation TEXT NOT NULL,
  scope_classification TEXT NOT NULL,
  derived_verdict TEXT NOT NULL,
  inputs_digest TEXT NOT NULL,
  outputs_digest TEXT NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_amos_receipts_org_created
  ON amos_operation_receipts (org_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_amos_receipts_operation
  ON amos_operation_receipts (org_id, operation);

ALTER TABLE amos_operation_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE amos_operation_receipts FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS amos_receipts_org_isolation ON amos_operation_receipts;
CREATE POLICY amos_receipts_org_isolation ON amos_operation_receipts
  USING (org_id = current_setting('app.current_org_id', true))
  WITH CHECK (org_id = current_setting('app.current_org_id', true));

CREATE TABLE IF NOT EXISTS amos_approval_queue (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  app_slug TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  action_type TEXT NOT NULL,
  scope_classification TEXT NOT NULL DEFAULT 'data_modifying',
  requested_by TEXT NOT NULL,
  target_ref TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  payload_digest TEXT NOT NULL,
  initial_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  initial_payload_digest TEXT,
  was_edited BOOLEAN NOT NULL DEFAULT FALSE,
  cited_procedures JSONB NOT NULL DEFAULT '[]'::jsonb,
  guardrails JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending',
  decision_actor TEXT,
  decision_rationale TEXT,
  decision_at TIMESTAMPTZ,
  receipt_id TEXT,
  platform_inbox_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ
);

ALTER TABLE amos_approval_queue ADD COLUMN IF NOT EXISTS initial_payload JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE amos_approval_queue ADD COLUMN IF NOT EXISTS initial_payload_digest TEXT;
ALTER TABLE amos_approval_queue ADD COLUMN IF NOT EXISTS was_edited BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE amos_approval_queue ADD COLUMN IF NOT EXISTS cited_procedures JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_amos_approvals_org_status
  ON amos_approval_queue (org_id, status, created_at DESC);

ALTER TABLE amos_approval_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE amos_approval_queue FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS amos_approvals_org_isolation ON amos_approval_queue;
CREATE POLICY amos_approvals_org_isolation ON amos_approval_queue
  USING (org_id = current_setting('app.current_org_id', true))
  WITH CHECK (org_id = current_setting('app.current_org_id', true));

CREATE TABLE IF NOT EXISTS amos_kv_records (
  org_id TEXT NOT NULL,
  collection TEXT NOT NULL,
  record_id TEXT NOT NULL,
  data JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (org_id, collection, record_id)
);

CREATE INDEX IF NOT EXISTS idx_amos_kv_org_collection
  ON amos_kv_records (org_id, collection, updated_at DESC);

ALTER TABLE amos_kv_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE amos_kv_records FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS amos_kv_org_isolation ON amos_kv_records;
CREATE POLICY amos_kv_org_isolation ON amos_kv_records
  USING (org_id = current_setting('app.current_org_id', true))
  WITH CHECK (org_id = current_setting('app.current_org_id', true));
`;

interface StoredRecordEnvelope {
  id: string;
  data: unknown;
  createdAt: string;
  updatedAt: string;
}

interface FileStoreData {
  version: 1;
  updatedAt: string;
  orgs: Record<string, Record<string, Record<string, StoredRecordEnvelope>>>;
}

function emptyFileStore(): FileStoreData {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    orgs: {},
  };
}

function validateOrgId(orgId: string): string {
  if (typeof orgId !== "string" || orgId.trim().length === 0) {
    throw new Error("AMOS DB: orgId must be a non-empty string for tenant scoping");
  }
  return orgId.trim();
}

function validateIdentifier(value: string, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`AMOS DB: ${label} must be a non-empty string`);
  }
  return value.trim();
}

function readFileStore(filePath: string): FileStoreData {
  if (!existsSync(filePath)) {
    return emptyFileStore();
  }
  const raw = readFileSync(filePath, "utf8").trim();
  if (!raw) {
    return emptyFileStore();
  }
  const parsed = JSON.parse(raw) as Partial<FileStoreData>;
  return {
    version: 1,
    updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
    orgs: parsed.orgs && typeof parsed.orgs === "object" ? parsed.orgs : {},
  };
}

function writeFileStoreAtomic(filePath: string, data: FileStoreData): void {
  const dir = path.dirname(filePath);
  mkdirSync(dir, { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  writeFileSync(tempPath, JSON.stringify(data, null, 2) + "\n", "utf8");
  renameSync(tempPath, filePath);
}

/**
 * Create a tenant-scoped AMOS database adapter.
 *
 * - When `databaseUrl` (or `process.env.DATABASE_URL`, or injected `pool`) is provided,
 *   connects to PostgreSQL via `pg.Pool` and runs `withOrg` inside a transaction with
 *   transaction-local `app.current_org_id` (`SET LOCAL` equivalent via `set_config(..., true)`)
 *   for `FORCE ROW LEVEL SECURITY`.
 * - When PostgreSQL is not configured, falls back to a durable JSON/NDJSON file store
 *   and explicitly reports `storageMode: "file-dev"` in health responses.
 */
export function createAmosDb(options: AmosDbOptions = {}): AmosDb {
  const databaseUrl = options.databaseUrl ?? process.env.DATABASE_URL;
  const hasPostgres = Boolean(options.pool || (databaseUrl && databaseUrl.trim().length > 0));
  const storageMode: StorageMode = hasPostgres ? "postgres" : "file-dev";

  const fallbackFilePath = hasPostgres
    ? null
    : path.resolve(
        /* turbopackIgnore: true */
        options.fallbackFilePath ??
          process.env.AMOS_DEV_STORE_PATH ??
          path.join(/* turbopackIgnore: true */ process.cwd(), ".amos-dev-data", "store.json")
      );

  let pool: PgPoolLike | null = options.pool ?? null;
  if (hasPostgres && !pool && databaseUrl) {
    pool = new Pool({
      connectionString: databaseUrl,
      ssl: options.ssl,
      max: options.maxConnections ?? 10,
      idleTimeoutMillis: options.idleTimeoutMillis ?? 30_000,
      connectionTimeoutMillis: options.connectionTimeoutMillis ?? 5_000,
      application_name: options.applicationName ?? "amos-app-sdk",
    }) as unknown as PgPoolLike;
  }

  let fileLock: Promise<void> = Promise.resolve();

  const sandboxStore = createSandboxLruStore<Record<string, Record<string, StoredRecordEnvelope>>>({
    maxSessions: options.maxSandboxSessions ?? DEFAULT_SANDBOX_MAX_SESSIONS,
    ttlMs: options.sandboxTtlMs ?? DEFAULT_SANDBOX_TTL_MS,
    createInitialState: () => ({}),
  });

  function runSerialized<T>(fn: () => Promise<T>): Promise<T> {
    const next = fileLock.then(fn, fn);
    fileLock = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  return {
    storageMode,
    databaseConfigured: hasPostgres,
    fallbackFilePath,

    async ensureSchema(customSql?: string): Promise<{ storageMode: StorageMode; applied: boolean }> {
      if (storageMode === "postgres" && pool) {
        await pool.query(AMOS_CORE_SCHEMA_SQL);
        if (customSql && customSql.trim().length > 0) {
          await pool.query(customSql);
        }
        return { storageMode, applied: true };
      }

      if (fallbackFilePath) {
        await runSerialized(async () => {
          const dir = path.dirname(fallbackFilePath);
          mkdirSync(dir, { recursive: true });
          if (!existsSync(fallbackFilePath)) {
            writeFileStoreAtomic(fallbackFilePath, emptyFileStore());
          }
        });
      }
      return { storageMode, applied: true };
    },

    async withOrg<T>(orgIdInput: string, fn: (ctx: AmosOrgContext) => Promise<T>): Promise<T> {
      const orgId = validateOrgId(orgIdInput);

      // Isolated per-session public sandbox (`sandbox_<uuid>`): bounded in-memory LRU + 2h TTL,
      // never touches production PostgreSQL or disk and never leaks across public visitors!
      if (isSandboxOrgId(orgId)) {
        const orgCollections = sandboxStore.getOrCreate(orgId, () => ({}));
        const ctx: AmosOrgContext = {
          orgId,
          storageMode: "file-dev",

          async query(): Promise<never> {
            throw new Error(
              "AMOS DB: Raw SQL query() is unavailable for isolated sandbox sessions; use collection helpers."
            );
          },

          async putRecord<R>(collection: string, id: string, data: R): Promise<R> {
            const col = validateIdentifier(collection, "collection");
            const recId = validateIdentifier(id, "record id");
            if (!orgCollections[col]) {
              orgCollections[col] = {};
            }
            const now = new Date().toISOString();
            const existing = orgCollections[col][recId];
            const cloned = structuredClone(data);
            orgCollections[col][recId] = {
              id: recId,
              data: cloned,
              createdAt: existing?.createdAt ?? now,
              updatedAt: now,
            };
            sandboxStore.set(orgId, orgCollections);
            return structuredClone(cloned);
          },

          async getRecord<R>(collection: string, id: string): Promise<R | null> {
            const col = validateIdentifier(collection, "collection");
            const recId = validateIdentifier(id, "record id");
            const envelope = orgCollections[col]?.[recId];
            return envelope ? (structuredClone(envelope.data) as R) : null;
          },

          async listRecords<R>(
            collection: string,
            opts?: { limit?: number; offset?: number }
          ): Promise<R[]> {
            const col = validateIdentifier(collection, "collection");
            const entries = Object.values(orgCollections[col] ?? {});
            entries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
            const rawOffset = opts?.offset as number | undefined;
                        const offset =
                          Number.isFinite(rawOffset) && (rawOffset as number) > 0
                            ? Math.floor(rawOffset as number)
                            : 0;
            const rawLimit = opts?.limit as number | undefined;
                        const limit =
                          Number.isFinite(rawLimit) && (rawLimit as number) > 0
                            ? Math.min(1000, Math.floor(rawLimit as number))
                            : 100;
            return entries
              .slice(offset, offset + limit)
              .map((e) => structuredClone(e.data) as R);
          },

          async deleteRecord(collection: string, id: string): Promise<boolean> {
            const col = validateIdentifier(collection, "collection");
            const recId = validateIdentifier(id, "record id");
            const bucket = orgCollections[col];
            if (!bucket || !(recId in bucket)) {
              return false;
            }
            delete bucket[recId];
            sandboxStore.set(orgId, orgCollections);
            return true;
          },

          async appendNdjson(): Promise<void> {
            // Sandbox sessions stay strictly in bounded RAM.
          },
        };

        return fn(ctx);
      }

      if (storageMode === "postgres" && pool) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          // Transaction-local equivalent of SET LOCAL app.current_org_id = <orgId> using bind parameters.
          await client.query("SELECT set_config('app.current_org_id', $1, true)", [orgId]);

          const ctx: AmosOrgContext = {
            orgId,
            storageMode: "postgres",

            async query<R = Record<string, unknown>>(
              text: string,
              params?: unknown[]
            ): Promise<PgQueryResult<R>> {
              return client.query<R>(text, params);
            },

            async putRecord<R>(collection: string, id: string, data: R): Promise<R> {
              const col = validateIdentifier(collection, "collection");
              const recId = validateIdentifier(id, "record id");
              await client.query(
                `INSERT INTO amos_kv_records (org_id, collection, record_id, data, updated_at)
                 VALUES ($1, $2, $3, $4::jsonb, NOW())
                 ON CONFLICT (org_id, collection, record_id)
                 DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
                [orgId, col, recId, JSON.stringify(data)]
              );
              return data;
            },

            async getRecord<R>(collection: string, id: string): Promise<R | null> {
              const col = validateIdentifier(collection, "collection");
              const recId = validateIdentifier(id, "record id");
              const res = await client.query<{ data: R }>(
                `SELECT data FROM amos_kv_records
                 WHERE org_id = $1 AND collection = $2 AND record_id = $3`,
                [orgId, col, recId]
              );
              return res.rows.length > 0 ? res.rows[0].data : null;
            },

            async listRecords<R>(
              collection: string,
              opts?: { limit?: number; offset?: number }
            ): Promise<R[]> {
              const col = validateIdentifier(collection, "collection");
              const rawLimit = opts?.limit as number | undefined;
                          const limit =
                            Number.isFinite(rawLimit) && (rawLimit as number) > 0
                              ? Math.min(1000, Math.floor(rawLimit as number))
                              : 100;
              const rawOffset = opts?.offset as number | undefined;
                          const offset =
                            Number.isFinite(rawOffset) && (rawOffset as number) > 0
                              ? Math.floor(rawOffset as number)
                              : 0;
              const res = await client.query<{ data: R }>(
                `SELECT data FROM amos_kv_records
                 WHERE org_id = $1 AND collection = $2
                 ORDER BY updated_at DESC
                 LIMIT $3 OFFSET $4`,
                [orgId, col, limit, offset]
              );
              return res.rows.map((r) => r.data);
            },

            async deleteRecord(collection: string, id: string): Promise<boolean> {
              const col = validateIdentifier(collection, "collection");
              const recId = validateIdentifier(id, "record id");
              const res = await client.query(
                `DELETE FROM amos_kv_records
                 WHERE org_id = $1 AND collection = $2 AND record_id = $3`,
                [orgId, col, recId]
              );
              return (res.rowCount ?? 0) > 0;
            },

            async appendNdjson(): Promise<void> {
              // Postgres tables are canonical; NDJSON append log is only used in file-dev mode.
            },
          };

          const result = await fn(ctx);
          await client.query("COMMIT");
          return result;
        } catch (err) {
          try {
            await client.query("ROLLBACK");
          } catch {
            // Preserve the original error.
          }
          throw err;
        } finally {
          client.release();
        }
      }

      if (!fallbackFilePath) {
        throw new Error("AMOS DB: fallbackFilePath is unavailable in file-dev mode");
      }

      return runSerialized(async () => {
        const store = readFileStore(fallbackFilePath);
        let dirty = false;
        const pendingNdjson: Array<{ streamName: string; entry: unknown }> = [];

        const getOrgCollections = () => {
          if (!store.orgs[orgId]) {
            store.orgs[orgId] = {};
          }
          return store.orgs[orgId];
        };

        const ctx: AmosOrgContext = {
          orgId,
          storageMode: "file-dev",

          async query(): Promise<never> {
            throw new Error(
              "AMOS DB: Raw SQL query() is unavailable in 'file-dev' mode. Configure DATABASE_URL for PostgreSQL or use org-scoped record helpers (putRecord/getRecord/listRecords/deleteRecord)."
            );
          },

          async putRecord<R>(collection: string, id: string, data: R): Promise<R> {
            const col = validateIdentifier(collection, "collection");
            const recId = validateIdentifier(id, "record id");
            const orgCols = getOrgCollections();
            if (!orgCols[col]) {
              orgCols[col] = {};
            }
            const now = new Date().toISOString();
            const existing = orgCols[col][recId];
            const cloned = structuredClone(data);
            orgCols[col][recId] = {
              id: recId,
              data: cloned,
              createdAt: existing?.createdAt ?? now,
              updatedAt: now,
            };
            dirty = true;
            return structuredClone(cloned);
          },

          async getRecord<R>(collection: string, id: string): Promise<R | null> {
            const col = validateIdentifier(collection, "collection");
            const recId = validateIdentifier(id, "record id");
            const envelope = store.orgs[orgId]?.[col]?.[recId];
            return envelope ? (structuredClone(envelope.data) as R) : null;
          },

          async listRecords<R>(
            collection: string,
            opts?: { limit?: number; offset?: number }
          ): Promise<R[]> {
            const col = validateIdentifier(collection, "collection");
            const entries = Object.values(store.orgs[orgId]?.[col] ?? {});
            entries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
            const rawOffset = opts?.offset as number | undefined;
                        const offset =
                          Number.isFinite(rawOffset) && (rawOffset as number) > 0
                            ? Math.floor(rawOffset as number)
                            : 0;
            const rawLimit = opts?.limit as number | undefined;
                        const limit =
                          Number.isFinite(rawLimit) && (rawLimit as number) > 0
                            ? Math.min(1000, Math.floor(rawLimit as number))
                            : 100;
            return entries
              .slice(offset, offset + limit)
              .map((e) => structuredClone(e.data) as R);
          },

          async deleteRecord(collection: string, id: string): Promise<boolean> {
            const col = validateIdentifier(collection, "collection");
            const recId = validateIdentifier(id, "record id");
            const bucket = store.orgs[orgId]?.[col];
            if (!bucket || !(recId in bucket)) {
              return false;
            }
            delete bucket[recId];
            dirty = true;
            return true;
          },

          async appendNdjson(streamName: string, entry: unknown): Promise<void> {
            const safeName = streamName.replace(/[^a-zA-Z0-9._-]/g, "_");
            pendingNdjson.push({ streamName: safeName, entry });
          },
        };

        const result = await fn(ctx);

        if (dirty) {
          store.updatedAt = new Date().toISOString();
          writeFileStoreAtomic(fallbackFilePath, store);
        }

        if (pendingNdjson.length > 0) {
          const baseDir = path.dirname(fallbackFilePath);
          mkdirSync(baseDir, { recursive: true });
          for (const item of pendingNdjson) {
            const ndjsonPath = path.join(baseDir, `${item.streamName}.ndjson`);
            appendFileSync(ndjsonPath, JSON.stringify(item.entry) + "\n", "utf8");
          }
        }

        return result;
      });
    },

    async query<T = Record<string, unknown>>(
      text: string,
      params?: unknown[]
    ): Promise<PgQueryResult<T>> {
      if (storageMode !== "postgres" || !pool) {
        throw new Error(
          "AMOS DB: Raw SQL query() requires PostgreSQL (DATABASE_URL). Current storageMode is 'file-dev'."
        );
      }
      return pool.query<T>(text, params);
    },

    async health(meta: AmosHealthMeta = {}): Promise<AmosHealthPayload> {
      const base: AmosHealthPayload = {
        ok: true,
        service: meta.service ?? "amos-app",
        version: meta.version ?? "1.0.0",
        mode: meta.mode ?? "sandbox",
        storageMode,
        databaseConfigured: hasPostgres,
        demoMode: process.env.AMOS_DEMO_MODE === "1",
        activeSandboxSessions: sandboxStore.size(),
        maxSandboxSessions: sandboxStore.maxSessions,
        receiptSchema: "amos.receipt.v2",
        timestamp: new Date().toISOString(),
        ...(meta.extra ?? {}),
      };

      if (storageMode === "postgres" && pool) {
        try {
          await pool.query("SELECT 1 AS ok");
        } catch (err) {
          return {
            ...base,
            ok: false,
            error: err instanceof Error ? err.message : "Database connectivity check failed",
          };
        }
      }

      return base;
    },

    async close(): Promise<void> {
      if (pool) {
        await pool.end();
      }
    },
  };
}
