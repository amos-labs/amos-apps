const UP_HEADERS = {
  "Content-Type": "text/plain; charset=utf-8",
  "Cache-Control": "no-store",
} as const;

export async function GET(): Promise<Response> {
  return new Response("ok", { headers: UP_HEADERS });
}

export async function HEAD(): Promise<Response> {
  return new Response(null, { headers: UP_HEADERS });
}