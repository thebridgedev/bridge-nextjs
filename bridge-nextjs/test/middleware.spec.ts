import { describe, expect, it } from 'vitest';
import { bridgeMiddlewareOn, withBridgeOn } from '../src/server/bridge.js';
import { bridgeFor } from './conformance/bridge-stand-in.js';
import { BACKEND_CREDENTIALS } from './conformance/backend-credentials.js';
import { bridgeWith } from './support/routes.js';

const row = BACKEND_CREDENTIALS[0]!;

describe('bridgeMiddleware', () => {
  // The API checks on their own (`session: false`); session mode is in session.spec.ts.
  const middleware = (options: Parameters<ReturnType<typeof bridgeMiddlewareOn>>[0]) => bridgeMiddlewareOn(bridgeWith(bridgeFor(row)))({ session: false, ...options });

  it('stops the start on bridge-nestjs\'s old keys, a GraphQL rule, or a rule without match', () => {
    expect(() => middleware({ rules: [{ path: '/x' } as never] })).toThrow(/old keys `path` \/ `privilege`/);
    expect(() => middleware({ rules: [{ match: '/x', graphqlField: 'q' } as never] })).toThrow(/GraphQL/);
    expect(() => middleware({ rules: [{} as never] })).toThrow(/needs `match`/);
    expect(() => middleware({ defaultAccess: 'open' as never })).toThrow(/defaultAccess/);
  });

  it('lets a request it allows go on (undefined), and answers a refusal itself', async () => {
    const run = middleware({ rules: [{ match: '/api/open', public: true }] });
    expect(await run(new Request('http://app.test/api/open'))).toBeUndefined();
    const refused = await run(new Request('http://app.test/api/other'));
    expect(refused?.status).toBe(401);
    expect(refused?.headers.get('www-authenticate')).toBe('Bearer');
  });

  it('matches the path NextRequest gives (nextUrl.pathname), ignoring case, slashes and escapes the client sent', async () => {
    const run = middleware({ rules: [{ match: '/api/open/**', public: true }] });
    for (const path of ['/API/Open/x', '/api//open/x/', '/api/%6Fpen/x']) expect(await run(new Request(`http://app.test${path}`)), path).toBeUndefined();
    const next = Object.assign(new Request('http://app.test/whatever'), { nextUrl: { pathname: '/api/open/y' } });
    expect(await run(next)).toBeUndefined();
  });

  it('a rule for GET covers HEAD: HEAD cannot pass a GET gate (Next.js answers HEAD with GET)', async () => {
    const run = middleware({ rules: [{ match: '/api/x', method: 'GET', featureFlag: 'nope' }, { match: '/api/x', public: true }] });
    const answer = await run(new Request('http://app.test/api/x', { method: 'HEAD', headers: { authorization: 'Bearer person-token' } }));
    expect(answer?.status).toBe(403);
  });

  it("defaultAccess: 'public' opens routes no rule mentions", async () => {
    const run = middleware({ defaultAccess: 'public' });
    expect(await run(new Request('http://app.test/api/anything'))).toBeUndefined();
  });

  it('an escaped slash cannot slip past a `*` rule: /files/a%2Fb is one segment, as Next.js routes it to /files/[name]', async () => {
    const run = middleware({ defaultAccess: 'public', rules: [{ match: '/files/*', featureFlag: 'reports' }] });
    // (`/files/%2e%2e` is not here: a Request's URL resolves it to `/`, which is where Next.js routes it too.)
    for (const path of ['/files/a%2Fb', '/files/a%2fb', '/FILES/a%2Fb/', '/files/%61', '/files/a']) {
      const answer = await run(new Request(`http://app.test${path}`));
      expect([path, answer?.status]).toEqual([path, 401]);
    }
    expect(await run(new Request('http://app.test/files/a/b'))).toBeUndefined();
  });
});

describe('withBridge on a route with a [name] segment', () => {
  it('checks the caller whatever the path holds: a route handler is not matched by path, so /files/a%2Fb cannot steer around it', async () => {
    const route = withBridgeOn(bridgeWith(bridgeFor(row)))(async () => Response.json({ ran: true }), { featureFlag: 'reports' });
    for (const path of ['/files/a%2Fb', '/files/%2e%2e', '/FILES/a']) {
      const answer = await route(new Request(`http://app.test${path}`), { params: Promise.resolve({ name: 'a/b' }) });
      expect([path, answer.status]).toEqual([path, 401]);
    }
  });
});
