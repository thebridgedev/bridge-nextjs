// Reached only when bridgeMiddleware (middleware.ts / proxy.ts) let the request through. No `dynamic` segment config:
// cacheComponents refuses it, and the proxy runs before this answer either way.
export function GET() {
  return Response.json({ ran: true });
}
