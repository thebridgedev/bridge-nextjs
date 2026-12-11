#!/usr/bin/env bash
# The app from the packed package (TBP-741, TBP-1190): packs bridge-nextjs, installs the tarball into a small
# create-next-app style app (App Router) on Next.js 15 or 16 with React 19, builds it with no server secret, checks
# the server refuses to start without the app key or the session secret, then starts it next to a fake Bridge and runs a browser smoke test
# against it (Chromium): sign-in page, a protected page sent to sign-in by the server session before it renders, one
# sign-in start per sign-in page view, hosted sign-in from the issuer's metadata,
# one auth-core, and the same answers from route handlers on Node and on the edge and from the middleware / proxy.
#
#   scripts/consumer-app.sh 15                     Next.js 15 (the oldest supported major)
#   scripts/consumer-app.sh 16                     Next.js 16 (the newest)
#
# FIXTURE=<dir>          the app to install into (default .github/fixtures/next-app)
# SMOKE_CONFIG=<file>    the Playwright config of its smoke test (default: the copied fixture's smoke/playwright.config.ts)
# PACKED=<tgz>           use this tarball instead of packing (CI packs once and passes it)
# BRIDGE_REACT=<spec>    install this bridge-react (an npm spec or a .tgz path), while 1.0.0-alpha.0 is not on npm
# NEXT_APP_WORKDIR=<dir> keep the app there (to look at it after a failure)
# APP_PORT, FAKE_BRIDGE_PORT  the ports (default 4310, 4799)
set -euo pipefail

NEXT="${1:?usage: scripts/consumer-app.sh <15|16>}"
case "$NEXT" in
  15|16) ;;
  *) echo "Next.js $NEXT is not a supported major (15 or 16)" >&2; exit 2 ;;
esac
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FIXTURE="$(cd "${FIXTURE:-$ROOT/.github/fixtures/next-app}" && pwd)"
APP_PORT="${APP_PORT:-4310}"
FAKE_BRIDGE_PORT="${FAKE_BRIDGE_PORT:-4799}"
export APP_PORT FAKE_BRIDGE_PORT
FAKE="http://localhost:$FAKE_BRIDGE_PORT"
[ -n "${BRIDGE_REACT:-}" ] || { [ -f "$ROOT/vendor/nebulr-group-bridge-react-1.0.0-alpha.0.tgz" ] && BRIDGE_REACT="$ROOT/vendor/nebulr-group-bridge-react-1.0.0-alpha.0.tgz"; } || true
case "${BRIDGE_REACT:-}" in *.tgz) BRIDGE_REACT="$(cd "$(dirname "$BRIDGE_REACT")" && pwd)/$(basename "$BRIDGE_REACT")" ;; esac

if [ -z "${PACKED:-}" ]; then
  echo "==> pack bridge-nextjs"
  (cd "$ROOT" && bash scripts/install-package.sh && npm run package)
  PACKED="$(ls -t "$ROOT"/nebulr-group-bridge-nextjs-*.tgz | head -1)"
fi
PACKED="$(cd "$(dirname "$PACKED")" && pwd)/$(basename "$PACKED")"

WORK="${NEXT_APP_WORKDIR:-$(mktemp -d)}"
pids=()
cleanup() { for p in ${pids[@]+"${pids[@]}"}; do pkill -P "$p" 2>/dev/null || true; kill "$p" 2>/dev/null || true; done; [ -n "${NEXT_APP_WORKDIR:-}" ] || rm -rf "$WORK"; }
trap cleanup EXIT
mkdir -p "$WORK"
tar --exclude=node_modules --exclude=.next -cf - -C "$FIXTURE" . | tar -xf - -C "$WORK"
cd "$WORK"
SMOKE_CONFIG="${SMOKE_CONFIG:-$WORK/smoke/playwright.config.ts}"

# Next.js 15 runs middleware.ts (edge); 16 renamed it proxy.ts (Node). The same bridgeMiddleware either way, over every
# page and route handler: it holds the server sign-in session.
if [ "$NEXT" = 15 ]; then
  printf "import { check } from './gate';\n\nexport function middleware(request: Request) {\n  return check(request);\n}\n\nexport const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] };\n" > middleware.ts
else
  printf "import { check } from './gate';\n\nexport function proxy(request: Request) {\n  return check(request);\n}\n\nexport const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] };\n" > proxy.ts
fi

echo "==> Next.js $NEXT: install the packed package"
# TypeScript 5: Next.js 15 refuses TypeScript 7.
npm install --no-audit --no-fund "next@^$NEXT" react@^19 react-dom@^19 @types/react@^19 @types/react-dom@^19 @types/node@^22 typescript@^5 @playwright/test@^1
npm install --no-audit --no-fund "$PACKED" ${BRIDGE_REACT:+"$BRIDGE_REACT"}
node -e 'const v=require("next/package.json").version; if (!v.startsWith(process.argv[1] + ".")) { console.error(`expected Next.js ${process.argv[1]}, got ${v}`); process.exit(1); } console.log(`Next.js ${v}, React ${require("react/package.json").version}`)' "$NEXT"

echo "==> one auth-core in the app"
copies="$(npm ls @nebulr-group/bridge-auth-core --all --parseable 2>/dev/null | xargs -I{} node -e 'console.log(require(process.argv[1] + "/package.json").version)' {} | sort -u)"
echo "auth-core installed: $copies"
[ "$(printf '%s\n' "$copies" | grep -c .)" = 1 ] || { echo "more than one auth-core version installed" >&2; npm ls @nebulr-group/bridge-auth-core --all >&2; exit 1; }
[ "$(npm ls @nebulr-group/bridge-auth-core --all --parseable 2>/dev/null | sort -u | grep -c .)" = 1 ] || { echo "auth-core installed in more than one place" >&2; npm ls @nebulr-group/bridge-auth-core --all >&2; exit 1; }

echo "==> Next.js $NEXT: build, with no Bridge secret in the environment (a build never needs the app key or session secret)"
env -u BRIDGE_APP_KEY -u BRIDGE_SESSION_SECRET -u BRIDGE_ISSUER NEXT_PUBLIC_BRIDGE_ISSUER="$FAKE/identity-access/apps/app-test" NEXT_PUBLIC_HOSTED_ISSUER="$FAKE/identity-access/apps/app-hosted" NEXT_TELEMETRY_DISABLED=1 npx next build

echo "==> start the fake Bridge"
node fake-bridge.mjs & pids+=($!)
for _ in $(seq 1 60); do curl -fs -o /dev/null "$FAKE/identity-access/apps/app-test/.well-known/openid-configuration" && break; sleep 0.5; done

# A session secret for this throwaway app only (the fake Bridge's tokens are worthless).
SESSION_SECRET="consumer-app-session-secret-for-the-smoke-test-only"
# TBP-1288, TBP-1190: the server refuses to START without the app key or the session secret (missing, or blank), with
# the message, and exits.
for how in key-missing key-blank secret-missing secret-blank; do
  echo "==> Next.js $NEXT: start with the ${how/-/ }: must refuse"
  log="$WORK/start-$how.log"
  case "$how" in
    key-missing) env -u BRIDGE_APP_KEY BRIDGE_SESSION_SECRET="$SESSION_SECRET" BRIDGE_ISSUER="$FAKE/identity-access/apps/app-test" NEXT_TELEMETRY_DISABLED=1 npx next start -H 127.0.0.1 -p "$APP_PORT" > "$log" 2>&1 & pid=$! ;;
    key-blank) BRIDGE_APP_KEY='   ' BRIDGE_SESSION_SECRET="$SESSION_SECRET" BRIDGE_ISSUER="$FAKE/identity-access/apps/app-test" NEXT_TELEMETRY_DISABLED=1 npx next start -H 127.0.0.1 -p "$APP_PORT" > "$log" 2>&1 & pid=$! ;;
    secret-missing) env -u BRIDGE_SESSION_SECRET BRIDGE_APP_KEY=test-app-key BRIDGE_ISSUER="$FAKE/identity-access/apps/app-test" NEXT_TELEMETRY_DISABLED=1 npx next start -H 127.0.0.1 -p "$APP_PORT" > "$log" 2>&1 & pid=$! ;;
    secret-blank) BRIDGE_SESSION_SECRET='  ' BRIDGE_APP_KEY=test-app-key BRIDGE_ISSUER="$FAKE/identity-access/apps/app-test" NEXT_TELEMETRY_DISABLED=1 npx next start -H 127.0.0.1 -p "$APP_PORT" > "$log" 2>&1 & pid=$! ;;
  esac
  stopped=no
  for _ in $(seq 1 60); do kill -0 "$pid" 2>/dev/null || { stopped=yes; break; }; sleep 0.5; done
  if [ "$stopped" = no ]; then kill "$pid" 2>/dev/null || true; cat "$log" >&2; echo "the server kept running ($how)" >&2; exit 1; fi
  code=0; wait "$pid" || code=$?
  [ "$code" != 0 ] || { cat "$log" >&2; echo "the server exited 0 ($how)" >&2; exit 1; }
  case "$how" in key-*) message='\[bridge\] bridge-nextjs has no app key' ;; *) message='\[bridge\] bridge-nextjs has no session secret' ;; esac
  grep -q "$message" "$log" || { cat "$log" >&2; echo "no message ($how)" >&2; exit 1; }
  echo "refused to start (exit $code) with the message"
done

echo "==> Next.js $NEXT: start the app with its app key and session secret"
BRIDGE_APP_KEY=test-app-key BRIDGE_SESSION_SECRET="$SESSION_SECRET" BRIDGE_ISSUER="$FAKE/identity-access/apps/app-test" NEXT_TELEMETRY_DISABLED=1 npx next start -H 127.0.0.1 -p "$APP_PORT" > "$WORK/server.log" 2>&1 & pids+=($!)
for _ in $(seq 1 60); do curl -fs -o /dev/null "http://127.0.0.1:$APP_PORT/" && break; sleep 0.5; done
curl -fsS -o /dev/null "http://127.0.0.1:$APP_PORT/" || { cat "$WORK/server.log" >&2; echo "the app did not start" >&2; exit 1; }

echo "==> Next.js $NEXT: smoke test"
npx playwright install chromium > /dev/null
# The browser opens the app on localhost: Next.js names a loopback address `localhost` in the URL the middleware sees,
# so a page on http://127.0.0.1 would be another site to the session.
APP_URL="http://localhost:$APP_PORT" npx playwright test --config "$SMOKE_CONFIG" || { tail -40 "$WORK/server.log" >&2; exit 1; }
if grep -q '\[bridge-auth-core\] Loaded' "$WORK/server.log"; then cat "$WORK/server.log" >&2; echo "the server loaded two copies of auth-core" >&2; exit 1; fi
echo "==> Next.js $NEXT: the app from the packed package OK"
