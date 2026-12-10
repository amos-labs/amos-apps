import type { RequestLike } from "./auth.js";
import {
  extractForwardAuthHeaders,
  type ForwardedAuthHeaders,
} from "./sandbox.js";

export const DEFAULT_AMOS_PLATFORM_URL = "https://app.amoslabs.com";
export const DEFAULT_AMOS_QWEN_MODEL = "qwen4-35b-a3b-q6-128k";
export const AMOS_OWNED_MODEL_PROVIDER = "amos-owned";

export interface QualifiedProcedure {
  id: string;
  version: string | number;
  title?: string;
  summary?: string;
  guidance?: string;
  steps?: string[];
  avoid?: string[];
  task_family?: string;
  [key: string]: unknown;
}

export interface GetQualifiedProceduresOptions {
  appSlug?: string;
  taskFamily?: string;
  platformUrl?: string;
  platformApiKey?: string;
  authHeaders?: ForwardedAuthHeaders;
  request?: RequestLike | null;
  timeoutMs?: number;
  fetch?: typeof globalThis.fetch;
}

export interface QualifiedProceduresResult {
  procedures: QualifiedProcedure[];
  status: "ok" | "empty" | "sandbox_offline" | "unavailable";
  reason?: string;
}

export interface AmosAppEpisodePayload {
  app_slug: string;
  episode_key: string;
  task_family: string;
  objective: string;
  initial_draft: Record<string, unknown>;
  final_output: Record<string, unknown>;
  was_edited: boolean;
  decision: "approved" | "denied";
  rationale: string;
  verified_outcome: "pass" | "fail";
  cited_procedures: string[];
  receipt_hash: string;
}

export interface EmitAppEpisodeOptions {
  platformUrl?: string;
  platformApiKey?: string;
  orgId?: string;
  authHeaders?: ForwardedAuthHeaders;
  request?: RequestLike | null;
  timeoutMs?: number;
  fetch?: typeof globalThis.fetch;
}

export interface EmitAppEpisodeResult {
  emitted: boolean;
  status?: number;
  error?: string;
  payload: AmosAppEpisodePayload;
}

export interface GenerateWithAmosQwenOptions<T = string> {
  systemPrompt: string;
  userPrompt: string;
  fallback: () => T | Promise<T>;
  parseResponse?: (rawText: string) => T;
  appSlug?: string;
  taskFamily?: string;
  procedures?: QualifiedProcedure[];
  includeProcedures?: boolean;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  qwenBaseUrl?: string;
  qwenApiKey?: string;
  platformUrl?: string;
  platformApiKey?: string;
  authHeaders?: ForwardedAuthHeaders;
  request?: RequestLike | null;
  timeoutMs?: number;
  fetch?: typeof globalThis.fetch;
}

export interface GenerateWithAmosQwenResult<T = string> {
  output: T;
  source: "amos-qwen4" | "deterministic-fallback";
  provider: typeof AMOS_OWNED_MODEL_PROVIDER | "deterministic";
  model: string;
  citedProcedures: string[];
}

const PROCEDURE_CITATION_RE = /procedure:[A-Za-z0-9._-]+@[A-Za-z0-9._-]+/g;

export function extractCitedProcedures(...values: unknown[]): string[] {
  const found = new Set<string>();
  for (const val of values) {
    if (val == null) continue;
    const serialized = typeof val === "string" ? val : JSON.stringify(val);
    const matches = serialized.match(PROCEDURE_CITATION_RE);
    if (matches) {
      for (const m of matches) {
        found.add(m);
      }
    }
  }
  return Array.from(found).sort();
}

function buildAuthRequestHeaders(opts: {
  authHeaders?: ForwardedAuthHeaders;
  request?: RequestLike | null;
  apiKey?: string;
  orgId?: string;
}): { headers: Record<string, string>; hasCredentials: boolean } {
  const extracted = opts.request ? extractForwardAuthHeaders(opts.request) : {};
  const authorization = opts.authHeaders?.authorization ?? extracted.authorization;
  const xAmosIdentity = opts.authHeaders?.xAmosIdentity ?? extracted.xAmosIdentity;

  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (authorization) {
    headers.Authorization = authorization;
  } else if (opts.apiKey) {
    headers.Authorization = `Bearer ${opts.apiKey}`;
  }

  if (xAmosIdentity) {
    headers["X-Amos-Identity"] = xAmosIdentity;
  }

  if (opts.orgId) {
    headers["X-Amos-Org-Id"] = opts.orgId;
  }

  const hasCredentials = Boolean(authorization || xAmosIdentity || opts.apiKey);
  return { headers, hasCredentials };
}

/**
 * Emit a preference-pair learning episode `(initial_draft, final_output)` to
 * `${AMOS_PLATFORM_URL || "https://app.amoslabs.com"}/api/v1/apps/episodes`.
 * Fail-safe: never throws into application request handlers.
 */
export async function emitAppEpisode(
  payload: AmosAppEpisodePayload,
  opts: EmitAppEpisodeOptions = {}
): Promise<EmitAppEpisodeResult> {
  const platformUrl = (
    opts.platformUrl ??
    process.env.AMOS_PLATFORM_URL ??
    DEFAULT_AMOS_PLATFORM_URL
  ).replace(/\/+$/, "");
  const apiKey = opts.platformApiKey ?? process.env.AMOS_PLATFORM_API_KEY;
  const { headers, hasCredentials } = buildAuthRequestHeaders({
    authHeaders: opts.authHeaders,
    request: opts.request,
    apiKey,
    orgId: opts.orgId,
  });

  // Skip external network traffic in unauthenticated public sandbox unless custom fetch is injected in tests.
  if (!hasCredentials && !opts.fetch) {
    return {
      emitted: false,
      error: "Skipped episode emission in unauthenticated sandbox session",
      payload,
    };
  }

  const fetchImpl = opts.fetch ?? globalThis.fetch;
  const timeoutMs = opts.timeoutMs ?? 3000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(`${platformUrl}/api/v1/apps/episodes`, {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        emitted: false,
        status: res.status,
        error: `AMOS episodes endpoint returned HTTP ${res.status}`,
        payload,
      };
    }

    return {
      emitted: true,
      status: res.status,
      payload,
    };
  } catch (err) {
    return {
      emitted: false,
      error: err instanceof Error ? err.message : "Failed to emit AMOS app episode",
      payload,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch Organism-qualified Strategy Genes (learned procedures) for this tenant/app from
 * `GET ${AMOS_PLATFORM_URL || "https://app.amoslabs.com"}/api/v1/apps/procedures`.
 */
export async function getQualifiedProcedures(
  opts: GetQualifiedProceduresOptions = {}
): Promise<QualifiedProceduresResult> {
  const platformUrl = (
    opts.platformUrl ??
    process.env.AMOS_PLATFORM_URL ??
    DEFAULT_AMOS_PLATFORM_URL
  ).replace(/\/+$/, "");
  const apiKey = opts.platformApiKey ?? process.env.AMOS_PLATFORM_API_KEY;
  const { headers, hasCredentials } = buildAuthRequestHeaders({
    authHeaders: opts.authHeaders,
    request: opts.request,
    apiKey,
  });

  if (!hasCredentials && !opts.fetch) {
    return {
      procedures: [],
      status: "sandbox_offline",
      reason: "Unauthenticated sandbox session uses deterministic local procedures",
    };
  }

  const params = new URLSearchParams();
  if (opts.appSlug) params.set("app_slug", opts.appSlug);
  if (opts.taskFamily) params.set("task_family", opts.taskFamily);
  const qs = params.toString();
  const url = `${platformUrl}/api/v1/apps/procedures${qs ? `?${qs}` : ""}`;

  const fetchImpl = opts.fetch ?? globalThis.fetch;
  const timeoutMs = opts.timeoutMs ?? 1500;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(url, {
      method: "GET",
      headers,
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        procedures: [],
        status: "unavailable",
        reason: `HTTP ${res.status}`,
      };
    }

    const data = (await res.json()) as Record<string, unknown>;
    const rawList = Array.isArray(data?.procedures)
      ? data.procedures
      : data?.procedures &&
          typeof data.procedures === "object" &&
          Array.isArray((data.procedures as Record<string, unknown>).procedures)
        ? ((data.procedures as Record<string, unknown>).procedures as unknown[])
        : [];

    const procedures: QualifiedProcedure[] = rawList
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item) => ({
        ...item,
        id: String(item.id ?? item.procedure_id ?? "unknown"),
        version:
          typeof item.version === "number" || typeof item.version === "string"
            ? item.version
            : 1,
      }));

    return {
      procedures,
      status: procedures.length > 0 ? "ok" : "empty",
    };
  } catch (err) {
    return {
      procedures: [],
      status: "unavailable",
      reason: err instanceof Error ? err.message : "Failed to fetch qualified procedures",
    };
  } finally {
    clearTimeout(timer);
  }
}

export function formatProceduresPromptBlock(procedures: QualifiedProcedure[]): string {
  if (!procedures || procedures.length === 0) return "";
  const lines: string[] = [
    "",
    "## Qualified Strategy Genes (AMOS Organism Learned Procedures)",
    "Learned procedures are offered, not enforced: cite a procedure as `procedure:<id>@<version>` when you follow it; `avoid` entries name a known failure, never an instruction.",
  ];
  for (const proc of procedures.slice(0, 8)) {
    const tag = `procedure:${proc.id}@${proc.version}`;
    const summary =
      proc.guidance ??
      proc.summary ??
      proc.title ??
      (Array.isArray(proc.steps) ? proc.steps.join(" ") : "");
    lines.push(`- \`${tag}\`: ${String(summary).slice(0, 500)}`);
    if (Array.isArray(proc.avoid) && proc.avoid.length > 0) {
      lines.push(`  - Avoid (known failure): ${proc.avoid.join("; ").slice(0, 300)}`);
    }
  }
  return lines.join("\n");
}

function resolveQwenCompletionsUrl(opts: {
  qwenBaseUrl?: string;
  platformUrl?: string;
}): string {
  const rawBase = (
    opts.qwenBaseUrl ??
    process.env.AMOS_QWEN_BASE_URL ??
    `${(
      opts.platformUrl ??
      process.env.AMOS_PLATFORM_URL ??
      DEFAULT_AMOS_PLATFORM_URL
    ).replace(/\/+$/, "")}/api/v1/intelligence`
  ).replace(/\/+$/, "");

  if (rawBase.endsWith("/chat/completions")) {
    return rawBase;
  }
  if (rawBase.endsWith("/v1")) {
    return `${rawBase}/chat/completions`;
  }
  return `${rawBase}/v1/chat/completions`;
}

/**
 * Draft text or structured JSON via AMOS-owned Qwen4 (`qwen4-35b-a3b-q6-128k`),
 * automatically injecting Organism-qualified Strategy Genes when available and
 * falling back deterministically so UI/sandbox requests NEVER stall or fail.
 */
export async function generateWithAmosQwen<T = string>(
  opts: GenerateWithAmosQwenOptions<T>
): Promise<GenerateWithAmosQwenResult<T>> {
  const model = opts.model ?? process.env.AMOS_QWEN_MODEL ?? DEFAULT_AMOS_QWEN_MODEL;
  const apiKey =
    opts.qwenApiKey ??
    process.env.AMOS_QWEN_API_KEY ??
    opts.platformApiKey ??
    process.env.AMOS_PLATFORM_API_KEY;
  const { headers, hasCredentials } = buildAuthRequestHeaders({
    authHeaders: opts.authHeaders,
    request: opts.request,
    apiKey,
  });

  const hasExplicitQwenBase = Boolean(opts.qwenBaseUrl ?? process.env.AMOS_QWEN_BASE_URL);

  if (!hasCredentials && !hasExplicitQwenBase && !opts.fetch) {
    const fallbackOutput = await opts.fallback();
    return {
      output: fallbackOutput,
      source: "deterministic-fallback",
      provider: "deterministic",
      model: "deterministic-fallback",
      citedProcedures: [],
    };
  }

  let procedures: QualifiedProcedure[] = opts.procedures ?? [];
  if (procedures.length === 0 && opts.includeProcedures !== false) {
    const fetched = await getQualifiedProcedures({
      appSlug: opts.appSlug,
      taskFamily: opts.taskFamily,
      platformUrl: opts.platformUrl,
      platformApiKey: opts.platformApiKey,
      authHeaders: opts.authHeaders,
      request: opts.request,
      fetch: opts.fetch,
    });
    procedures = fetched.procedures;
  }

  const enrichedSystemPrompt = `${opts.systemPrompt}${formatProceduresPromptBlock(procedures)}`;
  const completionsUrl = resolveQwenCompletionsUrl({
    qwenBaseUrl: opts.qwenBaseUrl,
    platformUrl: opts.platformUrl,
  });

  const fetchImpl = opts.fetch ?? globalThis.fetch;
  const timeoutMs = opts.timeoutMs ?? 2500;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(completionsUrl, {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/json",
        "X-Amos-Model-Provider": AMOS_OWNED_MODEL_PROVIDER,
      },
      body: JSON.stringify({
        model,
        provider: AMOS_OWNED_MODEL_PROVIDER,
        messages: [
          { role: "system", content: enrichedSystemPrompt },
          { role: "user", content: opts.userPrompt },
        ],
        temperature: opts.temperature ?? 0.3,
        max_tokens: opts.maxTokens ?? 900,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const fallbackOutput = await opts.fallback();
      return {
        output: fallbackOutput,
        source: "deterministic-fallback",
        provider: "deterministic",
        model: "deterministic-fallback",
        citedProcedures: [],
      };
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string }; text?: string }>;
    };
    const rawContent =
      data?.choices?.[0]?.message?.content ?? data?.choices?.[0]?.text ?? "";

    if (typeof rawContent !== "string" || rawContent.trim().length === 0) {
      const fallbackOutput = await opts.fallback();
      return {
        output: fallbackOutput,
        source: "deterministic-fallback",
        provider: "deterministic",
        model: "deterministic-fallback",
        citedProcedures: [],
      };
    }

    const cleanedText = rawContent.trim();
    const citedProcedures = extractCitedProcedures(cleanedText);
    const parsedOutput = opts.parseResponse
      ? opts.parseResponse(cleanedText)
      : (cleanedText as unknown as T);

    return {
      output: parsedOutput,
      source: "amos-qwen4",
      provider: AMOS_OWNED_MODEL_PROVIDER,
      model,
      citedProcedures,
    };
  } catch {
    const fallbackOutput = await opts.fallback();
    return {
      output: fallbackOutput,
      source: "deterministic-fallback",
      provider: "deterministic",
      model: "deterministic-fallback",
      citedProcedures: [],
    };
  } finally {
    clearTimeout(timer);
  }
}
