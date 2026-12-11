import type { RouteRule } from '@nebulr-group/bridge-nextjs/server';

// One place for who may see which page, read by <BridgeBootstrap> in the browser and by the proxy on the server:
// `/` is open to everyone, `/reports` needs the flag `reports`, every other page needs a signed-in person. The webhook
// has its own signature.
export const rules: RouteRule[] = [
  { match: '/', public: true },
  { match: '/reports', featureFlag: 'reports', redirectTo: '/' },
  { match: '/api/bridge-webhook', public: true },
];

/** Where the server's session routes are: `/auth/session` unless DEMO_SESSION_BASE says (the stage demo uses `/auth`, so its return is `/auth/callback`). */
export function sessionBase(): string {
  return process.env.DEMO_SESSION_BASE ?? '/auth/session';
}
