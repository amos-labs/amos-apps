import { AmosAuthError } from "@amos/app-sdk";
import {
  APP_SLUG,
  APP_VERSION,
  ECOSYSTEM,
  PRODUCT_SHAPE,
} from "../../../lib/config.ts";
import {
  ensureAppSchema,
  getDb,
  jsonWithSession,
  resolveSessionRequest,
} from "../../../lib/amos.ts";

export async function GET(request?: Request) {
  await ensureAppSchema();
  if (request) {
    try {
      const session = await resolveSessionRequest(request);
      const payload = await getDb().health({
        service: APP_SLUG,
        version: APP_VERSION,
        mode: session.mode,
        extra: {
          product_shape: PRODUCT_SHAPE,
          ecosystem: ECOSYSTEM,
        },
      });
      return jsonWithSession(payload, session, {
        status: payload.ok ? 200 : 503,
      });
    } catch (err) {
      if (err instanceof AmosAuthError) return err.toResponse();
    }
  }

  const payload = await getDb().health({
    service: APP_SLUG,
    version: APP_VERSION,
    mode: "sandbox",
    extra: {
      product_shape: PRODUCT_SHAPE,
      ecosystem: ECOSYSTEM,
    },
  });
  return Response.json(payload, { status: payload.ok ? 200 : 503 });
}
