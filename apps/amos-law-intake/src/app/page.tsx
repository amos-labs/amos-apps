import { getStripeCheckoutUrl } from "../lib/config.ts";
import { getDashboardSnapshot } from "../lib/store.ts";
import { LawIntakeDashboard } from "../components/LawIntakeDashboard.tsx";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const snapshot = getDashboardSnapshot();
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
