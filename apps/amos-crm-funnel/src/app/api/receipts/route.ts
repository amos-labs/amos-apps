import { listReceipts } from "../../../lib/store.ts";

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const limitRaw = Number(url.searchParams.get("limit") ?? 30);
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 100) : 30;

  return Response.json({
    receipts: listReceipts(limit),
  });
}
