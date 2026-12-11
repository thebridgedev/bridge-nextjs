import { BridgeAuthRoutes } from '@nebulr-group/bridge-nextjs';

// Sign-in, sign-up, email links, profile, security, team, workspaces: every page under /auth.
export default function Auth() {
  return <BridgeAuthRoutes />;
}
