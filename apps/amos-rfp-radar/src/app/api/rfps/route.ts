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

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const jurisdiction = url.searchParams.get("jurisdiction");
  const stage = url.searchParams.get("stage");
  const search = url.searchParams.get("search");
  const minFitRaw = url.searchParams.get("minFit");
  const onlyAmendments = url.searchParams.get("onlyAmendments") === "true";
  const minFit = minFitRaw ? Number(minFitRaw) : null;

  const state = getWorkspaceState({
    jurisdiction,
    stage,
    search,
    minFit,
    onlyAmendments,
  });

  return Response.json({
    ok: true,
    ...state,
  });
}

export async function POST(request: Request): Promise<Response> {
  try {
    const body = (await request.json()) as Record<string, unknown>;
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

    const result = addSolicitation({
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
      setAside:
        typeof body.setAside === "string" ? body.setAside : undefined,
      estimatedValueUsd: Number(body.estimatedValueUsd),
      fitScore:
        body.fitScore !== undefined ? Number(body.fitScore) : undefined,
      responseDeadline:
        typeof body.responseDeadline === "string"
          ? body.responseDeadline
          : undefined,
      summary: typeof body.summary === "string" ? body.summary : undefined,
      actor: typeof body.actor === "string" ? body.actor : "capture-operator",
    });

    return Response.json(
      {
        ok: true,
        ...result,
        workspace: getWorkspaceState(),
      },
      { status: 201 }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Invalid solicitation payload.";
    return Response.json({ ok: false, error: message }, { status: 400 });
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action : "";
    const actor = typeof body.actor === "string" ? body.actor : undefined;

    switch (action) {
      case "poll_rfp_search": {
        const result = runPollRfpSearch(actor);
        return Response.json({
          ok: true,
          action,
          ...result,
          workspace: getWorkspaceState(),
        });
      }

      case "recheck_rfp_notices": {
        const rfpId = String(body.rfpId ?? "");
        if (!rfpId) {
          return Response.json(
            { ok: false, error: "rfpId is required for recheck_rfp_notices." },
            { status: 400 }
          );
        }
        const result = recheckRfpNotice(rfpId, actor);
        return Response.json({
          ok: true,
          action,
          ...result,
          workspace: getWorkspaceState(),
        });
      }

      case "collect_rfp_notice_evidence": {
        const rfpId = String(body.rfpId ?? "");
        if (!rfpId) {
          return Response.json(
            {
              ok: false,
              error: "rfpId is required for collect_rfp_notice_evidence.",
            },
            { status: 400 }
          );
        }
        const result = collectNoticeEvidence(rfpId, actor);
        return Response.json({
          ok: true,
          action,
          ...result,
          workspace: getWorkspaceState(),
        });
      }

      case "dispatch_rfp_research": {
        const rfpId = String(body.rfpId ?? "");
        if (!rfpId) {
          return Response.json(
            {
              ok: false,
              error: "rfpId is required for dispatch_rfp_research.",
            },
            { status: 400 }
          );
        }
        const result = queueGoNoGoBrief(rfpId, {
          proposedCaptureLead:
            typeof body.proposedCaptureLead === "string"
              ? body.proposedCaptureLead
              : undefined,
          customNotes:
            typeof body.customNotes === "string" ? body.customNotes : undefined,
          actor,
        });
        return Response.json({
          ok: true,
          action,
          ...result,
          workspace: getWorkspaceState(),
        });
      }

      case "acknowledge_amendment": {
        const rfpId = String(body.rfpId ?? "");
        const amendmentId = String(body.amendmentId ?? "");
        if (!rfpId || !amendmentId) {
          return Response.json(
            {
              ok: false,
              error:
                "rfpId and amendmentId are required for acknowledge_amendment.",
            },
            { status: 400 }
          );
        }
        const result = acknowledgeAmendment(rfpId, amendmentId, actor);
        return Response.json({
          ok: true,
          action,
          ...result,
          workspace: getWorkspaceState(),
        });
      }

      case "approve_brief":
      case "archive_brief": {
        const briefId = String(body.briefId ?? "");
        if (!briefId) {
          return Response.json(
            { ok: false, error: `briefId is required for ${action}.` },
            { status: 400 }
          );
        }
        const decision = action === "approve_brief" ? "approve" : "archive";
        const result = decideGoNoGoBrief(briefId, decision, {
          decidedBy:
            typeof body.decidedBy === "string" ? body.decidedBy : undefined,
          decisionNote:
            typeof body.decisionNote === "string"
              ? body.decisionNote
              : undefined,
        });
        return Response.json({
          ok: true,
          action,
          ...result,
          workspace: getWorkspaceState(),
        });
      }

      default:
        return Response.json(
          {
            ok: false,
            error: `Unsupported action '${action}'. Valid actions: poll_rfp_search, recheck_rfp_notices, collect_rfp_notice_evidence, dispatch_rfp_research, acknowledge_amendment, approve_brief, archive_brief.`,
          },
          { status: 400 }
        );
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to execute RFP action.";
    const status = message.toLowerCase().includes("not found") ? 404 : 400;
    return Response.json({ ok: false, error: message }, { status });
  }
}
