import {
  AmosAuthError,
  internalErrorResponse,
  jsonWithSession,
  resolveRequestSession,
} from "../../../lib/amos.ts";
import {
  isParseableIsoDate,
  isValidEmail,
  isValidNonNegativeAmount,
  isValidPositiveHours,
  isPlainJsonObject,
} from "../../../lib/validation.ts";
import {
  addLicenseForOrg,
  getDashboardStateForOrg,
  logCompletedCreditForOrg,
  queueReminderApprovalForOrg,
  resolveReminderApprovalForOrg,
} from "../../../lib/store.ts";
import type {
  CreateLicenseInput,
  LogCreditInput,
} from "../../../lib/types.ts";

export async function GET(
  request: Request = new Request("http://localhost:3000/api/licenses")
): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);
    const url = new URL(request.url);
    const profession = url.searchParams.get("profession") ?? undefined;
    const status = url.searchParams.get("status") ?? undefined;

    const state = await getDashboardStateForOrg(session.orgId, {
      profession,
      status,
    });

    return jsonWithSession(
      {
        ok: true,
        orgId: session.orgId,
        ...state,
      },
      session
    );
  } catch (err) {
    if (err instanceof AmosAuthError) {
      return err.toResponse();
    }
    return internalErrorResponse(err, "Could not load license dashboard.");
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);

    let body: Partial<CreateLicenseInput>;
    try {
      const parsed: unknown = await request.json();
      if (!isPlainJsonObject(parsed)) {
        return jsonWithSession(
          { ok: false, error: "Invalid JSON payload" },
          session,
          { status: 400 }
        );
      }
      body = parsed as Partial<CreateLicenseInput>;
    } catch {
      return jsonWithSession(
        { ok: false, error: "Invalid JSON payload" },
        session,
        { status: 400 }
      );
    }

    if (
      !body.holderName?.trim() ||
      !isValidEmail(body.holderEmail) ||
      !body.profession ||
      !body.credentialTitle?.trim() ||
      !body.state?.trim() ||
      !body.boardName?.trim() ||
      !body.licenseNumber?.trim() ||
      !isParseableIsoDate(body.expirationDate) ||
      !isValidPositiveHours(body.requiredTotalHours)
    ) {
      return jsonWithSession(
        {
          ok: false,
          error:
            "Missing required fields: holderName, a valid holderEmail, profession, credentialTitle, state, boardName, licenseNumber, a valid ISO expirationDate, and a requiredTotalHours between 0 and 1000 are required.",
        },
        session,
        { status: 400 }
      );
    }

    if (
      body.renewalFeeUsd !== undefined &&
      !isValidNonNegativeAmount(body.renewalFeeUsd)
    ) {
      return jsonWithSession(
        {
          ok: false,
          error: "Field 'renewalFeeUsd' must be a finite non-negative number.",
        },
        session,
        { status: 400 }
      );
    }

    if (body.mandatoryTopics !== undefined && !Array.isArray(body.mandatoryTopics)) {
      return jsonWithSession(
        {
          ok: false,
          error: "Field 'mandatoryTopics' must be an array of topic requirements.",
        },
        session,
        { status: 400 }
      );
    }

    if (Array.isArray(body.mandatoryTopics)) {
      for (const topic of body.mandatoryTopics) {
        if (
          !topic ||
          typeof topic !== "object" ||
          typeof (topic as { topic?: unknown }).topic !== "string" ||
          !(topic as { topic?: string }).topic.trim() ||
          !isValidPositiveHours((topic as { requiredHours?: unknown }).requiredHours)
        ) {
          return jsonWithSession(
            {
              ok: false,
              error:
                "Each mandatoryTopics entry requires a non-empty 'topic' string and 'requiredHours' between 0 and 1000.",
            },
            session,
            { status: 400 }
          );
        }
      }
    }

    const result = await addLicenseForOrg(
      session.orgId,
      body as CreateLicenseInput,
      session.actor
    );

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
      "Could not create license. Verify the JSON payload and field formats."
    );
  }
}

interface PatchPayload {
  action?:
    | "log_credit"
    | "approve_reminder"
    | "reject_reminder"
    | "queue_reminder";
  licenseId?: string;
  approvalId?: string;
  decidedBy?: string;
  rationale?: string;
  editedPayload?: Record<string, unknown>;
  credit?: LogCreditInput;
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);

    let body: PatchPayload;
    try {
      const parsed: unknown = await request.json();
      if (!isPlainJsonObject(parsed)) {
        return jsonWithSession(
          { ok: false, error: "Invalid PATCH payload" },
          session,
          { status: 400 }
        );
      }
      body = parsed as PatchPayload;
    } catch {
      return jsonWithSession(
        { ok: false, error: "Invalid PATCH payload" },
        session,
        { status: 400 }
      );
    }

    if (body.action === "log_credit") {
      if (
        !body.licenseId ||
        !body.credit?.title ||
        !body.credit?.provider ||
        !isValidPositiveHours(body.credit?.hours)
      ) {
        return jsonWithSession(
          {
            ok: false,
            error:
              "licenseId and credit { title, provider, hours between 0 and 1000 } are required for log_credit.",
          },
          session,
          { status: 400 }
        );
      }
      const updated = await logCompletedCreditForOrg(
        session.orgId,
        body.licenseId,
        body.credit,
        session.actor
      );
      if (!updated) {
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
          ...updated,
          operationReceipt: updated.receipt,
        },
        session
      );
    }

    if (
      body.action === "approve_reminder" ||
      body.action === "reject_reminder"
    ) {
      if (!body.approvalId) {
        return jsonWithSession(
          { ok: false, error: "approvalId is required." },
          session,
          { status: 400 }
        );
      }
      const decision =
        body.action === "approve_reminder" ? "approved" : "denied";
      const result = await resolveReminderApprovalForOrg(
        session.orgId,
        {
          id: body.approvalId,
          decision,
          actor: body.decidedBy?.trim() || session.actor,
          rationale: body.rationale ?? "",
          editedPayload:
            body.editedPayload &&
            typeof body.editedPayload === "object" &&
            !Array.isArray(body.editedPayload)
              ? body.editedPayload
              : undefined,
        },
        {
          authHeaders: session.authHeaders,
        }
      );

      if (!result.ok) {
        return jsonWithSession(
          { ok: false, error: result.error },
          session,
          { status: result.code }
        );
      }

      return jsonWithSession(
        {
          ok: true,
          orgId: session.orgId,
          approval: result.approvalItem,
          approvalRecord: result.resolved.approval,
          summary: result.summary,
          receipt: result.resolved.receipt,
          operationReceipt: result.resolved.receipt,
          feedbackSignal: result.resolved.feedbackSignal,
          episode: result.resolved.episode,
          wasEdited: result.resolved.wasEdited,
        },
        session
      );
    }

    if (body.action === "queue_reminder") {
      if (!body.licenseId) {
        return jsonWithSession(
          { ok: false, error: "licenseId is required." },
          session,
          { status: 400 }
        );
      }
      const result = await queueReminderApprovalForOrg(
        session.orgId,
        body.licenseId,
        {
          actor: session.actor,
          tenantId: session.tenantId,
          authHeaders: session.authHeaders,
        }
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
    }

    return jsonWithSession(
      {
        ok: false,
        error:
          "Unsupported action. Expected one of: log_credit, approve_reminder, reject_reminder, queue_reminder.",
      },
      session,
      { status: 400 }
    );
  } catch (err) {
    if (err instanceof AmosAuthError) {
      return err.toResponse();
    }
    return internalErrorResponse(
      err,
      "Could not apply PATCH action. Verify the JSON payload and field formats."
    );
  }
}
