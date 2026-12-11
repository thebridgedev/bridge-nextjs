# Changelog

The 1.0 line (on `@nebulr-group/bridge-auth-core` 1.0), released from the `v1` branch. The 0.x line stays on `main` and its tags.

## [Unreleased]

## [1.0.0-alpha.0] - 2026-12-11

The first 1.0 alpha: bridge-react 1.0 as the front end, re-used as a dependency, and a server side built from bridge-nestjs 1.0, the reference for every Bridge backend.

**Caught up with:** `@nebulr-group/bridge-react` **1.0.0-alpha.0**, `@nebulr-group/bridge-nestjs` **1.0.0-alpha.12**, on `@nebulr-group/bridge-auth-core` **1.0.0-alpha.35** (the exact version this package and bridge-react depend on, so one copy installs). The ticket asked for bridge-nestjs alpha.11 and auth-core alpha.34; the lead moved every port to alpha.12 and alpha.35 on 11 Dec (the backend credentials rows are the same 31 in both).

### Added

- **The front end is bridge-react 1.0, name for name** (`@nebulr-group/bridge-nextjs`): every component, hook, store and helper bridge-react exports (`<BridgeAuthRoutes>`, `<FeatureFlag>`, `useFlag`, `useSession`, `bridgeFetch`, `logout`, …), from a client boundary (`'use client'`) so server components render them. Every name is listed (Next.js takes no `export *` in a client boundary); a test keeps the list equal to bridge-react's.
- **`<BridgeBootstrap>` on the App Router:** bridge-react's, with `location` and `navigate` from `next/navigation` (`usePathname`, `useRouter`, `useSearchParams` in its own Suspense boundary so pages still prerender, and the fragment). Another site (Bridge's hosted page, a payment page) is opened by the browser itself. On the server it draws a page open to everyone and nothing of a protected one (a server component's own output still travels in the RSC payload: the README says to keep secrets out of server components). In the browser it names `bridge-nextjs`, then `bridge-react`, then auth-core in `Bridge-Client` (bridge-react's `packages`, TBP-1257).
- **The hosted sign-in page comes from the issuer's metadata** (`hosted={{}}`), never a fixed address: smoke-tested against an issuer that names its own.
- **`@nebulr-group/bridge-nextjs/styles`:** bridge-react's stylesheet, as it ships.
- **The server side** (`@nebulr-group/bridge-nextjs/server`, refused in a browser build; Node and the edge runtime):
  - `bridge.require(request, { accept, featureFlag, public })` (naming table D3): the caller, or auth-core's `BridgeRefusal` (`refusal.response()` answers it). It decides as bridge-nestjs 1.0.0-alpha.12's guard and `BridgeService.require`: a person's token or a key, the revocation list, a key refused on a route no flag gates (`403 KEY_ROUTE_NOT_OPEN`), the feature-refusal bodies (`402 FEATURE_NOT_IN_PLAN`, `403 FEATURE_OFF`), the workspace's refusals for a write, `503` never yes.
  - `withBridge(handler, options)`: a route handler that checks first and answers refusals; the caller is `context.actor`.
  - `bridgeMiddleware({ rules, defaultAccess })` for `middleware.ts` (Next.js 15) and `proxy.ts` (16), on your API's paths. Route rules (D1) `match`, `method`, `public`, `featureFlag`; as bridge-nestjs 1.0.0-alpha.12, a `GET` rule covers `HEAD`, a `HEAD` rule only `HEAD`, a rule's method ignores case and blanks, and each path segment is decoded on its own (`a%2Fb` stays one segment).
  - `bridge.flags.forRequest / forVisitor / forWorkspace` (D2), `bridge.enabled`, `bridge.quota`, `bridge.count`, `bridge.flush`, `bridge.verify`, `bridge.check`, `bridge.status`, `bridge.metadata`, `bridge.close`.
  - `bridge.management` and `createBridgeManagement`, bridge-nestjs's management client: every call names `bridge-nextjs`, then auth-core, in `Bridge-Client` through auth-core's `bridgeClientFetch`.
  - `verifyWebhook` and its helpers, bridge-nestjs's signature on Web Crypto, so they run on the edge: `verifyWebhook`, `signWebhookPayload` and `webhookSignatureHeader` return promises.
  - `createBridgeServer`: auth-core's, with `BRIDGE_ISSUER` (else `NEXT_PUBLIC_BRIDGE_ISSUER`) and `BRIDGE_APP_KEY` read when it is called, and `bridge-nextjs` named in `Bridge-Client`.
- **Refuses to start without the app key (TBP-1288).** `export { register } from '@nebulr-group/bridge-nextjs/server'` in `instrumentation.ts`: without `BRIDGE_APP_KEY` (missing, empty or blank) the Node server prints `[bridge] bridge-nextjs has no app key …` and exits 1; on the edge it throws. Never during `next build`. Next.js reads the key when the server starts, on Node and on the edge, and never writes it into the build (checked on Next.js 15 and 16).
- **The same answers as bridge-nestjs (TBP-412):** bridge-nestjs's 31 backend credentials rows run unchanged against `withBridge`, `bridge.require` and `bridgeMiddleware`, on Node and in the edge runtime.
- **Supported versions:** Next.js 15 and 16 (App Router) with React 19, Node 20.19 or later. CI type-checks, unit-tests and builds on both, and builds a create-next-app style app from the packed package on both: it must refuse to start without its app key, then pass a Chromium smoke test (sign-in, a protected page sent to sign-in and never drawn, hosted sign-in, one auth-core, the same answers on Node and the edge).
- A sample app (`demo/`) and the guides (`learning/`).

### Removed

- The 0.x API (`withBridgeAuth`, `ServerFeatureFlag`, the `/client` entry, cookie sessions, …), which talked to the old Bridge. It stays on the 0.x line.
