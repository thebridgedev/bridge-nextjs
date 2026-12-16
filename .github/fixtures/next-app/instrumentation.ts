// The README's instrumentation.ts: the server refuses to start without BRIDGE_APP_KEY or BRIDGE_SESSION_SECRET (never at
// `next build`); consumer-app.sh starts it without each.
export { register } from '@nebulr-group/bridge-nextjs/server';
