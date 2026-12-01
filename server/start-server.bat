@echo off
title LocalDock Server
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install Node.js 18 or newer from https://nodejs.org and run this file again.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing dependencies...
  powershell -NoProfile -Command "npm install --omit=dev 2>&1 | Tee-Object -FilePath install.log"
)
rem The helper is compiled: rebuild it when it is missing or a source file is newer (for example after git pull).
powershell -NoProfile -Command "$e='helper\bin\LocalDock.Helper.exe'; if (-not (Test-Path $e)) { exit 1 }; $t=(Get-Item $e).LastWriteTimeUtc; if (Get-ChildItem helper -File | Where-Object { ($_.Extension -eq '.cs' -or $_.Extension -eq '.csproj') -and $_.LastWriteTimeUtc -gt $t }) { exit 1 }"
if errorlevel 1 call "%~dp0build-helper.bat"
powershell -NoProfile -Command "node src/index.js 2>&1 | Tee-Object -FilePath server.log"
echo.
echo Server stopped. See server.log
pause
