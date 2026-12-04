@echo off
chcp 65001 >nul
cd /d "%~dp0"
title BOT9 - Dong bo code sang dien thoai (USB / ADB)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\sync-android.ps1"
echo.
pause
