import { getStripeCheckoutUrl } from "../lib/config.ts";
import { DEMO_ORG_ID } from "../lib/amos.ts";
import { getDashboardSnapshot } from "../lib/store.ts";
import { LawIntakeDashboard } from "../components/LawIntakeDashboard.tsx";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const snapshot = await getDashboardSnapshot(DEMO_ORG_ID);
  const stripeCheckoutUrl = getStripeCheckoutUrl();

  return (
    <LawIntakeDashboard
      initialData={{
        intakes: snapshot.intakes,
        approvals: snapshot.approvals,
        receipts: snapshot.receipts,
        metrics: snapshot.metrics,
        weeklyDigest: snapshot.weeklyDigest,
      }}
      stripeCheckoutUrl={stripeCheckoutUrl}
    />
  );
}
