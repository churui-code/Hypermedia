# 映室 · 家庭影库

一套跑在局域网里的家庭影片播放系统：把存有影片的电脑变成服务器，手机、平板、电脑在同一 Wi-Fi 下用浏览器打开就能看。不需要 NAS、不需要公网、不需要云服务。

前端使用 **Vite + React + TypeScript + Tailwind CSS + shadcn/ui**，后端是零外部依赖的 Node.js 服务，负责目录扫描、Range 视频流与播放进度持久化。

---

## 一、方案概览

### 整体架构

```
┌──────────────────────────────────────────────────────────┐
│  影片硬盘（本地任意目录，可多目录）                          │
│  电影 / 剧集 / 短视频 / 纪录片 / 动画 …                      │
└──────────────────────┬───────────────────────────────────┘
                       │ 递归扫描（标准结构按层级解析，否则关键词推断）
┌──────────────────────▼───────────────────────────────────┐
│  Node.js 本地服务器  server.js  （零外部依赖）              │
│  ├─ 访问口令门禁      口令 + 签名 Cookie（挡住随意进入）     │
│  ├─ 静态页面服务      /          ← 托管 dist/ 构建产物       │
│  ├─ 影片元数据 API    /api/movies                          │
│  ├─ 播放进度 API      /api/progress（GET / POST）           │
│  └─ 视频流（Range）   /video/:id  ← 支持拖动进度条           │
└──────────────────────┬───────────────────────────────────┘
                       │ 局域网 HTTP（绑定 0.0.0.0）
        ┌──────────────┼──────────────┐
        ▼              ▼              ▼
     手机浏览器      平板浏览器      电脑浏览器
        └──────────────┴──────────────┘
              React Web App（响应式，无需安装）
```

### 技术选型

| 层 | 选型 | 原因 |
|---|---|---|
| 前端框架 | React 19 + TypeScript + Vite | 组件化、页面级入口切换，类型安全，构建快 |
| UI 组件 | Tailwind CSS + shadcn/ui（Radix + cva + lucide） | 统一组件规范，避免手写样式口径不一 |
| 播放器（PC / 移动端共用） | `@vidstack/react` | 现成的控制层：进度条可拖、无操作自动隐藏、倍速菜单、全屏锁横屏、键盘手势，不手写播放器 |
| 移动端动效 | `motion` | 抽卡拖拽、浮层进出只动 transform/opacity |
| 移动端底部浮层 | `vaul`（shadcn Drawer） | 详情从底部升起、可拖拽关闭、内部可滚动 |
| 短视频竖屏流 | `swiper`（vertical + mousewheel + keyboard） | 抖音式上下滑动吸附切换 |
| 轻提示 / 确认框 | `sonner` / shadcn `AlertDialog` | 不手写 toast 和确认弹窗 |
| 后端 | Node.js 内置模块 | 扫描 / API / Range 流都很简单，无需 Express，零外部依赖 |
| 播放 | 浏览器原生 `<video>` | 不转码、直接流式读取，CPU 几乎无开销 |
| 传输 | HTTP Range 分段 | 拖动进度条只请求所需片段，秒开、可拖动、支持大文件 |
| 进度 | 服务端 `data/progress.json` + localStorage 双写 | 服务端跨设备同步，本地兜底 |
| 门禁 | 单共享口令 + HMAC 签名 HttpOnly Cookie | 不做账户体系，但在服务端挡住未授权访问 |

> 后端零外部依赖，前端构建产物是纯静态文件。**运行服务的电脑只需装 Node.js**，不必安装前端依赖、也不必联网构建——构建在这一步完成即可。

---

## 二、页面结构与交互

界面参考 Netflix：**PC 端与移动端是两套独立布局，由服务端按访问来源（User-Agent / Client Hints）下发，而非靠 CSS 媒体查询折同一套页面**。Netflix 本身也是网页版与 App 两套不同客户端，导航结构、首屏、卡片交互都不同。

**PC 版（Netflix 网页结构）**
```
┌──────────────────────────────────────────────────────────┐
│ 顶部导航：映室 │ 首页 剧集 电影 动画 纪录片 短视频 │ 🔍 🔔 头像▾ │
├──────────────────────────────────────────────────────────┤
│ 全宽 Billboard：精选影片 + 标题 + 评分/年份/画质 + 播放/更多信息 │
│ 继续观看   → → [ 16:9 卡片，hover 放大展开 ] …             │
│ 热门推荐 / 各分类 / 按演员 …  ← 每行左右箭头滚动           │
└──────────────────────────────────────────────────────────┘
```
- 顶部导航做入口切换，搜索框点击展开，头像下拉含「全部影片 / 设置与局域网 / 退出访问」
- 卡片 hover 放大并展开播放、匹配度、类型、演员标签；点击进入详情弹窗

**移动版（方向 C · 抽卡决策）**
```
┌──────────────────────┐
│ 映室          🔍 🎬 👤 │  ← 顶栏：字标 + 搜索 / 短视频 / 我的 三个入口，没有底栏
│ 今晚看什么？          ⤢ │  ← 首页就是选片工具
│ [全部][电影][动画][纪录片][没看完的] │
│ ┌────────────────┐   │
│ │ 抽卡牌堆：顶张可左右划走  │   │  ← 不合眼缘就划，留下的点一下就播
│ └────────────────┘   │
│ [ 换一部 ]  [ ▶ 就看这部 ] │
│ 继续观看 → [16:9 卡片 + 红进度条 + 剩余 x 分钟] │
└──────────────────────┘
```
- **没有底部 Tab 栏**：首页是根，搜索、我的 是带返回的二级页，短视频是盖在首页上的全屏模式（左上角返回）；红色只出现在「映」字标、播放进度条和片库页签的短下划线，主按钮一律米白
- 整页背景是**顶部稍浅的黑向下收到底色**的渐变（参考奈飞移动端），钉在屏幕上，页面滚动时顶部那层不动
- 每打开一层（搜索 / 我的 / 短视频 / 详情 / 抽卡 / 播放器 / 确认框）都压一条浏览器历史，手机上的**系统返回键 = 逐层关闭**，退到首页再返回才离开网站
- 首页上半屏是抽卡牌堆（Motion 拖拽），「全屏抽卡」入口放大同一副牌堆；短视频和 MKV 不进牌堆
- **没有封面也有画面**：牌堆最上面那张用真实影片的片段当画面——静音、内联、循环播放，起点按片在 50%–70% 之间固定取一个位置（没法自动判断高潮，以后可加手动标记）；继续观看的卡片直接渲染**当前进度那一帧**当封面（只取一帧，不播放）。都只在卡片进入屏幕时才加载，且只能在浏览器播的格式才有，其它显示静态排版封面。「我的 → 设置」里可以关掉牌堆的视频预览
- 短视频是抖音式竖屏流（Swiper）：上下滑动吸附切换、只播当前一条、**默认循环播放**，点一下画面暂停/继续；**长按 0.4 秒出现进度条，按着左右滑调进度，松手后进度条再留 1.5 秒、期间直接左右滑也能调**（一屏 = 片长 ÷ 15，短片 60 秒）；「自动连播」开关在 **我的 → 设置**（偏好存 localStorage）。片库可能上百条，只在前后各一条挂载视频元素
- 详情用 Vaul 从底部升起：画面 / 元信息 / 播放（有进度显示「继续播放 · 从 x 继续」）/ 片单 / 分享 / 喜好三档 / 可展开简介 / 主演标签（点进搜索）/ 同系列；MKV 显示「无法播放」说明
- 播放器 PC / 移动端共用一套（`src/components/video-player/VideoPlayer.tsx`，底层 Vidstack）：进度条上拖是绝对位置；**画面上横滑是相对时间（一屏 = 片长 ÷ 15，夹在 60 秒到 3 分钟之间）**，拖时顶部提示快进 / 后退多少秒；点画面空白处一下收起 / 唤回控制层（不碰播放），中央有播放 / 暂停键，双击左右半边 ±10 秒；控制层 3 秒无操作自动隐藏、暂停时不隐藏；倍速点开即选；全屏自动锁横屏（退出解锁）
- 「我的」聚合继续观看、我的片单、影片库信息、局域网地址（可复制）、清除播放记录、退出访问；破坏性操作先弹确认框
- 没有封面的影片用「两主色渐变 + 居中片名」的排版封面，有图则用图；「我的片单」与喜好存浏览器本地（`localStorage`），无需账户

**分端机制**：`server.js` 的 `detectClient()` 解析 `User-Agent`、`Sec-CH-UA-Mobile` 判断 `desktop / tablet / mobile`，向 `index.html` 注入 `data-client` 和 `window.__CLIENT__`；前端 `App.tsx` 首屏即选择 `DesktopLayout` 或 `MobileLayout`，无加载闪烁。平板走移动版交互。调试时可用 `?client=desktop|tablet|mobile` 强制指定某端预览。

**口令门禁页**：未通过验证时，服务端直接返回注入 `window.__AUTH__=false` 的页面，前端只渲染 Netflix 风格的「输入访问口令」页面（支持显示/隐藏、回车提交、错误提示与失败限速）；同时 `/api/movies`、`/api/progress`、`/video/:id` 一律返回 401，防止绕过前端直接取数据。

### 主要交互

| 功能 | 说明 |
|---|---|
| 口令门禁 | 首次访问输入共享口令，验证后 30 天免重复输入；可从头像菜单 / 我的页「退出访问」 |
| 入口切换 | 顶部导航切换页面；手机端用底部导航 |
| 全宽 Hero | 展示评分最高影片，一键「播放」或「更多信息」 |
| 横向片单 | 每行一个主题，左右箭头滚动；含继续观看、热门、各分类、按演员等 |
| 卡片悬停 | 放大并展开播放按钮、匹配度、类型、演员标签；点击卡片进详情 |
| 分类浏览 | 点「筛选」按需展开类型/演员/关键词过滤，配合排序与网格/列表切换 |
| 搜索 | 顶部放大镜展开即搜，或进入独立搜索页，匹配片名/原名/分类/类型/演员/简介；`/` 快速进入 |
| 演员筛选 | 点击卡片/详情里的演员标签，直接搜出该演员的全部影片 |
| 影片详情 | 居中弹窗展示完整元数据与简介 |
| 播放器 | 播放/暂停、±10 秒、进度拖动、音量、0.75–2× 倍速、全屏、键盘快捷键 |
| 进度记录 | 播放中每 4–5 秒上报，关闭/切后台立即保存，跨设备以服务端为准 |

---

## 三、快速开始

### 1. 本地开发 / 首次构建

```bash
cd /Users/churui/Project/Hypermedia
npm install          # 首次安装前端依赖
npm run build        # 构建出 dist/（TypeScript 检查 + Vite 打包）
node server.js       # 启动服务，托管 dist/
```

终端会打印访问地址，例如：

```
本机访问：   http://localhost:8080
局域网访问： http://192.168.200.159:8080
访问口令：   filmbox  ← 默认口令，请在 config.json 修改
```

开发时也可以用 `npm run dev` 启动 Vite 热更新（代理 `/api` 与 `/video` 到 8080 后端），正式使用跑 `npm run build && node server.js` 即可。

### 2. 局域网访问与访问口令

手机/平板与服务器电脑连**同一个 Wi-Fi**，浏览器输入终端打印的局域网地址，输入访问口令即可进入。

- 无需公网、无需域名、无需注册账户；只有一个共享口令
- **务必修改默认口令**：编辑 `config.json` 的 `accessPassword`（或用环境变量 `FILMBOX_PASSWORD` 覆盖），重启服务生效；把它设为空字符串 `""` 可关闭门禁
- 口令只保存在服务端，验证通过后下发 HMAC 签名的 HttpOnly Cookie，30 天内免重复输入；会话密钥存在 `data/.session-secret`（不进 Git），重启服务不会掉登录
- 同一 IP 5 分钟内连续输错 8 次会临时锁定，防止局域网内暴力尝试
- 连不上时检查系统防火墙是否允许 Node.js 入站连接
- 手机可「添加到主屏幕」，像 App 一样全屏使用

### 3. 指向你的影片硬盘（双入口目录规范）

编辑 `config.json`（或直接在网页「设置」页修改并热重载），固定两个独立入口目录，磁盘上其它位置的杂文件夹不会被扫描：

- **通用影库（`libraryDir`）**：`影库 / 片源名称 / 片名 / 影片本体`（同一片名目录下 ≥2 个视频自动归为系列合集；片源下直接放单文件也兼容）
- **短视频（`shortsDir`）**：`短视频 / 片源名称 / 作者 / 影片本体`（不合并合集，少一层作者目录也兼容）

```json
{
  "port": 8080,
  "libraryDir": "D:\\Media\\影库",
  "shortsDir": "D:\\Media\\短视频",
  "scanDepth": 6,
  "accessPassword": "换成你自己的口令"
}
```

> 可选进阶字段：`cacheDir`（默认项目内 `.cache/`，建议放在本机 SSD 以避免读封面唤醒外接硬盘）、`ffmpegPath` / `ffprobePath`（如果不想把 ffmpeg 加入系统 PATH，可直接填写 `ffmpeg.exe` 完整路径）。

也可用环境变量临时覆盖：

```bash
LIBRARY_DIR=/Volumes/MyDrive/影库 SHORTS_DIR=/Volumes/MyDrive/短视频 PORT=9000 node server.js
```

### 4. 部署到存影片的那台电脑（Windows / macOS · GitHub 分发）

#### 环境要求
1. **Node.js 22.5+ / 24 LTS（推荐 24 LTS）**：自动启用 Node 原生内置的 `node:sqlite` 增量索引，**零 C++ 编译依赖**，Windows 下 `npm install` 无需安装 Visual Studio Build Tools（旧版 Node 18/20 会自动回退 JSON 索引）。
2. **FFmpeg（强烈推荐，用于 4K 影片与外接硬盘加速）**：安装后服务端会自动开启真实时长/分辨率探测、本机 SSD 封面图缓存（`.cache/thumbs/`）与 720p 静音动态短片缓存（`.cache/previews/`），并在播放正片时自动暂停后台预热以避让硬盘 I/O；未安装时前端会自动平滑回退。
   - **Windows（PowerShell）**：`winget install Gyan.FFmpeg`（安装后重开终端生效）
   - **macOS**：`brew install ffmpeg`

#### 拉取并启动

```bash
git clone <仓库地址>
cd Hypermedia
npm install
npm run build
node server.js
```

构建一次即可，之后每次开机只需运行 `node server.js`。

### 4.5 外接硬盘绿色便携版（目标电脑无需安装任何环境）

如果希望把整个程序直接放进外接硬盘、插上任意 Windows 电脑双击即看：

```bash
npm run pack:portable          # 输出零依赖便携目录到 release/映室-便携版/
```

将输出的文件夹拷入外接硬盘（与 `影库/`、`短视频/` 同级），把免安装的 Windows 便携版 `node.exe`（Node 24 LTS）及可选的 `ffmpeg.exe` / `ffprobe.exe` 放入其中的 `runtime/` 目录，之后在任意 Windows 电脑上双击 **`启动映室.bat`** 即可直接启动（默认相对路径 `../影库`、`../短视频`，换盘符也无需改配置）。

本地调试模拟便携版运行（完全脱离 `node_modules`）：

```bash
npm run pack:portable -- --demo
PORT=8090 "./release/映室-便携版/启动映室.command"
```

> `dist/`、`release/`、`runtime/`、`node_modules/`、`data/`（含 `library.db` / `progress.json` / `.session-secret`）、`.cache/`（本机封面与预览缓存）均已加入 `.gitignore`，不会随 Git 提交。

### 5. 开机自启（macOS，可选）

创建 `~/Library/LaunchAgents/com.filmbox.plist`：

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.filmbox</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/local/bin/node</string>
    <string>/绝对路径/Hypermedia/server.js</string>
  </array>
  <key>WorkingDirectory</key><string>/绝对路径/Hypermedia</string>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>/tmp/filmbox.log</string>
  <key>StandardErrorPath</key><string>/tmp/filmbox.err</string>
</dict>
</plist>
```

然后 `launchctl load ~/Library/LaunchAgents/com.filmbox.plist`。

---

## 四、目录组织

应用里按目录浏览（顶栏「片库」）：根目录（动漫 / 影片 / 短视频）是页头里的文字页签，当前项白色加粗 + 红色短下划线；文件夹和视频都是**一行四个的同尺寸小方块**：文件夹是白色实心文件夹图标 + 名字 + 项数，视频是关键帧缩略图（进视野才取，裁成和文件夹图形一样的大小）+ 文件名 + 大小；文件夹在前、视频在后，分集按自然顺序排（第2集排在第10集前面）；路径面包屑（纯文字）可以跳回任意一级；点视频先进详情，详情里再播；MKV 这类不能播的置灰带锁。搜索也会按文件夹名匹配（搜「周星驰」直接出该文件夹下的片）。

- **合集 / 多集**：按目录约定，第三层的文件夹里有多个视频就是一部作品的多集——详情里有分集列表，每集单独记进度，「继续播放」接着没看完的那集；继续观看里显示的是作品本身，缩略图取最近那集的进度帧。
- **标签**：详情里可以手动添加 / 删除标签（输入时联想已有的），首页牌堆的分类就是「全部 / 没看完的 / 你的标签…」，存在浏览器本地。
- 继续观看、片库里点视频都先进详情，详情里再点「播放 / 继续播放」。

不需要为了应用去重排目录。如果你想把硬盘整理成 Plex / Jellyfin / Emby 通用的**标准结构**，下面是约定和批量脚本，可选。

- 标准结构：第一级是类型（`电影` / `电视剧` / `纪录片` / `动画` / `短视频`），第二级是片名（可带年份），剧集再分 `Season 01` 且文件名含 `S01E01`。系统能准确识别类型、片名、年份、季集，未来接入其他播放器也无需重排。
- 自定义结构：靠路径关键词猜分类、取文件名当片名，层级语义读不出来。

**如果硬盘当前不在本机、需要交给另一台机器上的 AI 整理，把 `DIRECTORY_STRUCTURE.md` 发给它即可**——那份文档自包含目标结构、命名规则、旧→新映射示例、演员元数据规则、安全约束与验收标准。

项目内提供 `organize.js` 批量整理脚本：默认 dry-run 预览，`--apply` 才移动，`--rollback` 完整回滚（含演员元数据）。它会把原「主角」目录层提取为演员信息写入 `data/metadata.json`，供播放系统按演员搜索。

---

## 五、格式兼容性（重要）

浏览器的 `<video>` 标签只原生支持少数格式：

| 格式 | 原生播放 | 说明 |
|---|---|---|
| MP4（H.264/AAC）、M4V、WebM、OGG | ✅ 直接播放 | 推荐使用 |
| MOV | ⚠️ 部分支持 | Safari 通常可以 |
| MKV、AVI、FLV、WMV、TS、RMVB | ❌ 不支持 | 能扫描到并展示，但点击播放会失败 |

对不兼容的格式，建议预先转码为 MP4：

```bash
ffmpeg -i input.mkv -c:v libx264 -crf 23 -c:a aac -movflags +faststart output.mp4
```

> **演示影库**：`npm run demo:videos`（macOS，用系统自带的 AVFoundation 硬件编码，10 秒左右出齐）会在项目下生成一棵真实的目录树 `demo/动漫`、`demo/影片`（片商 / 明星 分层）、`demo/短视频`，共 33 个 H.264 MP4（色块在渐变背景上游动，长片 1 小时、分集 2.5 分钟、短视频 45 秒，按各自主色生成，约 390MB，不进 Git）。服务端对它没有任何特殊处理——识别、目录浏览、播放都和真硬盘一样，「我的」里会标成「演示数据」。接真实硬盘时把 `config.json` 的三个目录改成你自己的即可。

---

## 六、常见问题

**Q：手机连不上？**
确认同一 Wi-Fi；允许 Node 入站连接；用终端打印的 IP（不是 `localhost`）。

**Q：影片没出现？**
检查 `config.json` 的 `movieDirs` 路径是否正确、硬盘是否已挂载、扩展名是否在 `videoExts` 列表内。修改配置后需重启服务。

**Q：播放进度会丢吗？**
不会。进度同时写入 `data/progress.json` 和浏览器 localStorage。换设备时以服务端记录为准，服务端不可用时用本地记录兜底。

**Q：能外网访问吗？**
默认面向可信任的局域网环境，已有访问口令门禁。若确有外网需求，仍建议配合反向代理与 HTTPS，不要把共享口令暴露在公网明文传输。

**Q：支持多少人同时看？**
取决于硬盘和路由器带宽。服务端流式读取、不缓存整片；多人同时拖动不同进度会产生多段 Range 请求，机械硬盘并发会明显下降，建议 SSD 或控制并发数。

---

## 七、文件清单

```
Hypermedia/
├── server.js              # 本地服务器（口令门禁 / 扫描 / API / Range 视频流 / 静态托管）
├── config.json            # 配置：端口、影片目录、扫描深度、演示开关、访问口令
├── organize.js            # 批量整理脚本（自定义结构 → 标准结构，支持回滚）
├── scripts/gen-demo-videos.swift # 生成演示影库目录树 + MP4（npm run demo:videos）
├── demo/                   # 演示影库（生成的，不进 Git）：动漫 / 影片 / 短视频
├── package.json           # 前端依赖与脚本（dev / build / start）
├── vite.config.ts         # Vite 配置（别名、代理、构建输出 dist/）
├── tailwind.config.js     # Tailwind 主题（shadcn CSS 变量）
├── components.json        # shadcn/ui 配置
├── index.html             # Vite 入口
├── src/
│   ├── main.tsx           # React 入口
│   ├── App.tsx            # 应用主框架（导航、状态、浮层）
│   ├── types.ts           # 数据类型
│   ├── vite-env.d.ts      # Vite 客户端类型声明
│   ├── index.css          # Tailwind 指令与主题变量
│   ├── assets/
│   │   └── login-bg.jpg   # 口令页海报墙背景图
│   ├── lib/               # 工具、API 封装、设备识别 device.ts、本地收藏 local.ts
│   ├── layouts/
│   │   ├── DesktopLayout.tsx # PC 版独立布局
│   │   └── MobileLayout.tsx  # 移动版外壳（方向 C）：首页 / 搜索 / 我的 / 短视频模式 的切换与浮层
│   ├── mobile/               # 移动版页面与组件（方向 C）
│   │   ├── contract.ts       # 共享类型、片单/搜索/系列等选择器
│   │   ├── ui.tsx            # 字标、胶囊按钮、图标按钮、分类芯片、横向片单容器
│   │   ├── HomeScreen.tsx    # 首页：牌堆 + 分类 + 继续观看 + 片单行
│   │   ├── Deck.tsx          # 抽卡牌堆（Motion 拖拽）
│   │   ├── PickOverlay.tsx   # 全屏抽卡
│   │   ├── DetailSheet.tsx   # 详情浮层（Vaul）
│   │   ├── ClipsFeed.tsx     # 短视频竖屏流（Swiper）
│   │   ├── Player.tsx        # 移动端播放器外壳（全屏沉浸）
│   │   ├── SearchScreen.tsx  # 搜索：最近 / 热门 / 联想 / 结果
│   │   ├── MineScreen.tsx    # 我的（含「设置」：短视频自动连播）
│   │   ├── LoginScreen.tsx   # 移动端口令页
│   │   └── ConfirmDialog.tsx # 确认框
│   ├── components/
│   │   ├── ui/            # shadcn/ui 组件
│   │   ├── DesktopTopNav.tsx # PC 顶部导航
│   │   ├── LoginScreen.tsx# PC 访问口令输入页
│   │   ├── Art.tsx        # 程序化影片画面（PC 端）
│   │   ├── Cover.tsx      # 影片画面：有封面用图，无封面用排版封面（移动端）
│   │   ├── NetflixCard.tsx# PC 横版卡片（悬停展开）
│   │   ├── Row.tsx        # PC 横向滚动片单行
│   │   ├── DetailSheet.tsx# PC 详情弹窗
│   │   ├── Player.tsx     # PC 播放器弹窗
│   │   └── video-player/
│   │       └── VideoPlayer.tsx # PC / 移动端共用的播放器（Vidstack 控制层 + 顶栏 + 倍速菜单）
│   └── pages/             # PC 端：首页 / 片库 / 搜索 / 设置
├── dist/                  # 构建产物（node server.js 托管此目录）
├── data/
│   ├── progress.json      # 播放进度持久化（自动生成）
│   ├── metadata.json      # 演员元数据（整理脚本生成）
│   ├── organize-log.json  # 整理操作日志（用于回滚）
│   └── .session-secret    # 会话签名密钥（自动生成，不进 Git）
├── movies/                # 默认影片目录（或改配置指向别的盘）
├── public/                # 旧版原生页面（dist/ 不存在时的回退）
├── README.md              # 本文档
└── DIRECTORY_STRUCTURE.md # 交给后续 AI 执行的目录整理规范
```
