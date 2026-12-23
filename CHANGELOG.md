# Changelog

The 1.0 line (on `@nebulr-group/bridge-auth-core` 1.0), released from the `v1` branch. The 0.x line stays on `main` and its tags.

## [Unreleased]

## [1.0.0-alpha.9] - 2026-12-23

**Caught up with:** lead `@nebulr-group/bridge-svelte` 1.0.0-alpha.53 (docs only), through `@nebulr-group/bridge-react` 1.0.0-alpha.12 (unchanged). On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.41.

### Changed

- Docs only: signed-out visitors see only flags with no rule; any rule waits for sign-in. "Marked public" flags and `--public` are gone from the docs, and the `hints` argument of `flags.forVisitor` is marked deprecated in its doc comment (Bridge ignores hints for a visitor). No behaviour change.
- Docs only: a flag's rule now reads "can be changed in the dashboard without a code change" everywhere (it said "the owner can change"). No code change.

## [1.0.0-alpha.8] - 2026-12-23

**Caught up with:** lead `@nebulr-group/bridge-svelte` 1.0.0-alpha.52 (docs only), through `@nebulr-group/bridge-react` 1.0.0-alpha.11 (unchanged). On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.41.

### Changed

- **Docs wording: your own server checks again (TBP-1367).** Where the docs say the signed-in person's role and privileges are never a security check on the page, they used to add "the server always checks again", which read as if Bridge's server did that check for your own endpoints. They now say: your server must check again (with a flag or the server Actor's privileges). Docs and doc comments only; no code change.
- **Docs: the proxy matcher leaves out images and fonts.** The proxy's `config.matcher` in the README, the quickstart, `learning/`, the demo app and the CI consumer app now also leaves out `.svg`, `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.avif`, `.ico`, `.woff` and `.woff2` files: `/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|woff2?)$).*)`. Before, the images in `public/` answered `401` to signed-out visitors, so a fresh app's home page showed broken images. A route handler must not have a path ending in one of those extensions.
- **Docs: choosing the app.** The quickstart says to choose the app after `bridge auth login` (`bridge app list` and `bridge app use <id>`, or `bridge app create --name`) before `bridge key create`.

## [1.0.0-alpha.7] - 2026-12-23

**Caught up with:** lead `@nebulr-group/bridge-svelte` 1.0.0-alpha.51 (its visitor fixes are in its server; this package's server already read a visitor's flags with `forVisitor` and the hints, and refused a visitor on an open route whose flag is off), through `@nebulr-group/bridge-react` 1.0.0-alpha.11 (was alpha.10). On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.41. The backend credentials rows are unchanged.

### Fixed

- **`requireFlag(key, { redirectTo })` decides like a route** (from bridge-react 1.0.0-alpha.11): it reads `flags.forRoutes()` (the app's hints alone), so a page's `setHints` can no longer turn it on and skip its redirect. `useFlag`, `flag` and `<FeatureFlag>`, which show or hide something on the page, still read the page's results, `setHints` included.

## [1.0.0-alpha.6] - 2026-12-23

**Caught up with:** lead `@nebulr-group/bridge-svelte` 1.0.0-alpha.50 (hints that reach route rules, TBP-1368), through `@nebulr-group/bridge-react` 1.0.0-alpha.10 and `@nebulr-group/bridge-auth-core` 1.0.0-alpha.41 (were 1.0.0-alpha.9 and 1.0.0-alpha.40). The backend credentials rows are unchanged.

### Added

- **The middleware's hints: `bridgeMiddleware({ rules, hints, hintsTimeoutMs })` (TBP-1368).** `hints: (request, actor) => hints | Promise<hints>`, `actor` being the verified caller, or null for a visitor. Asked at most once per request, only when a rule's flag is read, before the rule decides: a page goes to its `redirectTo` (or 403) and an API route is refused 403 as the flag says with those hints. It runs before React and possibly on the edge: keep it to a quick lookup, cached per workspace. If it throws or takes longer than `hintsTimeoutMs` (default 2000), the request is decided with no app hints (fail closed), with a `[bridge]` warning once per process.
- **The server's default hints: `register({ hints, hintsTimeoutMs })` (`BridgeSetup`).** The default hints of `bridge.require`, `withBridge`, `bridge.flags.forRequest` and `bridge.enabled` in route handlers, server components and server actions; hints passed to `forRequest` add to it and win on a key. `bridgeMiddleware({ hints })` gives it too when the middleware runs in the same process; with an edge middleware, give it to `register` as well.
- **`<BridgeBootstrap hints>` can be a function** `({ workspace }) => hints`, from bridge-react 1.0.0-alpha.10: called before the first flag load and at every workspace switch.

### Changed

- From bridge-react 1.0.0-alpha.10: fixed `hints` go with the first flag load, and the browser's route guard reads `flags.forRoutes()`, so `setHints` never changes a route decision.
- **Hint keys starting with `bridge:` are left out** of every app hint, in the browser and on the server (auth-core alpha.41), with one `[bridge]` warning.

## [1.0.0-alpha.5] - 2026-12-23

**Caught up with:** lead `@nebulr-group/bridge-svelte` 1.0.0-alpha.49 (the signed-in person's role and privileges, TBP-1367), through `@nebulr-group/bridge-react` 1.0.0-alpha.9 and `@nebulr-group/bridge-auth-core` 1.0.0-alpha.40 (were 1.0.0-alpha.7 and 1.0.0-alpha.39). The backend credentials rows are unchanged; all 31 answer as before.

### Added

- **The signed-in person's role and privileges (TBP-1367).** `useSession()` gives `workspace` as `{ id, standing, role, privileges }` (from bridge-react 1.0.0-alpha.9): `role` (`string | null`) and `privileges` (`readonly string[]`), read from the access token, again at every renewal and workspace switch, and kept across a reload. On the server, the caller from `bridge.require` and `withBridge`'s `context.actor` carries `role` and `privileges` (auth-core 1.0.0-alpha.40): a person's from their token; a job's privileges from its token; a key's as Bridge answered (a job and a key have no role). In the `Actor` type they are optional, like `email`, and auth-core always sets them. They are for display and the app's own choices: every gate is best made a feature flag, and on the page they are never a security check, because the server always checks again. They change at the next token renewal (minutes), not at once. Additive: nothing existing changes.

## [1.0.0-alpha.4] - 2026-12-18

### Fixed
- **A sign-in Bridge refuses says what to fix (TBP-1355).** When Bridge refuses the server's sign-in request, for example because `https://<your app>/auth/session/callback` is not registered as a sign-in return, `/auth/session/start` used to answer 503 "Bridge cannot be reached" and the sign-in page showed "This is not available right now", with nothing in the server log. It now answers 500 `misconfigured` with Bridge's reason and the address to register, and writes the same to the server log. On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.39 (was alpha.38) and `@nebulr-group/bridge-react` 1.0.0-alpha.7 (was alpha.6).

## [1.0.0-alpha.3] - 2026-12-18

**Caught up with:** lead `@nebulr-group/bridge-svelte` 1.0.0-alpha.46 (its sign-in mismatch message, TBP-1354), through `@nebulr-group/bridge-react` 1.0.0-alpha.6 and `@nebulr-group/bridge-auth-core` 1.0.0-alpha.38 (were 1.0.0-alpha.5 and 1.0.0-alpha.37). This package has no copy of the components, so nothing else changes here.

### Added

- **A clear message when the app's sign-in setting and the code disagree (TBP-1354), from bridge-react.** Every mode logs one console warning per page load when the app's "Users sign in" setting and the code disagree. **The hosted page is off** while the app is set to sign people in there (whatever the code says): the sign-in pages that would hand over to it show, in development, "This app is set to sign people in on Bridge's hosted page, but that page is off for it. Change Your app → Users sign in → In your app." In production they show only "Sign-in isn't set up yet.", since that hand-over cannot work. **The code passes `hosted`** while the app is set to sign people in on its own pages: in development the sign-in page shows "This app is set to sign people in on your own pages, but this project sends them to Bridge's hosted page. Change Your app → Users sign in → On Bridge's pages, or remove `hosted` from the code." In production nothing changes: the page hands over to Bridge's hosted page exactly as before, and only the console warning says so. Development is `process.env.NODE_ENV === 'development'` (`next dev`), which Next.js sets when it builds; Bridge's options carry no app mode. Nobody is sent to another page than before; unknown (an older Bridge, an app from before the setting) stays as before. With `hosted` in the code, the sign-in page reads the options before it hands over, in every mode, because a hosted page that is off can only be known from them (in server session mode it used to hand over at once; the first render, on the server too, is the waiting spinner). Checked by building the sample app (`next build`, Next 16) on the packed bridge-react and auth-core: it builds, and the production bundle answers "production".

## [1.0.0-alpha.2] - 2026-12-16

**Caught up with:** `@nebulr-group/bridge-react` **1.0.0-alpha.5**, on `@nebulr-group/bridge-auth-core` **1.0.0-alpha.37** (unchanged).

### Fixed

- **A fresh Next 16.5 app with cacheComponents failed to build** (TBP-1340). `create-next-app@16` turns `cacheComponents` on, and an app that followed the README stopped at `next build` with ``Route "/auth/[[...path]]": Next.js encountered URL data `usePathname()` in a Client Component outside of `<Suspense>` ``: `<BridgeBootstrap>` read the page's path outside any Suspense boundary, and on a dynamic route that path is request data. `<BridgeBootstrap>` now brings its own boundary, so the app needs no `<Suspense>` of its own (an app that added one keeps working) and builds with `cacheComponents` on or off. The boundary also covers the pages inside it, so a server component that reads `headers()` (the README's account page) builds too. A static page still prerenders whole; a dynamic one (the sign-in pages) streams in, rendered for its path, and hydrates as before.
- **The sign-in pages stayed empty in a fresh Next 16.5 app** (TBP-1340). Its partial prefetching resumes a prerendered page from the browser with a data request, and Next.js strips the App Router's headers before the proxy, so `bridgeMiddleware` saw a plain `GET` to `/auth/sign-in` and refused it as an API call (401). A `GET` or `HEAD` to one of Bridge's own sign-in pages (the ones `<BridgeAuthRoutes>` renders: `/auth/sign-in`, `/auth/sign-up`, `/auth/forgot-password`, …) is now decided as the page it is (open to everyone, as a page load always was). Everything else under `/auth`, such as an app's own route handler, is decided as before; a protected page's data request is still refused, and a write is still a route.

### Changed

- **The packed-package test uses create-next-app** (TBP-1341). `scripts/consumer-app.sh` makes its app with `create-next-app@15` and `create-next-app@16` (pinned to the major, no prompts, retried once on a failure) instead of copying a hand-written app, then adds the packed package and only the files the README tells a developer to add, and runs the same smoke tests. Next.js 16 runs as its starter makes it (cacheComponents on) and once with cacheComponents off. It runs on every pull request, before every publish (a failure blocks it) and nightly (`nightly-starter-apps.yml`).

## [1.0.0-alpha.1] - 2026-12-11

**Caught up with:** `@nebulr-group/bridge-react` **1.0.0-alpha.5**, on `@nebulr-group/bridge-auth-core` **1.0.0-alpha.37** (the exact version this package and bridge-react depend on, so one copy installs). The server sign-in session (TBP-1190, server session design 8, 9.2 and 14).

### Added

- **The sign-in session on the server, on by default.** `bridgeMiddleware({ rules, defaultAccess, session })` in `proxy.ts` (Next.js 16) or `middleware.ts` (15), with a matcher over your pages, route handlers and the session routes, holds the session in two HttpOnly cookies sealed with the app's own secret (auth-core 1.0.0-alpha.37's `server.session`): it answers the session's routes (`/auth/session/start`, `callback`, `token`, `workspace`, `sign-out`; `session.base` moves them), renews the session and writes its cookies on every answer (redirects and refusals too), and passes the request on with the session's token as its `Authorization` header. One sign-in start per sign-in page view; phone sign-in is off in session mode (bridge-react 1.0.0-alpha.3 and later).
- **Pages decided before they render.** A page load is decided by the same `rules` as `<BridgeBootstrap>` (`public`, `featureFlag`, `redirectTo`, `defaultAccess`): a signed-out visitor goes to `/auth/sign-in?redirectUri=<the page>`, a page whose flag is off to its rule's `redirectTo`. A client-side navigation's data request (Next.js removes its `rsc` header before the proxy runs) is decided as a route and refused with no payload; the router then loads the page as a document. So a protected page renders on the server for the signed-in person, and a server component reads who that is with `bridge.require({ headers: await headers() }, { public: true })`.
- **`BRIDGE_SESSION_SECRET`** (32 characters or more; comma-separated, newest first, to rotate), or `session: { secret }` on `register()` and `bridgeMiddleware()`. The server refuses to start without it (never at `next build`), as it does without the app key.
- **A route without the proxy refuses.** A route handler, server component, server action or flag read that gets the session's cookies but no mark from the proxy (a path its matcher left out) refuses with 500 `misconfigured` (auth-core's conformance row `render-without-mark`), never answering as if nobody were signed in.
- **`<BridgeBootstrap serverSession>`**, default `true`: the page takes 5-minute access tokens from the server (`<base>/token`); the refresh token never reaches it. People sign in with the app's own forms, or on Bridge's hosted page when the app's "Where users sign in" setting says so.
- Tests: auth-core's 29 server session conformance rows, copied unchanged, plus Next.js page rows, through the middleware on Node and in the edge runtime; the 31 backend credentials rows also through the middleware in session mode; the session in Chromium against a local session Bridge (`e2e/`). `scripts/stage-session.sh` runs the session against Bridge's stage, embedded then hosted (not in CI).

### Changed

- **Breaking (alpha):** the session moves to the server by default. An app upgrading from 1.0.0-alpha.0 sets `BRIDGE_SESSION_SECRET`, widens its middleware matcher to its pages, and registers `https://<app>/auth/session/callback` as a sign-in return; or keeps the browser session with `session: false` on `register()` and `bridgeMiddleware()` and `serverSession={false}` on `<BridgeBootstrap>`.
- `@nebulr-group/bridge-auth-core` 1.0.0-alpha.37, `@nebulr-group/bridge-react` 1.0.0-alpha.5 (exact; alpha.4 and alpha.5 render the sign-in pages on the server for the page's address and settings, so they hydrate without a mismatch).
- The README no longer warns that a server component's output reaches every visitor in the RSC payload: with the session on the server, a protected page renders only for the signed-in person.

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
