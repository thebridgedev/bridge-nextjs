#!/usr/bin/env bash
# The server sign-in session against Bridge's stage (TBP-1190): builds the demo on the "Port demos" app's issuer, then
# runs e2e/session-stage once per flow (embedded, then hosted with DEMO_HOSTED=true) on http://localhost:3001 with
# DEMO_SESSION_BASE=/auth (the app's return is /auth/callback). Not run in CI. Reads the app's settings from
# PORT_DEMOS (default ~/.config/bridge-server/port-demos) and prints none of them; the session secret is made per run.
#   bash scripts/stage-session.sh [embedded|hosted|both]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SETTINGS="${PORT_DEMOS:-$HOME/.config/bridge-server/port-demos}"
FLOWS="${1:-both}"; [ "$FLOWS" = both ] && FLOWS="embedded hosted"
set -a; . "$SETTINGS/secrets.env"; set +a
export DEMO_USER_PASSWORD_FILE="$SETTINGS/demo-user-password"
BRIDGE_APP_ID="$(node -e 'console.log(require(process.argv[1]).app.id)' "$SETTINGS/manifest.json")"
export BRIDGE_APP_ID
BRIDGE_SESSION_SECRET="$(openssl rand -base64 48)"
export BRIDGE_SESSION_SECRET
if lsof -iTCP:3001 -sTCP:LISTEN >/dev/null 2>&1; then echo "port 3001 is busy" >&2; exit 1; fi

echo "==> build the demo on the app's issuer"
(cd "$ROOT" && NEXT_PUBLIC_BRIDGE_ISSUER="$BRIDGE_ISSUER" bash scripts/build-demo.sh > /tmp/nextjs-session-stage-build.log 2>&1) || { tail -20 /tmp/nextjs-session-stage-build.log >&2; exit 1; }

pid=""
stop() { [ -z "$pid" ] || { pkill -P "$pid" 2>/dev/null || true; kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; }; pid=""; }
trap stop EXIT
code=0
for flow in $FLOWS; do
  echo "==> $flow"
  hosted=false; [ "$flow" = hosted ] && hosted=true
  (cd "$ROOT/demo" && DEMO_SESSION_BASE=/auth DEMO_HOSTED=$hosted NEXT_TELEMETRY_DISABLED=1 npx next start -p 3001 > "/tmp/nextjs-session-stage-$flow-server.log" 2>&1) & pid=$!
  for _ in $(seq 1 60); do curl -fs -o /dev/null -H 'accept: text/html' http://localhost:3001/ && break; sleep 0.5; done
  (cd "$ROOT/e2e" && STAGE_FLOW=$flow npx playwright test --config playwright.session-stage.config.ts) || code=1
  stop
done
exit $code
