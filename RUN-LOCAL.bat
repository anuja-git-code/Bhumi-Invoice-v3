@echo off
setlocal
if not exist "%~dp0backend\node_modules" (
  echo Please run INSTALL-DEPENDENCIES.bat first.
  pause
  exit /b 1
)
if not exist "%~dp0frontend\node_modules" (
  echo Please run INSTALL-DEPENDENCIES.bat first.
  pause
  exit /b 1
)
start "Bhumi Billing Backend" cmd /k "cd /d ""%~dp0backend"" && npm start"
start "Bhumi Billing Frontend" cmd /k "cd /d ""%~dp0frontend"" && npm start"
echo Backend and frontend terminals opened.
echo Open http://localhost:3000 in your browser after the frontend starts.
