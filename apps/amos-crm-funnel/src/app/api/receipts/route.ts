import { RECEIPT_SCHEMA_ID } from "@amos/app-sdk";
import {
  AmosAuthError,
  jsonWithSession,
  resolveRequestSession,
} from "../../../lib/amos.ts";
import { listReceiptsForOrg } from "../../../lib/store.ts";

export async function GET(
  request: Request = new Request("http://localhost:3000/api/receipts")
): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);
    const url = new URL(request.url);
    const limitRaw = Number(url.searchParams.get("limit") ?? 30);
    const limit =
      Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 100) : 30;

    const receipts = await listReceiptsForOrg(session.orgId, limit);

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
  } catch (err) {
    if (err instanceof AmosAuthError) {
      return err.toResponse();
    }
    throw err;
  }
}
