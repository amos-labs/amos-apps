import { CrmWorkspace } from "@/components/CrmWorkspace";
import {
  getFunnelMetrics,
  getSegmentsSummary,
  listCampaigns,
  listLeads,
  listReceipts,
} from "@/lib/store";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const leads = listLeads();
  const campaigns = listCampaigns();
  const metrics = getFunnelMetrics();
  const segments = getSegmentsSummary();
  const receipts = listReceipts();
  const checkoutUrl =
    process.env.NEXT_PUBLIC_STRIPE_CHECKOUT_URL ||
    "https://marketplace.amoslabs.com/apps/amos-crm-marketing";

  return (
    <CrmWorkspace
      initialLeads={leads}
      initialCampaigns={campaigns}
      initialMetrics={metrics}
      initialSegments={segments}
      initialReceipts={receipts}
      checkoutUrl={checkoutUrl}
    />
  );
}
