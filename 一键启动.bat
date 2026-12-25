@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
title 映室 · 家庭影库
cd /d "%~dp0"

echo ================================================
echo   映室 · 家庭影库  一键启动
echo ================================================
echo.

:: 1. 查找 Node.js（优先本地 runtime 目录，其次系统环境）
set "NODE_BIN="
if exist "%~dp0runtime\node.exe" set "NODE_BIN=%~dp0runtime\node.exe"
if not defined NODE_BIN if exist "%~dp0runtime\node\node.exe" set "NODE_BIN=%~dp0runtime\node\node.exe"
if not defined NODE_BIN (
  where node >nul 2>nul && set "NODE_BIN=node"
)

if not defined NODE_BIN (
  echo [未找到 Node.js 运行环境]
  echo.
  echo 请先任选一种方式安装 Node.js（推荐 Node 24 LTS）：
  echo   方式一：在 PowerShell 运行  winget install OpenJS.NodeJS.LTS
  echo   方式二：浏览器打开 https://nodejs.org/ 下载 LTS 安装包一路下一步
  echo.
  echo 安装完成后，重新双击本文件即可自动完成初始化并启动。
  echo.
  pause
  exit /b 1
)

for /f "delims=" %%V in ('"%NODE_BIN%" -v 2^>nul') do set "NODE_VER=%%V"
echo [环境] 已检测到 Node.js %NODE_VER%

:: 2. 首次运行自动安装依赖并构建前端（已有 dist 时直接跳过）
if not exist "%~dp0dist\index.html" (
  echo.
  echo [首次启动] 未检测到前端构建产物 dist\，正在自动初始化...
  if not exist "%~dp0node_modules" (
    echo [1/2] 正在安装前端依赖 ^(npm install^)...
    call npm install
    if errorlevel 1 (
      echo.
      echo [失败] npm install 执行失败，请检查网络连接后重试。
      pause
      exit /b 1
    )
  )
  echo [2/2] 正在构建页面 ^(npm run build^)...
  call npm run build
  if errorlevel 1 (
    echo.
    echo [失败] 前端构建失败，请查看上方报错信息。
    pause
    exit /b 1
  )
  echo [完成] 前端初始化成功！
)

:: 3. 友好检测 FFmpeg（非必需，但装了可解 AVI/MKV 与 4K 封面加速）
set "HAS_FFMPEG="
if exist "%~dp0runtime\ffmpeg.exe" set "HAS_FFMPEG=1"
if not defined HAS_FFMPEG if exist "%~dp0runtime\bin\ffmpeg.exe" set "HAS_FFMPEG=1"
if not defined HAS_FFMPEG (
  where ffmpeg >nul 2>nul && set "HAS_FFMPEG=1"
)
if not defined HAS_FFMPEG (
  echo [提示] 未检测到 FFmpeg（不影响 MP4 播放；如需播放 AVI/MKV 与 4K 缩略图加速，可在 PowerShell 运行：winget install Gyan.FFmpeg）
)

echo.
echo 正在启动映室服务...
echo   - 启动成功后会自动打开浏览器
echo   - 手机扫码访问：进入网页左下角「设置」即可看到局域网二维码
echo   - 停止服务：直接关闭本窗口（或按 Ctrl+C）即可
echo.

"%NODE_BIN%" "%~dp0server.js" --open
if errorlevel 1 (
  echo.
  echo [提示] 服务已退出或启动失败，请查看上方日志。
  pause
)
