import { BridgeBootstrap, ProfileMenu } from '@nebulr-group/bridge-nextjs';
import Link from 'next/link';
import type { ReactNode } from 'react';

// One place for who may see which page: `/` is open to everyone; every other page needs a signed-in person.
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <BridgeBootstrap issuer={process.env.NEXT_PUBLIC_BRIDGE_ISSUER!} rules={[{ match: '/', public: true }]}>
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
