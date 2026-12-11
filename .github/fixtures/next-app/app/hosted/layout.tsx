import { BridgeBootstrap } from '@nebulr-group/bridge-nextjs';
import type { ReactNode } from 'react';

// Hosted mode: sign-in on the page Bridge hosts for the app, whose address comes from the issuer's metadata.
export default function HostedLayout({ children }: { children: ReactNode }) {
  return (
    <BridgeBootstrap issuer={process.env.NEXT_PUBLIC_HOSTED_ISSUER!} hosted={{}} auth={{ base: '/hosted/auth' }} rules={[]}>
      <main>{children}</main>
    </BridgeBootstrap>
  );
}
