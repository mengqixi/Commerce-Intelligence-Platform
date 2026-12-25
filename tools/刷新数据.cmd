@echo off
setlocal
for %%P in (pwsh.exe) do set "PWSH_BIN=%%~$PATH:P"
if not defined PWSH_BIN (
  echo PowerShell 7 is required. Install PowerShell 7 and add pwsh.exe to PATH.
  pause
  exit /b 1
)
"%PWSH_BIN%" -NoLogo -NoProfile -File "%~dp0refresh.ps1" %*
if errorlevel 1 (
  echo Refresh failed. Close the desktop app and check the message above.
  pause
  exit /b 1
)
pause
