import {
  addLicense,
  decideApproval,
  getDashboardState,
  logCompletedCredit,
  queueReminderApproval,
} from "../../../lib/store.ts";
import type { CreateLicenseInput, LogCreditInput } from "../../../lib/types.ts";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const profession = url.searchParams.get("profession") ?? undefined;
  const status = url.searchParams.get("status") ?? undefined;

  const state = getDashboardState({ profession, status });
  return Response.json({
    ok: true,
    ...state,
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Partial<CreateLicenseInput>;
    if (
      !body.holderName?.trim() ||
      !body.holderEmail?.trim() ||
      !body.profession ||
      !body.credentialTitle?.trim() ||
      !body.state?.trim() ||
      !body.boardName?.trim() ||
      !body.licenseNumber?.trim() ||
      !body.expirationDate?.trim() ||
      !body.requiredTotalHours ||
      Number(body.requiredTotalHours) <= 0
    ) {
      return Response.json(
        {
          ok: false,
          error:
            "Missing required fields: holderName, holderEmail, profession, credentialTitle, state, boardName, licenseNumber, expirationDate, and positive requiredTotalHours are required.",
        },
        { status: 400 }
      );
    }

    const result = addLicense(body as CreateLicenseInput, "Human Operator");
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

interface PatchPayload {
  action?: "log_credit" | "approve_reminder" | "reject_reminder" | "queue_reminder";
  licenseId?: string;
  approvalId?: string;
  decidedBy?: string;
  credit?: LogCreditInput;
}

export async function PATCH(request: Request) {
  try {
    const body = (await request.json()) as PatchPayload;

    if (body.action === "log_credit") {
      if (!body.licenseId || !body.credit?.title || !body.credit?.provider || !body.credit?.hours) {
        return Response.json(
          {
            ok: false,
            error: "licenseId and credit { title, provider, hours } are required for log_credit.",
          },
          { status: 400 }
        );
      }
      const updated = logCompletedCredit(body.licenseId, body.credit, "Human Operator");
      if (!updated) {
        return Response.json({ ok: false, error: "License not found." }, { status: 404 });
      }
      return Response.json({ ok: true, ...updated });
    }

    if (body.action === "approve_reminder" || body.action === "reject_reminder") {
      if (!body.approvalId) {
        return Response.json(
          { ok: false, error: "approvalId is required." },
          { status: 400 }
        );
      }
      const decision = body.action === "approve_reminder" ? "approved_sent" : "rejected";
      const result = decideApproval(
        body.approvalId,
        decision,
        body.decidedBy || "Compliance Admin"
      );
      if (!result) {
        return Response.json({ ok: false, error: "Approval item not found." }, { status: 404 });
      }
      return Response.json({ ok: true, ...result });
    }

    if (body.action === "queue_reminder") {
      if (!body.licenseId) {
        return Response.json(
          { ok: false, error: "licenseId is required." },
          { status: 400 }
        );
      }
      const result = queueReminderApproval(body.licenseId, "AMOS Compliance Agent");
      if (!result) {
        return Response.json({ ok: false, error: "License not found." }, { status: 404 });
      }
      return Response.json({ ok: true, ...result }, { status: 201 });
    }

    return Response.json(
      {
        ok: false,
        error:
          "Unsupported action. Expected one of: log_credit, approve_reminder, reject_reminder, queue_reminder.",
      },
      { status: 400 }
    );
  } catch (err) {
    return Response.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Invalid PATCH payload",
      },
      { status: 400 }
    );
  }
}
