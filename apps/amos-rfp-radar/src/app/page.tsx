import RfpRadarDesk from "../components/RfpRadarDesk.tsx";
import { getWorkspaceState } from "../lib/store.ts";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const initialState = getWorkspaceState();
  const stripeCheckoutUrl =
    process.env.NEXT_PUBLIC_STRIPE_CHECKOUT_URL ||
    "https://marketplace.amoslabs.com/apps/amos-rfp-radar";

  return (
    <RfpRadarDesk
      initialState={initialState}
      stripeCheckoutUrl={stripeCheckoutUrl}
      referenceNowMs={initialState.generatedAtMs}
      defaultDeadlineDate={initialState.defaultDeadlineDate}
    />
  );
}
