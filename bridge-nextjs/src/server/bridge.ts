import { BridgeRefusal, type Actor, type BridgeServer, type FlagSet, type Hint, type QuotaSnapshot, type RequestLike as CoreRequest, type ResolvedSession, type ServerSessionOptions, type VerifyOptions } from '@nebulr-group/bridge-auth-core/server';
import { NextResponse } from 'next/server';
import { workspaceNamedBy } from './key-workspace.js';
import { createBridgeManagement, type BridgeManagement } from './management.js';
import { BRIDGE_DEFAULTS, type BridgeMiddlewareOptions, type BridgeSetup, type FeatureFlagRequirement } from './options.js';
import { bridgeStateOf, header, setBridgeState, type RequestLike } from './request.js';
import { requireCaller, type Accept, type Log } from './require-caller.js';
import { compileRules, findRule } from './rules.js';
import { giveHints, givenHints, serverHints, type HintsSource } from './hints.js';
import { absoluteLocation, bringsCredential, clientAddress, decidePage, hasSessionCookie, isPageLoad, MIDDLEWARE_MARK, NOT_MIDDLEWARE, readsSignInPage, withCookieLines } from './session.js';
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
  /**
   * The flag results Bridge gives a visitor, asked with no credential. Signed-out visitors see only flags with no rule; any rule waits for sign-in.
   * `hints` is deprecated: Bridge ignores hints for a visitor, so they change no answer.
   */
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

/**
 * A render, route handler or server action the middleware did not pass the session on to (section 8): it carries the
 * session's cookies, no credential of its own, and not the middleware's mark. Refused `misconfigured`, never answered
 * as if nobody were signed in.
 */
function refuseWithoutMiddleware(request: RequestLike): void {
  if (hasSessionCookie(request) && !bringsCredential(request) && header(request, MIDDLEWARE_MARK) === undefined) {
    throw new BridgeRefusal(500, { statusCode: 500, error: 'Internal Server Error', code: 'misconfigured', message: NOT_MIDDLEWARE });
  }
}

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

  /** The hints function for a request: the middleware's own for a request it decides, else the setup's. */
  const hintsSourceOf = (request: object): HintsSource | undefined => {
    const fromMiddleware = givenHints(request);
    if (fromMiddleware !== undefined) return fromMiddleware;
    const { hints, hintsTimeoutMs } = setup();
    return hints === undefined ? undefined : { hints, timeoutMs: hintsTimeoutMs ?? BRIDGE_DEFAULTS.hintsTimeoutMs };
  };
  /** The app's hints for one request object, asked at most once. */
  const asked = new WeakMap<object, Promise<Hints>>();
  const requestHints = (request: RequestLike, actor: Actor | null): Promise<Hints> => {
    let answer = asked.get(request);
    if (answer === undefined) {
      const source = hintsSourceOf(request);
      answer = source === undefined ? Promise.resolve({}) : serverHints(source.hints, [request, actor] as [RequestLike, Actor | null], source.timeoutMs);
      asked.set(request, answer);
    }
    return answer;
  };

  const forRequest = async (request: RequestLike, hints: Hints = {}): Promise<FlagSet> => {
    refuseWithoutMiddleware(request);
    let state = bridgeStateOf(request);
    // With a hints function, the caller is checked first: the function is given who called.
    if (state === undefined && hintsSourceOf(request) !== undefined) {
      await bridge.require(request, { public: true }).catch(() => null);
      state = bridgeStateOf(request);
    }
    if (state !== undefined && Object.keys(hints).length === 0) return state.flags();
    // The request's hints, with the ones passed here over them.
    const merged = { ...(state?.hints === undefined ? {} : await state.hints()), ...hints };
    if (state !== undefined && state.actor === null) return server().flags.forVisitor(merged);
    // A key may name the workspace whose plan its results use; auth-core sends it with a key and never with a person's token.
    const workspace = workspaceNamedBy((name) => header(request, name));
    return server().flags.forRequest(request as CoreRequest, merged, workspace === undefined ? {} : { workspace });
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
      refuseWithoutMiddleware(request);
      const { strictWrites, manageRoute, log } = settings();
      const method = (given.method ?? request.method ?? 'GET').toUpperCase();
      const strict = given.strict ?? (strictWrites && WRITES.has(method));
      const { actor, flags } = await requireCaller(
        server(),
        manageRoute,
        { headers: request.headers as never },
        {
          accept: given.accept ?? 'any',
          open: given.public === true,
          strict,
          method,
          ...(given.featureFlag === undefined ? {} : { featureFlag: given.featureFlag }),
          ...(hintsSourceOf(request) === undefined ? {} : { hints: (caller: Actor | null) => requestHints(request, caller) }),
        },
        log,
      );
      // The flag reads and actorOf see what was decided here, on the same request object.
      if (bridgeStateOf(request) === undefined) setBridgeState(request, { actor, flags, hints: () => requestHints(request, actor) });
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
 * A middleware (Next.js 15 `middleware.ts`) or proxy (Next.js 16 `proxy.ts`).
 *
 * In session mode (the default, server session design 9.2): it answers the session routes, opens and renews the
 * session, writes its cookies on every answer (a redirect and a refusal too), decides a page load by the rules before
 * anything renders (a signed-out visitor is sent to sign-in, so a protected page's HTML and data never reach them), and
 * passes the request on with the person's access token as `Authorization: Bearer` and its mark, where route handlers,
 * server components and server actions read it with `bridge.require`. Give it every page, route handler and the session
 * routes (`config.matcher`, leaving out Next.js's static files and the images and fonts in `public/`; no route handler
 * may have a path ending in one of those extensions). Only it renews the session: a render cannot write cookies.
 *
 * With `session: false`: it checks every request it is given against the rules, as bridge-nestjs's guard checks a
 * route, answers a refusal itself and returns `undefined` (go on) otherwise. Give it your API's paths only.
 *
 * `useSession` is told the session's settings once, so the server it runs on is made with them.
 */
export function bridgeMiddlewareOn(
  bridge: Bridge,
  useSession: (session: ServerSessionOptions | false | undefined) => void = () => undefined,
  useHints: (source: HintsSource | undefined) => void = () => undefined,
) {
  return function bridgeMiddleware(options: BridgeMiddlewareOptions = {}) {
    const given = options.rules ?? [];
    const rules = compileRules(given);
    const defaultAccess = options.defaultAccess ?? BRIDGE_DEFAULTS.defaultAccess;
    if (defaultAccess !== 'public' && defaultAccess !== 'protected') throw new Error(`[bridge] defaultAccess is 'public' or 'protected', not '${String(defaultAccess)}'.`);
    if (options.hints !== undefined && typeof options.hints !== 'function') throw new Error('[bridge] bridgeMiddleware({ hints }) is a function (request, actor) => hints.');
    const timeoutMs = options.hintsTimeoutMs ?? BRIDGE_DEFAULTS.hintsTimeoutMs;
    if (!(Number.isFinite(timeoutMs) && timeoutMs > 0)) throw new Error(`[bridge] bridgeMiddleware({ hintsTimeoutMs }) is a number of milliseconds above 0; got ${String(timeoutMs)}.`);
    const hintsSource: HintsSource | undefined = options.hints === undefined ? undefined : { hints: options.hints, timeoutMs };
    useSession(options.session);
    useHints(hintsSource);

    /** Decides an API request by the rules: undefined to go on, or the refusal to answer. */
    const checkApi = async (request: RequestLike): Promise<Response | undefined> => {
      // The middleware's own hints decide the request it checks.
      giveHints(request, hintsSource);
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

    if (options.session === false) {
      return async (request: Request & { readonly nextUrl?: { readonly pathname: string } }): Promise<Response | undefined> => checkApi(request);
    }

    return async (request: Request & { readonly nextUrl?: { readonly pathname: string } }): Promise<Response | undefined> => {
      const server = bridge.server;
      // The session routes: start, callback, token, workspace, sign-out.
      const answered = await server.session.handle(request, { address: clientAddress(request) });
      if (answered !== null) return absoluteLocation(answered, request.url);

      // A page load, or the sign-in pages' own data request (decided as the page it is, TBP-1340).
      const page = isPageLoad(request) || readsSignInPage(request);
      let resolved: ResolvedSession | null;
      try {
        resolved = await server.session.resolve(request);
      } catch (error) {
        // 403 cross-site for a write known only by the cookies; 503 while Bridge cannot renew the token.
        if (error instanceof BridgeRefusal) return error.response();
        throw error;
      }
      const lines = resolved?.setCookie ?? [];
      // What the route or page is given: the request's headers, with the session's token as its bearer and the mark. A
      // mark the browser sent itself never passes.
      const forwarded = new Headers(request.headers);
      forwarded.delete(MIDDLEWARE_MARK);
      // A page load with an ended session renders signed out (the rules send it to sign in); an API call carries the
      // old token on, so the check answers 401 `revoked` as for any bearer.
      const authorization = resolved === null || (page && resolved.actor === null) ? null : resolved.authorization;
      if (authorization) forwarded.set('authorization', authorization);
      forwarded.set(MIDDLEWARE_MARK, '1');
      const passed = { headers: forwarded, method: request.method, url: request.url, ...(request.nextUrl === undefined ? {} : { nextUrl: request.nextUrl }) };

      if (page) {
        let signedIn = resolved?.actor?.kind === 'person';
        if (resolved === null && bringsCredential(request)) {
          const checked = await server.check({ headers: forwarded } as unknown as CoreRequest);
          signedIn = checked.ok && checked.actor.kind === 'person';
        }
        giveHints(passed, hintsSource);
        const decision = await decidePage(given, defaultAccess, new URL(request.url), signedIn, async () => {
          const flags = await bridge.flags.forRequest(passed).catch(() => null);
          return (key: string) => flags?.enabled(key) ?? false;
        });
        if (decision.type === 'redirect') return withCookieLines(NextResponse.redirect(new URL(decision.to, request.url), 307), lines);
        if (decision.type === 'forbidden') return withCookieLines(new Response('Forbidden', { status: 403 }), lines);
      } else {
        const refused = await checkApi(passed);
        if (refused !== undefined) return withCookieLines(refused, lines);
      }
      return withCookieLines(NextResponse.next({ request: { headers: forwarded } }), lines);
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
    const { strictWrites: _s, manageRoute: _m, debug: _d, hints: _h, hintsTimeoutMs: _t, ...options } = state.setup;
    state.server = createBridgeServer(options, processEnv());
  }
  return state.server;
}

/**
 * The session settings `bridgeMiddleware({ session })` gives: kept with the app's setup, so the server is made with them
 * (a server made before with other session settings is replaced). Left out, the setup's own (or the environment's) stand.
 */
function useAppSession(session: ServerSessionOptions | false | undefined): void {
  if (session === undefined) return;
  const state = shared();
  if (JSON.stringify(state.setup.session) === JSON.stringify(session)) return;
  state.setup = { ...state.setup, session };
  if (state.server !== null) void state.server.close().catch(() => undefined);
  state.server = null;
}

/**
 * The middleware's hints function: the default of the route handlers' flag reads in the same process, unless the setup
 * names its own. It changes no server.
 */
function useAppHints(source: HintsSource | undefined): void {
  if (source === undefined) return;
  const state = shared();
  if (state.setup.hints !== undefined && state.setup.hints !== source.hints) return;
  state.setup = { ...state.setup, hints: source.hints, hintsTimeoutMs: state.setup.hintsTimeoutMs ?? source.timeoutMs };
}

/** Sets up the app's Bridge (for `register`), replacing a server made before with other settings. */
export function setUp(setup: BridgeSetup): BridgeServer {
  const state = shared();
  // The middleware's session settings and hints, given before, stay unless this setup names its own.
  const kept = state.setup.session;
  const keptHints = setup.hints === undefined && state.setup.hints !== undefined ? { hints: state.setup.hints, ...(state.setup.hintsTimeoutMs === undefined ? {} : { hintsTimeoutMs: state.setup.hintsTimeoutMs }) } : {};
  state.setup = { ...(setup.session === undefined && kept !== undefined ? { ...setup, session: kept } : setup), ...keptHints };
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
export const bridgeMiddleware = bridgeMiddlewareOn(bridge, useAppSession, useAppHints);

