@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem Chi tai bo cai (Visual C++, Node.js, ffmpeg, XAMPP) vao thu muc installers\, khong cai.
rem Copy ca thu muc bot sang may khac roi chay setup.bat: khong can tai lai.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup.ps1" -DownloadOnly
pause
