@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
title 映室 · 打包外接硬盘便携版
cd /d "%~dp0"

echo ================================================
echo   映室 · 外接硬盘绿色便携版  一键打包
echo ================================================
echo.

:: 1. 检查 Node.js
set "FOUND_NODE="
for /f "delims=" %%I in ('where node 2^>nul') do if not defined FOUND_NODE set "FOUND_NODE=%%I"
if not defined FOUND_NODE (
  echo [错误] 未检测到系统 Node.js，请先安装 Node 24 LTS 后再运行本打包脚本。
  echo   PowerShell 安装命令：winget install OpenJS.NodeJS.LTS
  echo.
  pause
  exit /b 1
)

:: 2. 缺少 node_modules 时自动安装
if not exist "%~dp0node_modules" (
  echo [准备] 正在安装前端构建依赖 ^(npm install^)...
  call npm install
  if errorlevel 1 (
    echo [错误] npm install 失败，请检查网络后重试。
    pause
    exit /b 1
  )
)

:: 3. 构建并生成便携目录
echo [步骤 1/2] 正在构建前端并生成便携版目录...
call npm run pack:portable
if errorlevel 1 (
  echo [错误] 打包失败，请查看上方报错。
  pause
  exit /b 1
)

:: 4. 自动把本机已安装的 node.exe / ffmpeg.exe / ffprobe.exe 拷贝进便携版 runtime\
set "OUT_DIR=%~dp0release\映室-便携版"
set "OUT_RUNTIME=%OUT_DIR%\runtime"
if not exist "%OUT_RUNTIME%" mkdir "%OUT_RUNTIME%"

echo.
echo [步骤 2/2] 正在自动收集本机运行环境到便携版 runtime\ ...

if exist "%FOUND_NODE%" (
  copy /y "%FOUND_NODE%" "%OUT_RUNTIME%\node.exe" >nul
  echo   [已打入] node.exe  ^<-- %FOUND_NODE%
)

set "FOUND_FFMPEG="
for /f "delims=" %%I in ('where ffmpeg 2^>nul') do if not defined FOUND_FFMPEG set "FOUND_FFMPEG=%%I"
if defined FOUND_FFMPEG (
  copy /y "%FOUND_FFMPEG%" "%OUT_RUNTIME%\ffmpeg.exe" >nul
  echo   [已打入] ffmpeg.exe  ^<-- %FOUND_FFMPEG%
) else (
  echo   [跳过] 本机未安装 ffmpeg（如需 AVI/MKV 与 4K 封面加速，可先执行 winget install Gyan.FFmpeg 后重新打包）
)

set "FOUND_FFPROBE="
for /f "delims=" %%I in ('where ffprobe 2^>nul') do if not defined FOUND_FFPROBE set "FOUND_FFPROBE=%%I"
if defined FOUND_FFPROBE (
  copy /y "%FOUND_FFPROBE%" "%OUT_RUNTIME%\ffprobe.exe" >nul
  echo   [已打入] ffprobe.exe <-- %FOUND_FFPROBE%
)

echo.
echo ================================================
echo   打包完成！
echo   输出目录：%OUT_DIR%
echo.
echo   使用方法：
echo   1. 把整个「映室-便携版」文件夹拷入外接硬盘，与「影库」「短视频」同级
echo   2. 插到任何 Windows 电脑上，双击里面的「启动映室.bat」即可直接观看
echo   3. 拔硬盘前，关闭黑色命令窗口即可安全停止服务
echo ================================================
echo.

explorer "%OUT_DIR%"
pause
