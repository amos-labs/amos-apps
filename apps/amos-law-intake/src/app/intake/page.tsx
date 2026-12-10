import { getStripeCheckoutUrl } from "../../lib/config.ts";
import { PublicIntakePortal } from "../../components/PublicIntakePortal.tsx";

export const dynamic = "force-dynamic";

export default async function IntakePage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const stripeCheckoutUrl = getStripeCheckoutUrl();
  const params = searchParams ? await searchParams : {};
  const isRetainer = params.retainer === "1";
  const matter = typeof params.matter === "string" ? params.matter : "";
  const retainerUsd =
    typeof params.retainer_usd === "string" ? params.retainer_usd : "0";

  return (
    <PublicIntakePortal
      stripeCheckoutUrl={stripeCheckoutUrl}
      retainerPreview={
        isRetainer && matter ? { matter, retainerUsd } : null
      }
    />
  );
}
