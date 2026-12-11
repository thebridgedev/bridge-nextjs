#!/usr/bin/env bash
# Installs the package's dependencies for development and tests (no lockfile, as the other 1.0 packages).
#
# While @nebulr-group/bridge-react 1.0.0-alpha.0 is not on npm, give its packed tarball (never written into
# package.json, which keeps the plain version range):
#   BRIDGE_REACT=/path/to/nebulr-group-bridge-react-1.0.0-alpha.0.tgz bash scripts/install-package.sh
#   (default: vendor/nebulr-group-bridge-react-1.0.0-alpha.0.tgz when it is there)
# NEXT=15 installs Next.js 15 instead of the dev default (16), not saved.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/bridge-nextjs"
REACT_TGZ="${BRIDGE_REACT:-}"
[ -n "$REACT_TGZ" ] || { [ -f "$ROOT/vendor/nebulr-group-bridge-react-1.0.0-alpha.0.tgz" ] && REACT_TGZ="$ROOT/vendor/nebulr-group-bridge-react-1.0.0-alpha.0.tgz"; } || true
EXTRA=()
[ -n "$REACT_TGZ" ] && EXTRA+=("$(cd "$(dirname "$REACT_TGZ")" && pwd)/$(basename "$REACT_TGZ")")
[ -n "${NEXT:-}" ] && EXTRA+=("next@^${NEXT}.0.0")
if [ ${#EXTRA[@]} -gt 0 ]; then
  npm install --no-package-lock --no-audit --no-fund --no-save "${EXTRA[@]}"
else
  npm install --no-package-lock --no-audit --no-fund
fi
node -e 'const r=require("@nebulr-group/bridge-react/package.json"); const n=require("next/package.json"); console.log(`bridge-react ${r.version}, next ${n.version}`)'
