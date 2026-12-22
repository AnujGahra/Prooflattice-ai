@echo off
setlocal
cd /d "%~dp0"
echo ==========================================
echo   ProofLattice Portal - Participant Registration
echo ==========================================
if not exist ".env" (
  echo .env file not found. Creating from .env.example...
  copy ".env.example" ".env" >nul
  echo Please edit .env and set DB_PASSWORD and VERIFY_API_KEY, then run this file again.
  notepad ".env"
  pause
  exit /b 1
)
if not exist "node_modules" (
  echo Installing Node.js dependencies...
  call npm install
  if errorlevel 1 goto :error
)
call npm start
if errorlevel 1 goto :error
goto :eof
:error
echo.
echo ProofLattice Portal could not start. Check the error above.
pause
exit /b 1
