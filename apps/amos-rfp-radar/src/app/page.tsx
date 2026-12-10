import { headers } from "next/headers";
import {
  AMOS_SANDBOX_COOKIE,
  isValidSandboxSessionId,
  parseCookieHeader,
} from "@amos/app-sdk";
import RfpRadarDesk from "../components/RfpRadarDesk.tsx";
import {
  DEFAULT_STRIPE_CHECKOUT_URL,
  resolveRequestSession,
} from "../lib/amos.ts";
import {
  createEphemeralSeedState,
  getWorkspaceState,
  type WorkspaceState,
} from "../lib/store.ts";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const reqHeaders = await headers();
  const hasAuth = Boolean(
    reqHeaders.get("x-amos-identity") || reqHeaders.get("authorization")
  );
  const cookies = parseCookieHeader(reqHeaders.get("cookie"));
  const existingSid = cookies[AMOS_SANDBOX_COOKIE];

  let initialState: WorkspaceState;

  if (hasAuth || isValidSandboxSessionId(existingSid)) {
    try {
      const session = await resolveRequestSession(
        new Request("http://localhost:3000/", {
          headers: new Headers(Array.from(reqHeaders.entries())),
        })
      );
      const state = await getWorkspaceState(session.orgId);
      initialState = { ...state, mode: session.mode };
    } catch {
      initialState = createEphemeralSeedState();
    }
  } else {
    initialState = createEphemeralSeedState();
  }

  const stripeCheckoutUrl =
    process.env.NEXT_PUBLIC_STRIPE_CHECKOUT_URL || DEFAULT_STRIPE_CHECKOUT_URL;

  return (
    <RfpRadarDesk
      initialState={initialState}
      stripeCheckoutUrl={stripeCheckoutUrl}
      referenceNowMs={initialState.generatedAtMs}
      defaultDeadlineDate={initialState.defaultDeadlineDate}
    />
  );
}
