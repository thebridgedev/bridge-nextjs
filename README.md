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
```

```tsx
// app/layout.tsx
import '@nebulr-group/bridge-nextjs/styles';
import { BridgeBootstrap } from '@nebulr-group/bridge-nextjs';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <BridgeBootstrap issuer={process.env.NEXT_PUBLIC_BRIDGE_ISSUER!} rules={[{ match: '/', public: true }]}>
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
// instrumentation.ts: the server refuses to start without BRIDGE_APP_KEY (never at `next build`)
export { register } from '@nebulr-group/bridge-nextjs/server';
```

```ts
// app/api/reports/route.ts: a person with the flag, or a key the flag's rule lets in
import { withBridge } from '@nebulr-group/bridge-nextjs/server';

export const GET = withBridge(async (request, { actor }) => Response.json(await reportsFor(actor)), { featureFlag: 'reports' });
```

`<BridgeBootstrap>` takes bridge-react's settings as props (`issuer`, `rules` with `match`, `public`, `featureFlag`, `redirectTo`, `defaultAccess`, `auth`, `billing`, `flags`, `hosted`, …) and is wired to the App Router: every page no rule marks `public` needs a signed-in person, and a signed-out visitor is sent to `/auth/sign-in`. On the server it draws a public page and nothing of a protected one. The person's token stays in the browser, so the server cannot know who is visiting a page: **a server component's own output travels to every visitor** in the page's React Server Components payload, even on a protected page. Keep anything secret out of server components; a protected page's data comes from your route handlers (call them with `bridgeFetch`), where `bridge.require` checks the caller.

In your app's settings in Bridge, add your app's address as a browser address and `https://<your app>/auth` as its email-links address. See the [Quickstart](https://github.com/thebridgedev/bridge-nextjs/blob/v1/learning/quickstart/quickstart.md).

## In your components

```tsx
'use client';
import { FeatureFlag, SignOutButton, bridgeFetch, useFlag, useSession } from '@nebulr-group/bridge-nextjs';

const session = useSession();            // loading | signed-out | signed-in
const reports = useFlag('reports');      // every gate is a flag
<FeatureFlag flagKey="reports" upgrade><Reports /></FeatureFlag>
await bridgeFetch('/api/reports');       // your route handler, with the person's token
```

Every bridge-react name is here, the same: components, hooks, stores, `logout`, `bridgeFetch`. The package is a client boundary, so a server component (a layout, a page) can render the components, and the hooks and stores are for client components.

## On the server

`@nebulr-group/bridge-nextjs/server`, for route handlers, server components, server actions, `instrumentation.ts` and `middleware.ts` / `proxy.ts`, on Node and on the edge runtime:

| Call | What it does |
|---|---|
| `bridge.require(request, { accept, featureFlag, public })` | The caller (a person, or a key), or a `BridgeRefusal` to answer with `refusal.response()`. `accept`: `jwt`, `api_token` or `any` (default). |
| `withBridge(handler, options)` | A route handler that runs `bridge.require` first and answers refusals; the caller is `context.actor`. |
| `bridgeMiddleware({ rules, defaultAccess })` | For `middleware.ts` (Next.js 15) or `proxy.ts` (16), on your API's paths (`config.matcher`): answers refusals, returns `undefined` to go on. |
| `bridge.flags.forRequest(request)`, `forVisitor()`, `forWorkspace(id)` | Flag results for a caller, a visitor, or a workspace (a job). |
| `bridge.quota(metric, { workspace })`, `bridge.count(actor, metric)` | A plan limit, and "count this". |
| `bridge.management` | Bridge's management API with the app key: workspaces, members, flags, plans, users. |
| `verifyWebhook({ body, headers, secrets })` | A webhook's signature, checked (resolves with the event). |
| `register()` | For `instrumentation.ts`: makes the server's Bridge as the server starts, and stops a server without its app key. |

The server reads `BRIDGE_ISSUER` (else `NEXT_PUBLIC_BRIDGE_ISSUER`) and `BRIDGE_APP_KEY` when it starts; Next.js never writes them into the build. A key reaches a route only through a `featureFlag` (or `public: true`). Tokens are checked against the app's revocation list, so an ended session is refused within seconds; while Bridge cannot be checked the answer is 503, never yes. The answers are the backend credentials reference's, the same as bridge-nestjs and bridge-express give.

All the guides: [the learning docs](https://github.com/thebridgedev/bridge-nextjs/tree/v1/learning).

## Release notes

The 1.0 line ships from the release branch: v1 (the 0.x line stays on `main` and its tags). See [CHANGELOG.md](https://github.com/thebridgedev/bridge-nextjs/blob/v1/CHANGELOG.md); each release names the bridge-react, bridge-nestjs and auth-core versions it has caught up with.

## Working on this repository

```sh
bash scripts/install-package.sh   # the package's dependencies (BRIDGE_REACT=<tgz> while bridge-react 1.0 is not on npm)
npm test                          # type check and unit tests: the 31 backend credentials rows on Node and the edge runtime, and more
npm run build                     # the package into bridge-nextjs/dist
bash scripts/test-next.sh 15      # type check, unit tests and build on Next.js 15 (16 is the dev default)
bash scripts/consumer-app.sh 16   # a create-next-app style app from the packed package, started and smoke-tested in Chromium
npm run dev                       # the demo app (demo/), against the issuer in demo/.env.local
```

The front end is bridge-react 1.0, re-used as a dependency (`@nebulr-group/bridge-nextjs` re-exports its names and wires `<BridgeBootstrap>` to the App Router). The server side is ported from bridge-nestjs 1.0, the reference for every backend, as bridge-express is.

## License

[MIT](https://github.com/thebridgedev/bridge-nextjs/blob/main/LICENSE) © Nebulr.
