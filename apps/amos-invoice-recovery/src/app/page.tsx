import { getStoreSnapshot } from "../lib/recovery-store.ts";
import RecoveryDesk from "../components/RecoveryDesk.tsx";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const initialSnapshot = getStoreSnapshot();
  const checkoutUrl =
    process.env.NEXT_PUBLIC_STRIPE_CHECKOUT_URL ||
    "https://marketplace.amoslabs.com/apps/amos-invoice-recovery";

  return (
    <RecoveryDesk
      initialSnapshot={initialSnapshot}
      checkoutUrl={checkoutUrl}
    />
  );
}
