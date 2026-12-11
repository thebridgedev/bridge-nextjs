import { BridgeBootstrap } from '@nebulr-group/bridge-nextjs';
import type { ReactNode } from 'react';

// The issuer, as a real app reads it: NEXT_PUBLIC_BRIDGE_ISSUER, written into the page at build (consumer-app.sh points it at the fake Bridge).
export default function MainLayout({ children }: { children: ReactNode }) {
  return (
    <BridgeBootstrap issuer={process.env.NEXT_PUBLIC_BRIDGE_ISSUER!} rules={[{ match: '/', public: true }]}>
      <main>{children}</main>
    </BridgeBootstrap>
  );
}
