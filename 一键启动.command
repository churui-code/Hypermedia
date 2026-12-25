#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

echo "================================================"
echo "  映室 · 家庭影库  一键启动 (macOS)"
echo "================================================"
echo ""

NODE_BIN=""
if [ -x "./runtime/node" ]; then
  NODE_BIN="./runtime/node"
elif command -v node >/dev/null 2>&1; then
  NODE_BIN="$(command -v node)"
fi

if [ -z "$NODE_BIN" ]; then
  echo "[未找到 Node.js] 请先安装 Node.js 22.5+ / 24 LTS（例如：brew install node）"
  exit 1
fi

echo "[环境] 已检测到 Node.js $($NODE_BIN -v)"

if [ ! -f "./dist/index.html" ]; then
  echo "[首次启动] 未检测到前端构建产物 dist/，正在自动初始化..."
  if [ ! -d "./node_modules" ]; then
    npm install
  fi
  npm run build
fi

echo ""
echo "正在启动映室服务（启动后将自动打开浏览器；关闭本窗口或按 Ctrl+C 即可停止）..."
exec "$NODE_BIN" "./server.js" --open
