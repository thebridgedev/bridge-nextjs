// The middleware (Next.js 15, middleware.ts, on the edge) or proxy (16, proxy.ts, on Node) that consumer-app.sh writes
// imports this. The server sign-in session is on (BRIDGE_SESSION_SECRET): pages are decided before they render, the
// API routes under /api/node and /api/edge decide for themselves, /api/mw/* is gated here. /hosted is another Bridge
// app (hosted sign-in from its issuer's metadata), kept in the browser.
import { bridgeMiddleware } from '@nebulr-group/bridge-nextjs/server';

export const check = bridgeMiddleware({
  rules: [
    { match: '/', public: true },
    { match: '/hosted/**', public: true },
    { match: '/api/mw/open', public: true },
    { match: '/api/node/**', public: true },
    { match: '/api/edge/**', public: true },
  ],
});
