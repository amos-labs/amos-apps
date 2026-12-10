import {
  APP_SLUG,
  APP_VERSION,
  ECOSYSTEM,
  PRODUCT_SHAPE,
} from "../../../lib/config.ts";
import { ensureAppSchema, getDb } from "../../../lib/amos.ts";

export async function GET() {
  await ensureAppSchema();
  const payload = await getDb().health({
    service: APP_SLUG,
    version: APP_VERSION,
    extra: {
      product_shape: PRODUCT_SHAPE,
      ecosystem: ECOSYSTEM,
    },
  });
  return Response.json(payload, { status: payload.ok ? 200 : 503 });
}
