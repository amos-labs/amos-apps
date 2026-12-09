import { generateRenewalBinder } from "../../../../lib/store.ts";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const licenseId = url.searchParams.get("licenseId");
  if (!licenseId) {
    return Response.json(
      { ok: false, error: "Query parameter licenseId is required." },
      { status: 400 }
    );
  }

  const binder = generateRenewalBinder(licenseId, "Human Operator");
  if (!binder) {
    return Response.json({ ok: false, error: "License not found." }, { status: 404 });
  }

  return Response.json({ ok: true, binder });
}
