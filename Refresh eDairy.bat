@echo off
rem Double-click to restart the eDairy API with the new build, restart Metro and relaunch the app.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0refresh-all.ps1" %*
echo.
pause
