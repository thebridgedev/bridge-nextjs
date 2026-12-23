# Quickstart: Next.js

Sign-in in your own pages, protected pages, and route handlers that check their caller, in a Next.js app (App Router, Next.js 15 or 16, React 19).

## 1. Install

```sh
npm install @nebulr-group/bridge-nextjs@alpha
```

## 2. Settings

In `.env.local`:

```sh
NEXT_PUBLIC_BRIDGE_ISSUER=https://api.thebridge.dev/identity-access/apps/<your app id>
BRIDGE_APP_KEY=<your app key>
BRIDGE_SESSION_SECRET=<32 random characters or more: openssl rand -base64 32>
```

The issuer is in your app's settings in Bridge. The app key is the server's own: make one with `bridge key create` (after `bridge auth login` and choosing the app (`bridge app list`, then `bridge app use <id>` for one you have, or `bridge app create --name "<name>"` for a new one, which it chooses)) or on the dashboard's Keys page, and never give it a `NEXT_PUBLIC_` name (those are written into the pages). The session secret is your app's own: it seals the sign-in cookies. In your app's settings in Bridge, add your app's address as a browser address, `https://<your app>/auth/session/callback` as a sign-in return, and `https://<your app>/auth` as its email-links address.

## 3. The root layout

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

Every page no rule marks `public` now needs a signed-in person: a signed-out visitor is sent to `/auth/sign-in` and comes back after.

## 4. The sign-in pages

```tsx
// app/auth/[[...path]]/page.tsx
import { BridgeAuthRoutes } from '@nebulr-group/bridge-nextjs';

export default function Auth() {
  return <BridgeAuthRoutes />;
}
```

## 5. The server

```ts
// instrumentation.ts
export { register } from '@nebulr-group/bridge-nextjs/server';
```

```ts
// proxy.ts (Next.js 16; on 15, middleware.ts with `export const middleware`)
import { bridgeMiddleware } from '@nebulr-group/bridge-nextjs/server';

export const proxy = bridgeMiddleware({ rules: [{ match: '/', public: true }] });
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|woff2?)$).*)'] };
```

The server now refuses to start without `BRIDGE_APP_KEY` or `BRIDGE_SESSION_SECRET` (never at `next build`). The proxy's matcher covers every page, route handler and the session's routes. It leaves out Next.js's own files and the images and fonts in `public/` (`/next.svg`, `/logo.png`), so they load for everyone, signed in or not; without that a visitor gets `401` for them and the open pages show broken images. Keep such files in `public/` and never give a route handler a path ending in one of those extensions. The proxy holds the sign-in session and sends a signed-out visitor from a protected page to sign in before the page renders, so a server component on a protected page can show the person's data: `await bridge.require({ headers: await headers() }, { public: true })`.

```ts
// app/api/reports/route.ts
import { withBridge } from '@nebulr-group/bridge-nextjs/server';

export const GET = withBridge(async (request, { actor }) => Response.json({ for: actor?.kind }), { featureFlag: 'reports' });
```

Call it from a client component with the person's token:

```tsx
'use client';
import { bridgeFetch } from '@nebulr-group/bridge-nextjs';

const reports = await (await bridgeFetch('/api/reports')).json();
```

Next: [Sign-in and protected pages](../auth/auth.md), [Feature flags](../feature-flags/feature-flags.md).
