@echo off
chcp 65001 >nul
title Carto Platform Launcher
cd /d "d:\Antigravity_Projects\carto"

echo ==================================================
echo   Carto - AI Online Ordering ^& GPS Delivery
echo ==================================================
echo.

if not exist "packages\shared\dist\index.js" (
  echo [Carto] Building @carto/shared...
  call npm.cmd run build:shared
  if errorlevel 1 (
    echo [Carto] Failed to build @carto/shared.
    pause
    exit /b 1
  )
)

echo [Carto] Starting Server, Customer, Delivery, and Admin apps...
echo   - Customer App   : http://localhost:5173
echo   - Delivery App   : http://localhost:5174
echo   - Admin Dashboard: http://localhost:5175
echo   - Server Health  : http://localhost:4000/api/health
echo.
echo Press Ctrl+C or close this window to stop all Carto services.
echo.

start "" /min cmd /c "timeout /t 6 /nobreak >nul & start http://localhost:5173 & start http://localhost:5174 & start http://localhost:5175"

call npm.cmd run dev
if errorlevel 1 (
  echo.
  echo [Carto] Launcher exited with an error.
  pause
)
