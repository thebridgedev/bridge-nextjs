#!/usr/bin/env bash
# The package on one Next.js major (TBP-825): installs Next.js 15 or 16 (not saved), then the type check, the unit
# tests (the 31 backend credentials rows on Node and in the edge runtime included) and the build.
#
#   scripts/test-next.sh 15     the oldest supported major
#   scripts/test-next.sh 16     the newest (the repo's own)
#
# BRIDGE_REACT=<tgz> as in scripts/install-package.sh, while bridge-react 1.0.0-alpha.0 is not on npm.
set -euo pipefail
NEXT="${1:?usage: scripts/test-next.sh <15|16>}"
case "$NEXT" in 15|16) ;; *) echo "Next.js $NEXT is not a supported major (15 or 16)" >&2; exit 2 ;; esac
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NEXT="$NEXT" bash "$ROOT/scripts/install-package.sh"
cd "$ROOT/bridge-nextjs"
node -e 'const v=require("next/package.json").version; if (!v.startsWith(process.argv[1] + ".")) { console.error(`expected Next.js ${process.argv[1]}, got ${v}`); process.exit(1); } console.log(`Next.js ${v}`)' "$NEXT"
npm test
npm run build
echo "==> Next.js $NEXT: check, unit tests and build OK"
