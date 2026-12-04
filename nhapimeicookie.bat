@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem Dan cookie, imei (va userAgent) vao config.json.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\nhapimeicookie.ps1"
if errorlevel 1 echo Chua luu duoc, chay lai nhe.
pause
