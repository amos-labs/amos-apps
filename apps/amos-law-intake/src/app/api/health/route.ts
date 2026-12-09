import {
  APP_SLUG,
  APP_VERSION,
  ECOSYSTEM,
  PRODUCT_SHAPE,
} from "../../../lib/config.ts";

export async function GET() {
  return Response.json({
    ok: true,
    service: APP_SLUG,
    version: APP_VERSION,
    product_shape: PRODUCT_SHAPE,
    ecosystem: ECOSYSTEM,
    timestamp: new Date().toISOString(),
  });
}
