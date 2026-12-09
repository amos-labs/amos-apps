import ConciergeDashboard from "@/components/ConciergeDashboard";
import { getDashboardState } from "@/lib/store";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const initialState = getDashboardState();
  const checkoutUrl =
    process.env.NEXT_PUBLIC_STRIPE_CHECKOUT_URL ||
    "https://marketplace.amoslabs.com/apps/amos-ceu-concierge";

  return (
    <ConciergeDashboard
      initialData={{
        licenses: initialState.licenses,
        summary: initialState.summary,
        approvals: initialState.approvals,
        receipts: initialState.receipts,
      }}
      checkoutUrl={checkoutUrl}
    />
  );
}
