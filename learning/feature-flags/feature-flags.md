# Feature flags: Next.js

Every gate in your app is a flag: a link, a page, a button, a route. The flag's rule in Bridge says why it is on (a privilege, a plan feature, a rollout); your code never reads the plan, and the owner can change the rule in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: the server always checks again.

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
