import { BridgeBootstrap, ProfileMenu } from '@nebulr-group/bridge-nextjs';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { rules, sessionBase } from '../../rules';

// Read when a request comes, so one build runs as several demos (DEMO_HOSTED, DEMO_SESSION_BASE).
export const dynamic = 'force-dynamic';

// The same rules as the proxy. The server holds the sign-in session; the page gets 5-minute tokens from it.
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <BridgeBootstrap
      issuer={process.env.NEXT_PUBLIC_BRIDGE_ISSUER ?? process.env.BRIDGE_ISSUER!}
      rules={rules}
      serverSession={sessionBase()}
      {...(process.env.DEMO_HOSTED === 'true' ? { hosted: {} } : {})}
    >
      <header style={{ display: 'flex', gap: '1rem', alignItems: 'center', padding: '1rem' }}>
        <Link href="/">Home</Link>
        <Link href="/account">Account</Link>
        <Link href="/subscription">Subscription</Link>
        <span style={{ marginLeft: 'auto' }}>
          <ProfileMenu />
        </span>
      </header>
      <main style={{ padding: '1rem' }}>{children}</main>
    </BridgeBootstrap>
  );
}
