@echo off
setlocal EnableExtensions EnableDelayedExpansion
title AquaSentinel Launcher

echo ============================================================
echo   AquaSentinel - Startup Launcher
echo ============================================================
echo.

:: Locate project root (supports running from workspace root or inside aquasentinel-work)
set "SCRIPT_DIR=%~dp0"
if "%SCRIPT_DIR:~-1%"=="\" set "SCRIPT_DIR=%SCRIPT_DIR:~0,-1%"

if exist "%SCRIPT_DIR%\aquasentinel-work\package.json" (
  set "PROJECT_DIR=%SCRIPT_DIR%\aquasentinel-work"
) else if exist "%SCRIPT_DIR%\package.json" (
  set "PROJECT_DIR=%SCRIPT_DIR%"
) else (
  echo [ERROR] Could not find the AquaSentinel project directory.
  echo         Expected "aquasentinel-work\package.json" next to this script.
  echo         Current folder: "%SCRIPT_DIR%"
  echo.
  pause
  exit /b 1
)

set "BACKEND_DIR=%PROJECT_DIR%\backend"
if not exist "%BACKEND_DIR%\package.json" (
  echo [ERROR] Missing backend project manifest at:
  echo         "%BACKEND_DIR%\package.json"
  echo.
  pause
  exit /b 1
)

if not exist "%BACKEND_DIR%\server.js" (
  echo [ERROR] Missing backend entry point at:
  echo         "%BACKEND_DIR%\server.js"
  echo.
  pause
  exit /b 1
)

:: 1. Check Node.js and npm
where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js is not installed or not in your system PATH.
  echo         Please install Node.js 24+ from https://nodejs.org/ and try again.
  echo.
  pause
  exit /b 1
)

where npm >nul 2>&1
if errorlevel 1 (
  echo [ERROR] npm was not found in your system PATH.
  echo         Please reinstall Node.js 24+ ^(includes npm^) and try again.
  echo.
  pause
  exit /b 1
)

for /f "delims=" %%V in ('node -v 2^>nul') do set "NODE_VERSION=%%V"
node -e "const major = Number(process.versions.node.split('.')[0]); process.exit(major >= 24 ? 0 : 1);" >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js 24 or newer is required ^(for built-in node:sqlite^).
  echo         Detected version: %NODE_VERSION%
  echo         Please upgrade Node.js from https://nodejs.org/ and try again.
  echo.
  pause
  exit /b 1
)

:: 2. Check installed frontend & backend dependencies (never auto-modify project files)
set "MISSING_DEPS=0"

if not exist "%PROJECT_DIR%\node_modules\.bin\vite.cmd" (
  echo [ERROR] Frontend dependencies are missing ^(Vite not found^).
  echo         Run: cd /d "%PROJECT_DIR%" ^&^& npm install
  set "MISSING_DEPS=1"
)

if not exist "%BACKEND_DIR%\node_modules\express\package.json" (
  echo [ERROR] Backend dependency "express" is missing.
  echo         Run: cd /d "%BACKEND_DIR%" ^&^& npm install
  set "MISSING_DEPS=1"
)

if not exist "%BACKEND_DIR%\node_modules\sharp\package.json" (
  echo [ERROR] Backend dependency "sharp" is missing.
  echo         Run: cd /d "%BACKEND_DIR%" ^&^& npm install
  set "MISSING_DEPS=1"
)

if "%MISSING_DEPS%"=="1" (
  echo.
  echo Please install the missing dependencies above, then run this script again.
  echo.
  pause
  exit /b 1
)

:: Read configured ports (defaults: backend 4000, frontend 5173)
set "BACKEND_PORT=4000"
set "FRONTEND_PORT=5173"
set "FRONTEND_URL=http://localhost:5173"

if exist "%BACKEND_DIR%\.env" (
  for /f "usebackq eol=# tokens=1,* delims==" %%A in ("%BACKEND_DIR%\.env") do (
    if /I "%%A"=="PORT" if not "%%B"=="" set "BACKEND_PORT=%%B"
    if /I "%%A"=="CLIENT_ORIGIN" if not "%%B"=="" set "FRONTEND_URL=%%B"
  )
) else (
  echo [WARN]  "%BACKEND_DIR%\.env" was not found.
  echo         Backend will start with development fallback configuration.
  echo.
)

for /f "delims=" %%P in ('node -e "try { const u = new URL(process.argv[1]); console.log(u.port || (u.protocol === 'https:' ? '443' : '80')); } catch { console.log('5173'); }" "%FRONTEND_URL%"') do set "FRONTEND_PORT=%%P"

echo [OK] Project folder : "%PROJECT_DIR%"
echo [OK] Node.js        : %NODE_VERSION%
echo [OK] Dependencies   : Frontend and Backend verified
echo.

:: 3. Check for already-running servers to avoid duplicate processes
set "BACKEND_RUNNING=0"
set "FRONTEND_RUNNING=0"

netstat -ano 2>nul | findstr /R /C:":%BACKEND_PORT% .*LISTENING" >nul 2>&1
if not errorlevel 1 set "BACKEND_RUNNING=1"
if "%BACKEND_RUNNING%"=="0" (
  powershell -NoProfile -Command "if (Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -match 'server\.js' }) { exit 0 } else { exit 1 }" >nul 2>&1
  if not errorlevel 1 set "BACKEND_RUNNING=1"
)

netstat -ano 2>nul | findstr /R /C:":%FRONTEND_PORT% .*LISTENING" >nul 2>&1
if not errorlevel 1 set "FRONTEND_RUNNING=1"
if "%FRONTEND_RUNNING%"=="0" (
  powershell -NoProfile -Command "if (Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -match 'vite' }) { exit 0 } else { exit 1 }" >nul 2>&1
  if not errorlevel 1 set "FRONTEND_RUNNING=1"
)

if "%BACKEND_RUNNING%"=="1" (
  echo [SKIP] Backend API is already running on port %BACKEND_PORT% - avoiding duplicate launch.
) else (
  echo [START] Opening Backend API terminal window ^(npm run dev in backend^)...
  start "AquaSentinel Backend" /D "%BACKEND_DIR%" cmd /k "title AquaSentinel Backend & npm run dev"
)

if "%FRONTEND_RUNNING%"=="1" (
  echo [SKIP] Frontend dev server is already running on port %FRONTEND_PORT% - avoiding duplicate launch.
) else (
  echo [START] Opening Frontend UI terminal window ^(npm run dev^)...
  start "AquaSentinel Frontend" /D "%PROJECT_DIR%" cmd /k "title AquaSentinel Frontend & npm run dev -- --port %FRONTEND_PORT%"
)

:: 4. Wait for servers to bind and verify responsiveness
echo.
echo Waiting for AquaSentinel servers to become ready...
node -e "const http = require('node:http'); const targets = [['Backend API', 'http://localhost:' + process.argv[1] + '/api/health'], ['Frontend UI', 'http://localhost:' + process.argv[2] + '/']]; const check = (url) => new Promise((res) => { const req = http.get(url, { timeout: 2000 }, (r) => { r.resume(); res(r.statusCode < 500); }); req.on('error', () => res(false)); req.on('timeout', () => { req.destroy(); res(false); }); }); (async () => { const deadline = Date.now() + 60000; let up = [false, false]; while (Date.now() < deadline) { up = await Promise.all(targets.map(([, u]) => check(u))); if (up[0] && up[1]) break; await new Promise((r) => setTimeout(r, 750)); } targets.forEach(([name, u], i) => console.log((up[i] ? '[READY] ' : '[WAIT]  ') + name + ' -> ' + u)); process.exit(up[0] && up[1] ? 0 : 2); })();" "%BACKEND_PORT%" "%FRONTEND_PORT%"
set "WAIT_RC=%ERRORLEVEL%"

echo.
echo ============================================================
if "%WAIT_RC%"=="0" (
  echo   AquaSentinel is running!
) else (
  echo   AquaSentinel launch initiated ^(check server windows if still starting^)
)
echo   Frontend URL : %FRONTEND_URL%
echo   Backend API  : http://localhost:%BACKEND_PORT%
echo ============================================================
echo.
echo Keep the two server terminal windows open while using AquaSentinel.
echo Close those two windows to stop the servers.
echo.
if /I not "%AQUASENTINEL_NO_PAUSE%"=="1" pause
exit /b 0
