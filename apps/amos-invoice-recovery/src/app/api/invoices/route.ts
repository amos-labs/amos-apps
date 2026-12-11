import { AmosAuthError } from "@amos/app-sdk";
import {
  jsonWithSession,
  resolveSessionRequest,
} from "../../../lib/amos.ts";
import {
  addInvoice,
  approveAndDispatchNudge,
  draftRecoveryNudge,
  editRecoveryNudge,
  getStoreSnapshot,
  markInvoiceRecovered,
  rejectRecoveryNudge,
  type AgingBucket,
  type NudgeChannel,
  type NudgeTone,
  type RecordStatus,
  type RecordType,
  type RecoveryMethod,
  type TradeType,
} from "../../../lib/recovery-store.ts";

const VALID_BUCKETS = new Set<string>(["15d", "30d", "60d+", "stale_estimate"]);
const VALID_TRADES = new Set<string>(["roofing", "hvac", "plumbing", "electrical"]);
const VALID_STATUSES = new Set<string>([
  "overdue",
  "stale_estimate",
  "recovered",
  "active",
  "all",
]);
const VALID_CHANNELS = new Set<string>(["sms", "email"]);
const VALID_TONES = new Set<string>([
  "polite_15d",
  "firm_30d",
  "escalation_60d",
  "estimate_followup",
]);
const VALID_RECOVERY_METHODS = new Set<string>([
  "stripe_payment_link",
  "ach_transfer",
  "check",
  "card_on_file",
  "estimate_signed",
]);

export async function GET(request: Request): Promise<Response> {
  try {
    const session = await resolveSessionRequest(request);
    const url = new URL(request.url);
    const bucketParam = url.searchParams.get("bucket");
    const statusParam = url.searchParams.get("status");
    const tradeParam = url.searchParams.get("trade");
    const searchParam = url.searchParams.get("search") ?? undefined;

    const bucket =
      bucketParam && VALID_BUCKETS.has(bucketParam)
        ? (bucketParam as AgingBucket)
        : "all";
    const status =
      statusParam && VALID_STATUSES.has(statusParam)
        ? (statusParam as RecordStatus | "active" | "all")
        : "all";
    const trade =
      tradeParam && VALID_TRADES.has(tradeParam)
        ? (tradeParam as TradeType)
        : "all";

    const snapshot = await getStoreSnapshot(session.orgId, {
      bucket,
      status,
      trade,
      search: searchParam,
    });

    return jsonWithSession(
      {
        ...snapshot,
        ...(session.demo ? { demo: true } : {}),
      },
      session,
      { status: 200 }
    );
  } catch (err) {
    if (err instanceof AmosAuthError) return err.toResponse();
    return Response.json(
      { error: err instanceof Error ? err.message : "Failed to load invoices." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request): Promise<Response> {
  let session;
  try {
    session = await resolveSessionRequest(request);
  } catch (err) {
    if (err instanceof AmosAuthError) return err.toResponse();
    throw err;
  }

  let body: Record<string, unknown>;
  try {
    const parsedBody: unknown = await request.json();
    if (
      typeof parsedBody !== "object" ||
      parsedBody === null ||
      Array.isArray(parsedBody)
    ) {
      return jsonWithSession(
        { error: "Invalid JSON request body: expected a JSON object." },
        session,
        { status: 400 }
      );
    }
    body = parsedBody as Record<string, unknown>;
  } catch {
    return jsonWithSession(
      { error: "Invalid JSON request body." },
      session,
      { status: 400 }
    );
  }

  const customerName =
    typeof body.customerName === "string" ? body.customerName.trim() : "";
  const contactName =
    typeof body.contactName === "string" ? body.contactName.trim() : "";
  const contactEmail =
    typeof body.contactEmail === "string" ? body.contactEmail.trim() : "";
  const contactPhone =
    typeof body.contactPhone === "string" ? body.contactPhone.trim() : "";
  const jobTitle =
    typeof body.jobTitle === "string" ? body.jobTitle.trim() : "";
  const tradeRaw = typeof body.trade === "string" ? body.trade : "roofing";
  const recordTypeRaw =
    typeof body.recordType === "string" ? body.recordType : "invoice";

  if (!customerName || !contactName || !jobTitle) {
    return jsonWithSession(
      {
        error: "customerName, contactName, and jobTitle are required fields.",
      },
      session,
      { status: 400 }
    );
  }

  if (!VALID_TRADES.has(tradeRaw)) {
    return jsonWithSession(
      { error: "trade must be one of roofing, hvac, plumbing, electrical." },
      session,
      { status: 400 }
    );
  }

  let amountCents = 0;
  if (typeof body.amountCents === "number" && Number.isFinite(body.amountCents)) {
    amountCents = Math.round(body.amountCents);
  } else if (
    typeof body.amountDollars === "number" &&
    Number.isFinite(body.amountDollars)
  ) {
    amountCents = Math.round(body.amountDollars * 100);
  } else if (typeof body.amountDollars === "string" && body.amountDollars.trim()) {
    const parsed = Number(body.amountDollars);
    if (Number.isFinite(parsed)) {
      amountCents = Math.round(parsed * 100);
    }
  }

  if (amountCents <= 0) {
    return jsonWithSession(
      { error: "amountDollars or amountCents must be a positive number." },
      session,
      { status: 400 }
    );
  }

  const daysAgingNum =
    typeof body.daysAging === "number"
      ? body.daysAging
      : typeof body.daysAging === "string"
        ? Number(body.daysAging)
        : 15;

  if (!Number.isFinite(daysAgingNum) || daysAgingNum < 1) {
    return jsonWithSession(
      { error: "daysAging must be at least 1." },
      session,
      { status: 400 }
    );
  }

  const explicitBucket =
    typeof body.bucket === "string" && VALID_BUCKETS.has(body.bucket)
      ? (body.bucket as AgingBucket)
      : undefined;

  const { record, receipt, operationReceipt } = await addInvoice({
    orgId: session.orgId,
    tenantId: session.tenantId,
    customerName,
    contactName,
    contactEmail: contactEmail || "billing@customer.example.com",
    contactPhone: contactPhone || "+1-512-555-0100",
    trade: tradeRaw as TradeType,
    jobTitle,
    amountCents,
    daysAging: Math.round(daysAgingNum),
    recordType: (recordTypeRaw === "estimate" ? "estimate" : "invoice") as RecordType,
    bucket: explicitBucket,
    actor: typeof body.actor === "string" ? body.actor : session.actor,
  });

  const snapshot = await getStoreSnapshot(session.orgId);
  return jsonWithSession(
    {
      ok: true,
      ...(session.demo ? { demo: true } : {}),
      record,
      receipt,
      operationReceipt,
      snapshot,
    },
    session,
    { status: 201 }
  );
}

export async function PATCH(request: Request): Promise<Response> {
  let session;
  try {
    session = await resolveSessionRequest(request);
  } catch (err) {
    if (err instanceof AmosAuthError) return err.toResponse();
    throw err;
  }

  let body: Record<string, unknown>;
  try {
    const parsedBody: unknown = await request.json();
    if (
      typeof parsedBody !== "object" ||
      parsedBody === null ||
      Array.isArray(parsedBody)
    ) {
      return jsonWithSession(
        { error: "Invalid JSON request body: expected a JSON object." },
        session,
        { status: 400 }
      );
    }
    body = parsedBody as Record<string, unknown>;
  } catch {
    return jsonWithSession(
      { error: "Invalid JSON request body." },
      session,
      { status: 400 }
    );
  }

  const action = typeof body.action === "string" ? body.action : "";
  const orgId = session.orgId;
  const tenantId = session.tenantId;
  const actorDefault = session.actor;

  try {
    if (action === "draft_nudge") {
      const invoiceId = typeof body.invoiceId === "string" ? body.invoiceId : "";
      if (!invoiceId) {
        return jsonWithSession(
          { error: "invoiceId is required for draft_nudge." },
          session,
          { status: 400 }
        );
      }
      const channel =
        typeof body.channel === "string" && VALID_CHANNELS.has(body.channel)
          ? (body.channel as NudgeChannel)
          : undefined;
      const tone =
        typeof body.tone === "string" && VALID_TONES.has(body.tone)
          ? (body.tone as NudgeTone)
          : undefined;
      const customNote =
        typeof body.customNote === "string" ? body.customNote : undefined;
      const actor = typeof body.actor === "string" ? body.actor : actorDefault;

      const result = await draftRecoveryNudge({
        orgId,
        tenantId,
        invoiceId,
        channel,
        tone,
        customNote,
        actor,
        authHeaders: session.authHeaders,
      });

      return jsonWithSession(
        {
          ok: true,
          ...(session.demo ? { demo: true } : {}),
          action,
          ...result,
          snapshot: await getStoreSnapshot(orgId),
        },
        session,
        { status: 200 }
      );
    }

    if (action === "edit_nudge") {
      const nudgeId = typeof body.nudgeId === "string" ? body.nudgeId : "";
      if (!nudgeId) {
        return jsonWithSession(
          { error: "nudgeId is required for edit_nudge." },
          session,
          { status: 400 }
        );
      }
      const channel =
        typeof body.channel === "string" && VALID_CHANNELS.has(body.channel)
          ? (body.channel as NudgeChannel)
          : undefined;
      const result = await editRecoveryNudge({
        orgId,
        tenantId,
        nudgeId,
        subject: typeof body.subject === "string" ? body.subject : undefined,
        body: typeof body.body === "string" ? body.body : undefined,
        channel,
        actor: typeof body.actor === "string" ? body.actor : actorDefault,
      });

      return jsonWithSession(
        {
          ok: true,
          ...(session.demo ? { demo: true } : {}),
          action,
          ...result,
          snapshot: await getStoreSnapshot(orgId),
        },
        session,
        { status: 200 }
      );
    }

    if (action === "approve_nudge") {
      const nudgeId = typeof body.nudgeId === "string" ? body.nudgeId : "";
      if (!nudgeId) {
        return jsonWithSession(
          { error: "nudgeId is required for approve_nudge." },
          session,
          { status: 400 }
        );
      }
      const editedPayload =
        body.editedPayload &&
        typeof body.editedPayload === "object" &&
        !Array.isArray(body.editedPayload)
          ? (body.editedPayload as Record<string, unknown>)
          : undefined;
      const result = await approveAndDispatchNudge({
        orgId,
        nudgeId,
        approver: typeof body.approver === "string" ? body.approver : actorDefault,
        rationale:
          typeof body.rationale === "string" ? body.rationale : undefined,
        editedPayload,
        editedSubject:
          typeof body.editedSubject === "string" ? body.editedSubject : undefined,
        editedBody:
          typeof body.editedBody === "string" ? body.editedBody : undefined,
        authHeaders: session.authHeaders,
      });

      return jsonWithSession(
        {
          ok: true,
          ...(session.demo ? { demo: true } : {}),
          action,
          ...result,
          snapshot: await getStoreSnapshot(orgId),
        },
        session,
        { status: 200 }
      );
    }

    if (action === "reject_nudge") {
      const nudgeId = typeof body.nudgeId === "string" ? body.nudgeId : "";
      if (!nudgeId) {
        return jsonWithSession(
          { error: "nudgeId is required for reject_nudge." },
          session,
          { status: 400 }
        );
      }
      const result = await rejectRecoveryNudge({
        orgId,
        nudgeId,
        reason: typeof body.reason === "string" ? body.reason : undefined,
        approver: typeof body.approver === "string" ? body.approver : actorDefault,
        authHeaders: session.authHeaders,
      });

      return jsonWithSession(
        {
          ok: true,
          ...(session.demo ? { demo: true } : {}),
          action,
          ...result,
          snapshot: await getStoreSnapshot(orgId),
        },
        session,
        { status: 200 }
      );
    }

    if (action === "mark_paid") {
      const invoiceId = typeof body.invoiceId === "string" ? body.invoiceId : "";
      if (!invoiceId) {
        return jsonWithSession(
          { error: "invoiceId is required for mark_paid." },
          session,
          { status: 400 }
        );
      }
      const recoveryMethod =
        typeof body.recoveryMethod === "string" &&
        VALID_RECOVERY_METHODS.has(body.recoveryMethod)
          ? (body.recoveryMethod as RecoveryMethod)
          : undefined;
      const result = await markInvoiceRecovered({
        orgId,
        tenantId,
        invoiceId,
        recoveryMethod,
        paymentReference:
          typeof body.paymentReference === "string"
            ? body.paymentReference
            : undefined,
        actor: typeof body.actor === "string" ? body.actor : actorDefault,
      });

      return jsonWithSession(
        {
          ok: true,
          ...(session.demo ? { demo: true } : {}),
          action,
          ...result,
          snapshot: await getStoreSnapshot(orgId),
        },
        session,
        { status: 200 }
      );
    }

    return jsonWithSession(
      {
        error:
          "Unsupported action. Expected one of: draft_nudge, edit_nudge, approve_nudge, reject_nudge, mark_paid.",
      },
      session,
      { status: 400 }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unable to process request.";
    return jsonWithSession({ error: message }, session, { status: 404 });
  }
}
