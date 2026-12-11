# Sign-in and protected pages: Next.js

## Pages

`<BridgeBootstrap>` in the root layout guards every page with its `rules`: `match` (a path, `*` one segment, `**` any number), `public: true`, `featureFlag`, `redirectTo`. A page no rule opens needs a signed-in person; a signed-out visitor goes to `/auth/sign-in` and comes back after.

The person's token stays in the browser, so the server cannot tell who is visiting a page. On the server `<BridgeBootstrap>` draws a public page in full and nothing of a protected one, and a protected page shows in the browser once the rules allow it. But a server component's own output still travels to every visitor in the page's React Server Components payload, protected page or not: keep anything secret out of server components, and load a protected page's data from a route handler with `bridgeFetch`, where `bridge.require` checks the caller.

`<BridgeAuthRoutes>` at `app/auth/[[...path]]/page.tsx` draws sign-in, sign-up, email links, forgot and set password, invites, workspaces, profile, security and team.

## Hosted sign-in

`<BridgeBootstrap hosted={{}}>` sends `/auth/sign-in` to the sign-in page Bridge hosts for your app (its address comes from your issuer), and `/auth/callback` finishes the sign-in. Register `https://<your app>/auth/callback` as a sign-in return in your app's settings.

## Route handlers

```ts
import { bridge, BridgeRefusal, withBridge } from '@nebulr-group/bridge-nextjs/server';

// A person, or a key the flag lets in:
export const GET = withBridge(async (request, { actor }) => Response.json({ kind: actor?.kind }), { featureFlag: 'reports' });

// People only, checked by hand:
export async function POST(request: Request) {
  try {
    const person = await bridge.require(request, { accept: 'jwt' });
    return Response.json({ id: person.id });
  } catch (error) {
    if (error instanceof BridgeRefusal) return error.response();
    throw error;
  }
}
```

`accept`: `jwt` (a person's or a job's token), `api_token` (a key), `any` (the default). `public: true` opens a route to callers with no credential (`actor` is null). A key reaches a route only through a `featureFlag` or `public: true`. Route handlers run on Node or the edge (`export const runtime = 'edge'`) with the same answers.

## Middleware or proxy

```ts
// middleware.ts (Next.js 15); on 16, proxy.ts with `export function proxy`
import { bridgeMiddleware } from '@nebulr-group/bridge-nextjs/server';

const check = bridgeMiddleware({ rules: [{ match: '/api/health', public: true }, { match: '/api/reports/**', featureFlag: 'reports' }] });

export function middleware(request: Request) {
  return check(request);
}

export const config = { matcher: ['/api/:path*'] };
```

Give it your API's paths only: a page load carries no credential. A rule for `GET` covers `HEAD` too.

See also: [Refusals](../error-handling/error-handling.md).
