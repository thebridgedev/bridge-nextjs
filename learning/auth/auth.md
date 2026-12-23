# Sign-in and protected pages: Next.js

## Pages

`<BridgeBootstrap>` in the root layout guards every page with its `rules`: `match` (a path, `*` one segment, `**` any number), `public: true`, `featureFlag`, `redirectTo`. A page no rule opens needs a signed-in person; a signed-out visitor goes to `/auth/sign-in` and comes back after.

The sign-in session lives on the server: `bridgeMiddleware` in `proxy.ts` (or `middleware.ts`) keeps it in two HttpOnly cookies sealed with `BRIDGE_SESSION_SECRET` and decides every page load by the same `rules` before anything renders. A signed-out visitor on a protected page gets a redirect to `/auth/sign-in?redirectUri=<the page>`. A client-side navigation's data request (Next.js removes its `rsc` header before the proxy runs) is decided as a route: refused with no payload, and the router then loads the page, which gets the redirect. Neither a protected page's HTML nor its RSC payload ever reaches them. A page whose flag is off goes to its rule's `redirectTo`. A page that renders is for the signed-in person; a server component reads who that is:

```tsx
import { bridge } from '@nebulr-group/bridge-nextjs/server';
import { headers } from 'next/headers';

const actor = await bridge.require({ headers: await headers() }, { public: true });
```

The page itself gets 5-minute access tokens from the server; the refresh token never reaches it. Signing out ends the session at Bridge and clears the cookies; a session ended elsewhere (sign out everywhere, a member removed) is refused within seconds.

`<BridgeAuthRoutes>` at `app/auth/[[...path]]/page.tsx` draws sign-in, sign-up, email links, forgot and set password, invites, workspaces, profile, security and team.

## Hosted sign-in

People sign in with your own forms (`<BridgeAuthRoutes>`) by default. When your app's "Where users sign in" setting says Bridge's hosted page, or with `<BridgeBootstrap hosted={{}}>`, `/auth/sign-in` sends them to the page Bridge hosts for your app (its address comes from your issuer). Either way the server finishes the sign-in at `/auth/session/callback`: register `https://<your app>/auth/session/callback` as a sign-in return in your app's settings.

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

`accept`: `jwt` (a person's or a job's token), `api_token` (a key), `any` (the default). `public: true` opens a route to callers with no credential (`actor` is null). The actor is `{ kind, id, personId, workspaceId, sessionId, appId, standing, email, role, privileges }`: `role` and `privileges` come from the verified credential (a job and a key have no role), for display and your own choices; feature flags stay the recommended gate, and they change at the next token renewal, not at once. A key reaches a route only through a `featureFlag` or `public: true`. Route handlers run on Node or the edge (`export const runtime = 'edge'`) with the same answers.

## Middleware or proxy

```ts
// proxy.ts (Next.js 16); on 15, middleware.ts with `export const middleware`
import { bridgeMiddleware } from '@nebulr-group/bridge-nextjs/server';
import { rules } from './rules'; // the same array as <BridgeBootstrap rules>

export const proxy = bridgeMiddleware({ rules: [...rules, { match: '/api/reports/**', featureFlag: 'reports' }] });

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|woff2?)$).*)'] };
```

The matcher covers your pages, your route handlers and the session's routes (`/auth/session/*`). It leaves out Next.js's own files and the images and fonts in `public/` (`/next.svg`, `/logo.png`), so they load for everyone, signed in or not; without that a visitor gets `401` for them and the open pages show broken images. Keep such files in `public/` and never give a route handler a path ending in one of those extensions. A page load (a `GET` that asks for HTML) is decided as a page: a redirect, never a 401. Anything else is decided as a route, with the rules' server matching (a rule for `GET` covers `HEAD` too). The proxy passes the session's token on to the page or route as its `Authorization` header, with its own mark. A route handler, server component or server action that gets the session's cookies without that mark (a path the matcher left out) refuses with 500 `misconfigured`, never answering as if nobody were signed in.

`session: { secret, base, origin }` changes the session's settings (the default secret is `BRIDGE_SESSION_SECRET`, comma-separated, newest first; `base` is `/auth/session`). `session: false` turns it off: then the proxy only answers API refusals, and `<BridgeBootstrap serverSession={false}>` keeps the session in the browser.

See also: [Refusals](../error-handling/error-handling.md).
