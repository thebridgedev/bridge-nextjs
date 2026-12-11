import { BridgeBootstrap } from '@nebulr-group/bridge-nextjs';
import type { ReactNode } from 'react';

// Hosted mode: sign-in on the page Bridge hosts for the app, whose address comes from the issuer's metadata. Another
// Bridge app than the server's, so its session stays in the browser (serverSession={false}).
export default function HostedLayout({ children }: { children: ReactNode }) {
  return (
    <BridgeBootstrap issuer={process.env.NEXT_PUBLIC_HOSTED_ISSUER!} hosted={{}} auth={{ base: '/hosted/auth' }} rules={[]} serverSession={false}>
      <main>{children}</main>
    </BridgeBootstrap>
  );
}
