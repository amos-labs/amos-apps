import {
  AmosAuthError,
  internalErrorResponse,
  jsonWithSession,
  resolveRequestSession,
} from "../../../../lib/amos.ts";
import { logCompletedCreditForOrg } from "../../../../lib/store.ts";
import {
  isPlainJsonObject,
  isValidPositiveHours,
} from "../../../../lib/validation.ts";
import type { LogCreditInput } from "../../../../lib/types.ts";

interface LogCreditRequest extends Partial<LogCreditInput> {
  licenseId?: string;
}

export async function POST(request: Request): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);

    let body: LogCreditRequest;
    try {
      const parsed: unknown = await request.json();
      if (!isPlainJsonObject(parsed)) {
        return jsonWithSession(
          { ok: false, error: "Invalid JSON payload" },
          session,
          { status: 400 }
        );
      }
      body = parsed as LogCreditRequest;
    } catch {
      return jsonWithSession(
        { ok: false, error: "Invalid JSON payload" },
        session,
        { status: 400 }
      );
    }

    if (
      !body.licenseId?.trim() ||
      !body.title?.trim() ||
      !body.provider?.trim() ||
      !isValidPositiveHours(body.hours)
    ) {
      return jsonWithSession(
        {
          ok: false,
          error:
            "Missing required fields: licenseId, title, provider, and hours between 0 and 1000 are required.",
        },
        session,
        { status: 400 }
      );
    }

    const result = await logCompletedCreditForOrg(
      session.orgId,
      body.licenseId.trim(),
      {
        title: body.title.trim(),
        provider: body.provider.trim(),
        accreditor: body.accreditor,
        certificateNumber: body.certificateNumber,
        completedDate: body.completedDate,
        hours: body.hours,
        topicTags: Array.isArray(body.topicTags) ? body.topicTags : [],
      },
      session.actor
    );

    if (!result) {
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
        ...result,
        operationReceipt: result.receipt,
      },
      session,
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof AmosAuthError) {
      return err.toResponse();
    }
    return internalErrorResponse(
      err,
      "Could not log credit. Verify the JSON payload and field formats."
    );
  }
}
