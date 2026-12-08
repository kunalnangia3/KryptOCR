# PROMPT FOR GEMINI — apply the KryptOCR Autocapture install/run fixes

You are a senior full-stack engineer. I am giving you the source of a project called **kryptocr-autocapture** (Node/TypeScript + Express + Vite/React frontend, `better-sqlite3`, `sharp`, a Python launcher `run.py`, optional Python OCR sidecar). It is run locally on **Windows 11 (PowerShell), Node.js 24, Python 3.14**, and also needs to keep working on Linux/macOS.

As received, it fails to install and run. Apply **exactly** the fixes below to the project files I provide. Do not refactor, rename, reformat, upgrade other dependencies, or change application behaviour beyond what is listed.

## Bugs found, with root causes

1. **`npm install` fails with ERESOLVE** — `package.json` pins `esbuild ^0.25.0`, but Vite 8 declares a peer range of `^0.27.0 || ^0.28.0`. Fix: bump esbuild to `^0.28.0`. Do NOT "fix" this with `--legacy-peer-deps` / `--force`.
2. **Vite warning** — `vite.config.ts` uses `__dirname`, unsupported by Vite's `configLoader: 'native'`. Fix: use `import.meta.dirname`.
3. **Wrong Cloudflare tunnel URL printed** — in `run.py`, the tunnel monitor prints any token containing `.trycloudflare.com`, so it announced cloudflared's own startup line `https://api.trycloudflare.com/tunnel` as the public URL. Fix: match only `https://<random>.trycloudflare.com` (negative lookahead excluding `api.`), announce once, and write cloudflared's raw output to `.cache/cloudflared.log` so failures are diagnosable.
4. **`run.py` cannot run npm on Windows** — `subprocess` cannot launch bare `npm` there (it is `npm.cmd`). Fix: `NPM = "npm.cmd" if os.name == "nt" else "npm"` and use it in both `run_step` calls.
5. **`run.py` Python OCR venv path is POSIX-only** — Windows venvs use `Scripts\python.exe` / `Scripts\pip.exe`, not `bin/python`. Fix: choose `Scripts`/`bin` and the `.exe` suffix by `os.name`.
6. **`npm install` fails on Windows with `node-gyp rebuild` / "Could not find any Visual Studio installation"** — `better-sqlite3` 13.x already ships prebuilt binaries inside the package (`prebuilds/win32-x64.node`, `package.json` has `gypfile: false`, engines `node >=22`), yet npm still tries to compile it. A compiler is not needed. Fix: add a project `.npmrc` with `ignore-scripts=true` and install with `--ignore-scripts` (explicit `npm run <script>` is unaffected), then verify the native modules load via `scripts/check-native.cjs`.
7. **Launcher skipped installs after a failed install** — a "reinstall only if `package.json` is newer than `node_modules`" check treats a half-installed `node_modules` as good. Fix: write a marker file `node_modules/.start-ok` only after a successful install **and** a passing native-module check; if the marker is missing, delete `node_modules` and reinstall.
8. **No single-command install-and-run** — add `start.sh` (Linux/macOS), `start.ps1` and `start.bat` (Windows). `start.bat` calls `start.ps1` with `-ExecutionPolicy Bypass` so users do not hit "running scripts is disabled". `start.ps1` sets `PYTHONUTF8=1`, uses `npm.cmd` (not `npm.ps1`), and skips the Microsoft Store `python` stub by requiring `python --version` to exit 0 (falls back to `py`).

## A. Modified files — apply these unified diffs

### `package.json`

````diff
--- a/package.json
+++ b/package.json
@@ -36,7 +36,7 @@
     "@types/react": "^19.3.0",
     "@types/react-dom": "^19.3.0",
     "autoprefixer": "^10.4.21",
-    "esbuild": "^0.25.0",
+    "esbuild": "^0.28.0",
     "tailwindcss": "^4.3.3",
     "tsx": "^4.21.0",
     "typescript": "^7.0.2",
````

### `vite.config.ts`

````diff
--- a/vite.config.ts
+++ b/vite.config.ts
@@ -19,8 +19,8 @@
           if (error) {
             return;
           }
-          const distDir = path.resolve(__dirname, 'dist');
-          const srcAssets = path.resolve(__dirname, 'src/assets');
+          const distDir = path.resolve(import.meta.dirname, 'dist');
+          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
           const distAssets = path.resolve(distDir, 'src/assets');
           if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
             fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
@@ -30,7 +30,7 @@
     ],
     resolve: {
       alias: {
-        '@': path.resolve(__dirname, '.'),
+        '@': path.resolve(import.meta.dirname, '.'),
       },
     },
     server: {
````

### `run.py`

````diff
--- a/run.py
+++ b/run.py
@@ -17,6 +17,7 @@
 import json
 import os
 import platform
+import re
 import shutil
 import signal
 import subprocess
@@ -32,6 +33,7 @@
 SIDECAR_DIR = ROOT / ".ocr_sidecar"
 CACHE_DIR = ROOT / ".cache"
 SIDE_CAR_PORT = 8001
+NPM = "npm.cmd" if os.name == "nt" else "npm"
 
 SIDE_CAR_SERVER_CODE = '''
 import importlib.util
@@ -222,10 +224,10 @@
         raise RuntimeError("Node.js and npm are required to start the platform.")
     if not (ROOT / "node_modules").exists():
         log("node_modules not found — installing dependencies automatically...")
-        run_step(["npm", "install"])
+        run_step([NPM, "install"])
     if rebuild or not (ROOT / "dist" / "index.html").exists():
         log("Building production frontend bundle (dist/)...")
-        run_step(["npm", "run", "build"])
+        run_step([NPM, "run", "build"])
 
 
 def setup_python_ocr_sidecar(env: dict[str, str], include_all_engines: bool = False) -> subprocess.Popen | None:
@@ -248,8 +250,10 @@
             env[key] = sidecar_url
 
     venv_dir = SIDECAR_DIR / ".venv"
-    py_bin = venv_dir / "bin" / "python"
-    pip_bin = venv_dir / "bin" / "pip"
+    bin_dir = "Scripts" if os.name == "nt" else "bin"
+    exe = ".exe" if os.name == "nt" else ""
+    py_bin = venv_dir / bin_dir / f"python{exe}"
+    pip_bin = venv_dir / bin_dir / f"pip{exe}"
     if not py_bin.exists():
         log("Creating Python OCR sidecar virtual environment (.ocr_sidecar/.venv)...")
         try:
@@ -335,17 +339,23 @@
         start_new_session=(os.name != "nt"),
     )
 
+    url_pattern = re.compile(r"https://(?!api\.)[a-z0-9-]+\.trycloudflare\.com")
+    log_path = CACHE_DIR / "cloudflared.log"
+
     def monitor_tunnel(p: subprocess.Popen):
         if not p.stdout:
             return
-        for line in p.stdout:
-            if ".trycloudflare.com" in line:
-                for token in line.split():
-                    if "https://" in token and ".trycloudflare.com" in token:
-                        clean_url = token.strip()
-                        print("\n" + "=" * 70, flush=True)
-                        print(f"🚀 KRYPTOCR CLOUDFLARE PUBLIC TUNNEL ACTIVE: {clean_url}", flush=True)
-                        print("=" * 70 + "\n", flush=True)
+        announced = False
+        with open(log_path, "w", encoding="utf-8") as fh:
+            for line in p.stdout:
+                fh.write(line)
+                fh.flush()
+                match = url_pattern.search(line)
+                if match and not announced:
+                    announced = True
+                    print("\n" + "=" * 70, flush=True)
+                    print(f"KRYPTOCR CLOUDFLARE PUBLIC TUNNEL ACTIVE: {match.group(0)}", flush=True)
+                    print("=" * 70 + "\n", flush=True)
 
     threading.Thread(target=monitor_tunnel, args=(proc,), daemon=True).start()
     return proc
````

## B. New files — create each with exactly this content

Line endings: `start.ps1` and `start.bat` MUST use CRLF; `start.sh` MUST use LF and be executable (`chmod +x start.sh run.py`).

### `.npmrc`

````ini
# better-sqlite3 13 and sharp ship prebuilt binaries; skipping lifecycle scripts avoids
# a needless node-gyp compile (which requires Visual Studio on Windows).
# `npm run <script>` is unaffected.
ignore-scripts=true
````

### `scripts/check-native.cjs`

````js
// Verifies native modules load from their prebuilt binaries.
try {
  const Database = require('better-sqlite3');
  const db = new Database(':memory:');
  db.prepare('select 1').get();
  db.close();
  require('sharp');
  console.log('native modules OK (better-sqlite3, sharp)');
} catch (err) {
  console.error('native module check FAILED:', err && err.message ? err.message : err);
  process.exit(1);
}
````

### `start.sh`

````bash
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
````

### `start.ps1`

````powershell
# KryptOCR one-shot installer + launcher for Windows PowerShell.
# Usage:  .\start.ps1 [run.py flags]      (default: --tunnel)
#   .\start.ps1                      install, build, run, public Cloudflare URL
#   .\start.ps1 --offline --tunnel   block external AI calls
#   .\start.ps1 --with-python-ocr    also install local Python OCR engines
#   .\start.ps1 --verify             run the 6-test suite and exit
param([Parameter(ValueFromRemainingArguments = $true)][string[]]$RunArgs)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$env:PYTHONUTF8 = '1'
$env:PYTHONIOENCODING = 'utf-8'

function Log($m)  { Write-Host "[start] $m" -ForegroundColor Cyan }
function Fail($m) { Write-Host "[start] ERROR: $m" -ForegroundColor Red; exit 1 }

if (-not (Get-Command node -ErrorAction SilentlyContinue))    { Fail 'Node.js 20+ is required: https://nodejs.org' }
if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) { Fail 'npm is required (installed with Node.js).' }

$major = [int](& node -p "process.versions.node.split('.')[0]")
if ($major -lt 20) { Fail "Node.js 20+ required (found $(node -v))." }

# Find a working Python (skips the Microsoft Store stub, which exits non-zero)
$py = $null
foreach ($c in 'python', 'py') {
    if (Get-Command $c -ErrorAction SilentlyContinue) {
        & $c --version *> $null
        if ($LASTEXITCODE -eq 0) { $py = $c; break }
    }
}
if (-not $py) { Fail 'Python 3 is required: https://www.python.org/downloads (tick "Add to PATH").' }

$marker = Join-Path 'node_modules' '.start-ok'
$needInstall = -not (Test-Path $marker)
if (-not $needInstall) {
    $needInstall = (Get-Item package.json).LastWriteTime -gt (Get-Item $marker).LastWriteTime
}
if ($needInstall) {
    if (Test-Path node_modules) {
        Log 'Removing partial/old node_modules...'
        Remove-Item node_modules -Recurse -Force -ErrorAction SilentlyContinue
    }
    Log 'Installing Node dependencies (prebuilt binaries, no compiler needed)...'
    & npm.cmd install --no-audit --no-fund --ignore-scripts
    if ($LASTEXITCODE -ne 0) {
        Log 'Retrying with --legacy-peer-deps...'
        & npm.cmd install --no-audit --no-fund --ignore-scripts --legacy-peer-deps
        if ($LASTEXITCODE -ne 0) { Fail 'npm install failed. Try moving this folder to C:\kryptocr (outside Downloads/OneDrive) and re-run.' }
    }
    & node scripts\check-native.cjs
    if ($LASTEXITCODE -ne 0) {
        Fail "Native modules failed to load on Node $(node -v). Install Node.js 22 LTS (https://nodejs.org) and re-run."
    }
    New-Item -ItemType File -Force -Path $marker | Out-Null
}

Log 'Building frontend...'
& npm.cmd run build
if ($LASTEXITCODE -ne 0) { Fail 'Frontend build failed.' }

if (-not $RunArgs -or $RunArgs.Count -eq 0) { $RunArgs = @('--tunnel') }
Log "Launching: $py run.py $($RunArgs -join ' ')"
& $py run.py @RunArgs
exit $LASTEXITCODE
````

### `start.bat`

````bat
@echo off
REM Double-click launcher: bypasses PowerShell execution policy for this script only.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
pause
````

## Rules

- Change only what is listed above. Keep all other files byte-for-byte unchanged.
- Keep `ignore-scripts=true` and the `check-native.cjs` gate; do not replace them with a compiler requirement, `--legacy-peer-deps` as the primary path, or a different SQLite library.
- Keep Windows, Linux and macOS all working.
- Do not invent a Cloudflare URL. A quick tunnel only exists while `run.py --tunnel` is running on a machine with outbound internet access to `api.trycloudflare.com`; if the tunnel fails, the reason is in `.cache/cloudflared.log`.

## How to verify (run these, report real output, do not guess)

```bash
# Linux/macOS
./start.sh --port 3100 --verify        # expect: Automated Verification Suite: 6/6 PASSED
```

```powershell
# Windows
.\start.bat --port 3100 --verify       # expect: Automated Verification Suite: 6/6 PASSED
```

Also confirm: `npx tsc --noEmit` is clean, `npm run build` prints no `__dirname` warning, and `node scripts/check-native.cjs` prints `native modules OK`.

If you cannot execute commands, say so explicitly and state which of these checks you could not run.

## Output format

1. List each file you changed or created.
2. For modified files, show the final unified diff actually applied.
3. For new files, confirm they match section B exactly (note any deviation and why).
4. Give the verification results, or say plainly which could not be run.
