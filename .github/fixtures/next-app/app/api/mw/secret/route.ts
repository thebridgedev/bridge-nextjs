export const dynamic = 'force-dynamic';

// Reached only when bridgeMiddleware (middleware.ts / proxy.ts) let the request through.
export function GET() {
  return Response.json({ ran: true });
}
