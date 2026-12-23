import type { ServerSessionOptions } from '@nebulr-group/bridge-auth-core/server';
import type { HintsFunction } from './hints.js';
import type { ServerOptions } from './server.js';

/** A flag requirement: one flag, any of several, or all of several. */
export type FeatureFlagRequirement = string | { any: string[] } | { all: string[] };

/**
 * A rule for the requests `bridgeMiddleware` checks. The keys are the same in every Bridge package (naming table D1):
 * `match`, `public`, `featureFlag`, and a server's own `method`. The first rule that matches a request decides it.
 */
export interface RouteRule {
  /**
   * A path, with `*` for one segment and `**` for any number. Matched against the request's path (query left off,
   * repeated slashes collapsed, each segment decoded), ignoring case and a trailing slash.
   */
  match: string;
  /** Limit the rule to one HTTP method. A rule for GET covers HEAD too. */
  method?: string;
  /**
   * Open to everyone, signed in or not. Without it the route needs a valid credential, whatever `defaultAccess` says.
   * A credential that comes is still checked; one that does not check out is ignored, never trusted.
   */
  public?: boolean;
  /**
   * The flag (or flags) that must be on for the caller. It is also what lets a key in: a key on a route no flag gates
   * is refused (403 `KEY_ROUTE_NOT_OPEN`) unless the route is public.
   */
  featureFlag?: FeatureFlagRequirement;
  /**
   * For a page (in session mode) whose flag is off: where to send the person instead, as `<BridgeBootstrap>`'s rules
   * say it. Share one array between the two. @default the page after sign-in (`/`)
   */
  redirectTo?: string;
}

/**
 * How the app's server talks to Bridge: auth-core's server settings (`issuer`, `appKey`, …, read from `BRIDGE_ISSUER`
 * and `BRIDGE_APP_KEY` when not given) and how `bridge.require` decides. Given to `register` in `instrumentation.ts`.
 */
export interface BridgeSetup extends ServerOptions {
  /**
   * Check writes (POST, PUT, PATCH, DELETE) against a revocation list at most `strictLagMs` behind, so a removed member
   * or an ended session cannot write in the seconds after. @default true
   */
  strictWrites?: boolean;
  /** The route that lets a person upgrade, named in a `402` refusal (`fix`). @default '/subscription' */
  manageRoute?: string;
  /** Log what is decided. Never logs a credential. @default false */
  debug?: boolean;
  /**
   * The app's hints for this server's flag reads: `(request, actor) => hints | Promise<hints>`, `actor` being the
   * verified caller, or null for a visitor. The default hints of `bridge.require`, `withBridge`,
   * `bridge.flags.forRequest` and `bridge.enabled` in route handlers, server components and server actions; hints
   * passed to `forRequest` add to it and win on the same key. Asked once per request object, only when flags are read.
   * `bridgeMiddleware({ hints })` gives it here too when the middleware runs in the same process (Node); with an edge
   * middleware, give the same function here (in `register`). Keep it to a quick lookup, cached per workspace. Fails
   * closed: if it throws or takes longer than `hintsTimeoutMs`, flags are read with no app hints (a flag that needs one
   * stays off), with a `[bridge]` warning once per process. Keys starting with `bridge:` are left out.
   */
  hints?: HintsFunction;
  /** How long `hints` may take. @default 2000 */
  hintsTimeoutMs?: number;
}

/** How `bridgeMiddleware` checks the requests it sees (those your `config.matcher` sends it). */
export interface BridgeMiddlewareOptions {
  /**
   * Routes listed in one place: who may call them and the flag they need. In session mode a page load (a document, or
   * the App Router's data request for a navigation) is decided as `<BridgeBootstrap>` decides it, from the same rules:
   * a signed-out visitor is sent to sign-in before anything renders. Any other request is decided as an API route.
   */
  rules?: RouteRule[];
  /** Routes no rule mentions are `protected` (a credential is needed) or `public`. @default 'protected' */
  defaultAccess?: 'public' | 'protected';
  /**
   * The server sign-in session (server session design, section 9.2): on by default, with the secret from
   * `BRIDGE_SESSION_SECRET`. The middleware answers the session routes (`<base>/start`, `/callback`, `/token`,
   * `/workspace`, `/sign-out`; base `/auth/session`), renews the session, writes its cookies, sends page loads where
   * the rules say, and passes the person's access token on to the route or page as `Authorization: Bearer`. `false`
   * for an app with no pages on this server: the middleware then checks the API paths it is given, as before.
   */
  session?: ServerSessionOptions | false;
  /**
   * The app's hints for the rules: `(request, actor) => hints | Promise<hints>`, `actor` being the verified caller, or
   * null for a visitor. Asked at most once per request, only when a rule's `featureFlag` needs flags, before the rule
   * decides: a page is sent to its `redirectTo` (or answered 403) and an API route refused 403 by the flag as the hints
   * make it. The middleware runs before React renders, possibly on the edge, on every request it decides: keep it to a
   * quick, cached lookup (an in-memory cache per workspace, or a fast store), never a slow query. Fails closed: if it
   * throws or takes longer than `hintsTimeoutMs`, the request is decided with no app hints (a flag that needs one stays
   * off, so the route is refused), with a `[bridge]` warning once per process. Keys starting with `bridge:` are left
   * out; who the caller is always comes from the token. Also the default of route handlers' flag reads in the same
   * process (see `BridgeSetup.hints`).
   */
  hints?: HintsFunction;
  /** How long `hints` may take before the request is decided without the app's hints. @default 2000 */
  hintsTimeoutMs?: number;
}

export const BRIDGE_DEFAULTS = {
  manageRoute: '/subscription',
  defaultAccess: 'protected' as const,
  strictWrites: true,
  hintsTimeoutMs: 2_000,
} as const;
