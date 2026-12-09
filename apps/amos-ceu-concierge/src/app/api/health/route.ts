export async function GET() {
  return Response.json({
    ok: true,
    service: "amos-ceu-concierge",
    version: "1.0.0",
    product_shape: "standalone-app",
    ecosystem: "amos",
    timestamp: new Date().toISOString(),
  });
}
