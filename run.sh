#!/usr/bin/env bash
# Alias launcher so users can run or double-click either ./run.sh or ./start.sh
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
exec "$SCRIPT_DIR/start.sh" "$@"
