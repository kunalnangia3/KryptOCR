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
