export async function GET(): Promise<Response> {
  return Response.json(
    {
      ok: true,
      service: "amos-invoice-recovery",
      name: "Estimate & Invoice Recovery Desk",
      version: "1.0.0",
      product_shape: "standalone-app",
      ecosystem: "amos",
      timestamp: new Date().toISOString(),
    },
    { status: 200 }
  );
}
