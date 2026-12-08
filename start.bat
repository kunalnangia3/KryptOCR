@echo off
REM Double-click launcher: bypasses PowerShell execution policy for this script only.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
pause
