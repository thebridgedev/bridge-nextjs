import { BridgeBillingRoutes } from '@nebulr-group/bridge-nextjs';

// The plan, checkout, invoices and usage: every page under /subscription.
export default function Subscription() {
  return <BridgeBillingRoutes />;
}
