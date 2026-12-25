#!/usr/bin/env node
/**
 * 映室 · 外接硬盘绿色便携版打包脚本
 *
 * 用法：
 *   npm run pack:portable                # 先构建前端，再输出到 release/映室-便携版/
 *   npm run pack:portable -- --skip-build # 跳过前端构建直接打包已有 dist/
 *   npm run pack:portable -- --demo       # 便携版默认指向本机演示库，方便本地模拟运行
 *
 * 产出的目录零 node_modules 依赖，可直接拷入外接硬盘（与 影库/、短视频/ 同级）：
 *   外接硬盘/
 *   ├── 影库/
 *   ├── 短视频/
 *   └── 映室/
 *       ├── dist/
 *       ├── server/
 *       ├── server.js
 *       ├── config.json         （相对路径 ../影库 与 ../短视频，换盘符不失效）
 *       ├── runtime/            （放入 Windows 绿色版 node.exe + ffmpeg.exe + ffprobe.exe 即可免装环境）
 *       ├── 启动映室.bat         （Windows 双击即启）
 *       ├── 启动映室.command     （macOS 双击即启，也方便本地模拟）
 *       └── 使用说明.txt
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const skipBuild = args.has('--skip-build');
const useDemo = args.has('--demo');

const outDir = path.join(ROOT, 'release', '映室-便携版');

if (!skipBuild) {
  console.log('[1/3] 正在构建前端产物 (npm run build)...');
  const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const build = spawnSync(npmBin, ['run', 'build'], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  if (build.error || build.status !== 0) {
    console.error('前端构建失败，已中止打包。');
    process.exit(build.status || 1);
  }
}

const distDir = path.join(ROOT, 'dist');
if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('未找到 dist/index.html，请先执行 npm run build。');
  process.exit(1);
}

console.log('[2/3] 正在生成绿色便携目录...');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

// 1. 复制纯运行文件（无需 node_modules）
fs.cpSync(distDir, path.join(outDir, 'dist'), { recursive: true });
fs.cpSync(path.join(ROOT, 'server'), path.join(outDir, 'server'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'server.js'), path.join(outDir, 'server.js'));

// 2. 最小 package.json（仅声明 ESM 模块类型，零依赖）
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const portablePkg = {
  name: pkg.name || 'filmbox',
  version: pkg.version || '2.0.0',
  private: true,
  type: 'module',
  engines: pkg.engines || { node: '>=22.5.0' },
  scripts: {
    start: 'node server.js',
  },
};
fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify(portablePkg, null, 2) + '\n', 'utf8');

// 3. 便携版 config.json（默认相对路径 ../影库 与 ../短视频；--demo 模式指向项目演示目录）
const srcConfig = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8')); } catch { return {}; }
})();
const portableConfig = {
  port: srcConfig.port || 8080,
  libraryDir: useDemo ? '../../demo/影库' : '../影库',
  shortsDir: useDemo ? '../../demo/短视频' : '../短视频',
  scanDepth: srcConfig.scanDepth || 6,
  accessPassword: srcConfig.accessPassword ?? 'filmbox',
  videoExts: srcConfig.videoExts || [
    'mp4', 'm4v', 'webm', 'mov', 'ogv', 'ogg',
    'mkv', 'avi', 'flv', 'wmv', 'ts', 'm2ts', 'rmvb', 'mpg', 'mpeg', '3gp',
  ],
};
fs.writeFileSync(path.join(outDir, 'config.json'), JSON.stringify(portableConfig, null, 2) + '\n', 'utf8');

// 4. runtime 目录（若项目根目录已有 runtime/ 则一并带入，否则创建空目录和放置说明）
const runtimeOut = path.join(outDir, 'runtime');
const localRuntime = path.join(ROOT, 'runtime');
if (fs.existsSync(localRuntime) && fs.statSync(localRuntime).isDirectory()) {
  fs.cpSync(localRuntime, runtimeOut, { recursive: true });
} else {
  fs.mkdirSync(runtimeOut, { recursive: true });
}
fs.writeFileSync(
  path.join(runtimeOut, '放入说明.txt'),
  [
    '将绿色免安装运行文件放在本目录（runtime）下，即可在未安装任何环境的 Windows 电脑上直接双击运行：',
    '',
    '1. 必需：node.exe（推荐 Node.js 22.5+ 或 24 LTS Windows x64 .zip 便携版）',
    '   官网下载：https://nodejs.org/  -> 选择 Windows Binary (.zip) 解压出 node.exe 放到这里',
    '',
    '2. 强烈推荐（4K 封面与静音动态预览短片加速）：ffmpeg.exe + ffprobe.exe',
    '   下载后将 ffmpeg.exe 和 ffprobe.exe 直接放到这里（或放到 runtime/bin/ 下也会自动识别）',
    '',
    '说明：如果目标电脑本身已经安装了 Node.js 与 FFmpeg，也可以不放，启动脚本会自动调用系统版本。',
  ].join('\r\n') + '\r\n',
  'utf8',
);

// 5. Windows 双击启动脚本（CRLF 换行 + UTF-8）
const batContent = [
  '@echo off',
  'chcp 65001 >nul',
  'title 映室 · 家庭影库',
  'cd /d "%~dp0"',
  '',
  'set "NODE_BIN="',
  'if exist "%~dp0runtime\\node.exe" set "NODE_BIN=%~dp0runtime\\node.exe"',
  'if not defined NODE_BIN if exist "%~dp0runtime\\node\\node.exe" set "NODE_BIN=%~dp0runtime\\node\\node.exe"',
  'if not defined NODE_BIN (',
  '  where node >nul 2>nul && set "NODE_BIN=node"',
  ')',
  '',
  'if not defined NODE_BIN (',
  '  echo.',
  '  echo [未找到 Node.js 运行环境]',
  '  echo 请将 Windows 绿色版 node.exe（推荐 Node 24 LTS）放入 runtime\\node.exe，',
  '  echo 或在本机安装 Node.js 后重新双击本脚本。',
  '  echo.',
  '  pause',
  '  exit /b 1',
  ')',
  '',
  'echo 正在启动映室服务（启动后将自动打开浏览器；拔硬盘前关闭本窗口即可停止服务）...',
  '"%NODE_BIN%" "%~dp0server.js" --open',
  'if errorlevel 1 (',
  '  echo.',
  '  echo 服务已停止或启动失败，按任意键关闭窗口。',
  '  pause',
  ')',
].join('\r\n') + '\r\n';
fs.writeFileSync(path.join(outDir, '启动映室.bat'), batContent, 'utf8');

// 6. macOS 双击 / 终端模拟启动脚本
const macCmd = [
  '#!/usr/bin/env bash',
  'set -e',
  'cd "$(dirname "$0")"',
  'NODE_BIN=""',
  'if [ -x "./runtime/node" ]; then NODE_BIN="./runtime/node";',
  'elif command -v node >/dev/null 2>&1; then NODE_BIN="$(command -v node)"; fi',
  'if [ -z "$NODE_BIN" ]; then',
  '  echo "[未找到 Node.js] 请安装 Node.js 22.5+ 或将便携版 node 放入 ./runtime/node"',
  '  exit 1',
  'fi',
  'echo "正在启动映室便携版（启动后将自动打开浏览器；拔硬盘前关闭本窗口即可停止服务）..."',
  'exec "$NODE_BIN" "./server.js" --open',
].join('\n') + '\n';
const macCmdPath = path.join(outDir, '启动映室.command');
fs.writeFileSync(macCmdPath, macCmd, 'utf8');
fs.chmodSync(macCmdPath, 0o755);

// 7. 便携版使用说明
const guide = [
  '映室 · 家庭影库（外接硬盘绿色便携版）',
  '========================================',
  '',
  '一、最简启动步骤',
  '  1. 把本文件夹放到外接硬盘根目录，与「影库」「短视频」平级：',
  '       外接硬盘/',
  '       ├── 影库/           <- 影库/片源名称/片名/影片本体',
  '       ├── 短视频/         <- 短视频/片源名称/作者/影片本体',
  '       └── 映室-便携版/    <- 本文件夹',
  '  2. 双击「启动映室.bat」（macOS 双击「启动映室.command」）。',
  '  3. 浏览器会自动打开；手机同一 Wi-Fi 下点网页左下角「设置」扫二维码即可观看。',
  '',
  '二、免装环境说明（Windows）',
  '  - 若 runtime/ 内已包含 node.exe，则插到任何未装环境的 Windows 电脑都可直接双击启动；',
  '  - 若 runtime/ 内同时有 ffmpeg.exe 与 ffprobe.exe，则自动开启 AVI/MKV 实时播放、',
  '    一键转为标准 MP4、4K 封面/动态短片缓存以及整片画面速览雪碧图；',
  '  - 如果用根目录的「打包外接硬盘便携版.bat」打包，本机已装的 node/ffmpeg 会自动复制进 runtime/。',
  '',
  '三、拔出硬盘前注意',
  '  直接关闭黑色命令窗口（或按 Ctrl+C）即可自动停止服务，然后再安全弹出外接硬盘。',
  '',
  '四、修改口令或路径',
  '  默认访问口令：filmbox（可在 config.json 的 accessPassword 中修改，留空 "" 关闭门禁）。',
  '  默认使用相对路径 ../影库 与 ../短视频，换盘符（E:/F:/G:）也不需要改配置。',
].join('\r\n') + '\r\n';
fs.writeFileSync(path.join(outDir, '使用说明.txt'), guide, 'utf8');

function folderSize(dir) {
  let total = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    total += e.isDirectory() ? folderSize(p) : fs.statSync(p).size;
  }
  return total;
}

const mb = (folderSize(outDir) / 1024 / 1024).toFixed(2);
console.log('[3/3] 打包完成！');
console.log(`  输出目录： ${outDir}`);
console.log(`  目录体积： ${mb} MB（零 node_modules 依赖）`);
console.log(`  目录配置： libraryDir=${portableConfig.libraryDir} | shortsDir=${portableConfig.shortsDir}`);
console.log('  本地模拟： 可直接运行 PORT=8090 ./release/映室-便携版/启动映室.command 验证便携版运行');
