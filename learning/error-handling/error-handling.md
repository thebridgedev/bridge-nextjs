# Refusals: Next.js

`bridge.require`, `withBridge` and `bridgeMiddleware` answer as every Bridge backend does (the same as bridge-nestjs and bridge-express):

| Status | When | Body |
|---|---|---|
| 401 | no credential, or one the route does not accept (`WWW-Authenticate: Bearer`) | `message` says what is needed |
| 401 | a credential that does not check out: `code` `expired`, `revoked`, `inactive`, … | `The credential is not valid` / `Access was taken away` |
| 403 `KEY_ROUTE_NOT_OPEN` | a key on a route no flag gates | |
| 403 `FEATURE_OFF` | the route's flag is off for the caller | `flag`, `fix` |
| 402 `FEATURE_NOT_IN_PLAN` | the plan keeps the flag off: an upgrade turns it on | `flag`, `entitlement`, `fix` (the page to upgrade) |
| 402 `BILLING_GATE_ENGAGED` | a write to a workspace locked for payment | `billing.recoveryUrl` |
| 403 | a write to a workspace that is not active | Bridge's problem (`type`) |
| 503 | Bridge cannot be checked right now (`Retry-After: 5`) | never a yes |

`bridge.require` throws auth-core's `BridgeRefusal`; `refusal.response()` is the answer as a `Response`, and `withBridge` and `bridgeMiddleware` give it for you. In the browser, `bridgeFetch` opens the upgrade dialog for a 402.

## Webhooks

```ts
import { verifyWebhook, WebhookSignatureError } from '@nebulr-group/bridge-nextjs/server';

export async function POST(request: Request) {
  const event = await verifyWebhook({ body: await request.text(), headers: request.headers, secrets: process.env.BRIDGE_WEBHOOK_SECRETS!.split(',') });
  // handle event.type, once per event.id
  return new Response(null, { status: 204 });
}
```

A signature that does not check out rejects with `WebhookSignatureError` (`reason`: `no-secret`, `missing`, `malformed`, `too-old`, `mismatch`, `not-json`).
