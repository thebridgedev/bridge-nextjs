import { bridgeMiddleware } from '@nebulr-group/bridge-nextjs/server';
import { rules, sessionBase } from './rules';

// Next.js 16's proxy (Next.js 15: middleware.ts with `export function middleware`). It answers the sign-in session's
// routes, renews the session, sends a signed-out visitor from a protected page to sign-in before anything renders, and
// passes the person's token on to pages and route handlers. The session secret is BRIDGE_SESSION_SECRET.
const check = bridgeMiddleware({ rules, session: { secret: (process.env.BRIDGE_SESSION_SECRET ?? '').split(','), base: sessionBase() } });

export function proxy(request: Request) {
  return check(request);
}

// Every page, route handler and the session routes; not Next.js's own static files.
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] };
