@echo off
chcp 65001 >nul
title 口播配音 - 停止服务
echo 正在停止口播配音的后台服务...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":7788" ^| findstr "LISTENING"') do (
  taskkill /F /PID %%a >nul 2>nul
  echo 已结束进程 %%a
)
echo 完成。可以关闭这个窗口了。
timeout /t 2 >nul