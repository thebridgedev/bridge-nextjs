import { bridgeMiddleware } from '@nebulr-group/bridge-nextjs/server';

// Every API path needs a credential, except the webhook (it has its own signature). On Next.js 16 this file can be
// proxy.ts with `export function proxy`.
const check = bridgeMiddleware({ rules: [{ match: '/api/bridge-webhook', public: true }] });

export function middleware(request: Request) {
  return check(request);
}

export const config = { matcher: ['/api/:path*'] };
