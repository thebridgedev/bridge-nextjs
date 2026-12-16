import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `<BridgeBootstrap>` on the App Router: bridge-react's, with `location` and `navigate` from `next/navigation`. Rendered
 * on the server (a root layout is a server component that renders it): a page open to everyone renders; any other
 * page renders nothing there, and shows in the browser once the route rules allow it.
 */
const router = { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn() };
let pathname = '/';
// A prerender that holds the path back, as Next.js does for a dynamic route under cacheComponents: the hook suspends.
let pathHeldBack = false;
const never = new Promise<never>(() => {});

vi.mock('next/navigation', () => ({
  usePathname: () => {
    if (pathHeldBack) throw never;
    return pathname;
  },
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(),
}));

const { BridgeBootstrap } = await import('../src/index.js');
const ISSUER = 'https://bridge.example.test/identity-access/apps/app-acme';

describe('<BridgeBootstrap> rendered on the server (App Router)', () => {
  beforeEach(() => {
    pathname = '/';
    pathHeldBack = false;
  });

  // TBP-1340: a fresh Next.js 16.5 app (cacheComponents on) failed `next build` on /auth/[[...path]], "usePathname() in
  // a Client Component outside of <Suspense>". The path is read inside the package's own boundary, so the layout around
  // it still renders and the app needs no <Suspense> of its own.
  it('reads the path inside its own Suspense boundary: a prerender that holds the path back keeps the layout around it', () => {
    pathHeldBack = true;
    const html = renderToString(
      <main>
        <h1>Layout</h1>
        <BridgeBootstrap issuer={ISSUER} rules={[{ match: '/', public: true }]}>
          <p>Sign-in page</p>
        </BridgeBootstrap>
      </main>,
    );
    expect(html).toContain('<h1>Layout</h1>');
    expect(html).not.toContain('Sign-in page');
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

  it('in server session mode (the default) renders a protected page: bridgeMiddleware decided it by the same rules first', () => {
    pathname = '/account';
    const html = renderToString(
      <BridgeBootstrap issuer={ISSUER} rules={[{ match: '/', public: true }]}>
        <h1>Account page</h1>
      </BridgeBootstrap>,
    );
    expect(html).toContain('<h1>Account page</h1>');
  });

  it('with serverSession={false} renders nothing of a protected page: it waits for the browser, which sends a signed-out visitor to sign-in', () => {
    pathname = '/account';
    const html = renderToString(
      <BridgeBootstrap issuer={ISSUER} rules={[{ match: '/', public: true }]} serverSession={false}>
        <h1>Secret account page</h1>
      </BridgeBootstrap>,
    );
    expect(html).not.toContain('Secret account page');
  });

  it('with serverSession={false} a page a rule gates on a flag renders nothing on the server either', () => {
    pathname = '/reports';
    const html = renderToString(
      <BridgeBootstrap issuer={ISSUER} rules={[{ match: '/reports', featureFlag: 'reports' }]} serverSession={false}>
        <h1>Reports</h1>
      </BridgeBootstrap>,
    );
    expect(html).not.toContain('Reports');
  });
});
