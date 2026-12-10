import { cookies, headers } from "next/headers";
import {
  AMOS_SANDBOX_COOKIE,
  isValidSandboxSessionId,
  SANDBOX_ORG_PREFIX,
} from "@amos/app-sdk";
import { CrmWorkspace } from "@/components/CrmWorkspace";
import {
  DEFAULT_STRIPE_CHECKOUT_URL,
  resolveRequestSession,
} from "@/lib/amos";
import {
  getOrgFunnelSnapshot,
  getStaticPreviewSnapshot,
} from "@/lib/store";
import type { AmosSessionMode } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const hdrs = await headers();
  const cookieStore = await cookies();
  const hasAuthHeader = Boolean(
    hdrs.get("x-amos-identity") || hdrs.get("authorization")
  );
  const existingSid = cookieStore.get(AMOS_SANDBOX_COOKIE)?.value;

  let mode: AmosSessionMode = "sandbox";
  let needsSessionInit = false;
  let snapshot = getStaticPreviewSnapshot();

  if (hasAuthHeader) {
    try {
      const session = await resolveRequestSession({ headers: hdrs });
      mode = session.mode;
      const live = await getOrgFunnelSnapshot(session.orgId);
      snapshot = {
        leads: live.leads,
        campaigns: live.campaigns,
        metrics: live.metrics,
        segments: live.segments,
        receipts: live.receipts,
      };
    } catch {
      needsSessionInit = true;
    }
  } else if (isValidSandboxSessionId(existingSid)) {
    const orgId = `${SANDBOX_ORG_PREFIX}${existingSid}`;
    const live = await getOrgFunnelSnapshot(orgId);
    snapshot = {
      leads: live.leads,
      campaigns: live.campaigns,
      metrics: live.metrics,
      segments: live.segments,
      receipts: live.receipts,
    };
  } else {
    needsSessionInit = true;
  }

  const checkoutUrl =
    process.env.NEXT_PUBLIC_STRIPE_CHECKOUT_URL || DEFAULT_STRIPE_CHECKOUT_URL;

  return (
    <CrmWorkspace
      initialLeads={snapshot.leads}
      initialCampaigns={snapshot.campaigns}
      initialMetrics={snapshot.metrics}
      initialSegments={snapshot.segments}
      initialReceipts={snapshot.receipts}
      initialMode={mode}
      needsSessionInit={needsSessionInit}
      checkoutUrl={checkoutUrl}
    />
  );
}
