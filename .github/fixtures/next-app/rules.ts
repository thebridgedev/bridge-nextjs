// The README's rules.ts: one array for the page (<BridgeBootstrap rules>) and the proxy / middleware. Past the README's
// one rule, the paths the smoke test reaches: /hosted is another Bridge app (its own layout, the session kept in the
// browser), the API routes under /api/node and /api/edge decide for themselves, /api/mw/* is gated by the proxy.
export const rules = [
  { match: '/', public: true },
  { match: '/hosted/**', public: true },
  { match: '/api/mw/open', public: true },
  { match: '/api/node/**', public: true },
  { match: '/api/edge/**', public: true },
];
