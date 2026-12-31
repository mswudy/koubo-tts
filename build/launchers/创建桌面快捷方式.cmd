@echo off
chcp 65001 >nul
set "HERE=%~dp0"
set "ICODIR=C:\ProgramData\koubo"
if not exist "%ICODIR%" mkdir "%ICODIR%" >nul 2>nul
copy /Y "%HERE%logo.ico" "%ICODIR%\logo.ico" >nul 2>nul
powershell -NoProfile -Command "$ws=New-Object -ComObject WScript.Shell; $d=[Environment]::GetFolderPath('Desktop'); $s=$ws.CreateShortcut((Join-Path $d '口播配音.lnk')); $s.TargetPath='%HERE%口播配音.vbs'; $s.WorkingDirectory='%HERE%'; $s.IconLocation='%ICODIR%\logo.ico,0'; $s.Description='口播配音'; $s.Save()"
echo.
echo 已创建桌面快捷方式：口播配音
echo 图标已放到了 C:\ProgramData\koubo\logo.ico（放中文目录会导致图标显示不出来）
pause