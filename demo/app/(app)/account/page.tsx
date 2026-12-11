import { FeatureFlag, SignOutButton } from '@nebulr-group/bridge-nextjs';
import { bridge } from '@nebulr-group/bridge-nextjs/server';
import { headers } from 'next/headers';
import { Reports } from './reports';

// A protected page, rendered on the server for the signed-in person: the proxy sent anyone else to sign-in before it
// rendered, and passed the person's token on. Who it is comes only from the verified token.
export default async function Account() {
  const actor = await bridge.require({ headers: await headers() }, { public: true });
  return (
    <>
      <h1 data-testid="account-email">Signed in as {actor?.email ?? 'nobody'}</h1>
      <p data-testid="account-workspace">Workspace: {actor?.workspaceId ?? 'none'}</p>
      <FeatureFlag flagKey="reports" upgrade>
        <Reports />
      </FeatureFlag>
      <SignOutButton />
    </>
  );
}
