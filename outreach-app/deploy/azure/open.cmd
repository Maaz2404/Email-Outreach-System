@echo off
rem Double-click (or run from cmd/PowerShell) to open the Outreach app running on the Azure VM.
rem Opens an SSH tunnel to the VM and the browser at http://localhost:3100. Close this window to disconnect.
rem   open.cmd        open the app
rem   open.cmd logs   follow the app's logs
setlocal
set "KEY=%USERPROFILE%\.ssh\outreach_azure"
set "HOST=azureuser@20.235.84.157"
set "SSH=%WINDIR%\System32\OpenSSH\ssh.exe"
if not exist "%KEY%" (echo SSH key not found: %KEY% & pause & exit /b 1)

if /i "%~1"=="logs" (
  "%SSH%" -i "%KEY%" -o StrictHostKeyChecking=accept-new %HOST% "sudo journalctl -u outreach -f -n 100"
  exit /b
)

title Outreach app tunnel - close this window to disconnect
echo Opening http://localhost:3100 ... keep this window open while you use the app.
start "" /b cmd /c "timeout /t 3 >nul & start http://localhost:3100"
"%SSH%" -i "%KEY%" -N -o StrictHostKeyChecking=accept-new -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -L 3100:127.0.0.1:3000 %HOST%
echo Tunnel closed.
pause
