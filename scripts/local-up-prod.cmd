@echo off
REM Double-click to run the Logistics CRM locally in PRODUCTION MODE (Docker Desktop must be running).
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0local-up-prod.ps1" %*
echo.
pause
