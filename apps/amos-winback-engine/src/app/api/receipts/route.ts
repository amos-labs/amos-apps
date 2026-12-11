import { RECEIPT_SCHEMA_ID, listReceipts } from "@amos/app-sdk";
import {
  AmosAuthError,
  getDb,
  jsonWithSession,
  parseLimitParam,
  resolveRequestSession,
} from "../../../lib/amos.ts";
import { ensureOrgInitialized } from "../../../lib/store.ts";

export async function GET(request: Request): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);
    await ensureOrgInitialized(session.orgId, session.tenantId);

    const url = new URL(request.url);
    const operation = url.searchParams.get("operation") || undefined;
    const limitParam = url.searchParams.get("limit");
    const limit = parseLimitParam(limitParam);

    const receipts = await listReceipts(getDb(), session.orgId, {
      operation,
      limit,
    });

    return jsonWithSession(
      {
        ok: true,
        orgId: session.orgId,
        receiptSchema: RECEIPT_SCHEMA_ID,
        count: receipts.length,
        receipts,
      },
      session
    );
  } catch (error) {
    if (error instanceof AmosAuthError) {
      return error.toResponse();
    }
    return Response.json(
      {
        ok: false,
        error:
          error instanceof Error ? error.message : "Failed to load receipts",
      },
      { status: 500 }
    );
  }
}
