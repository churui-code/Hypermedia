# 映室（Hypermedia / FilmBox）项目交接文档

> **文档版本**：v2.0.0  
> **适用对象**：接手二次开发、日常维护、跨平台打包部署与 QA 验收的工程师  
> **仓库分支**：`main`（远端 `git@github.com:churui-code/Hypermedia.git`）

---

## 1. 项目概览与核心设计原则

**映室**是一套面向家庭局域网与外接移动硬盘的本地影音播放系统：把存放影片的 Windows / macOS 电脑变成免安装的私有影院服务，PC、手机、平板在同一 Wi-Fi 下直接通过浏览器访问即可观影、刷短视频和管理片库。

### 核心设计约束（二次开发请务必遵守）

1. **后端零外部依赖**：`server.js` 与 `server/*.js` 仅使用 Node.js 原生内置模块（`node:http`、`node:fs`、`node:crypto`、`node:child_process`、`node:sqlite` 等），不引入 Express / better-sqlite3 等任何 npm 包。这使得打包后的绿色便携版**不需要 `node_modules`**，体积仅约 2.1 MB。
2. **双入口固定目录规范**：系统只扫描明确配置的两个入口目录，磁盘其他位置的杂文件不会被识别：
   - **通用影库（`libraryDir`）**：`影库 / 片源名称 / 片名 / 影片本体`（同一片名目录下 ≥2 个视频自动归为多集/系列；片源下直接放单文件也兼容）。
   - **短视频（`shortsDir`）**：`短视频 / 片源名称 / 作者 / 影片本体`（不聚合分集，全量按沉浸短视频流展示；少一层作者目录也兼容）。
3. **PC / 移动端独立布局与统一视觉体系**：
   - 服务端通过 `detectClient(req)` 解析 `User-Agent` 与 `Sec-CH-UA-Mobile` 判断终端（平板走移动版），并将结果注入 `index.html` 的 `window.__CLIENT__`；前端据此首屏直出 `DesktopLayout` 或 `MobileLayout`，无闪烁。
   - 双端共享 **Direction C 深色影院视觉体系**：底色 `#0e0f12`、主文字 `#f2f3f5`、主按钮米白、克制使用品牌红 `#e50914`（仅用于「映」字标、播放进度条、当前选中高亮边框）。
4. **4K 与外接移动硬盘优先原则**：
   - 严禁在每次视频流请求时扫盘；`/video/:id` 必须通过内存 Map / SQLite 做到 `O(1)` 定位。
   - 所有缓存（封面、动态短片、雪碧图、HLS 临时切片）统一落盘到 `.cache/`，**绝不写入或污染影片目录**（除非用户主动触发「转为标准 MP4」或文件管理操作）。
   - 检测到正片视频流活跃时，后台 FFmpeg 预热自动暂停让出磁盘 I/O。

---

## 2. 技术栈与运行环境

| 层级 | 选型 | 版本 / 说明 |
| --- | --- | --- |
| 运行时 | Node.js | **推荐 24 LTS（最低 22.5+ 启用内置 `node:sqlite`）**；更低版本自动降级 JSON 索引 |
| 媒体工具 | FFmpeg / FFprobe | 可选但强烈推荐；自动优先探测 `./runtime/`，再回退系统 PATH |
| 前端框架 | React + TypeScript + Vite | React 19.0 + TS 5.7 + Vite 6.1 |
| 样式与组件 | Tailwind CSS v3 + Radix / shadcn/ui + Lucide | Tailwind `3.4.17`（**注意 v3 语法限制，见第 8 节**） |
| 播放器内核 | `@vidstack/react` + `hls.js` | `hls.js` 离线打包，局域网断外网也可播 AVI/MKV 转流 |
| 交互动效 | `motion` + `vaul` + `swiper` + `sonner` + `qrcode` | 抽卡拖拽、移动端底部抽屉、竖屏短视频流、轻提示、局域网二维码 |

---

## 3. 系统架构与数据流

```
┌─────────────────────────────────────────────────────────────────────┐
│ 磁盘影片（外接硬盘或本地盘）                                           │
│   ├── 影库/片源名称/片名/影片本体 (.mp4/.mkv/.avi/.srt/cover.jpg...)   │
│   └── 短视频/片源名称/作者/影片本体                                     │
└───────────────────────────────┬─────────────────────────────────────┘
                                │ 增量扫盘 (size + mtimeMs)
┌───────────────────────────────▼─────────────────────────────────────┐
│ Node.js 本地服务 (server.js)                                         │
│  ├─ 认证层：单共享口令 + HMAC-SHA256 HttpOnly Cookie + IP 限速         │
│  ├─ 索引层 (server/store.js)：node:sqlite (data/library.db) / JSON   │
│  ├─ 缓存引擎 (server/media-cache.js)：ffprobe / 封面 / 预览 / 8x6雪碧图│
│  ├─ 转码引擎 (server/transcoder.js)：按需 VOD HLS 转流 + 永久转 MP4    │
│  ├─ 文件管理：mkdir / rename / move / delete + 状态/索引同步迁移       │
│  └─ 静态托管：dist/ + 注入 __AUTH__ / __CLIENT__ 到 index.html         │
└───────────────────────────────┬─────────────────────────────────────┘
                                │ 局域网 HTTP (0.0.0.0:8080)
          ┌─────────────────────┴─────────────────────┐
          ▼                                           ▼
  DesktopLayout (PC 宽屏工作台)                MobileLayout (移动端/平板)
  ├─ Sidebar 固定侧栏 + WatchView 观影页       ├─ HomeScreen 抽卡决策首页
  ├─ WatchStoryboardStrip 整片速览条           ├─ BrowseScreen 文件夹+长按多选
  ├─ ShortsView 全屏短视频流                   ├─ ClipsFeed 抖音式竖屏流
  ├─ BrowseView 右键/框选文件管理              ├─ DetailSheet Vaul 底部抽屉
  └─ SettingsView 目录/缓存/局域网二维码        └─ MobilePlayer 全屏手势播放器
                         └──────────┬──────────┘
                                    ▼
             共用核心播放器：src/components/video-player/VideoPlayer.tsx
             共用缩略图引擎：src/components/video-player/StoryboardStrip.tsx
```

---

## 4. 目录与文件全量清单

### 4.1 根目录与启动/打包脚本

| 文件 / 目录 | 作用 | 是否进 Git |
| --- | --- | --- |
| `server.js` | HTTP 服务端主入口（路由、扫盘、认证、Range 流、文件管理、SSR 注入） | 是 |
| `server/store.js` | `node:sqlite` / JSON 增量索引与用户状态（标签、片单）持久化 | 是 |
| `server/media-cache.js` | FFmpeg/FFprobe 探测、封面/动态短片/8×6 雪碧图缓存队列与 4K I/O 避让 | 是 |
| `server/transcoder.js` | 非原生格式按需 VOD HLS 实时转流 + 一键转标准 MP4 串行队列 | 是 |
| `config.json` | 默认运行配置（端口、双入口路径、口令、扫描深度、支持扩展名） | 是 |
| `一键启动.bat` | Windows 双击一键初始化（自动 `npm install/build`）并启动打开浏览器 | 是（CRLF） |
| `打包外接硬盘便携版.bat` | Windows 双击打包便携版，并自动拷贝本机 `node/ffmpeg/ffprobe` 到 `runtime/` | 是（CRLF） |
| `一键启动.command` | macOS 双击启动脚本 | 是（LF） |
| `scripts/pack-portable.mjs` | 零依赖便携版构建脚本（输出至 `release/映室-便携版/`） | 是 |
| `scripts/gen-demo-videos.swift` | macOS 本地生成演示影库（`npm run demo:videos`） | 是 |
| `.gitattributes` | 强制 `.bat/.cmd` 为 CRLF、`.command/.sh` 为 LF，避免 Windows 乱码闪退 | 是 |
| `README.md` | 面向使用者的快速启动卡与功能说明 | 是 |
| `DIRECTORY_STRUCTURE.md` | 早期硬盘目录整理规范（供外部脚本或 AI 整理存量盘使用） | 是 |
| `dist/` | Vite 前端生产构建产物（`server.js` 直接托管此目录） | 否（忽略） |
| `data/` | 运行时持久化：`library.db`、`progress.json`、`.session-secret`、`metadata.json` | 否（忽略） |
| `.cache/` | 媒体缓存：`thumbs/`、`previews/`、`storyboards/`、`hls/` | 否（忽略） |
| `release/` | 打包输出的便携目录或 `.zip` 分发包 | 否（忽略） |
| `runtime/` | 可选放置绿色 `node.exe` / `ffmpeg.exe` / `ffprobe.exe` | 否（忽略） |
| `demo/` | 本地测试用演示影库 | 否（忽略） |

### 4.2 前端源码（`src/`）— 现役 v2.0 核心模块

| 路径 | 职责 |
| --- | --- |
| `src/main.tsx` | React 挂载入口与样式加载 |
| `src/App.tsx` | 顶层容器：会话校验、口令页切换、拉取影片/进度/用户状态、双端布局分发、Toast |
| `src/types.ts` | 前后端共享核心 TypeScript 类型（`Movie`、`Episode`、`BrowseEntry`、`CacheStatus`、`ConvertJob`、`StoryboardMeta` 等） |
| `src/layout.ts` | `DesktopLayout` 与 `MobileLayout` 共享的 `LayoutProps` 接口 |
| `src/lib/api.ts` | 全量后端 HTTP API 客户端封装（含 `ApiError` 与本地进度双写工具） |
| `src/lib/device.ts` | 读取 `window.__CLIENT__` 与 `?client=desktop\|mobile` 调试覆盖 |
| `src/lib/local.ts` | 浏览器本地偏好（`cardPreview`、`clipsAutonext`、`searchHistory`、本地标签/片单兜底） |
| `src/lib/lan.ts` | 局域网地址提取与展示格式化 |
| `src/lib/utils.ts` | `cn()`、`fmtTime()`、时间/元信息格式化工具 |
| `src/components/video-player/VideoPlayer.tsx` | **双端共用播放器**：Vidstack 内核、离线 `hls.js`、外挂字幕、自定义封面截帧、长按 2×、适应/铺满、剧场模式、桌面自动隐藏控制层、进度条单帧预览 |
| `src/components/video-player/StoryboardStrip.tsx` | **共享整片缩略图引擎**：`useMovieStoryboard`（模块级缓存）、PC 观影页下方 `WatchStoryboardStrip`、全屏/移动端 `PlayerStoryboardOverlay` |
| `src/components/FileManageDialogs.tsx` | 新建文件夹、重命名、目标目录选择器（移动）、删除确认弹窗（PC/移动共用） |
| `src/components/ConvertMp4Action.tsx` | 非原生格式「转为标准 MP4」按钮、进度条轮询与确认弹窗 |
| `src/components/Cover.tsx` | 通用封面组件（服务端缓存封面 > 手动封面 > 排版兜底） |
| `src/components/LoginScreen.tsx` | PC 端口令门禁页 |
| `src/components/DetailSheet.tsx` | PC 端影片详情弹窗（供卡片更多信息查看） |
| `src/layouts/DesktopLayout.tsx` | PC 端外壳：导航切换、目录返回、键盘快捷键（`/` 搜索）、全局状态联动 |
| `src/desktop/Sidebar.tsx` | PC 左侧固定导航栏（首页、影库、短视频、我的片单、片源目录、我的标签、设置） |
| `src/desktop/HomeView.tsx` | PC 首页：推荐 Banner、继续观看、最近更新、片源分区 |
| `src/desktop/WatchView.tsx` | **PC 观影页**：左播放器（支持 `T` 剧场宽屏）+ 下方整片画面速览条 + 同片源相关 + 右侧选集/为你推荐（支持换一批） |
| `src/desktop/BrowseView.tsx` | PC 目录浏览与文件管理（右键上下文菜单、鼠标框选多选、批量移动/删除、重命名、新建文件夹、内嵌搜索） |
| `src/desktop/ShortsView.tsx` | PC 全屏短视频流（横竖屏统一铺满、TikTok 风格半透明悬浮控件、键盘 `↑/↓/Space/←/→/M`） |
| `src/desktop/CollectionView.tsx` | PC「我的片单」与按标签筛选视图 |
| `src/desktop/SearchView.tsx` | PC 实时搜索页 |
| `src/desktop/SettingsView.tsx` | PC 设置页：双入口目录热修改、FFmpeg/缓存预热与清理、播放偏好、离线局域网二维码 |
| `src/desktop/ui.tsx` | PC 通用卡片、视频缩略图帧预览（16:10）与标题组件 |
| `src/layouts/MobileLayout.tsx` | 移动端外壳：基于浏览器 History API 的分层路由栈（系统返回键逐层关闭） |
| `src/mobile/HomeScreen.tsx` | 移动端抽卡决策首页 + 继续观看 + 按标签筛选 |
| `src/mobile/Deck.tsx` / `PickOverlay.tsx` | Motion 驱动的左右滑动抽卡牌堆与全屏抽卡浮层 |
| `src/mobile/BrowseScreen.tsx` | 移动端文件夹浏览 + 融合搜索 + **长按多选** + 底部操作栏 + 正常浏览态目标目录移动 |
| `src/mobile/ClipsFeed.tsx` | 移动端抖音式竖屏短视频流（Swiper 仅挂载前后各 1 条视频、长按调进度、自定义暂停图标） |
| `src/mobile/DetailSheet.tsx` | Vaul 底部抽屉详情（标签管理、选集、同系列 16:10 卡片、转为 MP4） |
| `src/mobile/Player.tsx` | 移动端全屏播放器 Portal 包装 |
| `src/mobile/PreviewVideo.tsx` | 卡片静音动态预览组件（优先服务端缓存短片，进入视口才加载） |
| `src/mobile/MineScreen.tsx` | 移动端「我的」：继续观看、16:10 卡片片单、缓存状态、设置、局域网地址 |
| `src/mobile/SearchScreen.tsx` | 移动端搜索页 |
| `src/mobile/LoginScreen.tsx` | 移动端口令门禁页 |
| `src/mobile/ConfirmDialog.tsx` | 二次确认弹窗 |
| `src/mobile/contract.ts` | 双端共享业务选择器（`videoSrc`、`isClip`、`isPlayable`、`episodeToPlay`、`allTags` 等） |
| `src/mobile/ui.tsx` | 移动端字标、按钮、芯片、横向列表基础 UI |
| `src/components/ui/*` | shadcn/ui 基础原子组件 |

### 4.3 历史遗留文件（当前 v2.0 入口未引用，接手勿误改）

以下文件为早期 v1 Netflix 顶部导航版保留产物，目前 `App.tsx` 与 `DesktopLayout.tsx` 均不再挂载：
- `src/pages/HomePage.tsx`、`LibraryPage.tsx`、`SearchPage.tsx`、`SettingsPage.tsx`
- `src/components/DesktopTopNav.tsx`、`NetflixCard.tsx`、`Row.tsx`、`Art.tsx`、`Player.tsx`
- `public/`（仅在 `dist/index.html` 不存在时作为极简回退）
- `organize.js`（独立的 CLI 硬盘整理脚本，与在线服务运行无关）

---

## 5. 配置项与环境变量

优先级：**命令行环境变量 > `config.json` > 内置默认值**。

| `config.json` 字段 | 对应环境变量 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `port` | `PORT` | `8080` | HTTP 监听端口（固定绑定 `0.0.0.0`） |
| `libraryDir` | `LIBRARY_DIR`（兼容 `LIBRARY_DIRS` / `MOVIE_DIRS`） | `./demo/影库` | 通用影库根目录（支持相对路径，相对 `server.js` 所在目录解析） |
| `shortsDir` | `SHORTS_DIR`（兼容 `SHORTS_DIRS`） | `./demo/短视频` | 短视频根目录（便携版默认 `../短视频`） |
| `scanDepth` | — | `6` | 递归扫描最大深度 |
| `accessPassword` | `FILMBOX_PASSWORD` | `"filmbox"` | 共享访问口令；设为空字符串 `""` 关闭门禁 |
| `cacheDir` | `CACHE_DIR` | `.cache` | 媒体缓存目录（建议放本机 SSD） |
| `ffmpegPath` | `FFMPEG_PATH` | `""` | 手动指定 `ffmpeg` 可执行文件路径（留空则自动探测） |
| `ffprobePath` | `FFPROBE_PATH` | `""` | 手动指定 `ffprobe` 可执行文件路径 |
| `videoExts` | — | 见 `config.json` | 识别的视频扩展名白名单 |

**CLI 启动参数**：`node server.js --open` 启动监听成功后自动调用系统默认浏览器打开 `http://localhost:<port>`（跨 Windows `start` / macOS `open` / Linux `xdg-open`）。

---

## 6. 后端核心机制详解

### 6.1 认证与安全（`server.js`）
- 验证口令通过 `crypto.timingSafeEqual` 常量时间比对，避免时序侧信道。
- 登录成功后签发 `filmbox_sess` Cookie（`HttpOnly; SameSite=Lax; Path=/`，有效期 30 天），签名密钥首次生成并保存在 `data/.session-secret`，服务重启不掉登录。
- 单 IP 5 分钟内连续输错 8 次触发 5 分钟临时锁定（`429 Too Many Requests`）。
- 除 `/api/session`、`/api/login`、`/api/logout`、`/api/health` 以及入口静态资源外，所有 `/api/*` 与 `/video/*` 均强制校验 Cookie，未登录返回 `401`。

### 6.2 影片 ID、增量索引与数据库（`server/store.js`）
- **稳定 ID 生成**：`sha1(`${rootId}:${rel}`).slice(0, 14)`（其中 `rel` 统一使用正斜杠 `/`）。
- **SQLite 表结构（`data/library.db`）**：
  - `media_files`：主键 `id`，记录 `root_id, rel, full_path, size, mtime_ms, duration, width, height, resolution, vcodec, acodec, probe_status, thumb_status, preview_status, updated_at`，建有索引 `idx_media_root_rel(root_id, rel)`。
  - `user_state`：键值表（`key TEXT PRIMARY KEY, value TEXT, updated_at INTEGER`），存放跨设备同步的 `tags`（`Record<movieId, string[]>`）和 `watchlist`（`string[]`）。
- **exFAT 外接硬盘容错**：初始化优先尝试 `PRAGMA journal_mode = WAL;`，在部分不支持 WAL 锁的 exFAT 移动硬盘上自动回退为 `PRAGMA journal_mode = DELETE;`。
- **文件变更同步迁移**：通过 `/api/fs/rename`、`/api/fs/move`、`/api/fs/delete` 或 MP4 替换操作变更路径时，同步迁移或清理 `media_files`、`progress.json`、`user_state`（标签与片单）及 `.cache/` 缓存文件，防止进度和标签丢失。

### 6.3 Range 视频流与 4K 性能优化（`server.js`）
- `/video/:id` 直接从内存索引 Map `O(1)` 取文件路径，不触发目录扫描。
- `HEAD /video/:id` 仅返回 `Content-Length`、`Accept-Ranges: bytes`、`Content-Type`，零磁盘内容读取。
- 对浏览器常见的开放式区间请求（`Range: bytes=0-`），服务端自动封顶单次响应块为 **8 MB**（`MAX_OPEN_RANGE = 8 * 1024 * 1024`），防止浏览器预读整部 4K 大片打满外接硬盘；客户端断连或拖动进度时监听 `res.on('close')` 立即 `stream.destroy()` 释放文件描述符。
- 流开启/关闭时调用 `mediaCache.beginStream()` / `mediaCache.endStream()` 维护活跃流计数；只要有活跃正片流（及结束后 2.5 秒冷却期内），后台低优先级缓存队列自动暂停。

### 6.4 媒体缓存与整片雪碧图（`server/media-cache.js`）
- 二进制探测顺序：`config.ffmpegPath` → `runtime/ffmpeg(.exe)` → `runtime/bin/ffmpeg(.exe)` → `runtime/ffmpeg/bin/ffmpeg(.exe)` → 系统 PATH。所有子进程均带 `windowsHide: true`（Windows 绝不弹黑框）。
- 缓存目录结构：
  - `.cache/thumbs/<id>.jpg`（宽 480px JPEG；若同目录存在手动封面 `同名图 / cover / poster / folder` 则优先直出手动封面，用户点击播放器「设为封面」则覆盖为自定义图）
  - `.cache/previews/<id>.mp4`（720p 静音 6 秒 H.264 动态短片，供卡片与抽卡预览）
  - `.cache/storyboards/<id>.jpg` + `<id>.json`（最多 48 帧 `160×90` 拼成的 8×6 整片雪碧图，按需异步生成）

### 6.5 非原生格式实时转流与转 MP4（`server/transcoder.js`）
- 支持将浏览器不原生支持的 `AVI / MKV / MOV / WMV / RMVB / FLV / TS / M2TS / MPG / 3GP` 自动转为可拖动 VOD HLS（固定 4 秒/片）：
  - `GET /api/hls/:id/index.m3u8` 一次性生成完整 VOD 播放列表（客户端立刻拿到总时长并支持拖动至任意时间点）。
  - 非 AVI 且原视频流已是 H.264 时走 `-c:v copy` 无损换壳（极低 CPU）；否则实时转码 H.264 + AAC。
  - 请求切片未就绪时：若当前 ffmpeg 正在生成临近切片（≤3 片）则等待出片，否则立即按目标切片时间重定位启动 ffmpeg。
  - 闲置 45 秒自动杀进程，10 分钟自动删除临时切片，服务退出（`SIGINT`/`SIGTERM`）全量回收子进程。
- **一键转标准 MP4**（`POST /api/convert`）：单并发串行队列，实时解析 ffmpeg `-progress` 输出计算百分比，先写临时 `.converting.mp4` 再原子重命名，失败不破坏源文件；勾选替换原文件时自动迁移进度/标签/片单。

---

## 7. 完整 HTTP API 契约

除标注「免登录」的接口外，均需已通过口令验证（Cookie `filmbox_sess`）。

| 分组 | 方法 | 路径 | 说明 |
| --- | --- | --- | --- |
| **认证** | `GET` | `/api/session` | 免登录；返回 `{ authenticated, passwordRequired }` |
| | `POST` | `/api/login` | 免登录；Body `{ password }`，校验口令并下发 Cookie |
| | `POST` | `/api/logout` | 免登录；清除会话 Cookie |
| | `GET` | `/api/health` | 免登录；健康检查 `{ ok: true }` |
| **片库** | `GET` | `/api/movies` | 返回完整片库（`?refresh=1` 强制重新扫盘），含 `roots`、`folders`、`lanUrls`、`capabilities` |
| | `GET` | `/api/browse` | 无参数返回根目录列表；`?root=<id>&path=<rel>` 返回该目录下文件夹与视频列表 |
| **播放与媒体** | `GET/HEAD` | `/video/:id` | `O(1)` 原生视频流（支持 HTTP Range，开放区间 8 MB 封顶） |
| | `GET/HEAD` | `/api/hls/:id/index.m3u8` | 非原生格式 VOD HLS 播放列表（需 FFmpeg） |
| | `GET/HEAD` | `/api/hls/:id/seg_XXXXX.ts` | 按需出片 / 重定位的 HLS TS 分片 |
| | `GET/HEAD` | `/api/subtitle/:id/:idx` | 输出指定外挂字幕（自动转为标准 WebVTT / 兼容编码） |
| | `GET/HEAD` | `/api/thumb/:id` | 获取封面图（自定义/手动封面优先，其次按需 FFmpeg 生成） |
| | `POST` | `/api/thumb/:id` | Body `{ dataUrl }`（JPEG/PNG base64），保存播放器当前帧为自定义封面 |
| | `GET/HEAD` | `/api/preview/:id` | 获取 720p 静音动态预览短片（支持 Range） |
| | `GET/HEAD` | `/api/storyboard/:id` | 返回雪碧图元信息 `StoryboardMeta`；未就绪时触发后台生成 |
| | `GET/HEAD` | `/api/storyboard/:id/sprite.jpg` | 获取 8×6 整片缩略图雪碧图 |
| **转码队列** | `POST` | `/api/convert` | Body `{ id, replaceOriginal? }`，将非原生视频加入后台转 MP4 队列 |
| | `GET` | `/api/convert/status` | 返回全部转码任务状态与进度 `{ jobs: ConvertJob[] }` |
| **缓存管理** | `GET` | `/api/cache/status` | 返回索引引擎、FFmpeg 状态、缓存数量/体积、队列长度、活跃流数 |
| | `POST` | `/api/cache/warm` | Body `{ includePreviews? }`，手动触发后台封面/预览预热 |
| | `POST` | `/api/cache/clear` | 清空 `.cache/` 并重置索引缓存标记 |
| **用户数据** | `GET` | `/api/progress` | 读取全部影片播放进度 `ProgressMap` |
| | `POST` | `/api/progress` | Body `{ id, position, duration, title, completed }` 更新单条；传 `{}` 清空全部 |
| | `GET` | `/api/user-state` | 读取跨设备同步的 `{ tags, watchlist }` |
| | `POST` | `/api/user-state` | Body `{ tags?, watchlist? }` 增量保存标签或片单 |
| **配置与文件** | `POST` | `/api/config/dirs` | Body `{ libraryDir, shortsDir }`，校验并写入 `config.json` 后立即热重载扫盘 |
| | `GET` | `/api/fs/dirs` | 返回两个入口根目录下的完整文件夹树（供移动弹窗选择目标） |
| | `POST` | `/api/fs/mkdir` | Body `{ root, path, name }`，在指定目录新建子文件夹 |
| | `POST` | `/api/fs/rename` | Body `{ root, rel, newName }`，重命名文件或文件夹（同步迁移索引与用户数据） |
| | `POST` | `/api/fs/move` | Body `{ srcRoot, srcRel, dstRoot, dstDir }`，跨目录移动（支持跨盘符 copy+unlink 回退） |
| | `POST` | `/api/fs/delete` | Body `{ root, rel }`，递归删除文件或文件夹并清理关联数据 |

---

## 8. 播放器与前端关键交互规范

### 8.1 快捷键（PC 端）

| 场景 | 按键 | 行为 |
| --- | --- | --- |
| 全局 | `/` | 聚焦侧边栏搜索框 |
| 观影页 / 播放器 | `Space` / `K` | 播放 / 暂停 |
| | `←` / `→` | 后退 / 快进 10 秒 |
| | `↑` / `↓` | 音量 +10% / -10% |
| | `M` | 静音切换 |
| | `F` | 进入 / 退出全屏 |
| | `T` | 切换 PC 观影页剧场宽屏模式 |
| | `Esc` | 退出全屏或关闭浮层 |
| PC 短视频流 | `↑` / `↓` / 滚轮 | 上一条 / 下一条 |
| | `Space` / `←` / `→` / `M` | 播放暂停 / 快退快进 / 静音 |

### 8.2 移动端核心手势与导航约定
- **无底部 Tab 栏**：首页即抽卡决策根页，通过 `window.history.pushState` 维护分层栈（`browse / search / mine / clips / detail / pick / player / confirm`），手机物理返回键 / 左滑返回逐层关闭。
- **播放器手势**：单击显隐控制层、双击左右半区 ±10 秒、画面左右滑动调相对时间、长按画面 `2×`（已是 2× 时 `3×`）倍速快进、右上角一键打开全屏整片画面速览图墙。
- **文件管理**：长按目录项进入多选态，底部弹出无遮罩操作栏；点击「移动」后切换到正常目录浏览交互，可逐级进入目标目录后一键「移动到此处」。

---

## 9. 工程踩坑与交接红线（必读）

1. **Tailwind v3 非标准透明度必须使用方括号语法**
   - 项目使用 Tailwind CSS `3.4.17`，不支持 v4 的任意数字透明度简写。
   - **正确**：`bg-black/[.82]`、`bg-white/[.12]`、`ring-white/[.08]`
   - **错误**：`bg-black/82`、`bg-white/12`（Tailwind v3 会静默忽略，导致背景完全透明！）
2. **Flex 布局中的可滚动区域（尤其移动端全屏浮层）**
   - 必须从外层到滚动层传递 `min-h-0`，并且把滚动容器（`overflow-y-auto touch-pan-y overscroll-contain`）与内部的 CSS Grid 分离，避免 iOS/Safari 及嵌套 Flex 下出现「内容超出却滚不动」。
3. **PC 桌面端播放器控制层自动隐藏的合成事件陷阱**
   - 隐藏控制层时元素显隐变化会触发浏览器在原鼠标坐标补发一次合成 `pointermove`。`VideoPlayer.tsx` 已在根容器统一判断真实位移（`dx² + dy² >= 16`）才唤起控制层，并在 `pointerleave` 立即收起；修改此处务必保留位移阈值判定。
4. **整片缩略图速览的 4K 保护与缓存复用**
   - `StoryboardStrip.tsx` 中的 `useMovieStoryboard` 采用模块级缓存，进度条悬停、观影页速览条、全屏/移动端图墙共享同一份帧。
   - 未装 FFmpeg 时，仅对 `< 150 MB` 原生 MP4 使用单条离屏 `<video>` 抽 16 帧兜底，**严禁放开对 4K 大片的本地浏览器抽帧**；且第 0 秒抽帧自动向后偏移最多 2 秒避开黑屏淡入。
   - `WatchStoryboardStrip` 的折叠状态（`collapsed`）只控制视图折叠，**不能把 `hasSource` 绑定到 `enabled`**，否则点折叠箭头会导致整栏卸载消失。
5. **Windows 批处理脚本编码与语法**
   - 所有 `.bat` 必须为 **UTF-8 + CRLF**（由 `.gitattributes` 锁定）并首行执行 `chcp 65001 >nul`。
   - `.bat` 内调用 `npm` 必须写成 `call npm ...`（不加 `call` 会在 `npm.cmd` 结束后直接退出整个批处理脚本）。
6. **外接硬盘安全弹出**
   - 服务运行时会持有 `data/library.db` 文件句柄；拔盘前务必关闭命令行窗口（或 `Ctrl+C`）让进程正常退出并回收所有 FFmpeg 子进程。

---

## 10. 构建、打包与发版流程

### 日常开发与联调

```bash
# 终端 1：启动后端（默认 8080，实时托管 dist/）
node server.js

# 终端 2：启动 Vite 前端热更新（代理 /api 与 /video 到 8080）
npm run dev
```

> 仅修改前端代码时，执行 `npm run build` 后刷新页面即生效，无需重启 `node server.js`；修改 `server.js` 或 `server/*.js` 后需重启服务端进程。

### 构建与发布检查清单

```bash
# 1. 类型检查 + 生产构建（零 TS 报错）
npm run build

# 2. 生成零依赖便携目录（release/映室-便携版/）
npm run pack:portable -- --skip-build

# 3. 本地模拟便携版运行（完全脱离 node_modules 验证）
PORT=8090 "./release/映室-便携版/启动映室.command"
```

### 组装 Windows 完整免环境压缩包（插空白 Windows 即跑）
- **在 Windows 电脑上**：直接双击根目录 `打包外接硬盘便携版.bat`，自动把本机 `node.exe`、`ffmpeg.exe`、`ffprobe.exe` 复制到 `release/映室-便携版/runtime/`。
- **在 macOS 上交叉打包 Windows 版**：下载官方 Windows x64 的 `node.exe`（Node 24 LTS）与 `ffmpeg.exe` / `ffprobe.exe`（Gyan.dev release essentials）放入 `release/映室-便携版/runtime/`，再用 `zip -r -X` 打成 `.zip`（避免带入 macOS `__MACOSX` 垃圾目录）。

### 发版前建议验收项
- [ ] `npm run build` 零错误通过，终端控制台无未捕获异常。
- [ ] PC 端（`?client=desktop`）：首页渲染、进入观影页播放、整片画面速览横条/展开全部/收起箭头、剧场模式 `T`、短视频上下切换与键盘控制、目录浏览右键/框选移动重命名、设置页二维码展示。
- [ ] 移动端（`?client=mobile`）：抽卡拖拽、进片库长按多选移动、短视频滑动与播放、全屏播放器整片画面速览图墙上下滚动与点击精准跳转、系统返回键逐层关闭。
- [ ] 便携包校验：`config.json` 为相对路径 `../影库` 与 `../短视频`，`启动映室.bat` 为 CRLF。

---

## 11. 已知边界与后续可扩展方向

- **无多用户权限隔离**：当前定位家庭局域网单口令共享，所有终端共用同一份播放进度、标签与片单；如未来需多人独立记录，可在 `user_state` 与 `progress` 上增加 `profile_id` 维度。
- **前端首包体积**：当前主 bundle 约 `1.7 MB`（gzip ~`540 KB`，含 `hls.js` 与 `vidstack`），局域网毫秒级加载无压力；如后续面向公网低带宽部署，可将 `hls.js` 与 `qrcode` 进一步动态拆包。
- **元数据刮削（可选扩展）**：当前完全离线、不依赖外部电影数据库 API，按文件夹与文件名解析；若未来希望引入 TMDB 海报与简介，可在 `server/media-cache.js` 同级新增可选刮削模块并将结果落库到 `media_files` 扩展列。
