import { headers } from "next/headers";
import {
  AMOS_SANDBOX_COOKIE,
  isValidSandboxSessionId,
  parseCookieHeader,
} from "@amos/app-sdk";
import WinbackDashboard from "@/components/WinbackDashboard";
import {
  DEFAULT_STRIPE_CHECKOUT_URL,
  resolveRequestSession,
} from "@/lib/amos";
import { createEphemeralSeedSnapshot, getSnapshot } from "@/lib/store";
import type { WinbackSnapshot } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const reqHeaders = await headers();
  const hasAuth = Boolean(
    reqHeaders.get("x-amos-identity") || reqHeaders.get("authorization")
  );
  const cookies = parseCookieHeader(reqHeaders.get("cookie"));
  const existingSid = cookies[AMOS_SANDBOX_COOKIE];

  let initialSnapshot: WinbackSnapshot;

  if (hasAuth || isValidSandboxSessionId(existingSid)) {
    try {
      const session = await resolveRequestSession(
        new Request("http://localhost:3000/", {
          headers: new Headers(Array.from(reqHeaders.entries())),
        })
      );
      const snap = await getSnapshot(session.orgId);
      initialSnapshot = { ...snap, mode: session.mode };
    } catch {
      initialSnapshot = createEphemeralSeedSnapshot();
    }
  } else {
    initialSnapshot = createEphemeralSeedSnapshot();
  }

  const checkoutUrl =
    process.env.NEXT_PUBLIC_STRIPE_CHECKOUT_URL || DEFAULT_STRIPE_CHECKOUT_URL;

  return (
    <WinbackDashboard
      initialSnapshot={initialSnapshot}
      checkoutUrl={checkoutUrl}
    />
  );
}
