@echo off
rem Restart the API + Metro + app AND reset test data (credit limit 5000, can_borrow = true).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0refresh-all.ps1" -ResetTestData
echo.
pause
