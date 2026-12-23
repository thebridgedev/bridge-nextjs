# Feature flags: Next.js

Every gate in your app is a flag: a link, a page, a button, a route. The flag's rule in Bridge says why it is on (a privilege, a plan feature, a rollout); your code never reads the plan, and the owner can change the rule in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges).

## In components

```tsx
'use client';
import { FeatureFlag, useFlag } from '@nebulr-group/bridge-nextjs';

const reports = useFlag('reports');
<FeatureFlag flagKey="reports" upgrade><Reports /></FeatureFlag>
```

## Pages

```tsx
<BridgeBootstrap issuer={…} rules={[{ match: '/reports/**', featureFlag: 'reports' }]}>
```

## On the server

```ts
import { bridge, withBridge } from '@nebulr-group/bridge-nextjs/server';

export const GET = withBridge(handler, { featureFlag: 'reports' });          // 403 FEATURE_OFF, or 402 FEATURE_NOT_IN_PLAN
const flags = await bridge.flags.forRequest(request);                         // the caller's results
const visitor = await bridge.flags.forVisitor();                              // a signed-out visitor's
const workspace = await bridge.flags.forWorkspace('ws-1');                    // a job's, with no request
```

`featureFlag` takes one key, `{ any: [...] }` or `{ all: [...] }`. See [Refusals](../error-handling/error-handling.md) for the answers.

## Hints

A flag's rule can read a hint: a fact your app knows, such as "this workspace is in the beta". Route hints come from two functions, one on the server and one in the browser. `setHints` is for things that change on a page.

The example: a beta dashboard. The flag `dashboard-preview` has the rule `betaEnrolled eq true`.

```ts
// proxy.ts (Next.js 16) or middleware.ts (15)
import { bridgeMiddleware } from '@nebulr-group/bridge-nextjs/server';
import { rules } from './bridge.rules';
import { isBetaEnrolled } from './lib/beta'; // a quick lookup, cached per workspace

export const proxy = bridgeMiddleware({
  rules, // includes { match: '/dashboard-preview', featureFlag: 'dashboard-preview', redirectTo: '/dashboard' }
  hints: async (request, actor) => ({ betaEnrolled: actor?.workspaceId ? await isBetaEnrolled(actor.workspaceId) : false }),
});
```

```ts
// lib/beta.ts: the middleware runs on every request it decides, possibly on the edge, so cache per workspace.
const kept = new Map<string, { value: boolean; until: number }>();
export async function isBetaEnrolled(workspaceId: string): Promise<boolean> {
  const hit = kept.get(workspaceId);
  if (hit !== undefined && hit.until > Date.now()) return hit.value;
  const value = await db.isBetaEnrolled(workspaceId);
  kept.set(workspaceId, { value, until: Date.now() + 60_000 });
  return value;
}
```

- `actor` is the verified caller, or null for a visitor. The function runs at most once per request, and only when a rule's flag is read. If it throws or takes longer than `hintsTimeoutMs` (2000 by default), the request is decided without your hints: the flag stays off and the route stays closed. A `[bridge]` warning says so once.
- Route handlers, server components and server actions use the same function as the default hints of `bridge.require`, `bridge.flags.forRequest` and `bridge.enabled`. Hints you pass to `forRequest` add to it and win on the same key. With a middleware on the edge, give the function to `register({ hints })` in `instrumentation.ts` too: the edge and Node do not share it.
- In the browser, `<BridgeBootstrap hints={async ({ workspace }) => ({ betaEnrolled: ... })}>` (`workspace` is `{ id }`, or null) is called before the first flag load and at every workspace switch. `getBridge().flags.setHints(...)` is for things that change on a page and never changes a route decision.
- Browser hints can be changed by the visitor. A route that protects data is decided on the server, with the server's hints.
- Who the person is always comes from the token. Keys starting with `bridge:` are The Bridge's own facts and are left out.

