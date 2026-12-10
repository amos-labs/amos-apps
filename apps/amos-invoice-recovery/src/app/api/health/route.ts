import {
  APP_NAME,
  APP_SLUG,
  APP_VERSION,
  ECOSYSTEM,
  PRODUCT_SHAPE,
  ensureAppSchema,
  getDb,
} from "../../../lib/amos.ts";

export async function GET(): Promise<Response> {
  await ensureAppSchema();
  const payload = await getDb().health({
    service: APP_SLUG,
    version: APP_VERSION,
    extra: {
      name: APP_NAME,
      product_shape: PRODUCT_SHAPE,
      ecosystem: ECOSYSTEM,
    },
  });
  return Response.json(payload, { status: payload.ok ? 200 : 503 });
}
