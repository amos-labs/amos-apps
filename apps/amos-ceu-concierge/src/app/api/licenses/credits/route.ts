import {
  AmosAuthError,
  jsonWithSession,
  resolveRequestSession,
} from "../../../../lib/amos.ts";
import { logCompletedCreditForOrg } from "../../../../lib/store.ts";
import type { LogCreditInput } from "../../../../lib/types.ts";

interface LogCreditRequest extends Partial<LogCreditInput> {
  licenseId?: string;
}

export async function POST(request: Request): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);

    let body: LogCreditRequest;
    try {
      body = (await request.json()) as LogCreditRequest;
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
      body.hours === undefined ||
      Number(body.hours) <= 0
    ) {
      return jsonWithSession(
        {
          ok: false,
          error:
            "Missing required fields: licenseId, title, provider, and positive hours are required.",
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
        hours: Number(body.hours),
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
    return Response.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Invalid JSON payload",
      },
      { status: 400 }
    );
  }
}
