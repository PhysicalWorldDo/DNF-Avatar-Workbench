@echo off
setlocal
set "ROOT=%~dp0.."
set "APPDIR=%ROOT%\bin\app"
set "APP_EXE=%APPDIR%\DnfAvatarWorkbench.exe"
if not exist "%ROOT%\config" mkdir "%ROOT%\config"
if not exist "%ROOT%\data" mkdir "%ROOT%\data"
if not exist "%APP_EXE%" (
  echo executable not found in "%APPDIR%"
  exit /b 1
)
pushd "%APPDIR%"
start "" /wait "%APP_EXE%" %*
set "APP_EXIT=%ERRORLEVEL%"
popd
endlocal & exit /b %APP_EXIT%
