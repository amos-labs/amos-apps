import { AmosAuthError, listReceipts } from "@amos/app-sdk";
import {
  ensureAppSchema,
  getDb,
  jsonWithSession,
  resolveSessionRequest,
} from "../../../lib/amos.ts";
import { getDashboardSnapshot } from "../../../lib/store.ts";

export async function GET(request: Request) {
  try {
    await ensureAppSchema();
    const session = await resolveSessionRequest(request);
    const db = getDb();

    // Ensure sandbox sessions have their baseline demo dataset seeded cleanly on first visit.
    await getDashboardSnapshot(session.orgId);

    const receipts = await listReceipts(db, session.orgId, { limit: 100 });
    return jsonWithSession(
      {
        ok: true,
        orgId: session.orgId,
        storageMode: db.storageMode,
        receiptSchema: "amos.receipt.v2",
        ...(session.demo ? { demo: true } : {}),
        receipts,
      },
      session
    );
  } catch (err) {
    if (err instanceof AmosAuthError) return err.toResponse();
    return Response.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to list receipts",
      },
      { status: 500 }
    );
  }
}
