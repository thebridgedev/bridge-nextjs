import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `<BridgeBootstrap>` on the App Router: bridge-react's, with `location` and `navigate` from `next/navigation`. Rendered
 * on the server (a root layout is a server component that renders it): a page open to everyone renders; any other
 * page renders nothing there, and shows in the browser once the route rules allow it.
 */
const router = { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn() };
let pathname = '/';

vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(),
}));

const { BridgeBootstrap } = await import('../src/index.js');
const ISSUER = 'https://bridge.example.test/identity-access/apps/app-acme';

describe('<BridgeBootstrap> rendered on the server (App Router)', () => {
  beforeEach(() => {
    pathname = '/';
  });

  it('renders a page open to everyone, with the path the router gives', () => {
    pathname = '/pricing';
    const html = renderToString(
      <BridgeBootstrap issuer={ISSUER} rules={[{ match: '/pricing', public: true }]}>
        <h1>Pricing</h1>
      </BridgeBootstrap>,
    );
    expect(html).toContain('<h1>Pricing</h1>');
  });

  it('renders nothing of a protected page: it waits for the browser, which sends a signed-out visitor to sign-in', () => {
    pathname = '/account';
    const html = renderToString(
      <BridgeBootstrap issuer={ISSUER} rules={[{ match: '/', public: true }]}>
        <h1>Secret account page</h1>
      </BridgeBootstrap>,
    );
    expect(html).not.toContain('Secret account page');
  });

  it('a page a rule gates on a flag renders nothing on the server either', () => {
    pathname = '/reports';
    const html = renderToString(
      <BridgeBootstrap issuer={ISSUER} rules={[{ match: '/reports', featureFlag: 'reports' }]}>
        <h1>Reports</h1>
      </BridgeBootstrap>,
    );
    expect(html).not.toContain('Reports');
  });
});
