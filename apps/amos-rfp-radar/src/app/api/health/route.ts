export async function GET(): Promise<Response> {
  return Response.json({
    ok: true,
    service: "amos-rfp-radar",
    name: "RFP Opportunity Radar & Bid-Prep Desk",
    version: "1.0.0",
    product_shape: "standalone-app",
    ecosystem: "amos",
    mcp_endpoint: "/api/mcp",
    amos_templates: [
      "rfp_opportunity_monitor",
      "rfp_amendment_monitor",
      "rfp_evidence_monitor",
      "rfp_research_dispatch",
    ],
    timestamp: new Date().toISOString(),
  });
}
