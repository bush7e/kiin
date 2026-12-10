@echo off
chcp 65001 >nul
REM ลงทะเบียน api + web เป็น Windows service ด้วย NSSM (https://nssm.cc) — เปิดเครื่องแล้วทำงานเอง
REM รันแบบ "Run as administrator" และต้องมี nssm.exe อยู่ใน PATH (หรือวางไว้โฟลเดอร์เดียวกับไฟล์นี้)
setlocal
set "ROOT=%~dp0.."
for %%I in ("%ROOT%") do set "ROOT=%%~fI"
set "PATH=%~dp0;%PATH%"

where nssm >nul 2>nul || (echo ไม่พบ nssm.exe — ดาวน์โหลดที่ https://nssm.cc แล้ววางไว้ในโฟลเดอร์ install หรือใน PATH & pause & exit /b 1)
where node >nul 2>nul || (echo ไม่พบ node — ติดตั้ง Node.js 22 ก่อน & pause & exit /b 1)
for /f "delims=" %%N in ('where node') do (set "NODE=%%N" & goto :found)
:found

echo ติดตั้ง service visitor-api ...
nssm install visitor-api "%NODE%" "dist\main.js"
nssm set visitor-api AppDirectory "%ROOT%\api"
nssm set visitor-api AppEnvironmentExtra NODE_ENV=production
nssm set visitor-api Start SERVICE_AUTO_START
nssm set visitor-api AppStdout "%ROOT%\api\service.log"
nssm set visitor-api AppStderr "%ROOT%\api\service.log"
nssm set visitor-api AppRotateFiles 1

echo ติดตั้ง service visitor-web ...
nssm install visitor-web "%NODE%" "node_modules\next\dist\bin\next start -p 3000 -H 127.0.0.1"
nssm set visitor-web AppDirectory "%ROOT%\web"
nssm set visitor-web AppEnvironmentExtra NODE_ENV=production
nssm set visitor-web Start SERVICE_AUTO_START
nssm set visitor-web AppStdout "%ROOT%\web\service.log"
nssm set visitor-web AppStderr "%ROOT%\web\service.log"
nssm set visitor-web AppRotateFiles 1

nssm start visitor-api
nssm start visitor-web

echo.
echo เสร็จแล้ว — ดู log ที่ api\service.log และ web\service.log
echo ขั้นต่อไป: ตั้ง HTTPS (IIS/nginx) แล้วรัน install\3-check.bat
pause
