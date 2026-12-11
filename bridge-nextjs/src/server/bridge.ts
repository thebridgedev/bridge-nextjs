import { BridgeRefusal, type Actor, type BridgeServer, type FlagSet, type Hint, type QuotaSnapshot, type RequestLike as CoreRequest, type VerifyOptions } from '@nebulr-group/bridge-auth-core/server';
import { workspaceNamedBy } from './key-workspace.js';
import { createBridgeManagement, type BridgeManagement } from './management.js';
import { BRIDGE_DEFAULTS, type BridgeMiddlewareOptions, type BridgeSetup, type FeatureFlagRequirement } from './options.js';
import { bridgeStateOf, header, setBridgeState, type RequestLike } from './request.js';
import { requireCaller, type Accept, type Log } from './require-caller.js';
import { compileRules, findRule } from './rules.js';
import { createBridgeServer, processEnv, serverOptionsOf } from './server.js';

type Hints = Readonly<Record<string, Hint>>;

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** What `bridge.require` asks of the caller: the same keys as a route rule (naming table D1, D3). */
export interface RequireOptions {
  /** Which credential counts: `jwt` (a person's or job's token), `api_token` (a key) or `any` (the default; the token decides when both come). */
  readonly accept?: Accept;
  /** The flag (or `{ all }` / `{ any }` of flags) that must be on for the caller. It is what lets a key in. */
  readonly featureFlag?: FeatureFlagRequirement;
  /** Open to callers with no credential and to keys with no flag gate: resolves with null instead of refusing. A credential that comes is still checked. */
  readonly public?: boolean;
  /** Check against the tighter revocation-list limit. @default true for POST, PUT, PATCH and DELETE (`strictWrites`) */
  readonly strict?: boolean;
  /** The request's method, when the request object carries none. */
  readonly method?: string;
}

/** `bridge.flags`: the server's flag reads, named as auth-core's `server.flags` (naming table D2). */
export interface BridgeFlagReads {
  /**
   * The caller's flag results, worked out by Bridge for the person or key whose credential came with the request. A
   * request nobody signed in to (a page load: the person's token stays in the browser) gets what Bridge shows any
   * visitor. Read once per request once `bridge.require` ran on it.
   */
  forRequest(request: RequestLike, hints?: Hints): Promise<FlagSet>;
  /** The flag results Bridge gives a visitor: public flags only, asked with no credential. */
  forVisitor(hints?: Hints): Promise<FlagSet>;
  /**
   * One workspace's flag results, for code with no request in hand (a scheduled job, an admin task). Read with the app
   * key and `Bridge-Workspace`; kept for `workspaceReadsTtlMs` (30 s by default).
   */
  forWorkspace(workspaceId: string, hints?: Hints): Promise<FlagSet>;
}

/** The Bridge on a Next.js server: the calls route handlers, server components and server actions need. */
export interface Bridge {
  /** The auth-core server it uses, made from the environment on first use (or by `register`). */
  readonly server: BridgeServer;
  /** Resolves once the issuer's metadata is read and token checks are set up. */
  readonly ready: Promise<void>;
  /**
   * The one server sign-in check (naming table D3): the caller, or a `BridgeRefusal` (answer it with
   * `refusal.response()`; `withBridge` does), decided as bridge-nestjs decides a route (the backend credentials
   * reference, TBP-412). Resolves with null only for `public: true` and no credential that checks out.
   */
  require(request: RequestLike, options: RequireOptions & { readonly public: true }): Promise<Actor | null>;
  require(request: RequestLike, options?: RequireOptions): Promise<Actor>;
  /** The caller `bridge.require` (or `withBridge`) verified for this request object, or null. */
  actorOf(request: object): Actor | null;
  /** Flag reads: `flags.forRequest(request)`, `flags.forVisitor()`, `flags.forWorkspace(id)`. */
  readonly flags: BridgeFlagReads;
  /** Whether a boolean flag is on for the caller. Off unless Bridge said on. */
  enabled(request: RequestLike, key: string): Promise<boolean>;
  /** A metric's quota for a named workspace, with no caller (a scheduled job). Null when the plan sets no limit. */
  quota(metric: string, options: { readonly workspace: string }): Promise<QuotaSnapshot | null>;
  /** "Count this": adds usage of a metric for the caller's workspace. Sent in batches. */
  count(actor: Actor, metric: string, quantity?: number, options?: { id?: string; workspace?: string }): void;
  /** Sends what is counted now. */
  flush(): Promise<void>;
  /** Checks the request's credential and returns its Actor (auth-core's low-level call). */
  verify(request: CoreRequest, options?: VerifyOptions): Promise<Actor>;
  /** As `verify`, as a result instead of a throw. */
  check: BridgeServer['check'];
  /** How the revocation list is followed, for a health check. */
  status(): ReturnType<BridgeServer['status']>;
  /** What the issuer published. Available once `ready` resolves. */
  metadata(): ReturnType<BridgeServer['metadata']>;
  /** The management client: `workspaces`, `workspace(id)`, `flags`, `plans`, `roles`, `users`, `forCaller(request)`. Uses the app key. */
  readonly management: BridgeManagement;
  /** Sends what is counted and stops following the revocation list. */
  close(): Promise<void>;
}

/** A route handler as Next.js calls it: the request, and a context with the route's `params`. */
export type RouteHandler<R extends Request = Request, C = unknown> = (request: R, context: C) => Response | Promise<Response>;

/** Makes a Bridge on a server: `server()` is asked on each use, so the server can be made late (on first use). */
export function bridgeOn(server: () => BridgeServer, setup: () => BridgeSetup): Bridge {
  const settings = () => {
    const given = setup();
    return {
      strictWrites: given.strictWrites ?? BRIDGE_DEFAULTS.strictWrites,
      manageRoute: given.manageRoute ?? BRIDGE_DEFAULTS.manageRoute,
      log: ((message, details) => {
        if (given.debug) console.debug(`[bridge] ${message}${details === undefined ? '' : ` ${JSON.stringify(details)}`}`);
      }) as Log,
    };
  };

  const forRequest = (request: RequestLike, hints: Hints = {}): Promise<FlagSet> => {
    const state = bridgeStateOf(request);
    if (state !== undefined && Object.keys(hints).length === 0) return state.flags();
    if (state !== undefined && state.actor === null) return server().flags.forVisitor(hints);
    // A key may name the workspace whose plan its results use; auth-core sends it with a key and never with a person's token.
    const workspace = workspaceNamedBy((name) => header(request, name));
    return server().flags.forRequest(request as CoreRequest, hints, workspace === undefined ? {} : { workspace });
  };

  let management: { server: BridgeServer; client: BridgeManagement } | undefined;

  const bridge: Bridge = {
    get server() {
      return server();
    },
    get ready() {
      return server().ready;
    },
    async require(request: RequestLike, given: RequireOptions = {}): Promise<Actor> {
      const { strictWrites, manageRoute, log } = settings();
      const method = (given.method ?? request.method ?? 'GET').toUpperCase();
      const strict = given.strict ?? (strictWrites && WRITES.has(method));
      const { actor, flags } = await requireCaller(
        server(),
        manageRoute,
        { headers: request.headers as never },
        { accept: given.accept ?? 'any', open: given.public === true, strict, method, ...(given.featureFlag === undefined ? {} : { featureFlag: given.featureFlag }) },
        log,
      );
      // The flag reads and actorOf see what was decided here, on the same request object.
      if (bridgeStateOf(request) === undefined) setBridgeState(request, { actor, flags });
      return actor as Actor;
    },
    actorOf(request: object): Actor | null {
      return bridgeStateOf(request)?.actor ?? null;
    },
    flags: {
      forRequest,
      forVisitor: (hints: Hints = {}) => server().flags.forVisitor(hints),
      forWorkspace: (workspaceId: string, hints: Hints = {}) => server().flags.forWorkspace(workspaceId, hints),
    },
    async enabled(request: RequestLike, key: string): Promise<boolean> {
      return (await forRequest(request)).enabled(key);
    },
    quota(metric: string, given: { readonly workspace: string }) {
      return server().usage.quota(metric, given);
    },
    count(actor: Actor, metric: string, quantity = 1, given: { id?: string; workspace?: string } = {}): void {
      server().usage.count(actor, metric, quantity, given);
    },
    flush: () => server().usage.flush(),
    verify: (request: CoreRequest, given: VerifyOptions = {}) => server().verify(request, given),
    check: ((request: CoreRequest, given: VerifyOptions = {}) => server().check(request, given)) as BridgeServer['check'],
    status: () => server().status(),
    metadata: () => server().metadata(),
    get management(): BridgeManagement {
      const current = server();
      if (management === undefined || management.server !== current) {
        const made = serverOptionsOf(current);
        const fetchFn = (made?.fetch as typeof fetch | undefined) ?? globalThis.fetch;
        const client = createBridgeManagement({
          server: current,
          ...(made === undefined || made.appKey === '' ? {} : { appKey: made.appKey }),
          // Its calls name bridge-nextjs, then auth-core, in Bridge-Client (auth-core's bridgeClientFetch, TBP-1257).
          fetch: fetchFn,
        });
        management = { server: current, client };
      }
      return management.client;
    },
    close: () => server().close(),
  };
  return bridge;
}

/**
 * A route handler that checks its caller first (naming table D3, TBP-412): `bridge.require(request, options)`, then
 * your handler with the caller in `context.actor`; a refusal is answered with its own status, headers and body (the
 * same as bridge-nestjs), and so is a `BridgeRefusal` your handler throws.
 */
export function withBridgeOn(bridge: Bridge) {
  return function withBridge<R extends Request, C = unknown>(
    handler: (request: R, context: C & { readonly actor: Actor | null }) => Response | Promise<Response>,
    options: RequireOptions = {},
  ): RouteHandler<R, C> {
    return async (request: R, context: C) => {
      try {
        const actor = await bridge.require(request, options);
        return await handler(request, { ...((context ?? {}) as C), actor: actor ?? null });
      } catch (error) {
        if (error instanceof BridgeRefusal) return error.response();
        throw error;
      }
    };
  };
}

/**
 * A middleware (Next.js 15 `middleware.ts`) or proxy (Next.js 16 `proxy.ts`) that checks every request it is given
 * against the rules, as bridge-nestjs's guard checks a route: answers a refusal itself, and returns `undefined` (go on)
 * for a request it lets through. Give it your API's paths only (`config.matcher`): a page load carries no credential
 * (the person's token stays in the browser), so `<BridgeBootstrap>`'s rules guard pages.
 */
export function bridgeMiddlewareOn(bridge: Bridge) {
  return function bridgeMiddleware(options: BridgeMiddlewareOptions = {}) {
    const rules = compileRules(options.rules ?? []);
    const defaultAccess = options.defaultAccess ?? BRIDGE_DEFAULTS.defaultAccess;
    if (defaultAccess !== 'public' && defaultAccess !== 'protected') throw new Error(`[bridge] defaultAccess is 'public' or 'protected', not '${String(defaultAccess)}'.`);
    return async (request: Request & { readonly nextUrl?: { readonly pathname: string } }): Promise<Response | undefined> => {
      const rule = findRule(rules, request);
      const open = rule !== undefined ? rule.public === true : defaultAccess === 'public';
      try {
        await bridge.require(request, { public: open, ...(rule?.featureFlag === undefined ? {} : { featureFlag: rule.featureFlag }) });
        return undefined;
      } catch (error) {
        if (error instanceof BridgeRefusal) return error.response();
        throw error;
      }
    };
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The app's Bridge: one per server process, made from the environment on first use or by `register`.

interface Shared {
  setup: BridgeSetup;
  server: BridgeServer | null;
}

/**
 * Kept on globalThis: Next.js loads a module once per layer (instrumentation, route handlers, server components), so a
 * module-level variable would make one server (and one revocation-list follower) per layer.
 */
const SHARED = Symbol.for('@nebulr-group/bridge-nextjs.server');

function shared(): Shared {
  const g = globalThis as { [SHARED]?: Shared };
  g[SHARED] ??= { setup: {}, server: null };
  return g[SHARED];
}

/** The server, made from the setup and the environment the first time it is needed. Throws without the app key. */
function appServer(): BridgeServer {
  const state = shared();
  if (state.server === null) {
    const { strictWrites: _s, manageRoute: _m, debug: _d, ...options } = state.setup;
    state.server = createBridgeServer(options, processEnv());
  }
  return state.server;
}

/** Sets up the app's Bridge (for `register`), replacing a server made before with other settings. */
export function setUp(setup: BridgeSetup): BridgeServer {
  const state = shared();
  state.setup = setup;
  if (state.server !== null) void state.server.close().catch(() => undefined);
  state.server = null;
  return appServer();
}

/** Forgets the app's server (tests). */
export function resetForTests(): void {
  const state = shared();
  if (state.server !== null) void state.server.close().catch(() => undefined);
  state.server = null;
  state.setup = {};
}

/**
 * The app's Bridge on the server: `bridge.require(request, { accept, featureFlag, public })`, `bridge.flags.forRequest`,
 * `bridge.management`, … Made from `BRIDGE_ISSUER` and `BRIDGE_APP_KEY` the first time it is used, or when
 * `instrumentation.ts`'s `register` runs (which checks the app key as the server starts).
 */
export const bridge: Bridge = bridgeOn(appServer, () => shared().setup);

/** The route handler wrapper, on the app's Bridge. */
export const withBridge = withBridgeOn(bridge);

/** The middleware or proxy, on the app's Bridge. */
export const bridgeMiddleware = bridgeMiddlewareOn(bridge);

