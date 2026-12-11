import {
  AmosAuthError,
  internalErrorResponse,
  jsonWithSession,
  resolveRequestSession,
} from "../../../../lib/amos.ts";
import { generateRenewalBinderForOrg } from "../../../../lib/store.ts";

export async function GET(request: Request): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);
    const url = new URL(request.url);
    const licenseId = url.searchParams.get("licenseId");
    if (!licenseId) {
      return jsonWithSession(
        { ok: false, error: "Query parameter licenseId is required." },
        session,
        { status: 400 }
      );
    }

    const binder = await generateRenewalBinderForOrg(
      session.orgId,
      licenseId,
      session.actor
    );
    if (!binder) {
      return jsonWithSession(
        { ok: false, error: "License not found." },
        session,
        { status: 404 }
      );
    }

    return jsonWithSession(
      {
        ok: true,
        orgId: session.orgId,
        binder,
        receipt: binder.receipt,
      },
      session
    );
  } catch (err) {
    if (err instanceof AmosAuthError) {
      return err.toResponse();
    }
    return internalErrorResponse(
      err,
      "Could not generate renewal binder."
    );
  }
}
