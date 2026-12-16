// The README's protected page (app/account/page.tsx): a server component reads who is signed in. The components below
// it are the smoke test's.
import { FeatureFlag, ProfileName, SignOutButton } from '@nebulr-group/bridge-nextjs';
import { bridge } from '@nebulr-group/bridge-nextjs/server';
import { headers } from 'next/headers';

export default async function Account() {
  const actor = await bridge.require({ headers: await headers() }, { public: true });
  return (
    <>
      <h1 data-testid="account">
        Signed in as <ProfileName />
      </h1>
      <p data-testid="account-email">{actor?.email}</p>
      <FeatureFlag flagKey="beta-reports">
        <p>Beta reports</p>
      </FeatureFlag>
      <SignOutButton />
    </>
  );
}
