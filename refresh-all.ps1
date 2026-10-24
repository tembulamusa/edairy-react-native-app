# Refresh the eDairy API and the mobile app in one go.
#   Run from PowerShell:  powershell -ExecutionPolicy Bypass -File C:\eDairyApp\refresh-all.ps1
#   Add -ResetTestData to also set every member's credit limit to 5000 and can_borrow = true (TEST ONLY).
param([switch]$ResetTestData)

$ErrorActionPreference = "Stop"
$ApiDir = "C:\Users\ADMIN\Desktop\all\projects\edairy\api"
$AppDir = "C:\eDairyApp"
$AppId  = "com.edairyapp"

function Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }

# 1. Restart the API with the new build ------------------------------------------------
Step "Stopping the running API"
Get-Process -Name "server", "server-old" -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -like "$ApiDir\bin\*" } |
    ForEach-Object { Write-Host "  stopping PID $($_.Id) ($($_.Path))"; Stop-Process -Id $_.Id -Force }
Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object { Write-Host "  freeing port 8080 (PID $($_.OwningProcess))"; Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 2

# A newer build waiting in bin\server-new.exe replaces server.exe now that it is stopped.
if (Test-Path "$ApiDir\bin\server-new.exe") {
    Step "Installing the new API build"
    Copy-Item "$ApiDir\bin\server.exe" "$ApiDir\bin\server-prev.exe" -Force -ErrorAction SilentlyContinue
    Move-Item "$ApiDir\bin\server-new.exe" "$ApiDir\bin\server.exe" -Force
}

Step "Starting the API (bin\server.exe)"
Start-Process -FilePath "$ApiDir\bin\server.exe" -WorkingDirectory $ApiDir `
    -RedirectStandardOutput "$ApiDir\bin\server.out.log" -RedirectStandardError "$ApiDir\bin\server.err.log" `
    -WindowStyle Minimized
Start-Sleep -Seconds 1
if (Get-Process -Name "server" -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$ApiDir\bin\*" }) {
    Write-Host "  new API process started" -ForegroundColor Green
}
$ok = $false
foreach ($i in 1..30) {
    try { Invoke-RestMethod -Uri "http://localhost:8080/health" -TimeoutSec 2 | Out-Null; $ok = $true; break } catch { Start-Sleep -Seconds 1 }
}
if (-not $ok) {
    Write-Host "  API did not start. Last lines of server.err.log:" -ForegroundColor Red
    Get-Content "$ApiDir\bin\server.err.log" -Tail 15 -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "    $_" -ForegroundColor Red }
    exit 1
}
Write-Host "  API is up on http://localhost:8080" -ForegroundColor Green
Select-String -Path "$ApiDir\bin\server.out.log", "$ApiDir\bin\server.err.log" -Pattern "\[MemberLoan\]|\[DevSeed\]" -ErrorAction SilentlyContinue |
    ForEach-Object { Write-Host "  $($_.Line)" }

# 2. Optional test data ----------------------------------------------------------------
if ($ResetTestData) {
    Step "Resetting test data (credit limit 5000, can_borrow = true)"
    Get-Content "$ApiDir\scripts\set_all_can_borrow_true.sql" | mysql -u root -p edairy
    Get-Content "$ApiDir\scripts\seed_test_customers.sql" | mysql -u root -p edairy
}

# 3. Restart Metro with a clean cache -------------------------------------------------
Step "Restarting Metro"
Get-NetTCPConnection -LocalPort 8081 -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object { Write-Host "  stopping Metro (PID $($_.OwningProcess))"; Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 1
Start-Process -FilePath "cmd.exe" -ArgumentList "/k", "cd /d $AppDir && npx react-native start --reset-cache" -WorkingDirectory $AppDir
foreach ($i in 1..60) {
    try { Invoke-WebRequest -Uri "http://localhost:8081/status" -TimeoutSec 2 -UseBasicParsing | Out-Null; break } catch { Start-Sleep -Seconds 1 }
}
try {
    $hostInfo = Invoke-RestMethod -Uri "http://localhost:8081/edairy-dev-api-host" -TimeoutSec 3
    Write-Host "  app will call the API at: $($hostInfo.host)" -ForegroundColor Green
} catch { Write-Host "  Metro is still starting; check its window." }

# 4. Relaunch the app on the phone ----------------------------------------------------
Step "Relaunching the app on the phone"
if (Get-Command adb -ErrorAction SilentlyContinue) {
    $devices = (adb devices) -match "`tdevice$"
    if ($devices) {
        adb reverse tcp:8081 tcp:8081 | Out-Null
        adb reverse tcp:8080 tcp:8080 | Out-Null
        adb shell am force-stop $AppId | Out-Null
        adb shell monkey -p $AppId -c android.intent.category.LAUNCHER 1 | Out-Null
        Write-Host "  app restarted on $($devices -join ', ')" -ForegroundColor Green
    } else {
        Write-Host "  No phone connected over USB. Open the app on the phone and shake it > Reload." -ForegroundColor Yellow
    }
} else {
    Write-Host "  adb not found. Open the app on the phone and shake it > Reload." -ForegroundColor Yellow
}

Step "Done"
