# The Bridge for Next.js

`@nebulr-group/bridge-nextjs` adds sign-in in your own pages, workspaces, flag-based route guards, plans and checkout, the team panel and live updates to a Next.js app (App Router), and server checks for your route handlers that accept and refuse exactly as Bridge's other backends do.

**Supported versions:** Next.js 15 and 16 (App Router) with React 19, on Node 20.19 or later (peer ranges `next ^15.0.0 || ^16.0.0`, `react ^19.0.0`, `react-dom ^19.0.0`; `engines.node >=20.19.0`).

> **This is the 1.0 alpha**, built on `@nebulr-group/bridge-react` 1.0 (the front end, re-used as it is) and `@nebulr-group/bridge-auth-core` 1.0. It installs from the `alpha` tag; `latest` stays on 0.x until 1.0.0.

**[The Bridge](https://thebridge.dev/?utm_source=npm&utm_medium=readme&utm_campaign=bridge-nextjs)** is a hosted backend for SaaS apps: sign-in, multi-tenant workspaces, Stripe subscriptions with plan limits, and feature flags, managed from one dashboard.

## Install

```sh
npm install @nebulr-group/bridge-nextjs@alpha
```

## The whole integration

```sh
# .env.local
NEXT_PUBLIC_BRIDGE_ISSUER=https://…/identity-access/apps/<your app id>   # the issuer, from your app's settings in Bridge
BRIDGE_APP_KEY=…                                                          # the app key: server only, never NEXT_PUBLIC_
BRIDGE_SESSION_SECRET=…                                                   # seals the sign-in cookies: 32+ characters (openssl rand -base64 32)
```

```tsx
// app/layout.tsx
import '@nebulr-group/bridge-nextjs/styles';
import { BridgeBootstrap } from '@nebulr-group/bridge-nextjs';
import { rules } from './rules'; // export const rules = [{ match: '/', public: true }]: one array for the page and the proxy

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <BridgeBootstrap issuer={process.env.NEXT_PUBLIC_BRIDGE_ISSUER!} rules={rules}>
          {children}
        </BridgeBootstrap>
      </body>
    </html>
  );
}
```

```tsx
// app/auth/[[...path]]/page.tsx: sign-in, sign-up, email links, profile, security, team…
import { BridgeAuthRoutes } from '@nebulr-group/bridge-nextjs';
export default function Auth() {
  return <BridgeAuthRoutes />;
}
```

```ts
// proxy.ts (Next.js 16; on 15, middleware.ts with `export const middleware`): the sign-in session, and every page
// decided before it renders
import { bridgeMiddleware } from '@nebulr-group/bridge-nextjs/server';
import { rules } from './rules';

export const proxy = bridgeMiddleware({ rules });
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|woff2?)$).*)'] };
```

```ts
// instrumentation.ts: the server refuses to start without BRIDGE_APP_KEY or BRIDGE_SESSION_SECRET (never at `next build`)
export { register } from '@nebulr-group/bridge-nextjs/server';
```

```ts
// app/api/reports/route.ts: a person with the flag, or a key the flag's rule lets in
import { withBridge } from '@nebulr-group/bridge-nextjs/server';

export const GET = withBridge(async (request, { actor }) => Response.json(await reportsFor(actor)), { featureFlag: 'reports' });
```

`<BridgeBootstrap>` takes bridge-react's settings as props (`issuer`, `rules` with `match`, `public`, `featureFlag`, `redirectTo`, `defaultAccess`, `auth`, `billing`, `flags`, `hosted`, …) and is wired to the App Router: every page no rule marks `public` needs a signed-in person. It brings its own `<Suspense>` boundary, so your layout needs none: the app builds with `cacheComponents` on (as a fresh Next.js 16 app has it) or off.

**The sign-in session lives on the server.** The proxy keeps it in two HttpOnly cookies sealed with `BRIDGE_SESSION_SECRET` (the refresh token never reaches the page), renews it, and decides every page load by the same rules before anything renders: a signed-out visitor on a protected page is sent to `/auth/sign-in`, and a client-side navigation's data request is refused before the page renders, so neither the HTML nor the RSC payload of a protected page ever reaches them. A page that renders is for the signed-in person, and a server component reads who that is:

```tsx
// app/account/page.tsx
import { bridge } from '@nebulr-group/bridge-nextjs/server';
import { headers } from 'next/headers';

export default async function Account() {
  const actor = await bridge.require({ headers: await headers() }, { public: true });
  return <h1>Signed in as {actor?.email}</h1>;
}
```

The page itself takes 5-minute access tokens from the server (`<base>/token`). People sign in with your own forms by default, or on Bridge's hosted page when your app's "Where users sign in" setting says so. The proxy's matcher must cover your pages and route handlers: a route the proxy did not see refuses a request with the session's cookies (`misconfigured`), rather than treating it as signed out. The matcher above leaves out Next.js's own files and the images and fonts in `public/` (`/next.svg`, `/logo.png`), so they load for everyone, signed in or not; without that a visitor gets `401` for them and the open pages show broken images. Keep such files in `public/` and never give a route handler a path ending in one of those extensions. `serverSession={false}` on `<BridgeBootstrap>` with `session: false` on the proxy and `register()` keeps the session in the browser, as before 1.0.0-alpha.1.

In your app's settings in Bridge, add your app's address as a browser address, `https://<your app>/auth/session/callback` as a sign-in return, and `https://<your app>/auth` as its email-links address. See the [Quickstart](https://github.com/thebridgedev/bridge-nextjs/blob/v1/learning/quickstart/quickstart.md).

## In your components

```tsx
'use client';
import { FeatureFlag, SignOutButton, bridgeFetch, useFlag, useSession } from '@nebulr-group/bridge-nextjs';

const session = useSession();            // loading | signed-out | signed-in (workspace: id, standing, role, privileges)
const reports = useFlag('reports');      // every gate is a flag
<FeatureFlag flagKey="reports" upgrade><Reports /></FeatureFlag>
await bridgeFetch('/api/reports');       // your route handler, with the person's token
```

Every bridge-react name is here, the same: components, hooks, stores, `logout`, `bridgeFetch`. The package is a client boundary, so a server component (a layout, a page) can render the components, and the hooks and stores are for client components.

`useSession()`'s `workspace` is `{ id, standing, role, privileges }` once signed in, and on the server the caller (`bridge.require`, `context.actor`) carries `role` and `privileges` too, read from the verified token (a job and a key have no role). They change at the next token renewal (minutes), not at once. Every gate is best made a feature flag: the flag's rule says why (a privilege, a plan feature or a rollout), and the owner can change it in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges).

## On the server

`@nebulr-group/bridge-nextjs/server`, for route handlers, server components, server actions, `instrumentation.ts` and `middleware.ts` / `proxy.ts`, on Node and on the edge runtime:

| Call | What it does |
|---|---|
| `bridge.require(request, { accept, featureFlag, public })` | The caller (a person, or a key), or a `BridgeRefusal` to answer with `refusal.response()`. `accept`: `jwt`, `api_token` or `any` (default). |
| `withBridge(handler, options)` | A route handler that runs `bridge.require` first and answers refusals; the caller is `context.actor`. |
| `bridgeMiddleware({ rules, defaultAccess, session, hints, hintsTimeoutMs })` | For `middleware.ts` (Next.js 15) or `proxy.ts` (16), on your pages and route handlers: the sign-in session's routes (at `session.base`, default `/auth/session`), the session renewed and passed on as the request's bearer, pages sent to sign-in or a rule's `redirectTo` before they render, API refusals answered. `session: false` turns the session off (then only API refusals, `undefined` to go on). |
| `bridge.flags.forRequest(request)`, `forVisitor()`, `forWorkspace(id)` | Flag results for a caller, a visitor, or a workspace (a job). |
| `bridge.quota(metric, { workspace })`, `bridge.count(actor, metric)` | A plan limit, and "count this". |
| `bridge.management` | Bridge's management API with the app key: workspaces, members, flags, plans, users. |
| `verifyWebhook({ body, headers, secrets })` | A webhook's signature, checked (resolves with the event). |
| `register()` | For `instrumentation.ts`: makes the server's Bridge as the server starts, and stops a server without its app key or session secret. |

**Hints that reach route rules.** A flag whose rule reads a hint (`dashboard-preview` with the rule `betaEnrolled eq true`) can protect a route. Give the server's hints to `bridgeMiddleware({ rules, hints: async (request, actor) => ({ betaEnrolled: actor?.workspaceId ? await isBetaEnrolled(actor.workspaceId) : false }) })` (`actor` is null for a visitor): it is asked at most once per request, only when a rule's flag is read, and the page is sent to its `redirectTo` or the API route refused 403 as the flag says with those hints. The middleware runs before React and possibly on the edge, on every request it decides: keep the function to a quick lookup, cached per workspace. If it throws or takes longer than `hintsTimeoutMs` (2000), the request is decided with no app hints, so the route stays closed, with one `[bridge]` warning. Route handlers, server components and server actions get the same function as the default of `bridge.require`, `bridge.flags.forRequest` and `bridge.enabled` (hints passed to `forRequest` win on a key): the middleware's in the same process (Node), or give it to `register({ hints })` (needed with an edge middleware). The browser's hints go to `<BridgeBootstrap hints>` (fixed, or `({ workspace }) => hints`), sent with the first flag load; `setHints` is for things that change on a page and never affects a route rule. Browser hints can be changed by the visitor, so a route that protects data is decided here, on the server. Who the caller is always comes from the token; keys starting with `bridge:` are left out.

The server reads `BRIDGE_ISSUER` (else `NEXT_PUBLIC_BRIDGE_ISSUER`), `BRIDGE_APP_KEY` and `BRIDGE_SESSION_SECRET` (comma-separated, newest first, to rotate; or `session: { secret }`) when it starts; Next.js never writes them into the build. A key reaches a route only through a `featureFlag` (or `public: true`). Tokens are checked against the app's revocation list, so an ended session is refused within seconds; while Bridge cannot be checked the answer is 503, never yes. The answers are the backend credentials reference's, the same as bridge-nestjs and bridge-express give.

All the guides: [the learning docs](https://github.com/thebridgedev/bridge-nextjs/tree/v1/learning).

## Release notes

The 1.0 line ships from the release branch: v1 (the 0.x line stays on `main` and its tags). See [CHANGELOG.md](https://github.com/thebridgedev/bridge-nextjs/blob/v1/CHANGELOG.md); each release names the bridge-react, bridge-nestjs and auth-core versions it has caught up with.

## Working on this repository

```sh
bash scripts/install-package.sh   # the package's dependencies
npm test                          # type check and unit tests: the 31 backend credentials rows and the 29 server session rows, on Node and the edge runtime
(cd e2e && npx playwright test)   # the session in Chromium: the demo (scripts/build-demo.sh) against e2e/harness/session-bridge.ts
npm run build                     # the package into bridge-nextjs/dist
bash scripts/test-next.sh 15      # type check, unit tests and build on Next.js 15 (16 is the dev default)
bash scripts/consumer-app.sh 16   # an app made by create-next-app@16 with the packed package and the README's files, started and smoke-tested in Chromium
CACHE_COMPONENTS=off bash scripts/consumer-app.sh 16   # the same with cacheComponents off (on is the starter's default)
npm run dev                       # the demo app (demo/), against the issuer in demo/.env.local
```

The front end is bridge-react 1.0, re-used as a dependency (`@nebulr-group/bridge-nextjs` re-exports its names and wires `<BridgeBootstrap>` to the App Router). The server side is ported from bridge-nestjs 1.0, the reference for every backend, as bridge-express is.

## License

[MIT](https://github.com/thebridgedev/bridge-nextjs/blob/main/LICENSE) © Nebulr.
