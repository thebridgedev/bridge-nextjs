import { FeatureFlag, ProfileName, SignOutButton } from '@nebulr-group/bridge-nextjs';

export default function Account() {
  return (
    <>
      <h1 data-testid="account">
        Signed in as <ProfileName />
      </h1>
      <FeatureFlag flagKey="beta-reports">
        <p>Beta reports</p>
      </FeatureFlag>
      <SignOutButton />
    </>
  );
}
