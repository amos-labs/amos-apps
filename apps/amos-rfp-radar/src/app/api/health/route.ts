import {
  AMOS_TEMPLATES,
  APP_NAME,
  APP_SLUG,
  APP_VERSION,
  AmosAuthError,
  ECOSYSTEM,
  PRODUCT_SHAPE,
  ensureAppSchema,
  getDb,
  jsonWithSession,
  resolveRequestSession,
} from "../../../lib/amos.ts";

export async function GET(request?: Request): Promise<Response> {
  try {
    await ensureAppSchema();
    const session =
      request === undefined
        ? { mode: "sandbox" as const, setCookieHeader: null }
        : await resolveRequestSession(request);
    const payload = await getDb().health({
      service: APP_SLUG,
      version: APP_VERSION,
      mode: session.mode,
      extra: {
          name: APP_NAME,
          product_shape: PRODUCT_SHAPE,
          ecosystem: ECOSYSTEM,
          mcp_endpoint: "/api/mcp",
          amos_templates: [...AMOS_TEMPLATES],
      },
    });
    if (request === undefined) {
      return Response.json(payload, { status: payload.ok ? 200 : 503 });
    }
    return jsonWithSession(payload, session, {
      status: payload.ok ? 200 : 503,
    });
  } catch (err) {
    if (err instanceof AmosAuthError) return err.toResponse();
    return Response.json(
      { ok: false, service: APP_SLUG, error: "health_check_failed" },
      { status: 503 }
    );
  }
}
