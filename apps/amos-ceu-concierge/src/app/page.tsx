import { cookies, headers } from "next/headers";
import {
  AMOS_SANDBOX_COOKIE,
  isValidSandboxSessionId,
  SANDBOX_ORG_PREFIX,
} from "@amos/app-sdk";
import ConciergeDashboard from "@/components/ConciergeDashboard";
import {
  DEFAULT_STRIPE_CHECKOUT_URL,
  resolveRequestSession,
} from "@/lib/amos";
import {
  getDashboardStateForOrg,
  getStaticPreviewState,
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
  let initialState = getStaticPreviewState();

  if (hasAuthHeader) {
    try {
      const session = await resolveRequestSession({ headers: hdrs });
      mode = session.mode;
      const live = await getDashboardStateForOrg(session.orgId);
      initialState = {
        licenses: live.licenses,
        summary: live.summary,
        approvals: live.approvals,
        receipts: live.receipts,
      };
    } catch {
      needsSessionInit = true;
    }
  } else if (isValidSandboxSessionId(existingSid)) {
    const orgId = `${SANDBOX_ORG_PREFIX}${existingSid}`;
    const live = await getDashboardStateForOrg(orgId);
    initialState = {
      licenses: live.licenses,
      summary: live.summary,
      approvals: live.approvals,
      receipts: live.receipts,
    };
  } else {
    needsSessionInit = true;
  }

  const checkoutUrl =
    process.env.NEXT_PUBLIC_STRIPE_CHECKOUT_URL || DEFAULT_STRIPE_CHECKOUT_URL;

  return (
    <ConciergeDashboard
      initialData={initialState}
      initialMode={mode}
      needsSessionInit={needsSessionInit}
      checkoutUrl={checkoutUrl}
    />
  );
}
