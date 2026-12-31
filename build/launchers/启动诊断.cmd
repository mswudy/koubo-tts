@echo off
chcp 65001 >nul
title 口播配音 - 启动诊断
cd /d "%~dp0"
echo [1/3] 启动 口播配音.exe ...
start "" "%~dp0口播配音.exe"
echo [2/3] 等待 10 秒 ...
timeout /t 10 /nobreak >nul
echo.
echo [3/3] 进程检查:
tasklist /FI "IMAGENAME eq 口播配音.exe" | findstr /I "口播"
if errorlevel 1 echo     没有发现运行中的进程，说明程序启动后立刻退出了
echo.
echo ===== 启动日志 =====
if exist "%APPDATA%\口播配音\boot.log" (type "%APPDATA%\口播配音\boot.log") else (echo 没有生成日志: 程序在写日志之前就退出了)
echo.
echo 请把这个窗口的内容截图发给我。
pause