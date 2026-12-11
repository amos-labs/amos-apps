import {
  AmosAuthError,
  jsonWithSession,
  resolveRequestSession,
} from "../../../lib/amos.ts";
import {
  acknowledgeAmendment,
  addSolicitation,
  collectNoticeEvidence,
  decideGoNoGoBrief,
  getWorkspaceState,
  queueGoNoGoBrief,
  recheckRfpNotice,
  runPollRfpSearch,
  type Jurisdiction,
} from "../../../lib/store.ts";

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return (
    typeof v === "object" && v !== null && !Array.isArray(v) &&
    Object.getPrototypeOf(v) === Object.prototype
  );
}

async function readJsonBody(
  request: Request
): Promise<Record<string, unknown> | null> {
  const raw = await request.text();
  if (!raw.trim()) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  return isPlainObject(parsed) ? parsed : null;
}

function parseScoreParam(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  return value >= 0 && value <= 100 ? value : null;
}

function parseMinFitParam(raw: string | null): number | null | "invalid" {
  if (raw === null || raw.trim() === "") return null;
  const parsed = Number(raw);
  if (parseScoreParam(parsed) === null) return "invalid";
  return parsed;
}

function parseLimitParam(raw: string | null, max = 500): number {
  if (raw === null || raw.trim() === "") return 50;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return Math.min(Math.floor(parsed), max);
}

export async function GET(request: Request): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);
    const url = new URL(request.url);
    const jurisdiction = url.searchParams.get("jurisdiction");
    const stage = url.searchParams.get("stage");
    const search = url.searchParams.get("search");
    const minFitRaw = url.searchParams.get("minFit");
    const limitParam = url.searchParams.get("limit");
    const onlyAmendments = url.searchParams.get("onlyAmendments") === "true";
    const minFit = parseMinFitParam(minFitRaw);
    if (minFit === "invalid") {
      return jsonWithSession(
        { ok: false, error: "minFit must be a number between 0 and 100." },
        session,
        { status: 400 }
      );
    }
    const limit = parseLimitParam(limitParam);

    const state = await getWorkspaceState(session.orgId, {
      jurisdiction,
      stage,
      search,
      minFit,
      onlyAmendments,
    });

    return jsonWithSession(
      {
        ok: true,
        ...state,
        rfps: state.rfps.slice(0, limit),
      },
      session
    );
  } catch (error) {
    if (error instanceof AmosAuthError) {
      return error.toResponse();
    }
    return Response.json(
      {
        ok: false,
        error:
          error instanceof Error ? error.message : "Failed to load RFP radar",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);
    const rawBody = await readJsonBody(request);
    if (!rawBody) {
      return jsonWithSession(
        { ok: false, error: "Request body must be a JSON object." },
        session,
        { status: 400 }
      );
    }
    const body = rawBody;
    const validJurisdictions: Jurisdiction[] = [
      "federal",
      "state",
      "municipal",
      "county",
      "regional",
    ];
    const jurisdictionRaw =
      typeof body.jurisdiction === "string" ? body.jurisdiction : "federal";
    const jurisdiction = validJurisdictions.includes(
      jurisdictionRaw as Jurisdiction
    )
      ? (jurisdictionRaw as Jurisdiction)
      : "federal";

    const estimatedValueUsd = Number(body.estimatedValueUsd);
    if (!Number.isFinite(estimatedValueUsd) || estimatedValueUsd < 0) {
      return jsonWithSession(
        { ok: false, error: "estimatedValueUsd must be a finite number >= 0." },
        session,
        { status: 400 }
      );
    }
    if (body.fitScore !== undefined) {
      const fitScore = parseScoreParam(Number(body.fitScore));
      if (fitScore === null) {
        return jsonWithSession(
          {
            ok: false,
            error: "fitScore must be a finite number between 0 and 100.",
          },
          session,
          { status: 400 }
        );
      }
    }
    const result = await addSolicitation(
      {
        orgId: session.orgId,
        tenantId: session.tenantId,
        actor: session.actor,
        authHeaders: session.authHeaders,
      },
      {
        title: String(body.title ?? ""),
        agency: String(body.agency ?? ""),
        noticeId:
          typeof body.noticeId === "string" ? body.noticeId : undefined,
        jurisdiction,
        sourcePortal:
          typeof body.sourcePortal === "string" ? body.sourcePortal : undefined,
        naicsCode: String(body.naicsCode ?? ""),
        naicsLabel:
          typeof body.naicsLabel === "string" ? body.naicsLabel : undefined,
        setAside: typeof body.setAside === "string" ? body.setAside : undefined,
        estimatedValueUsd: Number(body.estimatedValueUsd),
        fitScore:
          body.fitScore !== undefined ? Number(body.fitScore) : undefined,
        responseDeadline:
          typeof body.responseDeadline === "string"
            ? body.responseDeadline
            : undefined,
        summary: typeof body.summary === "string" ? body.summary : undefined,
        actor:
          typeof body.actor === "string" ? body.actor : session.actor,
      }
    );

    const workspace = await getWorkspaceState(session.orgId);

    return jsonWithSession(
      {
        ok: true,
        ...result,
        workspace: { ...workspace, mode: session.mode },
      },
      session,
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof AmosAuthError) {
      return err.toResponse();
    }
    const message =
      err instanceof Error ? err.message : "Invalid solicitation payload.";
    return Response.json({ ok: false, error: message }, { status: 400 });
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const session = await resolveRequestSession(request);
    const rawBody = await readJsonBody(request);
    if (!rawBody) {
      return jsonWithSession(
        { ok: false, error: "Request body must be a JSON object." },
        session,
        { status: 400 }
      );
    }
    const body = rawBody;
    const action = typeof body.action === "string" ? body.action : "";
    const actor = typeof body.actor === "string" ? body.actor : undefined;
    const opCtx = {
      orgId: session.orgId,
      tenantId: session.tenantId,
      actor: session.actor,
      authHeaders: session.authHeaders,
    };

    switch (action) {
      case "poll_rfp_search": {
        const result = await runPollRfpSearch(opCtx, actor);
        const workspace = await getWorkspaceState(session.orgId);
        return jsonWithSession(
          {
            ok: true,
            action,
            ...result,
            workspace: { ...workspace, mode: session.mode },
          },
          session
        );
      }

      case "recheck_rfp_notices": {
        const rfpId = String(body.rfpId ?? "");
        if (!rfpId) {
          return jsonWithSession(
            { ok: false, error: "rfpId is required for recheck_rfp_notices." },
            session,
            { status: 400 }
          );
        }
        const result = await recheckRfpNotice(opCtx, rfpId, actor);
        const workspace = await getWorkspaceState(session.orgId);
        return jsonWithSession(
          {
            ok: true,
            action,
            ...result,
            workspace: { ...workspace, mode: session.mode },
          },
          session
        );
      }

      case "collect_rfp_notice_evidence": {
        const rfpId = String(body.rfpId ?? "");
        if (!rfpId) {
          return jsonWithSession(
            {
              ok: false,
              error: "rfpId is required for collect_rfp_notice_evidence.",
            },
            session,
            { status: 400 }
          );
        }
        const result = await collectNoticeEvidence(opCtx, rfpId, actor);
        const workspace = await getWorkspaceState(session.orgId);
        return jsonWithSession(
          {
            ok: true,
            action,
            ...result,
            workspace: { ...workspace, mode: session.mode },
          },
          session
        );
      }

      case "dispatch_rfp_research": {
        const rfpId = String(body.rfpId ?? "");
        if (!rfpId) {
          return jsonWithSession(
            {
              ok: false,
              error: "rfpId is required for dispatch_rfp_research.",
            },
            session,
            { status: 400 }
          );
        }
        const result = await queueGoNoGoBrief(opCtx, rfpId, {
          proposedCaptureLead:
            typeof body.proposedCaptureLead === "string"
              ? body.proposedCaptureLead
              : undefined,
          customNotes:
            typeof body.customNotes === "string" ? body.customNotes : undefined,
          actor,
        });
        const workspace = await getWorkspaceState(session.orgId);
        return jsonWithSession(
          {
            ok: true,
            action,
            ...result,
            workspace: { ...workspace, mode: session.mode },
          },
          session
        );
      }

      case "acknowledge_amendment": {
        const rfpId = String(body.rfpId ?? "");
        const amendmentId = String(body.amendmentId ?? "");
        if (!rfpId || !amendmentId) {
          return jsonWithSession(
            {
              ok: false,
              error:
                "rfpId and amendmentId are required for acknowledge_amendment.",
            },
            session,
            { status: 400 }
          );
        }
        const result = await acknowledgeAmendment(
          opCtx,
          rfpId,
          amendmentId,
          actor
        );
        const workspace = await getWorkspaceState(session.orgId);
        return jsonWithSession(
          {
            ok: true,
            action,
            ...result,
            workspace: { ...workspace, mode: session.mode },
          },
          session
        );
      }

      case "approve_brief":
      case "archive_brief": {
        const briefId = String(body.briefId ?? "");
        if (!briefId) {
          return jsonWithSession(
            { ok: false, error: `briefId is required for ${action}.` },
            session,
            { status: 400 }
          );
        }
        const decision = action === "approve_brief" ? "approve" : "archive";
        const editedPayload =
          body.editedPayload &&
          typeof body.editedPayload === "object" &&
          !Array.isArray(body.editedPayload)
            ? (body.editedPayload as Record<string, unknown>)
            : undefined;
        const result = await decideGoNoGoBrief(opCtx, briefId, decision, {
          decidedBy:
            typeof body.decidedBy === "string" ? body.decidedBy : undefined,
          decisionNote:
            typeof body.decisionNote === "string"
              ? body.decisionNote
              : undefined,
          editedPayload,
        });
        const workspace = await getWorkspaceState(session.orgId);
        return jsonWithSession(
          {
            ok: true,
            action,
            ...result,
            workspace: { ...workspace, mode: session.mode },
          },
          session
        );
      }

      default:
        return jsonWithSession(
          {
            ok: false,
            error: `Unsupported action '${action}'. Valid actions: poll_rfp_search, recheck_rfp_notices, collect_rfp_notice_evidence, dispatch_rfp_research, acknowledge_amendment, approve_brief, archive_brief.`,
          },
          session,
          { status: 400 }
        );
    }
  } catch (err) {
    if (err instanceof AmosAuthError) {
      return err.toResponse();
    }
    const message =
      err instanceof Error ? err.message : "Failed to execute RFP action.";
    const status = message.toLowerCase().includes("not found") ? 404 : 400;
    return Response.json({ ok: false, error: message }, { status });
  }
}
