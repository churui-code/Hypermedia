# 映室 · 家庭影库

一套跑在局域网里的家庭影库与短视频播放系统：把存有影片的电脑或外接硬盘变成私人影院，电脑、手机、平板在同一 Wi-Fi 下扫码即看，无需 NAS、公网或云服务。

---

## 一、傻瓜启动指南（拿去新电脑怎么用）

### 方式 A：直接从 GitHub 拉下来运行（Windows / macOS）

1. **安装运行环境（仅首次需要）**
   - **必需 · Node.js 24 LTS**：在 Windows PowerShell 运行 `winget install OpenJS.NodeJS.LTS`（或去 [nodejs.org](https://nodejs.org/) 下载 LTS 安装包一路下一步）。
   - **强烈推荐 · FFmpeg**（支持 AVI/MKV 实时播放、一键转 MP4、4K 封面与整片画面速览加速）：PowerShell 运行 `winget install Gyan.FFmpeg`（macOS 用 `brew install ffmpeg`）。
2. **双击启动**
   - **Windows**：直接双击根目录的 **`一键启动.bat`**
   - **macOS**：直接双击根目录的 **`一键启动.command`**
   - 首次双击会自动执行 `npm install` + `npm run build` 并弹出浏览器；以后再双击秒开。
3. **连接你的影片目录**
   - 进网页后输入默认口令 `filmbox`，点左下角 **设置** → 填上你的「影库目录」和「短视频目录」→ 保存即可立刻生效。
   - 手机看片：在 **设置** 页面直接用手机扫局域网二维码。
4. **关闭服务**
   - 看完直接关闭黑色命令窗口（或按 `Ctrl+C`）即可停止服务。

---

### 方式 B：打包成「外接硬盘绿色便携版」（插任意 Windows 电脑双击即看）

1. 在装好 Node.js（和可选 FFmpeg）的 Windows 电脑上，双击根目录的 **`打包外接硬盘便携版.bat`**。
2. 脚本会自动构建并把本机 `node.exe`、`ffmpeg.exe`、`ffprobe.exe` 一并打入 `release/映室-便携版/runtime/`，完成后会自动打开输出目录。
3. 把整个 **`映室-便携版`** 文件夹拷进外接硬盘根目录，与 `影库`、`短视频` 平级：
   ```
   外接硬盘/
   ├── 影库/           ← 影库/片源名称/片名/影片本体
   ├── 短视频/         ← 短视频/片源名称/作者/影片本体
   └── 映室-便携版/     ← 双击里面的「启动映室.bat」即可
   ```
4. 以后插到任何空白 Windows 电脑，无论盘符变成 `E:` 还是 `G:`，都只需双击 **`启动映室.bat`**（拔硬盘前关闭黑框即可安全停止服务）。

> 纯程序体积仅 **约 2.3 MB**（零 `node_modules`）；带上 `node.exe` 约 90 MB，带齐 `node.exe` + `ffmpeg/ffprobe` 全功能版约 210～250 MB。

---

## 二、目录规范（固定双入口）

程序只扫描配置好的两个入口目录，硬盘其他位置的杂文件不会被识别：

- **通用影库（`libraryDir`）**：`影库 / 片源名称 / 片名 / 影片本体`
  - 同一片名目录下有 ≥2 个视频时自动归为多集/系列；片源下直接放单文件同样兼容。
- **短视频（`shortsDir`）**：`短视频 / 片源名称 / 作者 / 影片本体`
  - 全部按单条沉浸竖屏/横屏短视频展示，少一层作者目录同样兼容。

配置文件 [config.json](config.json) 示例：

```json
{
  "port": 8080,
  "libraryDir": "D:\\Media\\影库",
  "shortsDir": "D:\\Media\\短视频",
  "scanDepth": 6,
  "accessPassword": "filmbox"
}
```

> 留空 `"accessPassword": ""` 可关闭口令门禁；也可用环境变量 `LIBRARY_DIR` / `SHORTS_DIR` / `PORT` / `FILMBOX_PASSWORD` 临时覆盖。

---

## 三、核心特性

- **双端独立体验**：服务端自动识别 PC / 移动端下发独立界面（调试可用 `?client=desktop` 或 `?client=mobile` 强制切换）。
  - **PC 端**：左侧固定导航 + 右侧宽幕观影页（左播放器 + 下方整片画面速览条 + 同片源相关 + 右侧选集/为你推荐），支持剧场宽屏模式（`T`）、TikTok 风格全屏短视频流（`↑/↓/空格/←/→/M`）以及右键/框选批量移动、重命名、删除文件与文件夹。
  - **移动端**：无底栏抽卡决策首页、长按多选文件管理、抖音式竖屏短视频流、底部抽屉详情与全屏手势播放器。
- **全功能影院播放器**（[VideoPlayer.tsx](src/components/video-player/VideoPlayer.tsx)）：
  - **整片画面速览**：PC 观影页正下方常驻可展开缩略图条，PC 全屏与移动端支持一键呼出整片缩略图墙，点选画面直接跳转。
  - **外挂字幕**：自动识别同目录 `.srt` / `.vtt` / `.ass` 字幕并支持多轨切换。
  - **实用工具**：长按画面 `2×` 倍速、适应/铺满切换、一键截取当前帧设为自定义封面、键盘与触屏手势快进快退。
- **全格式兼容与 4K 外接硬盘优化**：
  - MP4 / M4V / WebM / OGG 原生直出，HTTP Range `O(1)` 寻址 + 8 MB 分块上限 + 断连立即释放文件句柄。
  - AVI / MKV / MOV / WMV / FLV / RMVB / TS 检测到 FFmpeg 后自动开启 **HLS 实时转码/无损重封装秒播**，并支持界面一键后台**「转为标准 MP4」**。
  - Node 22.5+ 自动启用零编译内置 **`node:sqlite`** 增量索引与跨设备数据同步（进度、片单、标签），FFmpeg 将 4K 封面、动态短片与整片雪碧图缓存至本机 `.cache/`（播放正片时自动暂停后台预热，绝不抢外接硬盘带宽）。

---

## 四、开发者命令

```bash
npm install                        # 安装前端依赖
npm run dev                        # 启动前端热更新（需另开终端跑 node server.js）
npm run build                      # TypeScript 检查 + 生产构建到 dist/
node server.js                     # 启动本地服务（加 --open 自动打开浏览器）
npm run pack:portable              # 生成零依赖绿色便携目录到 release/映室-便携版/
npm run pack:portable -- --demo    # 便携版指向演示影库，方便本地模拟验证
npm run demo:videos                # macOS 本地生成演示影库（不进 Git）
```

> **开发者 / 交接维护必读**：完整架构设计、全量文件职责、26 个 HTTP API 契约、SQLite 表结构、播放器/转码内部机制及踩坑红线请直接查阅 **[PROJECT_HANDOVER.md](PROJECT_HANDOVER.md)**。
> 详细硬盘目录整理规则可参考 [DIRECTORY_STRUCTURE.md](DIRECTORY_STRUCTURE.md)。
