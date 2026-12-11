import {
  AmosAuthError,
  DEFAULT_AMOS_JWKS_URL,
  requireEntitlement,
  requireScopes,
  verifyAmosRequest,
  type AmosIdentity,
  type VerifyAmosRequestOptions,
} from "./auth.js";
import type { AmosDb } from "./db.js";
import {
  createOperationReceiptV2,
  persistAndEmitReceipt,
  RECEIPT_SCHEMA_ID,
  type OperationReceiptV2,
  type PersistReceiptOptions,
  type ReceiptValidationCheck,
  type ScopeClassification,
} from "./receipts.js";

export type McpToolAccess = "read" | "write";

export interface McpToolContext {
  identity: AmosIdentity | null;
  db?: AmosDb;
  request: Request;
  demo: boolean;
}

export interface McpToolDefinition<TArgs = Record<string, unknown>> {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /**
   * Access classification. Defaults to `"write"` (fail-closed) when omitted so state-mutating
   * tools are never accidentally left unauthenticated. Mark pure read tools as `"read"`.
   */
  access?: McpToolAccess;
  /** Required subscription entitlement key (defaults to handler defaultEntitlement or "app.access"). */
  requiredEntitlement?: string;
  /** Optional OAuth/MCP scopes required for this tool. */
  requiredScopes?: string[];
  /** Scope classification recorded in OperationReceipt v2. */
  scopeClassification?: ScopeClassification;
  /** Named guardrails recorded in OperationReceipt v2. */
  guardrails?: string[];
  /** Execute the tool and return JSON-serializable structured data. */
  handler: (args: TArgs, ctx: McpToolContext) => Promise<unknown> | unknown;
}

export interface McpAuthConfig extends VerifyAmosRequestOptions {
  /** Require authentication + entitlement for read tools as well (default false). */
  requireAuthForReads?: boolean;
  /** Default entitlement key enforced on authenticated tool calls (default "app.access"). */
  defaultEntitlement?: string;
}

export interface CreateMcpHandlerOptions {
  appName: string;
  appSlug?: string;
  version: string;
  endpoint?: string;
  instructions?: string;
  tools: McpToolDefinition<any>[];
  auth?: McpAuthConfig;
  db?: AmosDb;
  receiptOptions?: PersistReceiptOptions;
}

export interface McpHandler {
  GET: (request?: Request) => Promise<Response>;
  POST: (request: Request) => Promise<Response>;
  tools: ReadonlyArray<McpToolDefinition<any>>;
}

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function jsonRpcResult(id: string | number | null, result: unknown, status = 200): Response {
  return Response.json(
    {
      jsonrpc: "2.0",
      id,
      result,
    },
    { status }
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function jsonRpcError(
  id: string | number | null,
  code: number,
  message: string,
  status = 200,
  data?: Record<string, unknown>
): Response {
  return Response.json(
    {
      jsonrpc: "2.0",
      id,
      error: {
        code,
        message,
        ...(data ? { data } : {}),
      },
    },
    { status }
  );
}

function hasAuthHeaders(request: Request): boolean {
  return Boolean(
    request.headers.get("x-amos-identity") || request.headers.get("authorization")
  );
}

/**
 * Create a standard JSON-RPC 2.0 MCP HTTP handler (`GET` discovery + `POST` JSON-RPC)
 * with built-in AMOS JWT/JWKS authentication, entitlement & scope enforcement,
 * and automatic canonical `OperationReceipt` v2 emission on every write tool call.
 */
export function createMcpHandler(config: CreateMcpHandlerOptions): McpHandler {
  const appSlug = config.appSlug ?? slugify(config.appName);
  const endpoint = config.endpoint ?? "/api/mcp";
  const authConfig: McpAuthConfig = config.auth ?? {};
  const defaultEntitlement = authConfig.defaultEntitlement ?? "app.access";
  const toolMap = new Map<string, McpToolDefinition<any>>();

  for (const tool of config.tools) {
    if (toolMap.has(tool.name)) {
      throw new Error(`Duplicate MCP tool name: '${tool.name}'`);
    }
    toolMap.set(tool.name, tool);
  }

  const publicToolSpecs = config.tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    annotations: {
      readOnlyHint: (tool.access ?? "write") === "read",
      access: tool.access ?? "write",
      scopeClassification:
        tool.scopeClassification ??
        ((tool.access ?? "write") === "read" ? "read_only" : "data_modifying"),
      requiredEntitlement: tool.requiredEntitlement ?? defaultEntitlement,
      requiredScopes: tool.requiredScopes ?? [],
    },
  }));

  async function GET(): Promise<Response> {
    return Response.json({
      ok: true,
      protocol: "mcp-jsonrpc-2.0",
      receipt_schema: RECEIPT_SCHEMA_ID,
      server: {
        name: appSlug,
        displayName: config.appName,
        version: config.version,
      },
      endpoint,
      auth: {
        type: "jwt_jwks_or_hs256",
        headers: ["X-Amos-Identity", "Authorization"],
        jwks_url: authConfig.jwksUrl ?? process.env.AMOS_JWKS_URL ?? DEFAULT_AMOS_JWKS_URL,
        required_entitlement: defaultEntitlement,
        fail_closed: true,
      },
      tools: publicToolSpecs.map((t) => ({
        name: t.name,
        description: t.description,
        access: t.annotations.access,
      })),
    });
  }

  async function POST(request: Request): Promise<Response> {
    let rawPayload: unknown;
    try {
      rawPayload = await request.json();
    } catch {
      return jsonRpcError(null, -32700, "Parse error: invalid JSON body", 400);
    }

    if (!isPlainObject(rawPayload)) {
      return jsonRpcError(
        null,
        -32600,
        "Invalid Request: JSON-RPC payload must be a JSON object",
        400
      );
    }

    const payload = rawPayload as JsonRpcRequest;
    const id = payload?.id ?? null;

    if (payload.jsonrpc !== "2.0" || typeof payload.method !== "string") {
      return jsonRpcError(
        id,
        -32600,
        "Invalid Request: jsonrpc must be '2.0' and method must be a string",
        400
      );
    }

    if (payload.params !== undefined && payload.params !== null && !isPlainObject(payload.params)) {
      return jsonRpcError(
        id,
        -32602,
        "Invalid params: JSON-RPC params must be a JSON object",
        400
      );
    }

    if (
      payload.method === "tools/call" &&
      isPlainObject(payload.params) &&
      payload.params.arguments !== undefined &&
      payload.params.arguments !== null &&
      !isPlainObject(payload.params.arguments)
    ) {
      return jsonRpcError(
        id,
        -32602,
        "Invalid params: 'arguments' must be a JSON object",
        400
      );
    }

    try {
      return await dispatch(request, payload, id);
    } catch {
      return jsonRpcError(
        id,
        -32603,
        "Internal MCP server error",
        500
      );
    }
  }

  async function dispatch(
    request: Request,
    payload: JsonRpcRequest,
    id: string | number | null
  ): Promise<Response> {
    switch (payload.method) {
      case "initialize": {
        return jsonRpcResult(id, {
          protocolVersion: "2024-11-05",
          capabilities: {
            tools: { listChanged: false },
          },
          serverInfo: {
            name: appSlug,
            displayName: config.appName,
            version: config.version,
          },
          receiptSchema: RECEIPT_SCHEMA_ID,
          instructions:
            config.instructions ??
            `Governed AMOS MCP server for ${config.appName}. Write tool calls require valid AMOS identity + active entitlement and automatically emit canonical OperationReceipt v2 records.`,
        });
      }

      case "notifications/initialized": {
        return jsonRpcResult(id, {});
      }

      case "ping": {
        return jsonRpcResult(id, { ok: true, timestamp: new Date().toISOString() });
      }

      case "tools/list": {
        return jsonRpcResult(id, {
          tools: publicToolSpecs,
        });
      }

      case "tools/call": {
        const params = payload.params ?? {};
        const toolName = typeof params.name === "string" ? params.name.trim() : "";
        const args =
          params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
            ? (params.arguments as Record<string, unknown>)
            : {};

        if (!toolName) {
          return jsonRpcError(id, -32602, "Invalid params: tools/call requires 'name'", 400);
        }

        const tool = toolMap.get(toolName);
        if (!tool) {
          return jsonRpcError(id, -32602, `Unknown tool: ${toolName}`, 404);
        }

        const access: McpToolAccess = tool.access ?? "write";
        const isWrite = access === "write";
        const requireAuth = isWrite || Boolean(authConfig.requireAuthForReads);
        const entitlementKey = tool.requiredEntitlement ?? defaultEntitlement;
        const requiredScopes = tool.requiredScopes ?? [];

        let identity: AmosIdentity | null = null;
        let isDemo = false;

        try {
          if (requireAuth || hasAuthHeaders(request)) {
            identity = await verifyAmosRequest(request, authConfig);
            isDemo = identity.demo;

            if (requireAuth) {
              const ent = requireEntitlement(identity, entitlementKey, {
                allowDemoMode:
                  authConfig.allowSandboxHeader === true &&
                  identity.orgId.startsWith("sandbox_")
                    ? true
                    : authConfig.allowDemoMode,
              });
              isDemo = ent.demo;

              if (requiredScopes.length > 0 && !identity.demo) {
                requireScopes(identity, requiredScopes);
              }
            }
          }
        } catch (err) {
          if (err instanceof AmosAuthError) {
            const rpcCode = err.status === 401 ? -32001 : -32003;
            return jsonRpcError(id, rpcCode, err.message, err.status, {
              code: err.code,
              tool: toolName,
              access,
            });
          }
          throw err;
        }

        const scopeClassification: ScopeClassification =
          tool.scopeClassification ?? (isWrite ? "data_modifying" : "read_only");
        const guardrails = Array.from(
          new Set([
            "mcp_jsonrpc_2_0",
            ...(isWrite ? ["authenticated_write", `entitlement:${entitlementKey}`] : ["read_only"]),
            ...(isDemo ? ["demo_sandbox_mode"] : []),
            ...(tool.guardrails ?? []),
          ])
        );

        let toolResult: unknown;
        let executionFailed = false;
        try {
          toolResult = await tool.handler(args, {
            identity,
            db: config.db,
            request,
            demo: isDemo,
          });
        } catch {
          executionFailed = true;
        }

        let receipt: OperationReceiptV2 | undefined;

        if (isWrite && identity) {
          const checks: ReceiptValidationCheck[] = [
            {
              id: "identity_verified",
              status: "passed",
              detail: `authMode=${identity.authMode}; actor=${identity.userId}; org=${identity.orgId}`,
            },
            {
              id: "entitlement_enforced",
              status: "passed",
              detail: `entitlement=${entitlementKey}; demo=${String(isDemo)}`,
            },
            ...(requiredScopes.length > 0
              ? [
                  {
                    id: "scopes_enforced",
                    status: (isDemo ? "skipped" : "passed") as "passed" | "skipped",
                    detail: `required=${requiredScopes.join(",")}`,
                  },
                ]
              : []),
            {
              id: "tool_execution",
              status: executionFailed ? "failed" : "passed",
              detail: executionFailed
                ? `tool=${toolName} execution failed`
                : `tool=${toolName} completed cleanly`,
            },
          ];

          receipt = createOperationReceiptV2({
            orgId: identity.orgId,
            tenantId: identity.tenantId,
            actor: identity.email ?? identity.userId,
            operation: `mcp.tools.call.${toolName}`,
            intent: {
              summary: `MCP write tool '${toolName}' invoked on ${appSlug}`,
              self_modifying: scopeClassification === "self_modifying",
              scope_classification: scopeClassification,
            },
            guardrails,
            validation: checks,
            inputs: {
              tool: toolName,
              arguments: args,
            },
            outputs: executionFailed ? null : toolResult ?? null,
            resultSummary: executionFailed
              ? `MCP tool '${toolName}' failed during execution`
              : `MCP tool '${toolName}' succeeded`,
            metadata: {
              app_slug: appSlug,
              app_version: config.version,
              auth_mode: identity.authMode,
              demo: isDemo,
            },
          });

          if (config.db) {
            await persistAndEmitReceipt(config.db, receipt, config.receiptOptions);
          }
        }

        if (executionFailed) {
          return jsonRpcError(id, -32603, "Internal MCP server error", 500);
        }

        const structured: Record<string, unknown> =
          toolResult && typeof toolResult === "object" && !Array.isArray(toolResult)
            ? {
                ...(toolResult as Record<string, unknown>),
                ...(receipt ? { receipt } : {}),
                ...(isDemo ? { demo: true } : {}),
              }
            : {
                data: toolResult ?? null,
                ...(receipt ? { receipt } : {}),
                ...(isDemo ? { demo: true } : {}),
              };

        return jsonRpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(structured, null, 2) }],
          structuredContent: structured,
          isError: false,
        });
      }

      default:
        return jsonRpcError(id, -32601, `Method not found: ${payload.method}`, 404);
    }
  }

  return {
    GET,
    POST,
    tools: config.tools,
  };
}

export interface AgentCardPricingPlan {
  id: string;
  name: string;
  price_monthly_usd: number;
  seats?: string;
  features?: string[];
}

export interface AgentCardConfig {
  name: string;
  slug: string;
  version: string;
  description: string;
  productShape?: string;
  targetBuyer?: string;
  mcpEndpoint?: string;
  jwksUrl?: string;
  requiredEntitlement?: string;
  capabilities?: string[];
  tools?: Array<{
    name: string;
    description: string;
    access?: McpToolAccess;
    governance?: string;
  }>;
  pricing?: {
    currency?: string;
    billing_provider?: string;
    summary: string;
    checkout_url?: string;
    plans?: AgentCardPricingPlan[];
  };
  governanceRails?: Record<string, string>;
  entrypoints?: Record<string, string>;
  ecosystemLinks?: Record<string, string>;
}

/**
 * Generate a compliant AMOS `/.well-known/agent.json` Agent Card document.
 */
export function buildAgentCard(config: AgentCardConfig): Record<string, unknown> {
  const mcpEndpoint = config.mcpEndpoint ?? "/api/mcp";
  const jwksUrl = config.jwksUrl ?? DEFAULT_AMOS_JWKS_URL;
  const requiredEntitlement = config.requiredEntitlement ?? "app.access";

  return {
    schema_version: "1.0.0",
    name: config.name,
    slug: config.slug,
    version: config.version,
    description: config.description,
    product_shape: config.productShape ?? "standalone-app",
    ecosystem: "amos",
    ...(config.targetBuyer ? { target_buyer: config.targetBuyer } : {}),
    receipt_schema: RECEIPT_SCHEMA_ID,
    mcp_endpoint: mcpEndpoint,
    mcp_protocol: "jsonrpc-2.0",
    mcp_tools: (config.tools ?? []).map((t) => ({
      name: t.name,
      description: t.description,
      access: t.access ?? "write",
      governance:
        t.governance ??
        ((t.access ?? "write") === "read" ? "read_only" : "authenticated_receipted_write"),
    })),
    auth: {
      type: "jwt_jwks_or_hs256",
      headers: ["X-Amos-Identity", "Authorization"],
      jwks_url: jwksUrl,
      required_entitlement: requiredEntitlement,
      fail_closed: true,
      demo_mode_opt_in: "AMOS_DEMO_MODE=1",
    },
    pricing: {
      currency: config.pricing?.currency ?? "USD",
      billing_provider: config.pricing?.billing_provider ?? "stripe_connect",
      summary: config.pricing?.summary ?? "Contact AMOS Marketplace for pricing",
      ...(config.pricing?.checkout_url ? { checkout_url: config.pricing.checkout_url } : {}),
      plans: config.pricing?.plans ?? [],
    },
    capabilities: config.capabilities ?? [
      "mcp_jsonrpc_2_0",
      "amos_receipt_v2",
      "postgres_force_rls",
      "human_approval_queue",
    ],
    governance_rails: config.governanceRails ?? {
      auth_policy:
        "All state-mutating API and MCP write calls require a verified AMOS JWT (JWKS or HS256) and active subscription entitlement. Unauthenticated calls fail closed with HTTP 401/403.",
      approval_policy:
        "High-impact or external actions park in the human approval queue and sync to the AMOS Portfolio Inbox.",
      audit_policy:
        "Every state-mutating operation emits a canonical OperationReceipt v2 with deterministic SHA-256 receipt_hash.",
    },
    entrypoints: {
      dashboard: "/",
      health: "/api/health",
      mcp: mcpEndpoint,
      agent_card: "/.well-known/agent.json",
      llms_txt: "/llms.txt",
      ...(config.entrypoints ?? {}),
    },
    ecosystem_links: {
      amos_labs: "https://amoslabs.com",
      amos_marketplace: "https://marketplace.amoslabs.com",
      amos_whitepaper: "https://github.com/amos-labs/.github/blob/main/WHITEPAPER.md",
      ...(config.ecosystemLinks ?? {}),
    },
  };
}

/**
 * Generate a compliant AMOS `/llms.txt` discovery file for humans and AI agents.
 */
export function buildLlmsTxt(config: AgentCardConfig): string {
  const mcpEndpoint = config.mcpEndpoint ?? "/api/mcp";
  const jwksUrl = config.jwksUrl ?? DEFAULT_AMOS_JWKS_URL;
  const requiredEntitlement = config.requiredEntitlement ?? "app.access";
  const pricingSummary = config.pricing?.summary ?? "Available via AMOS Marketplace";
  const checkoutLine = config.pricing?.checkout_url
    ? `- **Checkout / Marketplace:** ${config.pricing.checkout_url}`
    : "- **AMOS Marketplace:** https://marketplace.amoslabs.com";

  const toolLines =
    config.tools && config.tools.length > 0
      ? config.tools
          .map(
            (t) =>
              `- \`${t.name}\` (${t.access ?? "write"}): ${t.description}`
          )
          .join("\n")
      : "- See `POST /api/mcp` (`tools/list`) for live tool schemas.";

  return [
    `# ${config.name} (\`${config.slug}\`)`,
    "",
    `> ${config.description}`,
    "",
    "## Pricing & Ecosystem",
    `- **Version:** ${config.version}`,
    `- **Product Shape:** \`${config.productShape ?? "standalone-app"}\` (AMOS ecosystem)`,
    `- **Pricing:** ${pricingSummary}`,
    checkoutLine,
    "- **AMOS Ecosystem:** https://amoslabs.com | https://marketplace.amoslabs.com",
    "",
    "## Authentication, Governance & Receipts",
    `- **Auth:** JWT verified via JWKS (\`${jwksUrl}\`) or HS256 service secret via \`X-Amos-Identity\` or \`Authorization: Bearer <jwt>\``,
    `- **Required Entitlement:** \`${requiredEntitlement}\` (fail-closed HTTP 401/403; explicit preview opt-in via \`AMOS_DEMO_MODE=1\`)`,
    `- **Receipt Schema:** \`${RECEIPT_SCHEMA_ID}\` (canonical OperationReceipt v2 with deterministic SHA-256 \`receipt_hash\`)`,
    "- **Approvals:** High-impact external actions enter the Human Approval Queue and sync to AMOS Portfolio Inbox.",
    "",
    "## Entrypoints",
    "- `/` — Web workspace & operational dashboard",
    "- `/api/health` — Live health & truthful storage mode probe (`postgres` | `file-dev`)",
    `- \`${mcpEndpoint}\` — Authenticated JSON-RPC 2.0 MCP server`,
    "- `/.well-known/agent.json` — Machine-readable Agent Card",
    "- `/llms.txt` — This orientation document",
    "",
    "## MCP Tools",
    toolLines,
    "",
  ].join("\n");
}
