@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "PWSH_BIN="
for /f "delims=" %%P in ('%SystemRoot%\System32\where.exe $PATH:pwsh.exe 2^>nul') do if not defined PWSH_BIN call :probe "%%P"
for %%P in ("%ProgramFiles%\PowerShell\7\pwsh.exe" "%LOCALAPPDATA%\Programs\PowerShell\7\pwsh.exe") do if not defined PWSH_BIN call :probe "%%~P"
if not defined PWSH_BIN (
  set "PWSH_BIN=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
  rem Let 5.1 load its own modules even when launched from a PowerShell 7 terminal.
  set "PSModulePath="
  echo PowerShell 7 unavailable. Trying Windows PowerShell 5.1.
)
if not exist "%PWSH_BIN%" (
  echo PowerShell 7 or Windows PowerShell 5.1 is required.
  pause
  exit /b 1
)
rem Run the refresh once. A failed sync must not trigger another attempt.
"%PWSH_BIN%" -NoLogo -NoProfile -File "%~dp0refresh.ps1" %*
set "RESULT=%ERRORLEVEL%"
if not "%RESULT%"=="0" echo Refresh failed. Close the desktop app and check the message above.
pause
exit /b %RESULT%

:probe
if not exist "%~1" exit /b 1
"%~1" -NoLogo -NoProfile -NonInteractive -Command "if ($PSVersionTable.PSVersion.Major -lt 7) { exit 1 }" >nul 2>&1
if "%ERRORLEVEL%"=="0" set "PWSH_BIN=%~1"
exit /b 0
