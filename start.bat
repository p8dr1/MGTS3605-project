@echo off
setlocal
cd /d "%~dp0"
if not exist "runtime\node.exe" (
  echo Missing bundled runtime. Please extract the ENTIRE ZIP first.
  pause
  exit /b 1
)
if not exist "node_modules\katex\package.json" (
  echo Missing dependencies. Please extract the ENTIRE ZIP first.
  pause
  exit /b 1
)
echo Starting HyperKnow... Your browser will open when ready.
"%~dp0runtime\node.exe" "%~dp0portable-launcher.mjs"
pause
