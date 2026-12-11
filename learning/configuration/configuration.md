# Configuration: Next.js

## The environment

| Variable | Read by | When |
|---|---|---|
| `NEXT_PUBLIC_BRIDGE_ISSUER` | the pages (`<BridgeBootstrap issuer>`), and the server when `BRIDGE_ISSUER` is not set | written into the pages at `next build` |
| `BRIDGE_ISSUER` | the server | when the server starts |
| `BRIDGE_APP_KEY` | the server only | when the server starts, on Node and on the edge |
| `BRIDGE_SESSION_SECRET` | the server only | when the server starts: seals the sign-in cookies; 32 characters or more, comma-separated to rotate (newest first) |

Next.js reads a variable without the `NEXT_PUBLIC_` prefix when the server runs, never at build: a build needs no app key, and the key is never in a page. `register` in `instrumentation.ts` checks it as the server starts. Without it (missing, empty or blank) the Node server prints `[bridge] bridge-nextjs has no app key …` and stops; the key is how Bridge lets the server read the app's revocation list, so without it no token could be checked. Without `BRIDGE_SESSION_SECRET` it prints `[bridge] bridge-nextjs has no session secret …` and stops, unless `session: false` turns the server session off. In development, open the app on `http://localhost:<port>`, not `http://127.0.0.1:<port>`: Next.js names a loopback address `localhost` in the URL the middleware sees, so the session takes a page on `127.0.0.1` for another site and refuses it (`cross-site`).

## `<BridgeBootstrap>` props

bridge-react's settings: `issuer` (required), `rules`, `defaultAccess`, `auth` (`base`, `afterSignIn`, `afterSignOut`), `billing` (`base`, `paywall`, `upgradeDialog`), `flags` (the standard flags' keys), `locale`, `messages`, `storage`, `live`, `hosted`, `handoff`, `packages`, and `serverSession` (default `true`, the session's routes at `/auth/session`; a path when the proxy's `session.base` differs; `false` for a session kept in the browser). A server component can pass only data (no functions); for a setting that takes a function, wrap `<BridgeBootstrap>` in a client component of your own.

## `register(setup)`

`export { register } from '@nebulr-group/bridge-nextjs/server'` takes the defaults. With settings of your own:

```ts
// instrumentation.ts
import { register as registerBridge } from '@nebulr-group/bridge-nextjs/server';

export function register() {
  registerBridge({ manageRoute: '/billing', strictWrites: true, debug: false });
}
```

`setup` takes auth-core's server settings (`issuer`, `appKey`, `fetch`, …) and `strictWrites` (writes checked against a revocation list at most a few seconds behind; default on), `manageRoute` (named in a 402 refusal's `fix`; default `/subscription`) and `debug` (log what is decided; never a credential).
