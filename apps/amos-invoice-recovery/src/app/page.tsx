import { DEFAULT_STRIPE_CHECKOUT_URL, DEMO_ORG_ID } from "../lib/amos.ts";
import { getStoreSnapshot } from "../lib/recovery-store.ts";
import RecoveryDesk from "../components/RecoveryDesk.tsx";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const initialSnapshot = await getStoreSnapshot(DEMO_ORG_ID);
  const checkoutUrl =
    process.env.NEXT_PUBLIC_STRIPE_CHECKOUT_URL || DEFAULT_STRIPE_CHECKOUT_URL;

  return (
    <RecoveryDesk
      initialSnapshot={initialSnapshot}
      checkoutUrl={checkoutUrl}
    />
  );
}
