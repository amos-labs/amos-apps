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

export async function GET(
  request: Request = new Request("http://localhost:3000/api/health")
): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);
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
  } catch (err) {
    if (err instanceof AmosAuthError) {
      return err.toResponse();
    }
    return Response.json(
      { ok: false, service: APP_SLUG, error: "health_check_failed" },
      { status: 503 }
    );
  }
}
