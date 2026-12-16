#!/usr/bin/env bash
# The app from the packed package (TBP-741, TBP-1190, TBP-1341): makes a fresh app with the framework's own starter
# (create-next-app@15 or @16, never @latest, run without prompts, with what that starter turns on: cacheComponents on
# 16.5), packs bridge-nextjs and installs the tarball, adds the files the README tells a developer to add (rules.ts,
# app/layout.tsx with <BridgeBootstrap>, the auth routes page, a protected page, proxy.ts or middleware.ts,
# instrumentation.ts), builds it with no server secret, checks the server refuses to start without the app key or the
# session secret, then starts it next to a fake Bridge and runs a browser smoke test against it (Chromium): sign-in
# page, a protected page sent to sign-in by the server session before it renders, one sign-in start per sign-in page
# view, hosted sign-in from the issuer's metadata, one auth-core, and the same answers from route handlers on Node and
# on the edge and from the middleware / proxy.
#
#   scripts/consumer-app.sh 15                      Next.js 15 (the oldest supported major)
#   scripts/consumer-app.sh 16                      Next.js 16 (the newest), as its starter makes it (cacheComponents on)
#   CACHE_COMPONENTS=off scripts/consumer-app.sh 16 Next.js 16 with cacheComponents turned off in next.config
#
# FIXTURE=<dir>          the README's files and the smoke test's, copied over the starter (default .github/fixtures/next-app)
# SMOKE_CONFIG=<file>    the Playwright config of its smoke test (default: the copied smoke/playwright.config.ts)
# CACHE_COMPONENTS=<on|off>  set cacheComponents in next.config (default: leave the starter's setting)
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
CACHE_COMPONENTS="${CACHE_COMPONENTS:-}"
case "$CACHE_COMPONENTS" in
  ''|on|off) ;;
  *) echo "CACHE_COMPONENTS is on, off or unset (the starter's), not $CACHE_COMPONENTS" >&2; exit 2 ;;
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

# The framework's own starter, pinned to the major, with its defaults (--yes) and no prompts: App Router, TypeScript,
# npm, no git. A failure (a hiccup at npm) is retried once; a second failure stops the run.
echo "==> Next.js $NEXT: create-next-app@$NEXT"
create() {
  rm -rf "$WORK/app"
  (cd "$WORK" && CI=1 NEXT_TELEMETRY_DISABLED=1 npx --yes "create-next-app@$NEXT" app --yes --ts --app --use-npm --disable-git > "$WORK/create.log" 2>&1)
}
if ! create; then
  tail -20 "$WORK/create.log" >&2
  echo "create-next-app@$NEXT failed; trying once more in 10 s" >&2
  sleep 10
  create || { tail -40 "$WORK/create.log" >&2; echo "create-next-app@$NEXT failed twice" >&2; exit 1; }
fi
cd "$WORK/app"

# The README's files over the starter's: its root layout (with <BridgeBootstrap>) lives in the (main) route group, next
# to the hosted pages' own root layout, so the starter's app/layout.tsx and home page go. The smoke test and the fake
# Bridge come along, kept out of the app's type check.
rm -f app/layout.tsx app/page.tsx
tar --exclude=node_modules --exclude=.next --exclude=middleware.ts --exclude=proxy.ts -cf - -C "$FIXTURE" . | tar -xf - -C .
# Next.js 15 runs middleware.ts (edge); 16 renamed it proxy.ts (Node). The same bridgeMiddleware either way, over every
# page and route handler: it holds the server sign-in session.
if [ "$NEXT" = 15 ]; then cp "$FIXTURE/middleware.ts" middleware.ts; else cp "$FIXTURE/proxy.ts" proxy.ts; fi
node -e '
const fs = require("fs");
const t = JSON.parse(fs.readFileSync("tsconfig.json", "utf8"));
t.exclude = [...new Set([...(t.exclude ?? []), "node_modules", "smoke"])];
fs.writeFileSync("tsconfig.json", JSON.stringify(t, null, 2) + "\n");'
# ESLint (Next.js 15 runs it in `next build`) leaves the smoke test and the fake Bridge alone.
if [ -f eslint.config.mjs ]; then
  node -e '
const fs = require("fs");
const s = fs.readFileSync(process.argv[1], "utf8");
if (!s.includes("\"smoke/**\"")) fs.writeFileSync(process.argv[1], s.replace(/globalIgnores\(\[|ignores:\s*\[/, (m) => m + "\"smoke/**\", \"fake-bridge.mjs\", "));' eslint.config.mjs
fi

# cacheComponents: the starter's own setting, or the one asked for.
config="$(ls next.config.* | head -1)"
if [ -n "$CACHE_COMPONENTS" ]; then
  node -e '
const fs = require("fs");
const [file, want] = [process.argv[1], process.argv[2] === "on"];
let s = fs.readFileSync(file, "utf8");
if (/cacheComponents\s*:/.test(s)) s = s.replace(/cacheComponents\s*:\s*(true|false)/, `cacheComponents: ${want}`);
else s = s.replace(/(const nextConfig[^=]*=\s*\{)/, `$1\n  cacheComponents: ${want},`);
// partialPrefetching (on in the 16.5 starter) needs cacheComponents: off turns it off too, as a developer has to.
if (!want) s = s.replace(/partialPrefetching\s*:\s*true/, "partialPrefetching: false");
if (!new RegExp(`cacheComponents: ${want}`).test(s)) { console.error(`could not set cacheComponents in ${file}`); process.exit(1); }
fs.writeFileSync(file, s);' "$config" "$CACHE_COMPONENTS"
fi
echo "--- $config"; cat "$config"; echo "---"
if grep -Eq 'cacheComponents:[[:space:]]*true' "$config"; then
  echo "cacheComponents: on"
  # Next.js refuses route segment config (`runtime`) with cacheComponents, so there is no edge route handler then: the
  # /api/edge routes run on Node, and the edge runtime is tested on 15 and on 16 with cacheComponents off.
  find app/api -name 'route.ts' -exec sed -i.orig '/^export const runtime = /d' {} \; -exec rm -f {}.orig \;
else
  echo "cacheComponents: off"
fi
if [ "$NEXT" = 16 ] && [ -z "$CACHE_COMPONENTS" ] && ! grep -Eq 'cacheComponents:[[:space:]]*true' "$config"; then
  echo "::warning::create-next-app@16 no longer turns cacheComponents on: this run tests it off only"
fi

echo "==> Next.js $NEXT: install the packed package"
npm install --no-audit --no-fund "$PACKED" ${BRIDGE_REACT:+"$BRIDGE_REACT"} @playwright/test@^1
node -e 'const v=require("next/package.json").version; if (!v.startsWith(process.argv[1] + ".")) { console.error(`expected Next.js ${process.argv[1]}, got ${v}`); process.exit(1); } console.log(`Next.js ${v}, React ${require("react/package.json").version}`)' "$NEXT"

echo "==> one auth-core in the app"
copies="$(npm ls @nebulr-group/bridge-auth-core --all --parseable 2>/dev/null | xargs -I{} node -e 'console.log(require(process.argv[1] + "/package.json").version)' {} | sort -u)"
echo "auth-core installed: $copies"
[ "$(printf '%s\n' "$copies" | grep -c .)" = 1 ] || { echo "more than one auth-core version installed" >&2; npm ls @nebulr-group/bridge-auth-core --all >&2; exit 1; }
[ "$(npm ls @nebulr-group/bridge-auth-core --all --parseable 2>/dev/null | sort -u | grep -c .)" = 1 ] || { echo "auth-core installed in more than one place" >&2; npm ls @nebulr-group/bridge-auth-core --all >&2; exit 1; }

echo "==> Next.js $NEXT: build, with no Bridge secret in the environment (a build never needs the app key or session secret)"
env -u BRIDGE_APP_KEY -u BRIDGE_SESSION_SECRET -u BRIDGE_ISSUER NEXT_PUBLIC_BRIDGE_ISSUER="$FAKE/identity-access/apps/app-test" NEXT_PUBLIC_HOSTED_ISSUER="$FAKE/identity-access/apps/app-hosted" NEXT_TELEMETRY_DISABLED=1 npx next build

echo "==> start the fake Bridge"
node fake-bridge.mjs > "$WORK/fake-bridge.log" 2>&1 & pids+=($!)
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
SMOKE_CONFIG="${SMOKE_CONFIG:-$WORK/app/smoke/playwright.config.ts}"
# The browser opens the app on localhost: Next.js names a loopback address `localhost` in the URL the middleware sees,
# so a page on http://127.0.0.1 would be another site to the session.
APP_URL="http://localhost:$APP_PORT" npx playwright test --config "$SMOKE_CONFIG" || { tail -40 "$WORK/server.log" >&2; exit 1; }
if grep -q '\[bridge-auth-core\] Loaded' "$WORK/server.log"; then cat "$WORK/server.log" >&2; echo "the server loaded two copies of auth-core" >&2; exit 1; fi
echo "==> Next.js $NEXT: the app from the packed package OK"
