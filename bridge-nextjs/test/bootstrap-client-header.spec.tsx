// @vitest-environment jsdom
import { createFakeIssuer } from '@nebulr-group/bridge-auth-core/testing';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { VERSION } from '../src/version.js';

/**
 * TBP-1257 in the browser: a Next.js page names bridge-nextjs, then bridge-react, then auth-core in Bridge-Client on
 * every request to Bridge with the person's token. The real `<BridgeBootstrap>` (bridge-react's client), against
 * auth-core's fake issuer.
 */
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const fake = createFakeIssuer({ origin: 'https://bridge.example.test', appId: 'app-next' });
const realFetch = globalThis.fetch;
// jsdom's AbortSignal is not Node's, which the fake issuer's Request takes: the timeout signal is left out here.
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => fake.fetch(input, init === undefined ? undefined : { ...init, signal: null })) as typeof fetch;
afterAll(() => {
  globalThis.fetch = realFetch;
});

const { BridgeBootstrap, getBridge } = await import('../src/index.js');

describe('Bridge-Client from a Next.js page', () => {
  it('bridge-nextjs/<version> bridge-react/<version> auth-core/<version>, on every request with the token', async () => {
    fake.addPerson({ email: 'alice@acme.test', password: 'a long enough password 1', workspaces: [{ id: 'ws-1', name: 'Acme', role: 'OWNER' }] });
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <BridgeBootstrap issuer={fake.issuer} rules={[{ match: '/', public: true }]} live={false} serverSession={false}>
          <p>home</p>
        </BridgeBootstrap>,
      );
    });
    const client = getBridge();
    await client.ready;
    await client.signIn.start({ email: 'alice@acme.test', password: 'a long enough password 1' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const withToken = fake.requests.filter((each) => each.headers['authorization'] !== undefined);
    expect(withToken.length).toBeGreaterThan(0);
    const version = VERSION.replace(/\./g, '\\.');
    for (const each of withToken) expect(each.headers['bridge-client']).toMatch(new RegExp(`^bridge-nextjs/${version} bridge-react/\\S+ auth-core/\\S+$`));
    await act(async () => root.unmount());
  });
});
