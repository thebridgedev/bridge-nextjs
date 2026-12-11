import { BridgeRefusal, type Actor, type BridgeServer } from '@nebulr-group/bridge-auth-core/server';
import { bridgeMiddlewareOn, bridgeOn, withBridgeOn, type Bridge, type RequireOptions } from '../../src/server/bridge.js';
import type { BridgeMiddlewareOptions, BridgeSetup } from '../../src/server/options.js';

/** What every test route answers: the kind of caller it sees, or null. */
const answer = (actor: Actor | null) => Response.json({ caller: actor?.kind ?? null });

/** An app's routes, as Next.js would call them: the path picks the route handler, which gets the request. */
export type App = (request: Request) => Promise<Response>;

/** The options each route of the backend credentials reference asks `bridge.require` for (D3). */
export const ROUTES: Readonly<Record<string, RequireOptions>> = {
  gated: { featureFlag: 'reports' },
  ungated: {},
  open: { public: true },
  'people-only': { accept: 'jwt', featureFlag: 'reports' },
  'keys-only': { accept: 'api_token', featureFlag: 'reports' },
};

function routeOf(request: Request): string {
  return new URL(request.url).pathname.slice(1);
}

function notFound(): Response {
  return new Response('not found', { status: 404 });
}

/** A Bridge on a given server (the stand-in, or a signed issuer's), as the app's `bridge` is on the app's. */
export function bridgeWith(server: BridgeServer, setup: BridgeSetup = {}): Bridge {
  return bridgeOn(() => server, () => setup);
}

/** Every route a `withBridge(handler, options)` route handler: the way the README writes one. */
export function withBridgeApp(server: BridgeServer): { app: App; bridge: Bridge } {
  const bridge = bridgeWith(server);
  const withBridge = withBridgeOn(bridge);
  const handlers = Object.fromEntries(Object.entries(ROUTES).map(([route, options]) => [route, withBridge(async (_request: Request, { actor }) => answer(actor), options)]));
  const app: App = async (request) => {
    const handler = handlers[routeOf(request)];
    return handler === undefined ? notFound() : handler(request, { params: Promise.resolve({}) });
  };
  return { app, bridge };
}

/** Every route a handler that calls `bridge.require` itself and answers a refusal with `refusal.response()`. */
export function requireApp(server: BridgeServer): { app: App; bridge: Bridge } {
  const bridge = bridgeWith(server);
  const app: App = async (request) => {
    const options = ROUTES[routeOf(request)];
    if (options === undefined) return notFound();
    try {
      return answer(await bridge.require(request, options));
    } catch (error) {
      if (error instanceof BridgeRefusal) return error.response();
      throw error;
    }
  };
  return { app, bridge };
}

/**
 * Next.js's handling of what the middleware or proxy answers: `undefined` or `NextResponse.next({ request })` goes on to
 * the route, with the request headers the middleware set (`x-middleware-override-headers` names them, each in
 * `x-middleware-request-<name>`) and the answer's own `Set-Cookie` lines added to the route's answer; anything else is
 * the answer.
 */
export async function throughMiddleware(
  middleware: (request: Request) => Promise<Response | undefined>,
  request: Request,
): Promise<{ readonly answer: Response } | { readonly request: Request; readonly lines: readonly string[] }> {
  const answered = await middleware(request.clone());
  if (answered === undefined) return { request, lines: [] };
  if (answered.headers.get('x-middleware-next') !== '1') return { answer: answered };
  const names = answered.headers.get('x-middleware-override-headers');
  let headers = request.headers;
  if (names !== null) {
    headers = new Headers();
    for (const name of names.split(',').map((each) => each.trim()).filter((each) => each !== '')) {
      const value = answered.headers.get(`x-middleware-request-${name}`);
      if (value !== null) headers.set(name, value);
    }
  }
  const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.clone().arrayBuffer();
  return { request: new Request(request.url, { method: request.method, headers, ...(body === undefined ? {} : { body }) }), lines: answered.headers.getSetCookie() };
}

/** A server without a session of its own (the backend stand-in) as auth-core answers without session cookies: no session. */
export function withoutSessionCookies(server: BridgeServer): BridgeServer {
  if ((server as { session?: unknown }).session !== undefined) return server;
  return Object.assign(Object.create(server) as BridgeServer, server, { session: { handle: async () => null, resolve: async () => null } });
}

/**
 * The routes decided by `bridgeMiddleware` and its rules, as `middleware.ts` / `proxy.ts` runs before the route:
 * `gated` needs the flag `reports`, `ungated` only a credential, `open` is public. `people-only` and `keys-only` are
 * public to the middleware and call `bridge.require` with their `accept`, as a route limits itself to one kind of
 * credential. Between the two, Next.js hands the route a new request object, as here.
 */
export function middlewareApp(server: BridgeServer, options: BridgeMiddlewareOptions = {}): { app: App; bridge: Bridge } {
  const bridge = bridgeWith(options.session === false || options.session === undefined ? server : withoutSessionCookies(server));
  const middleware = bridgeMiddlewareOn(bridge)({
    session: false,
    rules: [
      { match: '/gated', featureFlag: 'reports' },
      { match: '/open', public: true },
      { match: '/people-only', public: true },
      { match: '/keys-only', public: true },
    ],
    ...options,
  });
  const app: App = async (given) => {
    const passed = await throughMiddleware(middleware, given);
    if ('answer' in passed) return passed.answer;
    const request = passed.request;
    const route = routeOf(request);
    if (ROUTES[route] === undefined) return notFound();
    if (route === 'people-only' || route === 'keys-only') {
      try {
        return answer(await bridge.require(request, ROUTES[route]));
      } catch (error) {
        if (error instanceof BridgeRefusal) return error.response();
        throw error;
      }
    }
    // The route reads the caller the way a handler would after the middleware: the middleware already refused anything
    // it should, so a public `require` gives the caller (or null).
    return answer(await bridge.require(request, { public: true }));
  };
  return { app, bridge };
}
