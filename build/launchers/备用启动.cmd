@echo off
chcp 65001 >nul
title 口播配音 - 备用启动
cd /d "%~dp0"
set "NODE=%~dp0runtime\node.exe"
if exist "%NODE%" goto run
where node >nul 2>nul
if errorlevel 1 goto nonode
set "NODE=node"
:run
set "KOUBO_DATA_DIR=%APPDATA%\口播配音\data"
set "PORT=7788"
if not exist "%KOUBO_DATA_DIR%" mkdir "%KOUBO_DATA_DIR%"
echo 正在启动本地服务...
start "口播配音服务" /min "%NODE%" "%~dp0resources\app\server\run.js"
timeout /t 3 /nobreak >nul
start "" msedge --app=http://127.0.0.1:7788/ --window-size=1440,900
echo.
echo 已用浏览器窗口打开界面。关闭这个窗口会同时结束服务。
pause >nul
exit /b
:nonode
echo 没有找到可用的 Node 运行时，无法使用备用启动。
pause