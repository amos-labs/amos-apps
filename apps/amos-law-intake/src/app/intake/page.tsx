import { getStripeCheckoutUrl } from "../../lib/config.ts";
import { PublicIntakePortal } from "../../components/PublicIntakePortal.tsx";

export const dynamic = "force-dynamic";

export default function IntakePage() {
  const stripeCheckoutUrl = getStripeCheckoutUrl();
  return <PublicIntakePortal stripeCheckoutUrl={stripeCheckoutUrl} />;
}
