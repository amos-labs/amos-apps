import { logCompletedCredit } from "../../../../lib/store.ts";
import type { LogCreditInput } from "../../../../lib/types.ts";

interface LogCreditRequest extends Partial<LogCreditInput> {
  licenseId?: string;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as LogCreditRequest;
    if (
      !body.licenseId?.trim() ||
      !body.title?.trim() ||
      !body.provider?.trim() ||
      body.hours === undefined ||
      Number(body.hours) <= 0
    ) {
      return Response.json(
        {
          ok: false,
          error:
            "Missing required fields: licenseId, title, provider, and positive hours are required.",
        },
        { status: 400 }
      );
    }

    const result = logCompletedCredit(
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
      "Human Operator"
    );

    if (!result) {
      return Response.json({ ok: false, error: "License not found." }, { status: 404 });
    }

    return Response.json(
      {
        ok: true,
        ...result,
      },
      { status: 201 }
    );
  } catch (err) {
    return Response.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Invalid JSON payload",
      },
      { status: 400 }
    );
  }
}
