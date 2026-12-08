@echo off
setlocal EnableExtensions
pushd "%~dp0" >nul 2>&1
title KryptOCR Private AI - Local + Cloudflare Launcher

where powershell >nul 2>&1
if errorlevel 1 (
  where pwsh >nul 2>&1
  if errorlevel 1 (
    echo [start] ERROR: PowerShell is required on Windows.
    popd >nul 2>&1
    pause
    exit /b 1
  )
  pwsh -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
) else (
  powershell -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
)

set "EXIT_CODE=%ERRORLEVEL%"
popd >nul 2>&1
echo.
if not "%EXIT_CODE%"=="0" (
  echo [start] KryptOCR exited with code %EXIT_CODE%. See messages above.
) else (
  echo [start] KryptOCR stopped cleanly.
)
pause
exit /b %EXIT_CODE%
