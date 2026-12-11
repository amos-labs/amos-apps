import { AmosAuthError } from "@amos/app-sdk";
import { APP_CONFIG, db, ensureAppSchema } from "../../../lib/amos.ts";

export async function GET() {
  try {
    await ensureAppSchema();
    const payload = await db.health({
      service: APP_CONFIG.slug,
      version: APP_CONFIG.version,
    });
    return Response.json(payload, { status: payload.ok ? 200 : 503 });
  } catch (err) {
    if (err instanceof AmosAuthError) return err.toResponse();
    return Response.json(
      { ok: false, service: APP_CONFIG.slug, error: "health_check_failed" },
      { status: 503 }
    );
  }
}
