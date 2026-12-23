/**
 * The server sign-in session in `bridgeMiddleware` (TBP-1190, server session design 9.2 and section 8), against
 * auth-core's strict session stand-in (G1, G2, G5; `test/session-fixtures`, copied from auth-core 1.0.0-alpha.37 by way
 * of bridge-svelte): the conformance rows copied unchanged from auth-core (`test/conformance/server-session.ts`), then
 * what only a Next.js app has: pages decided before they render (a document and the App Router's RSC request), cookies
 * on redirects, the request passed on with the bearer and the middleware's mark, and a render without the mark refused.
 *
 * Each request runs the way Next.js runs it: the middleware (or proxy) first; its `NextResponse.next({ request })` goes
 * on to the route handler with the headers it set, and its Set-Cookie lines are added to the route's answer; any other
 * answer is final.
 */
import { createHash } from 'node:crypto';
import { BridgeRefusal, type BridgeServer, type ServerSessionOptions } from '@nebulr-group/bridge-auth-core/server';
import { afterEach, describe, expect, it } from 'vitest';
import { bridgeMiddlewareOn, type Bridge, type RequireOptions } from '../../src/server/bridge.js';
import type { BridgeMiddlewareOptions, BridgeSetup, RouteRule } from '../../src/server/options.js';
import { resetHintsWarning } from '../../src/server/hints.js';
import { createBridgeServer } from '../../src/server/server.js';
import { MIDDLEWARE_MARK } from '../../src/server/session.js';
import { SERVER_SESSION, type Scenario, type SessionRow } from '../conformance/server-session.js';
import { APP } from '../session-fixtures/fixtures.js';
import { ALICE, APP_KEY, APP_ORIGIN, ISSUER, SESSION_SECRET, sessionStandIn, type Person, type SessionStandIn } from '../session-fixtures/session-stand-in.js';
// auth-core's own sealing, for the row with a refresh cookie sealed for another issuer (not a public export).
import { seal, sealKeys } from '../../node_modules/@nebulr-group/bridge-auth-core/dist/server/session-seal.js';
import { bridgeWith, throughMiddleware } from './routes.js';

const BOB: Person = { id: 'usr-bob', email: 'bob@acme.test', workspaces: ['ws-acme'] };
const SECRET_A = 'a'.repeat(32) + '-first-secret-of-this-app';
const SECRET_B = 'b'.repeat(32) + '-second-secret-of-this-app';
const H = createHash('sha256').update(APP).digest('hex').slice(0, 8);
const RT = `__Host-bridge-rt-${H}`;
const AT = `__Host-bridge-at-${H}`;
// One array for <BridgeBootstrap rules> and bridgeMiddleware: pages as the browser's guard reads them, the API as routes.
const RULES: RouteRule[] = [
  { match: '/', public: true },
  { match: '/reports', featureFlag: 'reports', redirectTo: '/' },
  { match: '/payroll', featureFlag: 'payroll', redirectTo: '/' },
];

type Route = 'person' | 'keys-only' | 'page';

/** A browser's cookie jar on the app's origin. */
class Jar {
  readonly cookies = new Map<string, string>();
  take(response: Response): this {
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const at = (pair as string).indexOf('=');
      const name = (pair as string).slice(0, at);
      if (/Max-Age=0(;|$)/.test(line)) this.cookies.delete(name);
      else this.cookies.set(name, (pair as string).slice(at + 1));
    }
    return this;
  }
  header(): string {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }
  copy(): Jar {
    const jar = new Jar();
    for (const [name, value] of this.cookies) jar.cookies.set(name, value);
    return jar;
  }
  named(part: string): string | undefined {
    return [...this.cookies.keys()].find((name) => name.includes(part));
  }
}

interface Send {
  readonly method?: string;
  readonly body?: unknown;
  readonly origin?: string | null;
  readonly headers?: Record<string, string>;
  readonly at?: string;
  /** The client's address, as a proxy in front of Next.js passes it. */
  readonly address?: string;
}

function requestTo(path: string, jar: Jar | null, send: Send = {}): Request {
  const method = send.method ?? 'GET';
  const headers: Record<string, string> = { 'x-forwarded-for': send.address ?? '203.0.113.7', ...send.headers };
  if (jar !== null && jar.cookies.size > 0) headers['cookie'] = jar.header();
  const origin = send.origin === undefined ? (method === 'GET' ? null : APP_ORIGIN) : send.origin;
  if (origin !== null) headers['origin'] = origin;
  if (send.body !== undefined) headers['content-type'] = 'application/json';
  return new Request(`${send.at ?? APP_ORIGIN}${path}`, { method, headers, ...(send.body === undefined ? {} : { body: JSON.stringify(send.body) }) });
}

interface App {
  readonly bridge: Bridge;
  readonly server: BridgeServer;
  readonly middleware: (request: Request) => Promise<Response | undefined>;
}

const servers: BridgeServer[] = [];

interface AppGiven {
  session?: Partial<ServerSessionOptions>;
  strictLagMs?: number;
  maxLagMs?: number;
  rules?: RouteRule[];
  defaultAccess?: 'public' | 'protected';
  /** The middleware's hints function (TBP-1368). */
  hints?: BridgeMiddlewareOptions['hints'];
  hintsTimeoutMs?: number;
  /** The route handlers' hints function (`BridgeSetup.hints`). */
  setupHints?: BridgeSetup['hints'];
  /** Bridge's rule for `dashboard-preview` (on when the hint `betaEnrolled` is true), keeping each read's context. */
  contexts?: Record<string, unknown>[];
}

/** The stand-in's fetch, with Bridge's rule for `dashboard-preview` that reads the hint `betaEnrolled`. */
function withPreviewRule(fetchFn: typeof fetch, contexts: Record<string, unknown>[]): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    if (request.method === 'POST' && request.url.endsWith('/ofrep/v1/evaluate/flags')) {
      const context = ((await request.clone().json()) as { context: Record<string, unknown> }).context;
      contexts.push(context);
      return Response.json({ flags: [{ key: 'dashboard-preview', value: context['betaEnrolled'] === true, reason: 'TARGETING_MATCH' }, { key: 'reports', value: true, reason: 'TARGETING_MATCH' }, { key: 'bridge-workspace-paid', value: true, reason: 'STATIC' }] });
    }
    return fetchFn(request);
  }) as typeof fetch;
}

function appFor(standIn: SessionStandIn, given: AppGiven = {}): App {
  const session = { secret: SESSION_SECRET, ...given.session } as ServerSessionOptions;
  const server = createBridgeServer(
    {
      issuer: ISSUER,
      appKey: APP_KEY,
      fetch: given.contexts === undefined ? standIn.fetch : withPreviewRule(standIn.fetch, given.contexts),
      revocationUpdates: 'polling',
      revocationIntervalMs: 20,
      usageFlushMs: 60_000,
      session,
      ...(given.strictLagMs === undefined ? {} : { strictLagMs: given.strictLagMs }),
      ...(given.maxLagMs === undefined ? {} : { maxLagMs: given.maxLagMs }),
    },
    {},
  );
  servers.push(server);
  const bridge = bridgeWith(server, given.setupHints === undefined ? {} : { hints: given.setupHints });
  // The API routes decide for themselves (as auth-core's reference app does); pages by the rules.
  const middleware = bridgeMiddlewareOn(bridge)({
    rules: [...(given.rules ?? RULES), { match: '/api/**', public: true }],
    defaultAccess: given.defaultAccess ?? 'protected',
    session,
    ...(given.hints === undefined ? {} : { hints: given.hints }),
    ...(given.hintsTimeoutMs === undefined ? {} : { hintsTimeoutMs: given.hintsTimeoutMs }),
  });
  return { bridge, server, middleware };
}

/** The app's route handlers: an API route for a person, one for keys only, and a page that shows who it renders for. */
async function route(app: App, kind: Route, request: Request): Promise<Response> {
  try {
    if (kind === 'page') {
      const actor = await app.bridge.require(request, { public: true });
      return new Response(`<p>page for ${actor?.email ?? 'nobody'}</p>`, { headers: { 'content-type': 'text/html' } });
    }
    const options: RequireOptions = kind === 'keys-only' ? { accept: 'api_token', featureFlag: 'reports' } : {};
    const actor = await app.bridge.require(request, options);
    return Response.json({ caller: actor.kind, id: actor.id, email: actor.email ?? null, role: actor.role ?? null, privileges: actor.privileges ?? [] });
  } catch (error) {
    if (error instanceof BridgeRefusal) return error.response();
    throw error;
  }
}

interface Ran {
  readonly response: Response;
  /** The request the route was given, or null when the middleware answered. */
  readonly passed: Request | null;
}

/** One request through Next.js: the middleware, then the route with what it passed on. */
async function next(app: App, request: Request, kind: Route = 'person'): Promise<Ran> {
  const outcome = await throughMiddleware(app.middleware, request);
  if ('answer' in outcome) return { response: outcome.answer, passed: null };
  const response = await route(app, kind, outcome.request);
  const out = new Response(response.body, response);
  for (const line of outcome.lines) out.headers.append('set-cookie', line);
  return { response: out, passed: outcome.request };
}

async function signIn(standIn: SessionStandIn, app: App, jar: Jar, options: { person?: Person; returnTo?: string; address?: string } = {}): Promise<Response> {
  const started = (await next(app, requestTo('/auth/session/start', jar, { method: 'POST', body: { returnTo: options.returnTo ?? '/dashboard' }, address: options.address ?? '203.0.113.7' }))).response;
  if (started.status !== 200) throw new Error(`start answered ${String(started.status)}: ${await started.text()}`);
  jar.take(started);
  const { request } = (await started.json()) as { request: string };
  const back = new URL(standIn.approve(request, options.person));
  const returned = (await next(app, requestTo(`${back.pathname}${back.search}`, jar))).response;
  jar.take(returned);
  return returned;
}

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

async function until<T>(ask: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  let value = await ask();
  for (let tries = 0; !done(value) && tries < 100; tries += 1) {
    await tick(20);
    value = await ask();
  }
  return value;
}

async function signedIn(given: AppGiven = {}, standInOptions: Parameters<typeof sessionStandIn>[0] = {}) {
  const standIn = await sessionStandIn(standInOptions);
  const app = appFor(standIn, given);
  const jar = new Jar();
  await signIn(standIn, app, jar);
  return { standIn, app, jar };
}

function sessionLines(response: Response): string[] {
  return response.headers.getSetCookie().filter((line) => line.startsWith(`${RT}=`) || line.startsWith(`${AT}=`));
}

interface Prepared {
  readonly app: App;
  readonly standIn: SessionStandIn;
  readonly request: Request;
  /** Straight to the route, without the middleware (the render-without-mark row). */
  readonly direct?: boolean;
  readonly sessionPerson?: string;
  readonly bearerPerson?: string;
  readonly after?: (response: Response) => Promise<void>;
}

/** Sets up one row's situation and the request it sends: auth-core's setups, through the middleware. */
async function prepare(row: SessionRow): Promise<Prepared> {
  const scenario: Scenario = row.scenario;
  const path = row.target === 'person' || row.target === 'keys-only' ? '/api/me' : `/auth/session/${row.target}`;
  const method = row.method ?? (row.target === 'person' || row.target === 'keys-only' || row.target === 'callback' ? 'GET' : 'POST');
  const send = (jar: Jar | null, extra: Send = {}) => requestTo(path, jar, { method, ...extra });

  if (scenario === 'plain-http') {
    const standIn = await sessionStandIn();
    return { standIn, app: appFor(standIn), request: requestTo(path, null, { method, at: 'http://app.example.test', origin: 'http://app.example.test' }) };
  }
  if (scenario === 'start-over-limit') {
    const standIn = await sessionStandIn();
    const app = appFor(standIn);
    for (let i = 0; i < 10; i += 1) expect((await next(app, requestTo('/auth/session/start', null, { method: 'POST', body: {}, address: '198.51.100.9' }))).response.status).toBe(200);
    return { standIn, app, request: send(null, { body: {}, address: '198.51.100.9' }) };
  }
  if (scenario.startsWith('callback-') || scenario === 'sign-in-over-session') {
    const standIn = await sessionStandIn();
    const app = appFor(standIn);
    const jar = new Jar();
    let oldSession: string | null = null;
    if (scenario === 'sign-in-over-session') {
      await signIn(standIn, app, jar);
      oldSession = [...standIn.sessions.keys()][0] as string;
    }
    const started = (await next(app, requestTo('/auth/session/start', jar, { method: 'POST', body: { returnTo: scenario === 'callback-bad-return' ? 'https://evil.test/x' : '/dashboard' } }))).response;
    jar.take(started);
    const { request } = (await started.json()) as { request: string };
    const back = new URL(standIn.approve(request));
    if (scenario === 'callback-wrong-state') back.searchParams.set('state', `${back.searchParams.get('state') as string}x`);
    if (scenario === 'callback-wrong-iss') back.searchParams.set('iss', 'https://evil.test/identity-access/apps/app-acme');
    if (scenario === 'callback-no-flow') for (const name of [...jar.cookies.keys()]) if (name.includes('bridge-flow-')) jar.cookies.delete(name);
    const flowName = jar.named('bridge-flow-');
    return {
      standIn,
      app,
      request: requestTo(`${back.pathname}${back.search}`, jar),
      after: async (response) => {
        if (row.then === 'old-session-ended') {
          const ended = await until(async () => standIn.sessions.get(oldSession as string)?.ended, (value) => value === true);
          expect(ended).toBe(true);
        }
        if (row.then === 'flow-cookie-deleted') expect(response.headers.getSetCookie().find((line) => line.startsWith(`${flowName as string}=`))).toMatch(/Max-Age=0(;|$)/);
      },
    };
  }
  if (scenario === 'list-behind') {
    const made = await signedIn({ strictLagMs: 150, maxLagMs: 300_000 });
    await next(made.app, requestTo('/api/me', made.jar));
    made.standIn.setListDown(true);
    await tick(400);
    return { ...made, request: send(made.jar) };
  }
  if (scenario === 'older-key' || scenario === 'wrong-key-refresh') {
    const standIn = await sessionStandIn();
    const before = appFor(standIn, { session: { secret: SECRET_A } });
    const jar = new Jar();
    await signIn(standIn, before, jar);
    if (scenario === 'wrong-key-refresh') jar.cookies.delete(AT);
    const app = appFor(standIn, { session: { secret: scenario === 'older-key' ? [SECRET_B, SECRET_A] : SECRET_B } });
    return { standIn, app, request: send(jar) };
  }

  const made = await signedIn();
  const { standIn, app, jar } = made;
  const sessionId = [...standIn.sessions.keys()][0] as string;
  switch (scenario) {
    case 'fresh':
      return { ...made, request: send(jar), sessionPerson: ALICE.id };
    case 'render-without-mark':
      // A route the middleware's matcher left out: the cookies reach it, the session's token never does.
      return { ...made, request: send(jar), direct: true };
    case 'expired-access':
      jar.cookies.delete(AT);
      return { ...made, request: send(jar), sessionPerson: ALICE.id };
    case 'previous-unused': {
      const old = jar.copy();
      jar.cookies.delete(AT);
      await next(app, requestTo('/api/me', jar));
      old.cookies.delete(AT);
      return { ...made, request: send(old) };
    }
    case 'previous-used': {
      const old = jar.copy();
      for (let i = 0; i < 2; i += 1) {
        jar.cookies.delete(AT);
        jar.take((await next(app, requestTo('/api/me', jar))).response);
      }
      old.cookies.delete(AT);
      return { ...made, request: send(old) };
    }
    case 'ended-at-bridge':
    case 'removed-member': {
      const access = jar.cookies.get(AT) as string;
      if (scenario === 'ended-at-bridge') await standIn.endSession(sessionId);
      else await standIn.removeMember(ALICE.id, 'ws-acme');
      const refused = await until(async () => (await next(app, requestTo('/api/me', null, { headers: { authorization: `Bearer ${access}` } }))).response.status, (status) => status === 401);
      expect(refused).toBe(401);
      return { ...made, request: send(jar) };
    }
    case 'tampered-refresh': {
      const value = jar.cookies.get(RT) as string;
      jar.cookies.set(RT, `${value.slice(0, -4)}${value.slice(-4) === 'AAAA' ? 'BBBB' : 'AAAA'}`);
      return { ...made, request: send(jar) };
    }
    case 'other-issuer-refresh': {
      const keys = await sealKeys([SESSION_SECRET]);
      jar.cookies.set(RT, await seal(keys, RT, 'https://other-bridge.test/identity-access/apps/app-acme', 'some-refresh-token'));
      jar.cookies.delete(AT);
      return { ...made, request: send(jar) };
    }
    case 'other-app-cookies': {
      const other = new Jar();
      other.cookies.set('__Host-bridge-rt-0badc0de', jar.cookies.get(RT) as string);
      other.cookies.set('__Host-bridge-at-0badc0de', jar.cookies.get(AT) as string);
      return { ...made, request: send(other) };
    }
    case 'foreign-origin':
      return { ...made, request: send(jar, { origin: 'https://evil.test' }) };
    case 'no-origin-same-site':
      return { ...made, request: send(jar, { origin: null, headers: { 'sec-fetch-site': 'same-origin' } }) };
    case 'bearer-of-another': {
      const bobJar = new Jar();
      await signIn(standIn, app, bobJar, { person: BOB, address: '203.0.113.8' });
      return { ...made, request: send(jar, { headers: { authorization: `Bearer ${bobJar.cookies.get(AT) as string}` } }), sessionPerson: ALICE.id, bearerPerson: BOB.id };
    }
    case 'sign-out-bridge-down': {
      standIn.setDown(true);
      return {
        ...made,
        request: send(jar, { body: {} }),
        after: async () => {
          const tries = () => standIn.calls.filter((call) => call.path.endsWith('/revoke')).length;
          const first = tries();
          standIn.setDown(false);
          await tick(1_200);
          expect(tries()).toBeGreaterThan(first);
          expect(standIn.sessions.get(sessionId)?.ended).toBe(true);
        },
      };
    }
    default:
      throw new Error(`No setup for ${scenario}`);
  }
}

const html = { accept: 'text/html,application/xhtml+xml' };
/** What the App Router sends for a client-side navigation's page data. */
const rsc = { rsc: '1', accept: '*/*' };

export function sessionRows(runtime: string): void {
  afterEach(async () => {
    for (const server of servers.splice(0)) await server.close();
  });

  describe(`server session, ${runtime}: the middleware's hints reach the rules (TBP-1368)`, () => {
    const HINT_RULES: RouteRule[] = [
      { match: '/', public: true },
      { match: '/preview', featureFlag: 'dashboard-preview', redirectTo: '/' },
      { match: '/api/preview', featureFlag: 'dashboard-preview' },
    ];
    const db = { isBetaEnrolled: async (workspaceId: string) => workspaceId === 'ws-acme' };
    const quiet = async <T>(run: (warnings: string[]) => Promise<T>): Promise<T> => {
      resetHintsWarning();
      const warnings: string[] = [];
      const real = console.warn;
      console.warn = (message: unknown) => void warnings.push(String(message));
      try {
        return await run(warnings);
      } finally {
        console.warn = real;
      }
    };

    it('decides a page before it renders with the hints: redirectTo when the hint says no, the page when yes', async () => {
      const enrolled = await signedIn({ rules: HINT_RULES, contexts: [], hints: async (_request, actor) => ({ betaEnrolled: actor?.workspaceId ? await db.isBetaEnrolled(actor.workspaceId) : false }) });
      expect((await next(enrolled.app, requestTo('/preview', enrolled.jar, { headers: html }), 'page')).response.status).toBe(200);
      const outside = await signedIn({ rules: HINT_RULES, contexts: [], hints: () => ({ betaEnrolled: false }) });
      const off = await next(outside.app, requestTo('/preview', outside.jar, { headers: html }), 'page');
      expect(off.response.status).toBe(307);
      expect(new URL(off.response.headers.get('location') as string).pathname).toBe('/');
    });

    it('decides an API route with the hints: on to the route when on, 403 FEATURE_OFF when off', async () => {
      const enrolled = await signedIn({ rules: HINT_RULES, contexts: [], hints: () => ({ betaEnrolled: true }) });
      expect((await next(enrolled.app, requestTo('/api/preview', enrolled.jar))).response.status).toBe(200);
      const outside = await signedIn({ rules: HINT_RULES, contexts: [], hints: () => ({ betaEnrolled: false }) });
      const off = await next(outside.app, requestTo('/api/preview', outside.jar));
      expect(off.passed).toBeNull();
      expect(off.response.status).toBe(403);
      expect(await off.response.json()).toMatchObject({ code: 'FEATURE_OFF' });
    });

    it('asks the function at most once per request, with the verified caller, and not when nothing reads flags', async () => {
      const callers: unknown[] = [];
      const { app, jar } = await signedIn({ rules: HINT_RULES, contexts: [], hints: (_request, actor) => {
        callers.push(actor?.id ?? null);
        return { betaEnrolled: true };
      } });
      const before = callers.length;
      await next(app, requestTo('/api/preview', jar));
      expect(callers.slice(before)).toEqual([ALICE.id]);
      const after = callers.length;
      await next(app, requestTo('/', jar, { headers: html }), 'page');
      expect(callers.length).toBe(after);
    });

    it('is the default of the route handlers\' flag reads; hints passed add to it and win on a key', async () => {
      const contexts: Record<string, unknown>[] = [];
      const { app, jar } = await signedIn({ rules: HINT_RULES, contexts, setupHints: () => ({ betaEnrolled: true, country: 'SE' }) });
      const ran = await next(app, requestTo('/api/me', jar));
      const passed = ran.passed as Request;
      expect(await app.bridge.require(passed, { featureFlag: 'dashboard-preview' })).toMatchObject({ id: ALICE.id });
      expect((await app.bridge.flags.forRequest(passed)).enabled('dashboard-preview')).toBe(true);
      const own = await app.bridge.flags.forRequest(passed, { betaEnrolled: false, page: 'charts' });
      expect(own.enabled('dashboard-preview')).toBe(false);
      expect(contexts.at(-1)).toEqual({ betaEnrolled: false, country: 'SE', page: 'charts' });
    });

    it('fails closed when the function throws: the page is redirected, the API route refused, one [bridge] warning', async () => {
      await quiet(async (warnings) => {
        const { app, jar } = await signedIn({ rules: HINT_RULES, contexts: [], hints: () => {
          throw new Error('database down');
        } });
        expect((await next(app, requestTo('/preview', jar, { headers: html }), 'page')).response.status).toBe(307);
        expect((await next(app, requestTo('/api/preview', jar))).response.status).toBe(403);
        expect(warnings.filter((each) => each.startsWith('[bridge]') && each.includes('database down'))).toHaveLength(1);
      });
    });

    it('fails closed when the function takes longer than hintsTimeoutMs (the edge cannot wait)', async () => {
      await quiet(async (warnings) => {
        const { app, jar } = await signedIn({ rules: HINT_RULES, contexts: [], hintsTimeoutMs: 20, hints: () => new Promise((resolve) => setTimeout(() => resolve({ betaEnrolled: true }), 500)) });
        expect((await next(app, requestTo('/preview', jar, { headers: html }), 'page')).response.status).toBe(307);
        expect(warnings.some((each) => each.includes('20 ms'))).toBe(true);
      });
    });

    it("never sends Bridge's own facts (bridge: keys) from the app's hints", async () => {
      const contexts: Record<string, unknown>[] = [];
      const { app, jar } = await signedIn({ rules: HINT_RULES, contexts, hints: () => ({ betaEnrolled: true, 'bridge:billing.entitlement.reports': true }) });
      await next(app, requestTo('/api/preview', jar));
      expect(contexts.length).toBeGreaterThan(0);
      expect(contexts.every((each) => Object.keys(each).every((key) => !key.startsWith('bridge:')))).toBe(true);
    });

    it('refuses hints that are not a function and a hintsTimeoutMs that is not above 0', async () => {
      const standIn = await sessionStandIn();
      expect(() => appFor(standIn, { hints: { betaEnrolled: true } as never })).toThrow(/hints/);
      expect(() => appFor(standIn, { hints: () => ({}), hintsTimeoutMs: 0 })).toThrow(/hintsTimeoutMs/);
    });
  });

  describe(`server session, ${runtime}: the conformance rows, copied unchanged from auth-core`, () => {
    // Every row, the Next.js one too (`only: 'bridge-nextjs'`).
    it.each(SERVER_SESSION.map((row) => [row.line, row] as const))('%s', async (_line, row) => {
      const prepared = await prepare(row);
      const kind: Route = row.target === 'keys-only' ? 'keys-only' : 'person';
      const response = prepared.direct === true ? await route(prepared.app, kind, prepared.request) : (await next(prepared.app, prepared.request, kind)).response;
      const text = await response.clone().text();
      const body = (text === '' ? {} : JSON.parse(text)) as Record<string, unknown>;
      expect({ status: response.status, code: body['code'] }, text).toEqual({ status: row.status, code: row.code ?? body['code'] });
      if (row.message !== undefined) expect(String(body['message'])).toContain(row.message);
      if (row.caller !== undefined) expect(body['caller']).toBe(row.caller);
      if (row.who === 'session') expect(body['id']).toBe(prepared.sessionPerson);
      if (row.who === 'bearer') expect(body['id']).toBe(prepared.bearerPerson);
      for (const [name, value] of Object.entries(row.body ?? {})) expect(body[name]).toEqual(value);
      for (const [name, part] of Object.entries(row.headers ?? {})) expect(String(response.headers.get(name))).toContain(part);
      const lines = sessionLines(response);
      if (row.setCookie === 'none') expect(lines).toEqual([]);
      if (row.setCookie === 'both') expect(lines.map((line) => [line.split('=')[0], /Max-Age=0(;|$)/.test(line)])).toEqual([[RT, false], [AT, false]]);
      if (row.setCookie === 'refresh') expect(lines.map((line) => [line.split('=')[0], /Max-Age=0(;|$)/.test(line)])).toEqual([[RT, false]]);
      if (row.setCookie === 'cleared') {
        expect(lines.length).toBeGreaterThan(0);
        for (const line of lines) expect(line).toMatch(/Max-Age=0(;|$)/);
      }
      await prepared.after?.(response);
    });
  });

  describe(`server session, ${runtime}: pages, decided before they render (bridge-nextjs rows)`, () => {
    it('sends a signed-out visitor from a protected page to sign in, with the page to come back to; nothing renders', async () => {
      const standIn = await sessionStandIn();
      const ran = await next(appFor(standIn), requestTo('/dashboard?tab=2', null, { headers: html }), 'page');
      expect(ran.response.status).toBe(307);
      const to = new URL(ran.response.headers.get('location') as string);
      expect(`${to.pathname}${to.search}`).toBe('/auth/sign-in?redirectUri=%2Fdashboard%3Ftab%3D2');
      expect(ran.passed).toBeNull();
    });

    it("answers the App Router's data request for a navigation (RSC) with the same redirect, never the page's payload", async () => {
      const standIn = await sessionStandIn();
      for (const headers of [rsc, { ...rsc, 'next-router-prefetch': '1' }]) {
        const ran = await next(appFor(standIn), requestTo('/dashboard', null, { headers }), 'page');
        expect(ran.response.status).toBe(307);
        expect(ran.passed).toBeNull();
      }
    });

    it('renders a public page signed out, and the sign-in pages, with no redirect', async () => {
      const standIn = await sessionStandIn();
      const app = appFor(standIn);
      for (const path of ['/', '/auth/sign-in']) {
        const ran = await next(app, requestTo(path, null, { headers: html }), 'page');
        expect(ran.response.status, path).toBe(200);
        expect(await ran.response.text()).toBe('<p>page for nobody</p>');
      }
    });

    // TBP-1340: Next.js removes the App Router's headers before the proxy runs, so a sign-in page's own data request (a
    // fresh Next.js 16.5 app resumes the prerendered page from the browser with one) arrives as a plain GET. Bridge's own
    // sign-in pages (what <BridgeAuthRoutes> renders) are open to everyone: never refused as a route. Nothing else.
    it("lets a sign-in page's own data request through as the page it is (a plain GET, as the proxy sees it)", async () => {
      const standIn = await sessionStandIn();
      const app = appFor(standIn);
      for (const path of ['/auth/sign-in', '/auth/sign-up', '/auth/forgot-password', '/auth/login', '/auth/sign-in/']) {
        for (const headers of [{ accept: '*/*' }, {}] as Record<string, string>[]) {
          const ran = await next(app, requestTo(path, null, { headers }), 'page');
          expect(ran.response.status, path).toBe(200);
          expect(await ran.response.text()).toBe('<p>page for nobody</p>');
          expect(ran.passed?.headers.get('authorization') ?? null).toBeNull();
        }
      }
      const head = await next(app, requestTo('/auth/sign-in', null, { method: 'HEAD' }), 'page');
      expect(head.response.status).toBe(200);
      const plain = await next(app, requestTo('/dashboard', null, { headers: { accept: '*/*' } }), 'page');
      expect(plain.response.status).toBe(401);
      expect(plain.passed).toBeNull();
      // A write to a sign-in page's path is no page load: decided as a route.
      const write = await next(app, requestTo('/auth/sign-in', null, { method: 'POST', headers: { 'next-action': 'abc' }, body: {} }));
      expect(write.response.status).toBe(401);
    });

    // Anything else under /auth is decided as before 1.0.0-alpha.2: an app's own route handler there (/auth/my-route), a
    // path below a sign-in page, the bare base. A signed-out plain GET is refused as a route, never let through.
    it("decides an app's own route under /auth as before: a signed-out plain GET is refused as a route", async () => {
      const standIn = await sessionStandIn();
      const app = appFor(standIn);
      for (const path of ['/auth/my-route', '/auth/sign-in/extra', '/auth', '/auth/sign-inx']) {
        for (const headers of [{ accept: '*/*' }, { accept: 'application/json' }, {}] as Record<string, string>[]) {
          const ran = await next(app, requestTo(path, null, { headers }));
          expect(ran.response.status, `${path} ${JSON.stringify(headers)}`).toBe(401);
          expect(ran.response.headers.get('location')).toBeNull();
          expect(ran.passed).toBeNull();
        }
      }
    });

    it('renders a protected page for the signed-in person on the first load, with no token in it', async () => {
      const { app, jar } = await signedIn();
      for (const headers of [html, rsc]) {
        const ran = await next(app, requestTo('/dashboard', jar, { headers }), 'page');
        expect(ran.response.status).toBe(200);
        const text = await ran.response.text();
        expect(text).toBe(`<p>page for ${ALICE.email}</p>`);
        expect(text).not.toMatch(/eyJ[\w-]+\.[\w-]+\.[\w-]+/);
        // The route was given the session's token as its bearer, and the middleware's mark.
        expect(ran.passed?.headers.get('authorization')).toMatch(/^Bearer /);
        expect(ran.passed?.headers.get(MIDDLEWARE_MARK)).toBe('1');
      }
    });

    it("gives a route handler the person's role and privileges, read from the verified token", async () => {
      const { app, jar } = await signedIn();
      const ran = await next(app, requestTo('/api/me', jar), 'person');
      expect(ran.response.status).toBe(200);
      expect(await ran.response.json()).toMatchObject({ caller: 'person', email: ALICE.email, role: 'OWNER', privileges: ['billing:manage', 'users:write'] });
    });

    it('renews an expired access token on a page load, and writes both cookies on the page', async () => {
      const { app, jar } = await signedIn();
      jar.cookies.delete(AT);
      const ran = await next(app, requestTo('/dashboard', jar, { headers: html }), 'page');
      expect(ran.response.status).toBe(200);
      expect(sessionLines(ran.response).map((line) => line.split('=')[0])).toEqual([RT, AT]);
    });

    it('sends a page load with an ended session to sign in, and clears the cookies on the redirect', async () => {
      const { standIn, app, jar } = await signedIn();
      const access = jar.cookies.get(AT) as string;
      await standIn.endSession([...standIn.sessions.keys()][0] as string);
      await until(async () => (await next(app, requestTo('/api/me', null, { headers: { authorization: `Bearer ${access}` } }))).response.status, (status) => status === 401);
      const ran = await next(app, requestTo('/dashboard', jar, { headers: html }), 'page');
      expect(ran.response.status).toBe(307);
      expect(new URL(ran.response.headers.get('location') as string).pathname).toBe('/auth/sign-in');
      const lines = sessionLines(ran.response);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) expect(line).toMatch(/Max-Age=0(;|$)/);
    });

    it('renders a public page signed out after the session ended there, and clears the cookies on it', async () => {
      const { standIn, app, jar } = await signedIn();
      await standIn.endSession([...standIn.sessions.keys()][0] as string);
      jar.cookies.delete(AT);
      const ran = await next(app, requestTo('/', jar, { headers: html }), 'page');
      expect(ran.response.status).toBe(200);
      expect(await ran.response.text()).toBe('<p>page for nobody</p>');
      for (const line of sessionLines(ran.response)) expect(line).toMatch(/Max-Age=0(;|$)/);
    });

    it("sends a page to its rule's redirectTo when its flag is off for the person, and shows it when on", async () => {
      const { app, jar } = await signedIn();
      const off = await next(app, requestTo('/payroll', jar, { headers: html }), 'page');
      expect(off.response.status).toBe(307);
      expect(new URL(off.response.headers.get('location') as string).pathname).toBe('/');
      const on = await next(app, requestTo('/reports', jar, { headers: html }), 'page');
      expect(on.response.status).toBe(200);
    });

    it('decides an API call as a route, never with a redirect: 401 with the reason', async () => {
      const standIn = await sessionStandIn();
      const app = appFor(standIn, { rules: [{ match: '/', public: true }] });
      const ran = await next(app, requestTo('/data', null, { headers: { accept: 'application/json' } }));
      expect(ran.response.status).toBe(401);
      expect(ran.response.headers.get('location')).toBeNull();
      // A server action posts to the page's own path: decided as a write, not a page load.
      const action = await next(app, requestTo('/dashboard', null, { method: 'POST', headers: { 'next-action': 'abc' }, body: {} }));
      expect(action.response.status).toBe(401);
    });

    it('takes defaultAccess: public pages unless a rule says otherwise', async () => {
      const standIn = await sessionStandIn();
      const ran = await next(appFor(standIn, { rules: [], defaultAccess: 'public' }), requestTo('/dashboard', null, { headers: html }), 'page');
      expect(ran.response.status).toBe(200);
    });

    it("removes a mark the browser sends itself, and passes the browser's own bearer on as it came", async () => {
      const { app, jar } = await signedIn();
      const ran = await next(app, requestTo('/api/me', null, { headers: { [MIDDLEWARE_MARK]: 'forged', authorization: 'Bearer not-a-token' } }));
      expect(ran.response.status).toBe(401);
      const own = await next(app, requestTo('/api/me', jar, { headers: { [MIDDLEWARE_MARK]: 'forged' } }));
      expect(own.passed?.headers.get(MIDDLEWARE_MARK)).toBe('1');
    });

    it('a server component or route handler without the middleware: the cookies alone never sign anyone in', async () => {
      const { app, jar } = await signedIn();
      for (const kind of ['person', 'page'] as const) {
        const answer = await route(app, kind, requestTo('/dashboard', jar, { headers: html }));
        expect(answer.status).toBe(500);
        expect(await answer.json()).toMatchObject({ code: 'misconfigured' });
      }
      // Flag reads too.
      await expect(app.bridge.flags.forRequest(requestTo('/x', jar))).rejects.toMatchObject({ status: 500 });
      // Without cookies nothing changes: a visitor is a visitor.
      expect((await route(app, 'page', requestTo('/', null))).status).toBe(200);
    });

    it("the callback's redirect has an absolute Location, as Next.js needs from a middleware", async () => {
      const standIn = await sessionStandIn();
      const app = appFor(standIn);
      const jar = new Jar();
      const returned = await signIn(standIn, app, jar);
      expect(returned.status).toBe(302);
      expect(returned.headers.get('location')).toBe(`${APP_ORIGIN}/dashboard`);
    });

    it('the cookies on localhost: plain names, no Secure, the callback at the base the app gives', async () => {
      const standIn = await sessionStandIn();
      const app = appFor(standIn);
      const started = await next(app, requestTo('/auth/session/start', null, { method: 'POST', body: {}, at: 'http://localhost:3101', origin: 'http://localhost:3101' }));
      expect(started.response.status).toBe(200);
      for (const line of started.response.headers.getSetCookie()) {
        expect(line).toMatch(/^bridge-flow-/);
        expect(line).not.toMatch(/Secure/);
      }
    });
  });
}
