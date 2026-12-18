@echo off
REM Double-click to build and start the local Logistics CRM stack (Docker Desktop must be running).
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0local-up.ps1" %*
echo.
pause
