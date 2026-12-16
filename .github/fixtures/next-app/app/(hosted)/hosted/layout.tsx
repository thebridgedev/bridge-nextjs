import '@nebulr-group/bridge-nextjs/styles';
import { BridgeBootstrap } from '@nebulr-group/bridge-nextjs';
import { ReadyMark } from '../../ready-mark';

// Hosted mode: sign-in on the page Bridge hosts for the app, whose address comes from the issuer's metadata. Another
// Bridge app than the server's, so its session stays in the browser (serverSession={false}). Its own root layout, as
// the README's, with no <Suspense> of its own.
export default function HostedLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ReadyMark />
        <BridgeBootstrap issuer={process.env.NEXT_PUBLIC_HOSTED_ISSUER!} hosted={{}} auth={{ base: '/hosted/auth' }} rules={[]} serverSession={false}>
          <main>{children}</main>
        </BridgeBootstrap>
      </body>
    </html>
  );
}
