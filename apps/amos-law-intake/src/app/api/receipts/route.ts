import { AmosAuthError, listReceipts } from "@amos/app-sdk";
import {
  authenticateWriteRequest,
  ensureAppSchema,
  getDb,
} from "../../../lib/amos.ts";

export async function GET(request: Request) {
  try {
    await ensureAppSchema();
    const { identity, demo } = await authenticateWriteRequest(request);
    const db = getDb();

    const receipts = await listReceipts(db, identity.orgId, { limit: 100 });
    return Response.json({
      ok: true,
      orgId: identity.orgId,
      storageMode: db.storageMode,
      receiptSchema: "amos.receipt.v2",
      ...(demo ? { demo: true } : {}),
      receipts,
    });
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
