@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem Chay bot va tu khoi dong lai khi bot thoat (mat ket noi Zalo, loi...). Dong cua so de tat han.
:loop
node index.js
rem Exit code 0 = lenh !restart: bat lai ngay. Loi khac: doi 3 giay de khong lap lien tuc.
if %errorlevel%==0 goto loop
echo Bot da thoat (loi), khoi dong lai sau 3 giay...
timeout /t 3 /nobreak >nul
goto loop
