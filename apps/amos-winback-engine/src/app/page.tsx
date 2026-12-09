import WinbackDashboard from "@/components/WinbackDashboard";
import { getSnapshot } from "@/lib/store";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const initialSnapshot = getSnapshot();
  const checkoutUrl =
    process.env.NEXT_PUBLIC_STRIPE_CHECKOUT_URL ||
    "https://marketplace.amoslabs.com/apps/amos-winback-engine";

  return (
    <WinbackDashboard
      initialSnapshot={initialSnapshot}
      checkoutUrl={checkoutUrl}
    />
  );
}
