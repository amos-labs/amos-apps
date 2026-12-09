import { APP_CONFIG, db, ensureAppSchema } from "../../../lib/amos.ts";

export async function GET() {
  await ensureAppSchema();
  const payload = await db.health({
    service: APP_CONFIG.slug,
    version: APP_CONFIG.version,
  });
  return Response.json(payload, { status: payload.ok ? 200 : 503 });
}
