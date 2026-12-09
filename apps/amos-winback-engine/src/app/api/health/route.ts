export async function GET(): Promise<Response> {
  return Response.json({
    ok: true,
    service: "amos-winback-engine",
    version: "1.0.0",
    product_shape: "standalone-app",
    ecosystem: "amos",
  });
}
