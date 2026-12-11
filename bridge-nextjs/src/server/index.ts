/**
 * @nebulr-group/bridge-nextjs/server
 *
 * For your Next.js server: check the caller of a route handler (`bridge.require`, `withBridge`), gate API paths in
 * middleware or a proxy (`bridgeMiddleware`), read flags (`bridge.flags.forRequest / forVisitor / forWorkspace`), call
 * Bridge's management API (`bridge.management`) and check webhooks (`verifyWebhook`). Import it only from server code:
 * route handlers, server components, server actions, `instrumentation.ts`, `middleware.ts` / `proxy.ts`. A browser
 * build refuses it, so the app key never reaches a page.
 *
 * ```ts
 * // instrumentation.ts: the server refuses to start without BRIDGE_APP_KEY (never at `next build`)
 * export { register } from '@nebulr-group/bridge-nextjs/server';
 *
 * // app/api/reports/route.ts
 * import { withBridge } from '@nebulr-group/bridge-nextjs/server';
 * export const GET = withBridge(async (request, { actor }) => Response.json(await reportsFor(actor)), { featureFlag: 'reports' });
 * ```
 */

// Setup: Next.js's start hook, the app's Bridge, and auth-core's server under its own name.
export { register } from './register.js';
export { bridge, withBridge, bridgeMiddleware, type Bridge, type BridgeFlagReads, type RequireOptions, type RouteHandler } from './bridge.js';
export { createBridgeServer } from './server.js';
export { BRIDGE_DEFAULTS, type BridgeSetup, type BridgeMiddlewareOptions, type RouteRule, type FeatureFlagRequirement } from './options.js';
export type { RequestLike, BridgeRequestState } from './request.js';
export type { Accept } from './require-caller.js';

// Refusals as bridge-nestjs gives them.
export { featureRefusal, unmetFlag } from './refusal.js';

// The management client.
export {
  BridgeConflictError,
  createBridgeManagement,
  type ApiArea,
  type BridgeManagement,
  type ManagedFlag,
  type FlagBundle,
  type FlagChange,
  type FlagFields,
  type FlagRead,
  type FlagSchedule,
  type FlagUpdate,
  type ManagementOptions,
  type ManagementRequest,
  type Revision,
} from './management.js';

// Webhooks.
export {
  verifyWebhook,
  webhookSignatureHeader,
  signWebhookPayload,
  WebhookSignatureError,
  SIGNATURE_HEADER,
  EVENT_ID_HEADER,
  EVENT_TYPE_HEADER,
  DEFAULT_TOLERANCE_SECONDS,
  type BridgeWebhookEvent,
  type VerifyWebhookInput,
  type WebhookRefusal,
} from './webhooks.js';

// From auth-core, so an app needs no direct dependency on it.
export { BridgeError, BridgeRefusal, isBridgeError, FlagSet } from '@nebulr-group/bridge-auth-core/server';
export type { Actor, BridgeErrorKind, BridgeServer, BridgeServerOptions, FlagReason, FlagResult, Hint, QuotaSnapshot, VerifyOptions } from '@nebulr-group/bridge-auth-core/server';
