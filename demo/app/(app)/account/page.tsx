import { FeatureFlag, ProfileName, SignOutButton } from '@nebulr-group/bridge-nextjs';
import { Reports } from './reports';

// A protected page: it shows in the browser once the person is signed in. Its data comes from a route handler.
export default function Account() {
  return (
    <>
      <h1>
        Signed in as <ProfileName />
      </h1>
      <FeatureFlag flagKey="reports" upgrade>
        <Reports />
      </FeatureFlag>
      <SignOutButton />
    </>
  );
}
