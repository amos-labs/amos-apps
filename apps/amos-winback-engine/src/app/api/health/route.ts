import {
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
    const req = request ?? new Request("http://localhost:3000/api/health");
    const session = await resolveRequestSession(req);
    await ensureAppSchema();
    const health = await getDb().health({
      service: APP_SLUG,
      version: APP_VERSION,
      mode: session.mode,
      extra: {
        product_shape: PRODUCT_SHAPE,
        ecosystem: ECOSYSTEM,
      },
    });
    return jsonWithSession(health, session, {
      status: health.ok ? 200 : 503,
    });
  } catch (error) {
    if (error instanceof AmosAuthError) {
      return error.toResponse();
    }
    return Response.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Health check failed",
      },
      { status: 500 }
    );
  }
}
