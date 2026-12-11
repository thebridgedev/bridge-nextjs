import { describe, expect, it } from 'vitest';
import { createBridgeServer } from '../../src/server/server.js';
import { withBridgeOn } from '../../src/server/bridge.js';
import { AUTH_CORE_VERSION, VERSION } from '../../src/version.js';
import { bridgeWith } from './routes.js';
import { createSignedIssuer } from './signed-issuer.js';
import { eventually } from './eventually.js';

type Sent = { path: string; key: string | null; bearer: boolean; client: string | null };

async function serverWatched() {
  const issuer = await createSignedIssuer();
  const sent: Sent[] = [];
  const watched = ((input: RequestInfo | URL, init?: RequestInit) => {
    const asked = new Request(input as RequestInfo, init);
    sent.push({ path: new URL(asked.url).pathname, key: asked.headers.get('x-api-key'), bearer: asked.headers.has('authorization'), client: asked.headers.get('bridge-client') });
    return issuer.fetch(input, init);
  }) as typeof fetch;
  const server = createBridgeServer({ issuer: issuer.issuer, appKey: 'app-key', fetch: watched, session: false });
  return { issuer, sent, server };
}

const expected = new RegExp(`^bridge-nextjs/${VERSION.replace(/\./g, '\\.')} auth-core/${AUTH_CORE_VERSION.replace(/\./g, '\\.')}$`);

/**
 * TBP-1257: a Next.js server on bridge-nextjs names bridge-nextjs, then auth-core, in Bridge-Client on every request to
 * Bridge that carries a credential (through auth-core's `packages`; the management client through this package's
 * wrapper), reads the revocation lanes with the app key only, and calls no report endpoint. In the browser the chain is
 * bridge-react's (see the README: bridge-react takes no outer package yet).
 */
export function packagesSeen(runtime: string): void {
  describe(`the package a Next.js server runs, ${runtime}`, () => {
    it('a real token through a withBridge route handler; Bridge-Client on every request with a credential', async () => {
      const { issuer, sent, server } = await serverWatched();
      try {
        const route = withBridgeOn(bridgeWith(server))(async (_request, { actor }) => Response.json({ kind: actor?.kind ?? null }));
        const token = await issuer.personToken();
        await eventually(async () => {
          const answer = await route(new Request('http://app.test/me', { headers: { authorization: `Bearer ${token}` } }), {});
          expect(answer.status).toBe(200);
          expect(await answer.json()).toEqual({ kind: 'person' });
        });
        const withCredential = () => sent.filter((each) => each.key !== null || each.bearer);
        await eventually(async () => expect(withCredential().some((each) => each.path.includes('/revocations/'))).toBe(true));
        for (const each of withCredential()) expect(each.client).toMatch(expected);
        expect(sent.filter((each) => each.path.includes('/revocations/') && each.key === null)).toEqual([]);
        expect(sent.filter((each) => each.path.endsWith('/packages-seen'))).toEqual([]);
        // Nothing without a credential names a package.
        for (const each of sent.filter((one) => one.key === null && !one.bearer)) expect(each.client).toBeNull();
      } finally {
        await server.close();
      }
    });

    it('the management client names bridge-nextjs and auth-core too', async () => {
      const { issuer, sent, server } = await serverWatched();
      try {
        issuer.answer('GET', '/accounts/workspaces', { body: { workspaces: [] } });
        const bridge = bridgeWith(server);
        await bridge.ready;
        await bridge.management.workspaces.list().catch(() => undefined);
        const calls = sent.filter((each) => each.path.includes('/accounts/') && each.key === 'app-key');
        expect(calls.length).toBeGreaterThan(0);
        for (const each of calls) expect(each.client).toMatch(expected);
      } finally {
        await server.close();
      }
    });
  });
}
