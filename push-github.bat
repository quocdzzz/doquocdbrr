@echo off
chcp 65001 >nul
cd /d "%~dp0"
title BOT9 - Day code len GitHub

set "GIT_EXE=git"
where git >nul 2>&1
if errorlevel 1 (
    if exist "%LOCALAPPDATA%\Programs\MinGit\cmd\git.exe" (
        set "GIT_EXE=%LOCALAPPDATA%\Programs\MinGit\cmd\git.exe"
    ) else if exist "C:\Program Files\Git\cmd\git.exe" (
        set "GIT_EXE=C:\Program Files\Git\cmd\git.exe"
    ) else (
        echo [!] Chua tim thay Git. Hay cai Git roi thu lai.
        pause
        exit /b 1
    )
)

if not exist ".git" (
    echo [*] Khoi tao Git repository...
    "%GIT_EXE%" init -b main
)

for /f "delims=" %%i in ('"%GIT_EXE%" config user.name 2^>nul') do set "GIT_NAME=%%i"
if not defined GIT_NAME "%GIT_EXE%" config user.name "bot9"
for /f "delims=" %%i in ('"%GIT_EXE%" config user.email 2^>nul') do set "GIT_EMAIL=%%i"
if not defined GIT_EMAIL "%GIT_EXE%" config user.email "bot9@users.noreply.github.com"

set "REMOTE_URL="
for /f "delims=" %%i in ('"%GIT_EXE%" remote get-url origin 2^>nul') do set "REMOTE_URL=%%i"
if not defined REMOTE_URL (
    echo.
    echo [*] Chua cau hinh link GitHub repository.
    set /p "REMOTE_URL=Nhap link repo GitHub (vd: https://github.com/tenban/bot9.git): "
    if not defined REMOTE_URL (
        echo [!] Ban chua nhap link repo!
        pause
        exit /b 1
    )
    "%GIT_EXE%" remote add origin "%REMOTE_URL%"
)

echo [*] Dang kiem tra thay doi...
"%GIT_EXE%" add -A
"%GIT_EXE%" diff --cached --quiet
if errorlevel 1 (
    set "MSG="
    set /p "MSG=Nhap ghi chu cap nhat (Enter de dung mac dinh): "
    if not defined MSG set "MSG=Update bot9 code"
    "%GIT_EXE%" commit -m "%MSG%"
) else (
    echo [i] Khong co file moi de commit, thu push len GitHub...
)

echo [*] Dang day code len GitHub...
"%GIT_EXE%" push -u origin main
if errorlevel 1 (
    echo.
    echo [!] Push that bai. Kiem tra lai quyen dang nhap GitHub hoac link repo!
) else (
    echo.
    echo [OK] Da day code len GitHub thanh cong!
    echo     Tren Termux chi can chay: bash ~/bot9/update-termux.sh
)
echo.
pause
