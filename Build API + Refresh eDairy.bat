@echo off
rem Build the eDairy API from source into bin\server-new.exe, then restart API + Metro + app.
set API=C:\Users\ADMIN\Desktop\all\projects\edairy\api
where go >nul 2>nul || (echo Go is not installed or not on PATH. Install Go 1.25+ from https://go.dev/dl/ & pause & exit /b 1)
cd /d "%API%"
echo ==^> Building the API...
set CGO_ENABLED=0
go build -tags timetzdata -o bin\server-new.exe ./cmd/api
if errorlevel 1 (echo. & echo BUILD FAILED - copy the errors above to Claude. & pause & exit /b 1)
echo Build OK.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0refresh-all.ps1" %*
echo.
pause
