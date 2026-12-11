'use client';
/**
 * bridge-react's `<BridgeBootstrap>`, wired to the App Router: its `location` and `navigate` come from
 * `next/navigation`, so every navigation Bridge makes (to sign-in, back after it, to an email link's page) goes through
 * Next.js's router. Put it once in the root layout, around the app; its props are bridge-react's (the settings of
 * bridge-svelte's `bridgeBootstrap(config)`), and the one required one is the issuer.
 *
 * ```tsx
 * // app/layout.tsx (a server component)
 * import '@nebulr-group/bridge-nextjs/styles';
 * import { BridgeBootstrap } from '@nebulr-group/bridge-nextjs';
 *
 * export default function RootLayout({ children }: { children: React.ReactNode }) {
 *   return (
 *     <html lang="en">
 *       <body>
 *         <BridgeBootstrap issuer={process.env.NEXT_PUBLIC_BRIDGE_ISSUER!} rules={[{ match: '/', public: true }]}>
 *           {children}
 *         </BridgeBootstrap>
 *       </body>
 *     </html>
 *   );
 * }
 * ```
 *
 * On the server it renders a page open to everyone (a rule with `public: true`) and nothing of any other page: those
 * show in the browser once the route rules allow them, and a signed-out visitor is sent to sign-in.
 */
import { BridgeBootstrap as ReactBridgeBootstrap, type BridgeLocation } from '@nebulr-group/bridge-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useState, type ComponentProps } from 'react';
import { VERSION } from '../version.js';

/** bridge-react's props, without `location` and `navigate`: the App Router gives them. */
export type BridgeBootstrapProps = Omit<ComponentProps<typeof ReactBridgeBootstrap>, 'location' | 'navigate'>;

/** The query and fragment the browser shows; empty on the server, which has neither for a page it prerenders. */
function readAddress(): { search: string; hash: string } {
  if (typeof window === 'undefined') return { search: '', hash: '' };
  return { search: window.location.search, hash: window.location.hash };
}

/**
 * Follows the query through the App Router (`useSearchParams`), in its own Suspense boundary: a prerendered page has
 * no query on the server, and Next.js asks for the boundary so the rest of the page still prerenders.
 */
function QueryFollower({ onChange }: { onChange: (search: string) => void }) {
  const params = useSearchParams();
  const search = params === null ? '' : params.toString();
  useEffect(() => {
    onChange(search === '' ? '' : `?${search}`);
  }, [search, onChange]);
  return null;
}

/** What this package says it is in `Bridge-Client`: before bridge-react, which names itself, then auth-core (TBP-1257). */
const PACKAGE = { name: 'bridge-nextjs', version: VERSION } as const;

export function BridgeBootstrap({ children, packages, ...props }: BridgeBootstrapProps) {
  // Outermost first: a package an app builds on this one comes before bridge-nextjs.
  const named = useMemo(() => [...(packages ?? []).filter((each) => each.name !== PACKAGE.name), PACKAGE], [packages]);
  const pathname = usePathname() ?? '/';
  const router = useRouter();
  const [address, setAddress] = useState(readAddress);

  // The fragment is not the router's: read it after each navigation, and when only it changes.
  useEffect(() => {
    const follow = () => setAddress((was) => {
      const now = readAddress();
      return now.search === was.search && now.hash === was.hash ? was : now;
    });
    follow();
    window.addEventListener('hashchange', follow);
    window.addEventListener('popstate', follow);
    return () => {
      window.removeEventListener('hashchange', follow);
      window.removeEventListener('popstate', follow);
    };
  }, [pathname]);

  const onQuery = useCallback((search: string) => {
    setAddress((was) => (was.search === search ? was : { search, hash: typeof window === 'undefined' ? '' : window.location.hash }));
  }, []);

  const navigate = useCallback(
    (to: string, options: { replace?: boolean } = {}) => {
      const target = new URL(to, window.location.href);
      // Another site (Bridge's hosted page, a payment page): the browser goes there; the router only moves within the app.
      if (target.origin !== window.location.origin) {
        if (options.replace) window.location.replace(target.href);
        else window.location.assign(target.href);
        return;
      }
      const samePage = target.pathname === window.location.pathname;
      const path = `${target.pathname}${target.search}${target.hash}`;
      if (options.replace) router.replace(path);
      else router.push(path);
      // On the same page the router reports no new path, and never a new fragment: Bridge reads them right away. Another
      // page's address is read when the router has moved there (the pathname effect above).
      if (samePage) setAddress({ search: target.search, hash: target.hash });
    },
    [router],
  );

  const location: BridgeLocation = { pathname, search: address.search, hash: address.hash };

  return (
    <>
      <Suspense fallback={null}>
        <QueryFollower onChange={onQuery} />
      </Suspense>
      <ReactBridgeBootstrap {...props} packages={named} location={location} navigate={navigate}>
        {children}
      </ReactBridgeBootstrap>
    </>
  );
}
