#!/usr/bin/env bash
# Builds the sample app (demo/) on the packed package, as an app installs it. No server secret is needed to build.
# BRIDGE_REACT=<tgz> as in scripts/install-package.sh, while bridge-react 1.0.0-alpha.0 is not on npm.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
[ -n "${BRIDGE_REACT:-}" ] || { [ -f "$ROOT/vendor/nebulr-group-bridge-react-1.0.0-alpha.0.tgz" ] && BRIDGE_REACT="$ROOT/vendor/nebulr-group-bridge-react-1.0.0-alpha.0.tgz"; } || true
cd "$ROOT"
bash scripts/install-package.sh
rm -f nebulr-group-bridge-nextjs-*.tgz
npm run package
cd demo
npm install --no-package-lock --no-audit --no-fund ${BRIDGE_REACT:+--no-save "$BRIDGE_REACT"}
npm install --no-package-lock --no-audit --no-fund --no-save ../nebulr-group-bridge-nextjs-1.0.0-alpha.0.tgz ${BRIDGE_REACT:+"$BRIDGE_REACT"}
NEXT_PUBLIC_BRIDGE_ISSUER="${NEXT_PUBLIC_BRIDGE_ISSUER:-https://api.thebridge.dev/identity-access/apps/demo}" npx next build
