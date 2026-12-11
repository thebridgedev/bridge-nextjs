import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BridgeServer } from '@nebulr-group/bridge-auth-core/server';
import { bridgeMiddlewareOn } from '../src/server/bridge.js';
import type { RouteRule } from '../src/server/options.js';
import { createBridgeServer } from '../src/server/server.js';
import { bridgeWith } from './support/routes.js';
import { createSignedIssuer, type SignedIssuer } from './support/signed-issuer.js';

/**
 * A route rule's `method` (TBP-1288), bridge-nestjs 1.0.0-alpha.12's `test/rule-methods.spec.ts` cases on
 * `bridgeMiddleware`. Next.js runs a route handler's GET for HEAD too, so a rule for GET covers HEAD (otherwise a HEAD
 * request would run the gated handler without the rule's flag gate); a HEAD rule covers only HEAD; the method's case and
 * blanks are ignored. The path is matched like any rule: case, a trailing slash, repeated slashes and escapes cannot
 * steer around it.
 */
const ran: string[] = [];

/** The app's route handlers behind the middleware, routed as Next.js routes (case and slashes as written). */
function routeFor(method: string, path: string): string | null {
  if (path === '/reports') return method === 'POST' ? 'write' : 'reports';
  if (/^\/files\/[^/]+$/.test(path) && method !== 'POST') return 'file';
  return null;
}

describe('route rules with a method (TBP-1288)', () => {
  let issuer: SignedIssuer;
  let server: BridgeServer | undefined;
  let token: string;

  beforeEach(async () => {
    ran.length = 0;
    issuer = await createSignedIssuer();
    token = await issuer.personToken();
  });

  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  async function start(rules: RouteRule[], defaultAccess: 'public' | 'protected') {
    server = createBridgeServer({ issuer: issuer.issuer, appKey: 'app-key-for-tests', fetch: issuer.fetch, revocationIntervalMs: 50, usageFlushMs: 20, session: false } as never);
    const bridge = bridgeWith(server);
    await bridge.ready;
    const middleware = bridgeMiddlewareOn(bridge)({ rules, defaultAccess, session: false });
    return async (method: 'GET' | 'HEAD' | 'POST', path: string, bearer?: string): Promise<number> => {
      const request = new Request(`http://app.test${path}`, { method, headers: bearer === undefined ? {} : { authorization: `Bearer ${bearer}` } });
      const refused = await middleware(request);
      if (refused !== undefined) return refused.status;
      const route = routeFor(method, new URL(request.url).pathname);
      if (route === null) return 404;
      ran.push(route);
      return method === 'POST' ? 201 : 200;
    };
  }

  for (const method of ['GET', 'get', 'Get', ' GET ']) {
    it(`a ${JSON.stringify(method)} rule's flag gate covers HEAD, which runs the same handler (open app)`, async () => {
      const call = await start([{ match: '/reports', method, featureFlag: 'reports' }], 'public');
      expect(await call('HEAD', '/reports')).toBe(401);
      expect(await call('HEAD', '/reports', token)).toBe(403);
      expect(ran).toEqual([]);
      issuer.setFlags('user-alice', [{ key: 'reports', value: true }]);
      expect(await call('HEAD', '/reports', token)).toBe(200);
      expect(ran).toEqual(['reports']);
    });
  }

  it("a GET rule's flag gate covers HEAD for a signed-in caller without the flag (protected app)", async () => {
    const call = await start([{ match: '/reports', method: 'GET', featureFlag: 'reports' }], 'protected');
    expect(await call('HEAD', '/reports', token)).toBe(403);
    expect(await call('GET', '/reports', token)).toBe(403);
    expect(ran).toEqual([]);
  });

  it('a public GET rule opens HEAD too, and nothing else', async () => {
    const call = await start([{ match: '/reports', method: 'GET', public: true }], 'protected');
    expect(await call('HEAD', '/reports')).toBe(200);
    expect(await call('GET', '/reports')).toBe(200);
    expect(await call('POST', '/reports')).toBe(401);
  });

  it('a HEAD rule covers only HEAD, and a POST rule never covers GET or HEAD', async () => {
    const call = await start(
      [
        { match: '/reports', method: 'HEAD', featureFlag: 'reports' },
        { match: '/reports', method: 'POST', public: true },
      ],
      'public',
    );
    expect(await call('HEAD', '/reports', token)).toBe(403);
    expect(await call('GET', '/reports')).toBe(200);
    expect(await call('POST', '/reports')).toBe(201);
  });

  it('a GET rule is matched on the route, whatever case, slashes or escapes the client sends, for HEAD and GET', async () => {
    const call = await start([{ match: '/files/*', method: 'GET', featureFlag: 'reports' }], 'public');
    for (const path of ['/files/a', '/FILES/a', '/Files/a/', '//files/a', '/files//a', '/%66iles/a', '/files/%2e%2e', '/files/a%2Fb']) {
      for (const method of ['HEAD', 'GET'] as const) {
        const status = await call(method, path);
        // 404 when the router finds no route: no handler runs either way.
        expect([`${method} ${path}`, [401, 404].includes(status)]).toEqual([`${method} ${path}`, true]);
      }
    }
    expect(ran).toEqual([]);
  });
});
