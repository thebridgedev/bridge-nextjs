// The README's app/layout.tsx, as written (no <Suspense> of the app's own), in the (main) route group: the hosted
// pages are another Bridge app with their own root layout. ReadyMark is the smoke test's.
import '@nebulr-group/bridge-nextjs/styles';
import { BridgeBootstrap } from '@nebulr-group/bridge-nextjs';
import { rules } from '../../rules';
import { ReadyMark } from '../ready-mark';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ReadyMark />
        <BridgeBootstrap issuer={process.env.NEXT_PUBLIC_BRIDGE_ISSUER!} rules={rules}>
          {children}
        </BridgeBootstrap>
      </body>
    </html>
  );
}
