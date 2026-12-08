#!/usr/bin/env bash
# KryptOCR one-shot installer + launcher.
# Usage: ./start.sh [run.py flags]     (default: --tunnel)
#   ./start.sh                         install, build, run, public Cloudflare URL
#   ./start.sh --offline --tunnel      block external AI calls
#   ./start.sh --with-python-ocr       also install local Python OCR engines
#   ./start.sh --verify                run the 6-test suite and exit
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

log()  { printf '\033[1;36m[start]\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31m[start] ERROR:\033[0m %s\n' "$*" >&2; exit 1; }

command -v node    >/dev/null 2>&1 || fail "Node.js 20+ is required (https://nodejs.org)."
command -v npm     >/dev/null 2>&1 || fail "npm is required."
command -v python3 >/dev/null 2>&1 || fail "Python 3 is required."

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 20 ] || fail "Node.js 20+ required (found $(node -v))."

MARKER="node_modules/.start-ok"
if [ ! -f "$MARKER" ] || [ package.json -nt "$MARKER" ]; then
  [ -d node_modules ] && { log "Removing partial/old node_modules..."; rm -rf node_modules; }
  log "Installing Node dependencies (prebuilt binaries, no compiler needed)..."
  npm install --no-audit --no-fund --ignore-scripts || {
    log "Retrying with --legacy-peer-deps..."
    npm install --no-audit --no-fund --ignore-scripts --legacy-peer-deps
  }
  node scripts/check-native.cjs || fail "Native modules failed to load on Node $(node -v). Use Node.js 22 LTS."
  touch "$MARKER"
fi

log "Building frontend..."
npm run build

[ $# -eq 0 ] && set -- --tunnel
log "Launching: python3 run.py $*"
exec python3 run.py "$@"
