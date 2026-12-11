// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * The wiring itself, in a browser: `<BridgeBootstrap>` hands bridge-react the App Router's location (path from
 * `usePathname`, the query, the fragment) and a `navigate` that moves through `router.push` / `router.replace`, and
 * sends the browser itself to another site (Bridge's hosted page, a payment page).
 */
const router = { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn() };
let pathname = '/account';
const seen: { location?: { pathname: string; search: string; hash: string }; navigate?: (to: string, options?: { replace?: boolean }) => void; issuer?: string }[] = [];

vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

vi.mock('@nebulr-group/bridge-react', async (original) => ({
  ...(await original<object>()),
  BridgeBootstrap: (props: { children?: unknown; location?: never; navigate?: never; issuer?: string }) => {
    seen.push({ location: props.location, navigate: props.navigate, issuer: props.issuer });
    return props.children ?? null;
  },
}));

const { BridgeBootstrap } = await import('../src/index.js');

async function mount() {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <BridgeBootstrap issuer="https://bridge.example.test/identity-access/apps/app-acme">
        <p>page</p>
      </BridgeBootstrap>,
    );
  });
  return { host, unmount: () => act(() => root.unmount()) };
}

describe('<BridgeBootstrap> wired to next/navigation', () => {
  afterEach(() => {
    seen.length = 0;
    router.push.mockReset();
    router.replace.mockReset();
    window.history.replaceState(null, '', '/');
  });

  it('gives bridge-react the settings, and the address: the router\'s path, the query and the fragment', async () => {
    window.history.replaceState(null, '', '/account?tab=keys#bridge=1');
    pathname = '/account';
    const { host, unmount } = await mount();
    expect(host.textContent).toBe('page');
    const last = seen.at(-1)!;
    expect(last.issuer).toBe('https://bridge.example.test/identity-access/apps/app-acme');
    expect(last.location).toEqual({ pathname: '/account', search: '?tab=keys', hash: '#bridge=1' });
    await unmount();
  });

  it('moves within the app through the App Router (push, or replace)', async () => {
    window.history.replaceState(null, '', '/account');
    const { unmount } = await mount();
    const navigate = seen.at(-1)!.navigate!;
    act(() => navigate('/auth/sign-in?redirect=%2Faccount'));
    expect(router.push).toHaveBeenCalledWith('/auth/sign-in?redirect=%2Faccount');
    act(() => navigate('/account', { replace: true }));
    expect(router.replace).toHaveBeenCalledWith('/account');
    await unmount();
  });

  it('on the same page, a new query or fragment reaches bridge-react at once', async () => {
    window.history.replaceState(null, '', '/account');
    pathname = '/account';
    const { unmount } = await mount();
    act(() => seen.at(-1)!.navigate!('/account#done', { replace: true }));
    expect(seen.at(-1)!.location).toEqual({ pathname: '/account', search: '', hash: '#done' });
    await unmount();
  });

  it('sends the browser itself to another site (the router only moves within the app)', async () => {
    const assign = vi.fn();
    const was = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...was, href: was.href, origin: was.origin, pathname: was.pathname, search: '', hash: '', assign, replace: vi.fn() } });
    try {
      const { unmount } = await mount();
      act(() => seen.at(-1)!.navigate!('https://bridge.example.test/sign-in/app-acme/?request=r1'));
      expect(assign).toHaveBeenCalledWith('https://bridge.example.test/sign-in/app-acme/?request=r1');
      expect(router.push).not.toHaveBeenCalled();
      await unmount();
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: was });
    }
  });
});
