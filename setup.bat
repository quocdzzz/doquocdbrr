@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem Cai Visual C++, Node.js, ffmpeg (them PATH), XAMPP (MySQL), npm install, nhap cookie/imei roi chay bot.
net session >nul 2>&1
if errorlevel 1 (
  echo Can quyen Administrator, dang mo lai...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup.ps1"
if errorlevel 1 (
  echo.
  echo Setup loi, xem thong bao o tren.
  pause
  exit /b 1
)
rem Cua so nay chua nhan PATH moi: them tay de chay bot ngay.
set "PATH=%ProgramFiles%\nodejs;C:\ffmpeg\bin;%PATH%"
call run.bat
