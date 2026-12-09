export async function GET(): Promise<Response> {
  return Response.json({
    ok: true,
    service: "amos-crm-funnel",
    version: "1.0.0",
    product_shape: "standalone-app",
    ecosystem: "amos",
    timestamp: new Date().toISOString(),
  });
}
