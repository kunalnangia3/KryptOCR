#!/usr/bin/env bash
# KryptOCR one-shot installer + Cloudflare Quick Tunnel launcher (macOS & Linux).
# Usage: ./start.sh [run.py flags]     (default: --tunnel, plus --open when GUI desktop detected)
#   ./start.sh                         install, build, run locally + public Cloudflare URL
#   ./start.sh --no-tunnel             localhost only (no public tunnel)
#   ./start.sh --offline               block external AI calls & disable tunnel
#   ./start.sh --with-python-ocr       also install local Python OCR engines (:8001)
#   ./start.sh --verify                run the 6-test suite and exit
set -euo pipefail
cd "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

log()  { printf '\033[1;36m[start]\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31m[start] ERROR:\033[0m %s\n' "$*" >&2; exit 1; }

command -v node    >/dev/null 2>&1 || fail "Node.js 20+ is required (https://nodejs.org)."
command -v npm     >/dev/null 2>&1 || fail "npm is required."
command -v python3 >/dev/null 2>&1 || fail "Python 3 is required."

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 20 ] || fail "Node.js 20+ required (found $(node -v))."

if [ ! -f .env ] && [ -f .env.example ]; then
  cp .env.example .env
  log "Created .env from .env.example defaults"
fi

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

if [ $# -eq 0 ]; then
  if [ "$(uname -s)" = "Darwin" ] || [ -n "${DISPLAY:-}" ] || [ -n "${WAYLAND_DISPLAY:-}" ]; then
    set -- --tunnel --open
  else
    set -- --tunnel
  fi
fi

log "Launching: python3 run.py $*"
exec python3 run.py "$@"
