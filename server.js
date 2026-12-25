#!/usr/bin/env node
/**
 * 局域网影片播放系统 —— 本地服务器
 * 零外部依赖，仅使用 Node.js 内置模块。
 *
 * 职责：
 *   1. 访问口令门禁（单共享口令 + 签名会话 Cookie，防止局域网内随意进入）
 *   2. 提供静态 Web 页面（dist/，未构建时回退 public/）
 *   3. 扫描本地影片目录，输出元数据与分类（/api/movies）
 *   4. 以 HTTP Range 方式流式返回视频（/video/:id），支持拖动进度
 *   5. 读写播放进度（/api/progress）
 *
 * 运行：node server.js
 * 配置：优先读取 config.json，也可用环境变量覆盖。
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createMediaStore } from './server/store.js';
import { createMediaCache, findManualCover } from './server/media-cache.js';
import { createTranscoder } from './server/transcoder.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
// 优先托管 React 构建产物 dist/；未构建时回退到旧版 public/
const DIST_DIR = path.join(ROOT, 'dist');
const PUBLIC_DIR = fs.existsSync(path.join(DIST_DIR, 'index.html')) ? DIST_DIR : path.join(ROOT, 'public');

// ---------------------------------------------------------------- 配置
const fileConfig = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));
  } catch {
    return {};
  }
})();

// 两个固定入口目录：通用影库（影库/片源名称/片名/影片本体）与短视频（短视频/片源名称/作者/影片本体）
// 兼容旧配置字段 libraryDirs / movieDirs / shortsDirs 与环境变量 LIBRARY_DIR / SHORTS_DIR
const resolveOptDir = (raw, fallback) => {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (v === '') return '';
  const s = String(v ?? fallback ?? '').trim();
  return s ? path.resolve(ROOT, s) : '';
};
const libraryDir = resolveOptDir(
  process.env.LIBRARY_DIR ?? process.env.LIBRARY_DIRS ?? process.env.MOVIE_DIRS
    ?? fileConfig.libraryDir ?? fileConfig.libraryDirs ?? fileConfig.movieDirs,
  path.join(ROOT, 'demo', '影库'),
);
const shortsDir = resolveOptDir(
  process.env.SHORTS_DIR ?? process.env.SHORTS_DIRS
    ?? fileConfig.shortsDir ?? fileConfig.shortsDirs,
  path.join(ROOT, 'demo', '短视频'),
);

const CONFIG = {
  port: Number(process.env.PORT || fileConfig.port || 8080),
  libraryDir,
  shortsDir,
  get libraryDirs() { return this.libraryDir ? [this.libraryDir] : []; },
  get shortsDirs() { return this.shortsDir ? [this.shortsDir] : []; },
  get movieDirs() { return this.libraryDir ? [this.libraryDir] : []; },
  scanDepth: Number(fileConfig.scanDepth || 6),
  videoExts: new Set(
    (fileConfig.videoExts || [
      'mp4', 'm4v', 'webm', 'mov', 'ogv', 'ogg',
      'mkv', 'avi', 'flv', 'wmv', 'ts', 'm2ts', 'rmvb', 'mpg', 'mpeg', '3gp',
    ]).map((e) => e.toLowerCase())
  ),
  dataDir: path.join(ROOT, 'data'),
  cacheDir: path.resolve(ROOT, String(process.env.CACHE_DIR || fileConfig.cacheDir || '.cache')),
  ffmpegPath: String(process.env.FFMPEG_PATH || fileConfig.ffmpegPath || '').trim(),
  ffprobePath: String(process.env.FFPROBE_PATH || fileConfig.ffprobePath || '').trim(),
  progressFile: path.join(ROOT, 'data', 'progress.json'),
  metaFile: path.join(ROOT, 'data', 'metadata.json'),
  // 访问口令：环境变量优先；设为空字符串则关闭门禁
  accessPassword: process.env.FILMBOX_PASSWORD ?? (fileConfig.accessPassword ?? ''),
};

// 初始化增量索引库（Node 22.5+/24 原生 SQLite，旧版自动回退 JSON）与本机 SSD 媒体缓存引擎
const mediaStore = await createMediaStore(CONFIG.dataDir);
let libraryCache = null;

function applyCachedMetaToMovie(movie, info) {
  if (!movie || !info) return;
  if (info.duration > 0) {
    movie.duration = info.duration;
    movie.durationText = info.duration >= 60 ? durationText(info.duration) : '';
  }
  if (info.resolution) movie.resolution = info.resolution;
  if (info.hasThumb) {
    movie.hasThumb = true;
    const ver = info.thumbVersion || mediaCache.thumbMtimeMs(movie.id) || Date.now();
    movie.thumbUrl = `/api/thumb/${movie.id}?v=${ver}`;
    // 若当前是合集分集，同步刷新所属合集卡片的封面地址
    if (movie.parentId && libraryCache) {
      const parent = libraryCache.movieById.get(movie.parentId);
      if (parent) {
        parent.hasThumb = true;
        parent.thumbUrl = movie.thumbUrl;
      }
    }
  }
  if (info.hasPreview) {
    movie.hasPreview = true;
    movie.previewUrl = `/api/preview/${movie.id}`;
  }
}

const mediaCache = createMediaCache({
  cacheDir: CONFIG.cacheDir,
  runtimeDir: path.join(ROOT, 'runtime'),
  store: mediaStore,
  ffmpegPath: CONFIG.ffmpegPath,
  ffprobePath: CONFIG.ffprobePath,
  onMetadataUpdated(id, info) {
    if (!libraryCache) return;
    const target = libraryCache.movieById.get(id);
    if (target) applyCachedMetaToMovie(target, info);
  },
});

const transcoder = createTranscoder({
  cacheDir: CONFIG.cacheDir,
  mediaCache,
  store: mediaStore,
  onConvertDone(job, targetPath) {
    try {
      if (job.replaceOriginal) {
        const rootObj = libraryRoots().find((r) => r.id === job.root);
        if (rootObj) {
          const newRel = path.relative(rootObj.dir, targetPath).split(path.sep).join('/');
          const newId = hashId(newRel);
          if (newId !== job.id) {
            const all = readProgress();
            if (all[job.id]) {
              all[newId] = { ...all[job.id], title: path.basename(newRel, path.extname(newRel)) };
              delete all[job.id];
              writeProgress(all);
            }
            mediaStore.migrateUserStateIds([[job.id, newId]]);
            mediaCache.migrateCache(job.id, newId);
          }
        }
      }
    } catch { /* 忽略迁移细节错误 */ }
    refreshLibraryCache({ warmup: false });
  },
});

// ---------------------------------------------------------------- 访问口令与会话
// 会话密钥持久化在 data/.session-secret（不进 Git），重启服务后已登录设备免重复输入
const SECRET_FILE = path.join(ROOT, 'data', '.session-secret');
const SESSION_COOKIE = 'filmbox_session';
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000; // 30 天
const AUTH_ENABLED = CONFIG.accessPassword.length > 0;
const PASSWORD_HASH = crypto.createHash('sha256').update(CONFIG.accessPassword).digest();

const SESSION_SECRET = (() => {
  try {
    const saved = fs.readFileSync(SECRET_FILE, 'utf8').trim();
    if (saved) return saved;
  } catch { /* 首次运行 */ }
  const secret = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(path.dirname(SECRET_FILE), { recursive: true });
  fs.writeFileSync(SECRET_FILE, secret, { mode: 0o600 });
  return secret;
})();

function signSession(exp) {
  const payload = Buffer.from(JSON.stringify({ v: 1, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function isAuthenticated(req) {
  if (!AUTH_ENABLED) return true;
  const cookie = String(req.headers.cookie || '');
  const match = cookie.match(/(?:^|;\s*)filmbox_session=([^;]+)/);
  if (!match) return false;
  const token = decodeURIComponent(match[1]);
  const dot = token.lastIndexOf('.');
  if (dot < 1) return false;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data.v === 1 && Number(data.exp) > Date.now();
  } catch {
    return false;
  }
}

function checkPassword(input) {
  const hash = crypto.createHash('sha256').update(String(input || '')).digest();
  return crypto.timingSafeEqual(hash, PASSWORD_HASH);
}

function setSessionCookie(res, token, maxAgeSec) {
  return `filmbox_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}`;
}

// 简易失败限速：同一 IP 5 分钟内最多 8 次错误，防局域网爆破
const failedAttempts = new Map();
const FAIL_WINDOW = 5 * 60 * 1000;
const FAIL_LIMIT = 8;

function clientIP(req) {
  return req.socket?.remoteAddress || 'unknown';
}

function tooManyFailures(ip) {
  const now = Date.now();
  const rec = failedAttempts.get(ip);
  if (!rec || now - rec.start > FAIL_WINDOW) {
    failedAttempts.set(ip, { start: now, count: 0 });
    return false;
  }
  return rec.count >= FAIL_LIMIT;
}

function recordFailure(ip) {
  const now = Date.now();
  const rec = failedAttempts.get(ip);
  if (!rec || now - rec.start > FAIL_WINDOW) failedAttempts.set(ip, { start: now, count: 1 });
  else rec.count += 1;
}

function clearFailures(ip) {
  failedAttempts.delete(ip);
}

// 浏览器可原生播放的格式；其余格式在 UI 上标注「需转码」
const NATIVE_PLAYABLE = new Set(['mp4', 'm4v', 'webm', 'ogv', 'ogg']);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
  '.ogg': 'video/ogg',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.flv': 'video/x-flv',
  '.wmv': 'video/x-ms-wmv',
  '.ts': 'video/mp2t',
  '.rmvb': 'application/vnd.rn-realmedia-vbr',
};

function mimeOf(file) {
  return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
}

// ---------------------------------------------------------------- 工具
function hashId(str) {
  return crypto.createHash('sha1').update(str).digest('hex').slice(0, 14);
}

function isInside(child, parent) {
  const rel = path.relative(parent, child);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function formatBytes(bytes) {
  if (!bytes || bytes < 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let n = bytes;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

// ---------------------------------------------------------------- 示例数据
// 当硬盘目录尚未放入影片时，用它展示完整界面与交互（Canvas 动画播放）。
function durationText(sec) {
  if (!sec || sec < 0) return '—';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h}小时${String(m).padStart(2, '0')}分` : `${m}分钟`;
}

// ---------------------------------------------------------------- 目录扫描
function inferCategory(name, relPath) {
  const s = `${relPath} ${name}`.toLowerCase();
  if (/(s\d{1,2}e\d{1,2}|第\s*\d+\s*集|episode|season|季|全集)/.test(s)) return '剧集';
  if (/(纪录片|documentary|record|bbc|natgeo|国家地理)/.test(s)) return '纪录片';
  if (/(动画|动漫|anime|cartoon|animation|children|儿童)/.test(s)) return '动画';
  return '电影';
}

function inferGenres(name, relPath) {
  const s = `${relPath} ${name}`.toLowerCase();
  const table = [
    ['科幻', ['科幻', 'sci-fi', 'scifi', 'star', 'future']],
    ['喜剧', ['喜剧', 'comedy', '搞笑', '爆笑']],
    ['动作', ['动作', 'action', '功夫', '武打']],
    ['爱情', ['爱情', 'love', 'romance', '恋']],
    ['悬疑', ['悬疑', '推理', 'mystery', 'detective']],
    ['恐怖', ['恐怖', '惊悚', 'horror', 'thriller']],
    ['动画', ['动画', '动漫', 'anime', 'cartoon']],
    ['纪录片', ['纪录', 'documentary']],
  ];
  const hits = table.filter(([, kws]) => kws.some((k) => s.includes(k))).map(([g]) => g);
  return hits.length ? hits.slice(0, 3) : ['其他'];
}

// ---------------------------------------------------------------- 标准媒体库解析
// 标准结构：类型/片名 (年份)/[Season 01/]片名 - S01E01.mp4
// 只要第一级目录命中类型别名，就按层级解析，不再靠关键词猜。
const CATEGORY_ALIASES = {
  '电影': '电影', 'movies': '电影', 'movie': '电影', 'films': '电影', 'film': '电影',
  '电视剧': '剧集', '剧集': '剧集', 'tv': '剧集', 'tvshows': '剧集', 'series': '剧集', 'drama': '剧集',
  '纪录片': '纪录片', '纪录': '纪录片', 'documentary': '纪录片', 'documentaries': '纪录片',
  '动画': '动画', '动漫': '动画', 'anime': '动画', 'cartoon': '动画', 'animation': '动画',
};

function parseYear(name) {
  const m = String(name).match(/[\(（]?\s*(\d{4})\s*[\)）]?\s*$/);
  if (m) {
    const y = Number(m[1]);
    if (y >= 1900 && y <= new Date().getFullYear() + 2) {
      return { year: y, title: String(name).slice(0, m.index).replace(/[\(（\)）\s]+$/, '').trim() };
    }
  }
  return { year: null, title: String(name).trim() };
}

function parseSeasonEpisode(...parts) {
  const s = parts.join(' ');
  let m = s.match(/S\s*(\d{1,2})\s*E\s*(\d{1,2})/i);
  if (m) return { season: Number(m[1]), episode: Number(m[2]) };
  m = s.match(/第\s*(\d+)\s*集/i);
  if (m) return { season: 1, episode: Number(m[1]) };
  return null;
}

/** 文件名本身是不是「第N集 / S01E01 / EP01 / 纯数字」这类集数标记 */
function isEpisodeName(base) {
  return /^\s*(第\s*\d+\s*[集话]|s\d{1,2}\s*e\d{1,3}|ep?\d{1,3}|\d{1,4})\s*$/i.test(base)
    || /^第\s*\d+\s*[集话]/.test(base) || /s\d{1,2}\s*e\d{1,3}/i.test(base);
}

function parseStandardMeta(rel, fileName) {
  const parts = rel.split(/[\\/]/);
  const category = CATEGORY_ALIASES[parts[0]] || CATEGORY_ALIASES[parts[0].toLowerCase()];
  if (!category) return null;
  // 只有至少 3 段（来源/片名/文件）时 parts[1] 才是片名目录；少一层（来源/文件）直接按文件名解析
  const workFolder = parts.length >= 3 ? parts[1] : '';
  const seasonFolder = parts.length >= 4 ? parts[2] : '';
  const { title: workTitle, year } = parseYear(workFolder);
  const fileBase = path.basename(fileName, path.extname(fileName)).replace(/[._]+/g, ' ').trim();
  let title = workTitle;
  let season = null;
  let episode = null;

  if (category === '剧集' || isEpisodeName(fileBase)) {
    const ep = parseSeasonEpisode(fileBase, seasonFolder) || (fileBase.match(/^(?:ep?)?(\d{1,3})$/i) ? { season: 1, episode: Number(RegExp.$1) } : null);
    season = ep?.season ?? null;
    episode = ep?.episode ?? null;
    // 文件名若含片名则用文件名（老友记 - S01E01.mp4），否则用剧名目录
    const fromFile = parseYear(fileBase.replace(/\s*S\s*\d{1,2}\s*E\s*\d{1,2}.*$/i, '').replace(/[\s\-–—]+$/, '').trim());
    if (fromFile.title && fromFile.title.length >= 2) {
      title = fromFile.title;
      if (!year && fromFile.year) year = fromFile.year;
    } else if (!title) {
      title = fileBase.replace(/\s*S\s*\d{1,2}\s*E\s*\d{1,2}.*$/i, '').trim();
    }
  } else if (!title || /^(0?1|video|movie|影片|视频|新建文件夹)$/i.test(title)) {
    title = fileBase;
  }
  return { category, title: title || fileBase, year, season, episode };
}

const PALETTE = [
  ['#16233b', '#4b6ea8'], ['#2b1d3a', '#7a4fa0'], ['#123a30', '#3f8f6b'],
  ['#3a2118', '#a86b45'], ['#1e2f3a', '#4a849c'], ['#3a1f2e', '#a8506f'],
];

const SUBTITLE_EXTS = new Set(['srt', 'vtt', 'ass', 'ssa']);

function subtitleLabelFromSuffix(rawSuffix, fallbackIdx) {
  const s = String(rawSuffix || '').replace(/^[\s._-]+/, '').trim();
  if (!s) return fallbackIdx === 0 ? '默认字幕' : `字幕 ${fallbackIdx + 1}`;
  const low = s.toLowerCase();
  if (/双语|bilingual|chs.?eng|zh.?en|中英/.test(low)) return '中英双语';
  if (/^(chs|sc|zh-cn|zh-hans|zh|cn|gb)$|简体|简中/.test(low)) return '简体中文';
  if (/^(cht|tc|zh-tw|zh-hk|zh-hant|big5)$|繁体|繁中/.test(low)) return '繁体中文';
  if (/^(en|eng|english)$|英文|英语/.test(low)) return 'English';
  if (/^(jp|ja|jpn|japanese)$|日语|日文/.test(low)) return '日本語';
  if (/^(ko|kor|korean)$|韩语|韩文/.test(low)) return '한국어';
  return s;
}

/** 扫描视频所在目录匹配的外挂字幕（同名 / 同名.语言后缀 / 独立片名文件夹内的所有字幕） */
function findSubtitlesInEntries(dir, entries, videoFileName, movieId, videoCountInDir) {
  const base = path.basename(videoFileName, path.extname(videoFileName));
  const baseLower = base.toLowerCase();
  const matched = [];
  for (const e of entries) {
    if (!e.isFile() || e.name.startsWith('.')) continue;
    const ext = path.extname(e.name).slice(1).toLowerCase();
    if (!SUBTITLE_EXTS.has(ext)) continue;
    const subBase = path.basename(e.name, path.extname(e.name));
    const subLower = subBase.toLowerCase();
    const isExactOrPrefixed = subLower === baseLower
      || (subLower.startsWith(baseLower) && /^[\s._\-()\[\]]/.test(subBase.slice(base.length)));
    if (!isExactOrPrefixed && videoCountInDir !== 1) continue;
    const suffix = isExactOrPrefixed ? subBase.slice(base.length) : subBase;
    matched.push({
      fileName: e.name,
      fullPath: path.join(dir, e.name),
      kind: ext === 'ssa' ? 'ass' : ext,
      suffix,
    });
  }
  matched.sort((a, b) => a.fileName.localeCompare(b.fileName, 'zh-CN'));
  const subtitles = matched.map((item, idx) => ({
    index: idx,
    label: subtitleLabelFromSuffix(item.suffix, idx),
    kind: item.kind,
    url: `/api/subtitle/${encodeURIComponent(movieId)}/${idx}`,
  }));
  const subtitlePaths = matched.map((item) => item.fullPath);
  return { subtitles, subtitlePaths };
}

function scanMovieDir(dir, depth, results, baseDir, metadata, opts = {}) {
  if (depth < 0) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  const videoCountInDir = entries.filter(
    (e) => e.isFile() && !e.name.startsWith('.') && CONFIG.videoExts.has(path.extname(e.name).slice(1).toLowerCase()),
  ).length;
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      scanMovieDir(full, depth - 1, results, baseDir, metadata, opts);
    } else if (entry.isFile() && CONFIG.videoExts.has(path.extname(entry.name).slice(1).toLowerCase())) {
      let stat;
      try {
        stat = fs.statSync(full);
      } catch {
        continue;
      }
      const rel = path.relative(baseDir, full);
      const ext = path.extname(entry.name).slice(1).toLowerCase();
      const fileBase = path.basename(entry.name, path.extname(entry.name)).replace(/[._]+/g, ' ').trim();
      const std = parseStandardMeta(rel, entry.name);
      // 路径层级语义：
      // - 通用影库：影库 / 片源名称 / 片名 / 影片本体（可能多集）
      // - 短视频：  短视频 / 片源名称 / 作者 / 影片本体（作者下多条独立短视频）
      const metaKey = rel.split(path.sep).join('/');
      const parts = metaKey.split('/');
      const isShortRoot = opts.kind === 'shorts';
      const parsedFile = parseYear(fileBase);
      const workFolderParsed = !isShortRoot && parts.length >= 3 ? parseYear(parts[1]) : { title: '', year: null };
      let title = std?.title || parsedFile.title || fileBase;
      // 只有配置在 shortsDir 中的目录才归类为短视频，常规影库绝不误判
      const category = isShortRoot ? '短视频' : (std?.category || inferCategory(fileBase, rel));
      // 年份只认目录名 / 文件名里写的，不拿文件创建时间冒充
      const year = std?.year || parsedFile.year || workFolderParsed.year || null;
      let season = std?.season ?? null;
      let episode = std?.episode ?? null;
      if (!isShortRoot && !std && isEpisodeName(fileBase)) {
        const folder = parts.length >= 3 ? workFolderParsed.title : path.basename(path.dirname(rel));
        if (folder && folder !== rel) {
          title = folder;
          const ep = parseSeasonEpisode(fileBase) || (fileBase.match(/^(?:ep?)?(\d{1,3})$/i) ? { season: 1, episode: Number(RegExp.$1) } : null);
          season = ep?.season ?? 1; episode = ep?.episode ?? null;
        }
      }
      const estDuration = Math.round(stat.size / (isShortRoot ? 500000 : 700000));
      const palette = PALETTE[hashId(rel).charCodeAt(0) % PALETTE.length];
      const desc = season && episode
        ? `第 ${season} 季 · 第 ${episode} 集`
        : '来自本地硬盘的影片';
      // 演员信息：优先按相对路径精确匹配，退化到按文件名匹配
      const actors = metadata[metaKey]?.actors || metadata[path.basename(metaKey)]?.actors || [];
      const studio = parts.length >= 2 ? parts[0] : null;
      const author = isShortRoot && parts.length >= 3 ? parts[1] : null;
      // 统一以 POSIX 相对路径算 id，确保 Windows 与 macOS/Linux 上扫盘与目录浏览的 id 完全一致
      const id = hashId(metaKey);
      const nativePlayable = NATIVE_PLAYABLE.has(ext);
      const transcode = !nativePlayable && mediaCache.ffmpegAvailable;
      const { subtitles, subtitlePaths } = findSubtitlesInEntries(dir, entries, entry.name, id, videoCountInDir);
      results.push({
        id,
        title,
        original: '',
        year,
        season,
        episode,
        actors,
        category,
        genres: std ? inferGenres(title, '') : inferGenres(fileBase, rel),
        duration: estDuration,
        // 时长是按文件大小估的，估出来不到一分钟就不显示，免得出现「0分钟」
        durationText: estDuration >= 60 ? durationText(estDuration) : '',
        size: stat.size,
        sizeText: formatBytes(stat.size),
        format: ext,
        resolution: '—',
        rating: null,
        emoji: { '电影': '🎬', '剧集': '📺', '动画': '🎨', '纪录片': '🌍', '短视频': '⚡' }[category] || '🎞️',
        colors: palette,
        desc,
        demo: false,
        playable: nativePlayable || transcode,
        transcode,
        streamUrl: transcode ? `/api/hls/${id}/index.m3u8` : null,
        subtitles,
        _subtitlePaths: subtitlePaths,
        path: full,
        addedAt: stat.mtimeMs,
        // 目录浏览用：所在根目录序号、根内相对路径、所在文件夹
        root: opts.root ?? null,
        rel: metaKey,
        dir: path.dirname(metaKey) === '.' ? '' : path.dirname(metaKey),
        studio,
        author,
        hasThumb: false,
        hasPreview: false,
        thumbUrl: null,
        previewUrl: null,
      });
    }
  }
}

function readMetadata() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG.metaFile, 'utf8'));
  } catch {
    return {};
  }
}

/** 两个固定入口目录：0 = 通用影库，1 = 短视频；磁盘上其它杂文件夹不扫描 */
function libraryRoots() {
  const out = [];
  if (CONFIG.libraryDir) out.push({ id: 0, kind: 'library', dir: CONFIG.libraryDir });
  if (CONFIG.shortsDir) out.push({ id: 1, kind: 'shorts', dir: CONFIG.shortsDir });
  return out;
}

function scanAllMovies() {
  const results = [];
  const seen = new Set();
  const metadata = readMetadata();
  for (const root of libraryRoots()) {
    if (!fs.existsSync(root.dir)) continue;
    scanMovieDir(root.dir, CONFIG.scanDepth, results, root.dir, metadata, {
      root: root.id, kind: root.kind,
    });
  }
  // 去重
  const unique = results.filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true)));

  // 增量同步至 SQLite/JSON 索引：未改动文件直接复用 ffprobe 真实时长/分辨率与本机 SSD 缓存标记
  const { records, changedIds, removedIds } = mediaStore.syncScanned(
    unique.map((m) => ({
      id: m.id,
      rootId: m.root ?? 0,
      rel: m.rel,
      fullPath: m.path,
      size: m.size,
      mtimeMs: m.addedAt,
    })),
  );
  for (const staleId of [...changedIds, ...removedIds]) {
    mediaCache.removeCache(staleId);
  }

  for (const m of unique) {
    const rec = records.get(m.id);
    if (rec && rec.probeStatus === 'done') {
      if (rec.duration > 0) {
        m.duration = rec.duration;
        m.durationText = rec.duration >= 60 ? durationText(rec.duration) : '';
      }
      if (rec.resolution) m.resolution = rec.resolution;
    }
    const allowFolderCover = (m.dir || '').includes('/');
    const hasManualCover = Boolean(findManualCover(m.path, allowFolderCover));
    const hasCachedThumb = mediaCache.hasThumbFile(m.id);
    const hasCachedPreview = mediaCache.hasPreviewFile(m.id);
    m.hasThumb = hasManualCover || hasCachedThumb;
    m.hasPreview = hasCachedPreview;
    const thumbVer = hasCachedThumb ? mediaCache.thumbMtimeMs(m.id) : 0;
    // 有手动封面、已缓存或本机装有 ffmpeg 时，前端直接走服务端 /api/thumb/:id（零浏览器 4K 抽帧）
    m.thumbUrl = (m.hasThumb || mediaCache.ffmpegAvailable)
      ? `/api/thumb/${m.id}${thumbVer ? `?v=${thumbVer}` : ''}`
      : null;
    // 常规影库有缓存预览或装有 ffmpeg 时，首页静音预览走轻量 720p 短片
    m.previewUrl = (m.category !== '短视频' && (hasCachedPreview || mediaCache.ffmpegAvailable))
      ? `/api/preview/${m.id}`
      : null;
  }

  return groupCollections(unique);
}

/** 刷新内存媒体索引缓存，并在后台触发增量预热（不阻塞请求） */
function refreshLibraryCache({ warmup = true } = {}) {
  const movies = scanAllMovies();
  const movieById = new Map();
  for (const m of movies) movieById.set(m.id, m);

  const roots = libraryRoots().filter((r) => fs.existsSync(r.dir));
  const isDemo = libraryRoots().some((r) => fs.existsSync(path.join(r.dir, '.demo-library')) || fs.existsSync(path.join(path.dirname(r.dir), '.demo-library')));
  const categories = ['全部', ...new Set(movies.map((m) => m.category))];
  const actors = [...new Set(movies.flatMap((m) => m.actors || []))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  const folders = roots.map((r) => ({
    root: r.id,
    entries: fs.readdirSync(r.dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .map((e) => {
        let count = 0;
        try { count = fs.readdirSync(path.join(r.dir, e.name)).filter((n) => !n.startsWith('.')).length; } catch { /* 忽略 */ }
        return { name: e.name, rel: e.name, count };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN')),
  }));

  libraryCache = {
    movies,
    movieById,
    roots,
    folders,
    categories,
    actors,
    isDemo,
    builtAt: Date.now(),
  };

  if (warmup && (mediaCache.ffmpegAvailable || mediaCache.ffprobeAvailable)) {
    mediaCache.enqueueWarmup(movies.filter((m) => !m.episodes?.length && m.path));
  }
  return libraryCache;
}

function getLibraryCache() {
  return libraryCache || refreshLibraryCache();
}

/** 集数标记 → 「第 N 集」/「S1E1」；纯数字当集号；其它用文件名 */
function episodeLabel(base) {
  let m = base.match(/^第\s*(\d+)\s*[集话]/);
  if (m) return { label: `第 ${Number(m[1])} 集`, season: 1, episode: Number(m[1]) };
  m = base.match(/S\s*(\d{1,2})\s*E\s*(\d{1,3})/i);
  if (m) return { label: `S${Number(m[1])}E${Number(m[2])}`, season: Number(m[1]), episode: Number(m[2]) };
  m = base.match(/^(?:ep?|EP)\s*(\d{1,3})$/i);
  if (m) return { label: `第 ${Number(m[1])} 集`, season: 1, episode: Number(m[1]) };
  m = base.match(/^(\d{1,4})$/);
  if (m) return { label: `第 ${Number(m[1])} 集`, season: 1, episode: Number(m[1]) };
  return { label: base, season: null, episode: null };
}

/**
 * 合集 / 多集（按目录约定）：一个文件夹里直接放着多个视频 = 同一部作品的多集。
 * 该文件夹合成一条作品（id 取自文件夹路径），各视频成为它的分集（各自保留 id 用于播放和记进度），
 * 并标记 parentId 以便首页牌堆 / 搜索 / 继续观看只显示作品本身。
 * 根目录下一层文件夹（来源层）里的多个视频是各自独立的片，不合并。
 */
function groupCollections(list) {
  const byDir = new Map();
  for (const m of list) {
    if (!m.dir || m.category === '短视频') continue; // 短视频每条独立刷，不合并成合集；常规影库深度 ≥ 2 才是合集
    const depth = m.dir.split('/').length;
    if (depth < 2) continue;
    const key = `${m.root}:${m.dir}`;
    if (!byDir.has(key)) byDir.set(key, { root: m.root, dir: m.dir, files: [] });
    byDir.get(key).files.push(m);
  }
  const collate = new Intl.Collator('zh-CN', { numeric: true });
  const children = new Set();
  for (const { dir, files } of byDir.values()) {
    if (files.length < 2) continue;
    files.sort((a, b) => collate.compare(path.basename(a.rel), path.basename(b.rel)));
    const title = path.basename(dir);
    const episodes = files.map((f) => {
      children.add(f.id);
      const parsed = parseYear(path.basename(f.rel, path.extname(f.rel)).replace(/[._]+/g, ' ').trim());
      const lab = episodeLabel(parsed.title);
      return {
        id: f.id, title: parsed.title, label: lab.label, season: lab.season, episode: lab.episode,
        format: f.format, playable: f.playable, transcode: f.transcode, streamUrl: f.streamUrl,
        subtitles: f.subtitles,
        size: f.size, sizeText: f.sizeText,
        duration: f.duration, durationText: f.durationText, rel: f.rel,
      };
    });
    const first = files[0];
    const anyPlayable = files.some((f) => f.playable);
    list.push({
      id: hashId(`collection:${first.root}:${dir}`),
      title,
      original: '',
      year: files.map((f) => f.year).find((y) => y) ?? null,
      season: null,
      episode: null,
      actors: [],
      category: first.category === '短视频' ? '短视频' : '剧集',
      genres: first.genres,
      duration: files.reduce((n, f) => n + (f.duration || 0), 0),
      durationText: files.reduce((n, f) => n + (f.duration || 0), 0) >= 60 ? durationText(files.reduce((n, f) => n + (f.duration || 0), 0)) : '',
      size: files.reduce((n, f) => n + f.size, 0),
      sizeText: formatBytes(files.reduce((n, f) => n + f.size, 0)),
      format: first.format,
      resolution: first.resolution || '—',
      rating: null,
      emoji: '📺',
      colors: first.colors,
      desc: `共 ${files.length} 集`,
      demo: false,
      playable: anyPlayable,
      transcode: files.some((f) => f.transcode),
      streamUrl: null,
      path: anyPlayable ? (files.find((f) => f.playable) || first).path : null,
      addedAt: Math.max(...files.map((f) => f.addedAt)),
      root: first.root,
      rel: dir,
      dir,
      studio: first.studio,
      hasThumb: first.hasThumb,
      hasPreview: first.hasPreview,
      thumbUrl: first.thumbUrl,
      previewUrl: first.previewUrl,
      episodes,
      parentId: null,
    });
  }
  for (const m of list) if (children.has(m.id)) m.parentId = hashId(`collection:${m.root}:${m.dir}`);
  return list;
}

// ---------------------------------------------------------------- 进度存储
function readProgress() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG.progressFile, 'utf8'));
  } catch {
    return {};
  }
}

function writeProgress(data) {
  fs.mkdirSync(path.dirname(CONFIG.progressFile), { recursive: true });
  const tmp = CONFIG.progressFile + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, CONFIG.progressFile);
}

// ---------------------------------------------------------------- HTTP 响应
function sendJson(res, data, status = 200) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

// 根据访问来源判断客户端类型：desktop / tablet / mobile
// 服务端下发，前端据此选择不同布局，而非靠 CSS 媒体查询折同一套页面
function detectClient(req, url) {
  const override = url.searchParams.get('client');
  if (override === 'desktop' || override === 'tablet' || override === 'mobile') return override;
  const ua = String(req.headers['user-agent'] || '').toLowerCase();
  const chMobile = String(req.headers['sec-ch-ua-mobile'] || '');
  if (chMobile === '?1') return 'mobile';
  if (/ipad|tablet|playbook|silk/.test(ua) || (/android/.test(ua) && !/mobile/.test(ua))) return 'tablet';
  if (/iphone|ipod|android|windows phone|blackberry|opera mini|iemobile|mobile/.test(ua)) return 'mobile';
  return 'desktop';
}

// 向 index.html 注入设备与鉴权标记，让前端首屏即按对应布局渲染，避免闪烁
function sendIndex(res, indexFull, client, authenticated) {
  let html = fs.readFileSync(indexFull, 'utf8');
  const flag = `<script>window.__CLIENT__=${JSON.stringify(client)};window.__AUTH__=${authenticated ? 'true' : 'false'};</script>`;
  html = html.replace('</head>', `  ${flag}\n</head>`);
  html = html.replace('<html ', `<html data-client="${client}" `);
  const buf = Buffer.from(html, 'utf8');
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': buf.length,
    'Cache-Control': 'no-store',
  });
  res.end(buf);
}

function serveStatic(req, res, urlPath, url, authenticated) {
  let rel = decodeURIComponent(urlPath);
  if (rel === '/' || rel === '') rel = '/index.html';
  const full = path.resolve(PUBLIC_DIR, '.' + rel);
  if (!isInside(full, PUBLIC_DIR) && full !== PUBLIC_DIR) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  fs.stat(full, (err, stat) => {
    // SPA 回退：无扩展名的路径返回 index.html
    if (err || !stat.isFile()) {
      if (!path.extname(rel) || rel === '/index.html') {
        const indexFull = path.join(PUBLIC_DIR, 'index.html');
        if (fs.existsSync(indexFull)) {
          return sendIndex(res, indexFull, detectClient(req, url), authenticated);
        }
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 Not Found');
    }
    if (path.basename(full) === 'index.html') {
      return sendIndex(res, full, detectClient(req, url), authenticated);
    }
    res.writeHead(200, {
      'Content-Type': mimeOf(full),
      'Content-Length': stat.size,
      // 带 hash 的静态资源可长缓存，其余 no-cache
      'Cache-Control': rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    fs.createReadStream(full).pipe(res);
  });
}

// 单次无上限 Range (bytes=START-) 的最大分片大小（8MB），防止 4K 几十 GB 文件拖动时无效预读
const MAX_OPEN_RANGE_CHUNK = 8 * 1024 * 1024;

function streamFileWithRange(req, res, filePath, opts = {}) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('文件不存在');
  }
  const range = req.headers.range;
  const headers = {
    'Accept-Ranges': 'bytes',
    'Content-Type': opts.contentType || mimeOf(filePath),
    'Cache-Control': opts.cacheControl || 'no-cache',
  };

  let status = 200;
  let start = 0;
  let end = stat.size - 1;

  if (range) {
    const match = /bytes=(\d*)-(\d*)/.exec(range);
    if (!match) {
      res.writeHead(416, { ...headers, 'Content-Range': `bytes */${stat.size}` });
      return res.end();
    }
    const rawStart = match[1];
    const rawEnd = match[2];
    start = rawStart ? parseInt(rawStart, 10) : 0;
    if (rawEnd) {
      end = parseInt(rawEnd, 10);
    } else if (opts.capOpenRange && stat.size > MAX_OPEN_RANGE_CHUNK * 2) {
      end = Math.min(stat.size - 1, start + MAX_OPEN_RANGE_CHUNK - 1);
    } else {
      end = stat.size - 1;
    }
    if (Number.isNaN(start) || Number.isNaN(end) || start >= stat.size || start > end) {
      res.writeHead(416, { ...headers, 'Content-Range': `bytes */${stat.size}` });
      return res.end();
    }
    if (end >= stat.size) end = stat.size - 1;
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
  }

  const chunk = Math.max(0, end - start + 1);
  res.writeHead(status, { ...headers, 'Content-Length': chunk });

  // HEAD 请求只回响应头，不打开磁盘流
  if (req.method === 'HEAD' || chunk === 0) return res.end();

  const stream = fs.createReadStream(filePath, { start, end, highWaterMark: 256 * 1024 });
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    if (opts.trackPlayback) mediaCache.endStream();
  };
  if (opts.trackPlayback) mediaCache.beginStream();

  res.on('close', () => {
    stream.destroy();
    release();
  });
  stream.on('end', release);
  stream.on('error', () => {
    release();
    if (!res.headersSent) res.writeHead(500);
    if (!res.writableEnded) res.end();
  });
  stream.pipe(res);
}

function serveVideo(req, res, id) {
  // O(1) 内存索引查片（彻底避免每次 Range 请求全盘扫外接硬盘）
  const movie = getLibraryCache().movieById.get(id);
  if (!movie || !movie.path || !fs.existsSync(movie.path)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('影片不存在');
  }
  return streamFileWithRange(req, res, movie.path, {
    capOpenRange: true,
    trackPlayback: true,
    cacheControl: 'no-cache',
  });
}

function readBody(req, maxBytes = 1e6) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > maxBytes) reject(new Error('请求体过大'));
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

/** 局域网 IPv4：去掉链路本地（169.254）和基准测试段（198.18/15，常见于代理软件 TUN 的假 IP），私网地址排前面 */
function localIPs() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const iface of list || []) {
      if (iface.family !== 'IPv4' || iface.internal) continue;
      const ip = iface.address;
      if (ip.startsWith('169.254.') || /^198\.(18|19)\./.test(ip)) continue;
      out.push(ip);
    }
  }
  const rank = (ip) => (ip.startsWith('192.168.') ? 0 : /^10\./.test(ip) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
  return out.sort((a, b) => rank(a) - rank(b));
}

/** 给前端用的局域网访问地址列表 */
function lanUrls() {
  return localIPs().map((ip) => `http://${ip}:${CONFIG.port}`);
}

// ---------------------------------------------------------------- 服务器
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const p = url.pathname;

  try {
    const authed = isAuthenticated(req);

    // 登录 / 会话 / 登出：公开端点
    if (p === '/api/session' && req.method === 'GET') {
      return sendJson(res, { authenticated: authed, passwordRequired: AUTH_ENABLED });
    }

    if (p === '/api/login' && req.method === 'POST') {
      const ip = clientIP(req);
      if (tooManyFailures(ip)) {
        return sendJson(res, { error: '尝试次数过多，请 5 分钟后再试' }, 429);
      }
      let password = '';
      try {
        password = JSON.parse(await readBody(req) || '{}').password;
      } catch { /* 非法 JSON 视为错误口令 */ }
      if (!checkPassword(password)) {
        recordFailure(ip);
        return sendJson(res, { error: '访问口令不正确' }, 401);
      }
      clearFailures(ip);
      res.setHeader('Set-Cookie', setSessionCookie(res, signSession(Date.now() + SESSION_TTL), Math.ceil(SESSION_TTL / 1000)));
      return sendJson(res, { ok: true });
    }

    if (p === '/api/logout' && req.method === 'POST') {
      res.setHeader('Set-Cookie', setSessionCookie(res, '', 0));
      return sendJson(res, { ok: true });
    }

    // 构建产物（JS/CSS）不含隐私数据，放行以便未登录时渲染口令页；
    // API、视频流与页面本身一律要求有效会话
    const isBuildAsset = p.startsWith('/assets/') && (req.method === 'GET' || req.method === 'HEAD');
    if (!authed && !isBuildAsset) {
      const isDataRoute = p.startsWith('/api/') || p.startsWith('/video/');
      const wantsPage = !isDataRoute && (req.method === 'GET' || req.method === 'HEAD') &&
        (String(req.headers.accept || '').includes('text/html') || !path.extname(p));
      const indexFull = path.join(PUBLIC_DIR, 'index.html');
      if (wantsPage && fs.existsSync(indexFull)) {
        return sendIndex(res, indexFull, detectClient(req, url), false);
      }
      return sendJson(res, { error: '需要访问口令' }, 401);
    }

    if (p === '/api/movies' && req.method === 'GET') {
      const forceRefresh = url.searchParams.get('refresh') === '1';
      const snap = forceRefresh ? refreshLibraryCache() : getLibraryCache();
      return sendJson(res, {
        movies: snap.movies.map(({ path: _p, _subtitlePaths: _sp, ...m }) => m),
        roots: snap.roots.map((r) => ({ id: r.id, kind: r.kind, name: path.basename(r.dir) || r.dir })),
        folders: snap.folders,
        categories: snap.categories,
        actors: snap.actors,
        source: snap.isDemo ? 'demo' : 'disk',
        movieDirs: CONFIG.libraryDirs,
        libraryDir: CONFIG.libraryDir,
        shortsDir: CONFIG.shortsDir,
        libraryDirs: CONFIG.libraryDirs,
        shortsDirs: CONFIG.shortsDirs,
        total: snap.movies.length,
        lanUrls: lanUrls(),
        capabilities: {
          engine: mediaStore.engine,
          ffmpeg: mediaCache.ffmpegAvailable,
          ffprobe: mediaCache.ffprobeAvailable,
        },
      });
    }

    // 上传当前画面作为自定义封面（POST /api/thumb/:id，无需 ffmpeg 也能生效）
    if (p.startsWith('/api/thumb/') && req.method === 'POST') {
      const id = decodeURIComponent(p.slice('/api/thumb/'.length));
      const movie = getLibraryCache().movieById.get(id);
      if (!movie || !movie.path) {
        return sendJson(res, { error: '影片不存在' }, 404);
      }
      const raw = await readBody(req, 3 * 1024 * 1024);
      const body = JSON.parse(raw || '{}');
      const dataUrl = String(body.dataUrl || '');
      const match = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
      if (!match) return sendJson(res, { error: '图片格式无效' }, 400);
      const buf = Buffer.from(match[2], 'base64');
      if (!buf.length || buf.length > 2 * 1024 * 1024) {
        return sendJson(res, { error: '封面图片过大' }, 400);
      }
      const saved = mediaCache.saveCustomThumb(id, buf);
      return sendJson(res, { ok: true, thumbUrl: `/api/thumb/${id}?v=${saved.version}` });
    }

    // 外挂字幕文件下发（.srt / .vtt / .ass）
    if (p.startsWith('/api/subtitle/') && (req.method === 'GET' || req.method === 'HEAD')) {
      const rest = p.slice('/api/subtitle/'.length);
      const slash = rest.lastIndexOf('/');
      if (slash <= 0) {
        res.writeHead(400);
        return res.end();
      }
      const id = decodeURIComponent(rest.slice(0, slash));
      const idx = Number(rest.slice(slash + 1));
      const movie = getLibraryCache().movieById.get(id);
      const subPath = movie?._subtitlePaths?.[idx];
      if (!subPath || !Number.isInteger(idx) || !fs.existsSync(subPath)) {
        res.writeHead(404);
        return res.end('字幕不存在');
      }
      const ext = path.extname(subPath).slice(1).toLowerCase();
      const ct = ext === 'vtt' ? 'text/vtt; charset=utf-8' : 'text/plain; charset=utf-8';
      const stat = fs.statSync(subPath);
      res.writeHead(200, {
        'Content-Type': ct,
        'Content-Length': stat.size,
        'Cache-Control': 'no-cache',
      });
      if (req.method === 'HEAD') return res.end();
      const s = fs.createReadStream(subPath);
      res.on('close', () => s.destroy());
      s.on('error', () => { if (!res.writableEnded) res.end(); });
      return s.pipe(res);
    }

    // 本机 SSD 静态封面图：手动封面优先，其次 .cache/thumbs/<id>.jpg，缺失时由 ffmpeg 极速按需抽帧
    if (p.startsWith('/api/thumb/') && (req.method === 'GET' || req.method === 'HEAD')) {
      const id = decodeURIComponent(p.slice('/api/thumb/'.length));
      const movie = getLibraryCache().movieById.get(id);
      if (!movie || !movie.path) {
        res.writeHead(404);
        return res.end();
      }
      const thumbFile = await mediaCache.ensureThumb(movie);
      if (!thumbFile || !fs.existsSync(thumbFile)) {
        res.writeHead(404);
        return res.end();
      }
      const stat = fs.statSync(thumbFile);
      const etag = `"${stat.size}-${Math.round(stat.mtimeMs)}"`;
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, { ETag: etag, 'Cache-Control': 'public, max-age=604800' });
        return res.end();
      }
      res.writeHead(200, {
        'Content-Type': mimeOf(thumbFile),
        'Content-Length': stat.size,
        'Cache-Control': 'public, max-age=604800',
        ETag: etag,
      });
      if (req.method === 'HEAD') return res.end();
      const s = fs.createReadStream(thumbFile);
      res.on('close', () => s.destroy());
      s.on('error', () => { if (!res.writableEnded) res.end(); });
      return s.pipe(res);
    }

    // 进度条雪碧图元数据与拼图下发（GET /api/storyboard/:id 与 /api/storyboard/:id/sprite.jpg）
    if (p.startsWith('/api/storyboard/') && (req.method === 'GET' || req.method === 'HEAD')) {
      const rest = p.slice('/api/storyboard/'.length);
      if (rest.endsWith('/sprite.jpg')) {
        const id = decodeURIComponent(rest.slice(0, -'/sprite.jpg'.length));
        const imgPath = mediaCache.storyboardImgOf(id);
        if (!fs.existsSync(imgPath)) {
          res.writeHead(404);
          return res.end();
        }
        const stat = fs.statSync(imgPath);
        res.writeHead(200, {
          'Content-Type': 'image/jpeg',
          'Content-Length': stat.size,
          'Cache-Control': 'public, max-age=604800',
        });
        if (req.method === 'HEAD') return res.end();
        const s = fs.createReadStream(imgPath);
        res.on('close', () => s.destroy());
        s.on('error', () => { if (!res.writableEnded) res.end(); });
        return s.pipe(res);
      }
      const id = decodeURIComponent(rest);
      const movie = getLibraryCache().movieById.get(id);
      if (!movie || !movie.path) {
        return sendJson(res, { ready: false, generating: false, ffmpeg: mediaCache.ffmpegAvailable }, 404);
      }
      return sendJson(res, mediaCache.ensureStoryboard(movie));
    }

    // 本机 SSD 静音动态预览短片（约 300~500KB，彻底避免首页预览拉 4K 原流）
    if (p.startsWith('/api/preview/') && (req.method === 'GET' || req.method === 'HEAD')) {
      const id = decodeURIComponent(p.slice('/api/preview/'.length));
      const movie = getLibraryCache().movieById.get(id);
      if (!movie || !movie.path) {
        res.writeHead(404);
        return res.end();
      }
      const previewFile = await mediaCache.ensurePreview(movie);
      if (!previewFile || !fs.existsSync(previewFile)) {
        res.writeHead(404);
        return res.end();
      }
      return streamFileWithRange(req, res, previewFile, {
        contentType: 'video/mp4',
        cacheControl: 'public, max-age=604800',
        trackPlayback: false,
      });
    }

    // HLS 实时转流播放：支持 AVI / MKV / WMV / RMVB / FLV / TS / MOV 直接在线播与任意拖动
    if (p.startsWith('/api/hls/') && (req.method === 'GET' || req.method === 'HEAD')) {
      const rest = p.slice('/api/hls/'.length);
      const slash = rest.indexOf('/');
      if (slash <= 0) {
        res.writeHead(400);
        return res.end();
      }
      const id = decodeURIComponent(rest.slice(0, slash));
      const item = decodeURIComponent(rest.slice(slash + 1));
      const movie = getLibraryCache().movieById.get(id);
      if (!movie || !movie.path) {
        res.writeHead(404);
        return res.end('影片不存在');
      }
      if (item === 'index.m3u8') {
        const m3u8 = await transcoder.getPlaylist(movie);
        if (!m3u8) {
          res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
          return res.end('服务端未检测到 ffmpeg，无法实时转流');
        }
        const buf = Buffer.from(m3u8, 'utf8');
        res.writeHead(200, {
          'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
          'Content-Length': buf.length,
          'Cache-Control': 'no-store',
        });
        return req.method === 'HEAD' ? res.end() : res.end(buf);
      }
      const segFile = await transcoder.getSegment(movie, item);
      if (!segFile || !fs.existsSync(segFile)) {
        res.writeHead(404);
        return res.end();
      }
      const stat = fs.statSync(segFile);
      res.writeHead(200, {
        'Content-Type': 'video/mp2t',
        'Content-Length': stat.size,
        'Cache-Control': 'public, max-age=3600',
      });
      if (req.method === 'HEAD') return res.end();
      const s = fs.createReadStream(segFile);
      res.on('close', () => s.destroy());
      s.on('error', () => { if (!res.writableEnded) res.end(); });
      return s.pipe(res);
    }

    // 一键「转为标准 MP4」后台转码任务与进度查询
    if (p === '/api/convert/status' && req.method === 'GET') {
      return sendJson(res, { jobs: transcoder.listConvertJobs() });
    }

    if (p === '/api/convert' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const movie = getLibraryCache().movieById.get(String(body.id || ''));
      if (!movie || !movie.path) return sendJson(res, { error: '找不到指定影片' }, 404);
      const out = transcoder.enqueueConvert(movie, { replaceOriginal: Boolean(body.replaceOriginal) });
      if (out.error) return sendJson(res, { error: out.error }, 400);
      return sendJson(res, { ok: true, job: out.job });
    }

    // 索引与缓存状态 / 预热 / 清理
    if (p === '/api/cache/status' && req.method === 'GET') {
      const st = mediaCache.status();
      return sendJson(res, { ...st, cacheSizeText: formatBytes(st.cacheBytes) });
    }

    if (p === '/api/cache/warm' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const snap = getLibraryCache();
      const added = mediaCache.enqueueWarmup(
        snap.movies.filter((m) => !m.episodes?.length && m.path),
        { includePreviews: body.includePreviews !== false },
      );
      return sendJson(res, { ok: true, queued: added, status: mediaCache.status() });
    }

    if (p === '/api/cache/clear' && req.method === 'POST') {
      mediaCache.clearAll();
      refreshLibraryCache({ warmup: false });
      return sendJson(res, { ok: true, status: mediaCache.status() });
    }

    // 热更新双入口路径配置（通用影库 libraryDir + 短视频 shortsDir），写回 config.json 立即生效
    if (p === '/api/config/dirs' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const pickOne = (single, list) => {
        const raw = single !== undefined ? single : (Array.isArray(list) ? list[0] : '');
        const s = String(raw || '').trim();
        return s ? path.resolve(ROOT, s) : '';
      };
      const nextLib = pickOne(body.libraryDir, body.libraryDirs);
      const nextShorts = pickOne(body.shortsDir, body.shortsDirs);

      for (const d of [nextLib, nextShorts].filter(Boolean)) {
        if (!fs.existsSync(d) || !fs.statSync(d).isDirectory()) {
          return sendJson(res, { error: `目录不存在或不是文件夹：${d}` }, 400);
        }
      }
      if (nextLib && nextShorts && (nextLib === nextShorts || isInside(nextLib, nextShorts) || isInside(nextShorts, nextLib))) {
        return sendJson(res, { error: '通用影库与短视频目录不能相同或互相包含' }, 400);
      }

      CONFIG.libraryDir = nextLib;
      CONFIG.shortsDir = nextShorts;

      const cfgPath = path.join(ROOT, 'config.json');
      let diskCfg = {};
      try { diskCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); } catch { /* 新建 */ }
      const toStore = (d) => (!d ? '' : (isInside(d, ROOT) ? `./${path.relative(ROOT, d).split(path.sep).join('/')}` : d));
      diskCfg.libraryDir = toStore(nextLib);
      diskCfg.shortsDir = toStore(nextShorts);
      delete diskCfg.libraryDirs;
      delete diskCfg.shortsDirs;
      delete diskCfg.movieDirs;
      const tmpCfg = `${cfgPath}.tmp`;
      fs.writeFileSync(tmpCfg, JSON.stringify(diskCfg, null, 2) + '\n', 'utf8');
      fs.renameSync(tmpCfg, cfgPath);
      refreshLibraryCache();

      return sendJson(res, {
        ok: true,
        libraryDir: CONFIG.libraryDir,
        shortsDir: CONFIG.shortsDir,
        libraryDirs: CONFIG.libraryDirs,
        shortsDirs: CONFIG.shortsDirs,
      });
    }

    // 目录浏览：不带参数返回根目录列表；带 root（序号）和 path（根内相对路径）返回该文件夹下的子文件夹和视频
    if (p === '/api/browse' && req.method === 'GET') {
      const roots = libraryRoots().filter((r) => fs.existsSync(r.dir));
      const rootId = url.searchParams.get('root');
      if (rootId === null) {
        return sendJson(res, { roots: roots.map((r) => ({ id: r.id, kind: r.kind, name: path.basename(r.dir) || r.dir })) });
      }
      const root = roots.find((r) => String(r.id) === rootId);
      if (!root) return sendJson(res, { error: '根目录不存在' }, 404);
      const relDir = (url.searchParams.get('path') || '').replace(/^[/\\]+/, '');
      const full = path.resolve(root.dir, relDir);
      if (!isInside(full, root.dir) && full !== root.dir) return sendJson(res, { error: '路径越界' }, 403);
      const entries = [];
      for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
        if (entry.name.startsWith('.')) continue;
        const child = path.join(full, entry.name);
        const rel = path.relative(root.dir, child).split(path.sep).join('/');
        if (entry.isDirectory()) {
          let count = 0;
          try { count = fs.readdirSync(child).filter((n) => !n.startsWith('.')).length; } catch { /* 忽略 */ }
          entries.push({ name: entry.name, kind: 'dir', rel, count });
        } else if (entry.isFile() && CONFIG.videoExts.has(path.extname(entry.name).slice(1).toLowerCase())) {
          entries.push({ name: entry.name, kind: 'video', rel, movieId: hashId(rel) });
        }
      }
      // 文件夹在前；名字按自然顺序排（第2集排在第10集前面）
      const collate = new Intl.Collator('zh-CN', { numeric: true });
      entries.sort((a, b) => (a.kind === b.kind ? collate.compare(a.name, b.name) : a.kind === 'dir' ? -1 : 1));
      return sendJson(res, { root: { id: root.id, kind: root.kind, name: path.basename(root.dir) || root.dir }, path: relDir, entries });
    }

    // ---------------------------------------------------------------- 文件与文件夹管理 API
    // 严格限制在配置的根目录内操作，防路径越界与符号链接逃逸，并同步迁移播放进度。
    if (p.startsWith('/api/fs/')) {
      const roots = libraryRoots().filter((r) => fs.existsSync(r.dir));
      const collate = new Intl.Collator('zh-CN', { numeric: true });
      const toPosix = (s) => s.split(path.sep).join('/');

      const validateName = (rawName) => {
        const name = String(rawName ?? '').trim();
        if (!name || name === '.' || name === '..' || name.startsWith('.')) return null;
        if (/[/\\\x00-\x1f]/.test(name)) return null;
        return name;
      };

      const resolveInRoot = (rootId, rel, allowRoot = false) => {
        const root = roots.find((r) => String(r.id) === String(rootId));
        if (!root) return { error: '根目录不存在', status: 404 };
        const cleanRel = String(rel || '').replace(/^[/\\]+/, '');
        const full = cleanRel ? path.resolve(root.dir, cleanRel) : root.dir;
        const ok = allowRoot ? (full === root.dir || isInside(full, root.dir)) : isInside(full, root.dir);
        if (!ok) return { error: '路径越界', status: 403 };
        if (fs.existsSync(full)) {
          try {
            const realRoot = fs.realpathSync(root.dir);
            const realFull = fs.realpathSync(full);
            const realOk = allowRoot ? (realFull === realRoot || isInside(realFull, realRoot)) : isInside(realFull, realRoot);
            if (!realOk) return { error: '路径越界', status: 403 };
          } catch {
            return { error: '无法访问路径', status: 403 };
          }
        }
        return { root, full, rel: toPosix(path.relative(root.dir, full)) };
      };

      const collectVideos = (baseDir, targetFull, out = []) => {
        let st;
        try { st = fs.lstatSync(targetFull); } catch { return out; }
        if (st.isSymbolicLink()) return out;
        if (st.isFile()) {
          if (CONFIG.videoExts.has(path.extname(targetFull).slice(1).toLowerCase())) {
            out.push(toPosix(path.relative(baseDir, targetFull)));
          }
          return out;
        }
        if (st.isDirectory()) {
          let list;
          try { list = fs.readdirSync(targetFull, { withFileTypes: true }); } catch { return out; }
          for (const e of list) {
            if (e.name.startsWith('.')) continue;
            collectVideos(baseDir, path.join(targetFull, e.name), out);
          }
        }
        return out;
      };

      const migrateProgress = (pairs, dstRoot = null) => {
        if (!pairs.length) return;
        const all = readProgress();
        let changed = false;
        const idPairs = [];
        for (const [oldRel, newRel] of pairs) {
          const oldId = hashId(oldRel);
          if (newRel) {
            const newId = hashId(newRel);
            idPairs.push([oldId, newId]);
            if (dstRoot) {
              const newFull = path.join(dstRoot.dir, ...newRel.split('/'));
              mediaStore.migrateEntry(oldId, { id: newId, rootId: dstRoot.id, rel: newRel, fullPath: newFull });
            }
            mediaCache.migrateCache(oldId, newId);
            if (all[oldId] && newId !== oldId) {
              all[newId] = { ...all[oldId], title: path.basename(newRel, path.extname(newRel)) };
              delete all[oldId];
              changed = true;
            }
          } else {
            idPairs.push([oldId, null]);
            mediaStore.migrateEntry(oldId, null);
            mediaCache.removeCache(oldId);
            if (all[oldId]) {
              delete all[oldId];
              changed = true;
            }
          }
        }
        mediaStore.migrateUserStateIds(idPairs);
        if (changed) writeProgress(all);
      };

      const movePath = (src, dst) => {
        try {
          fs.renameSync(src, dst);
        } catch (err) {
          if (err && err.code === 'EXDEV') {
            fs.cpSync(src, dst, { recursive: true });
            fs.rmSync(src, { recursive: true, force: true });
          } else {
            throw err;
          }
        }
      };

      // 1. 列出全部根目录的文件夹树（移动目标选择器用）
      if (p === '/api/fs/dirs' && req.method === 'GET') {
        const listDirs = (baseDir, curDir, depth, out) => {
          if (depth > CONFIG.scanDepth) return;
          let items;
          try { items = fs.readdirSync(curDir, { withFileTypes: true }); } catch { return; }
          const dirs = items.filter((e) => e.isDirectory() && !e.name.startsWith('.')).sort((a, b) => collate.compare(a.name, b.name));
          for (const d of dirs) {
            const full = path.join(curDir, d.name);
            const rel = toPosix(path.relative(baseDir, full));
            out.push({ name: d.name, rel, depth });
            listDirs(baseDir, full, depth + 1, out);
          }
        };
        return sendJson(res, {
          roots: roots.map((r) => {
            const dirs = [];
            listDirs(r.dir, r.dir, 1, dirs);
            return { id: r.id, kind: r.kind, name: path.basename(r.dir) || r.dir, dirs };
          }),
        });
      }

      // 2. 新建文件夹
      if (p === '/api/fs/mkdir' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)) || '{}');
        const name = validateName(body.name);
        if (!name) return sendJson(res, { error: '文件夹名称不合法' }, 400);
        const parent = resolveInRoot(body.root, body.path || '', true);
        if (parent.error) return sendJson(res, { error: parent.error }, parent.status);
        if (!fs.existsSync(parent.full) || !fs.statSync(parent.full).isDirectory()) {
          return sendJson(res, { error: '父目录不存在' }, 404);
        }
        const target = path.join(parent.full, name);
        if (!isInside(target, parent.root.dir)) return sendJson(res, { error: '路径越界' }, 403);
        if (fs.existsSync(target)) return sendJson(res, { error: '同名文件夹已存在' }, 409);
        fs.mkdirSync(target);
        refreshLibraryCache({ warmup: false });
        return sendJson(res, { ok: true, rel: toPosix(path.relative(parent.root.dir, target)) });
      }

      // 3. 重命名文件或文件夹
      if (p === '/api/fs/rename' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)) || '{}');
        const rawNew = validateName(body.newName);
        if (!rawNew) return sendJson(res, { error: '名称不合法，不能包含斜杠或以点开头' }, 400);
        const src = resolveInRoot(body.root, body.rel, false);
        if (src.error) return sendJson(res, { error: src.error }, src.status);
        if (!fs.existsSync(src.full)) return sendJson(res, { error: '目标不存在' }, 404);
        const stat = fs.lstatSync(src.full);
        const origExt = stat.isFile() ? path.extname(src.full) : '';
        const finalName = stat.isFile() && origExt && !path.extname(rawNew) ? `${rawNew}${origExt}` : rawNew;
        const dstFull = path.join(path.dirname(src.full), finalName);
        if (!isInside(dstFull, src.root.dir)) return sendJson(res, { error: '路径越界' }, 403);
        if (dstFull === src.full) return sendJson(res, { ok: true, newRel: src.rel });
        if (dstFull.toLowerCase() !== src.full.toLowerCase() && fs.existsSync(dstFull)) {
          return sendJson(res, { error: '已存在同名文件或文件夹' }, 409);
        }
        const oldVideos = collectVideos(src.root.dir, src.full);
        fs.renameSync(src.full, dstFull);
        const newRel = toPosix(path.relative(src.root.dir, dstFull));
        const pairs = oldVideos.map((vRel) => {
          const suffix = vRel === src.rel ? '' : vRel.slice(src.rel.length);
          return [vRel, `${newRel}${suffix}`];
        });
        migrateProgress(pairs, src.root);
        refreshLibraryCache({ warmup: false });
        return sendJson(res, { ok: true, newRel, name: finalName });
      }

      // 4. 移动文件或文件夹（支持跨根目录 / 跨磁盘）
      if (p === '/api/fs/move' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)) || '{}');
        const src = resolveInRoot(body.srcRoot, body.srcRel, false);
        if (src.error) return sendJson(res, { error: src.error }, src.status);
        if (!fs.existsSync(src.full)) return sendJson(res, { error: '源文件或文件夹不存在' }, 404);
        const dstDir = resolveInRoot(body.dstRoot, body.dstDir || '', true);
        if (dstDir.error) return sendJson(res, { error: dstDir.error }, dstDir.status);
        if (!fs.existsSync(dstDir.full) || !fs.statSync(dstDir.full).isDirectory()) {
          return sendJson(res, { error: '目标文件夹不存在' }, 404);
        }
        const stat = fs.lstatSync(src.full);
        if (stat.isDirectory() && (dstDir.full === src.full || isInside(dstDir.full, src.full))) {
          return sendJson(res, { error: '不能将文件夹移动到自身或其子文件夹内' }, 400);
        }
        const dstFull = path.join(dstDir.full, path.basename(src.full));
        if (dstFull === src.full) {
          return sendJson(res, { ok: true, newRoot: dstDir.root.id, newRel: src.rel });
        }
        if (fs.existsSync(dstFull)) {
          return sendJson(res, { error: '目标文件夹中已存在同名项' }, 409);
        }
        const oldVideos = collectVideos(src.root.dir, src.full);
        movePath(src.full, dstFull);
        const newRel = toPosix(path.relative(dstDir.root.dir, dstFull));
        const pairs = oldVideos.map((vRel) => {
          const suffix = vRel === src.rel ? '' : vRel.slice(src.rel.length);
          return [vRel, `${newRel}${suffix}`];
        });
        migrateProgress(pairs, dstDir.root);
        refreshLibraryCache({ warmup: false });
        return sendJson(res, { ok: true, newRoot: dstDir.root.id, newRel });
      }

      // 5. 删除文件或文件夹
      if (p === '/api/fs/delete' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)) || '{}');
        const target = resolveInRoot(body.root, body.rel, false);
        if (target.error) return sendJson(res, { error: target.error }, target.status);
        if (!fs.existsSync(target.full)) return sendJson(res, { error: '目标不存在' }, 404);
        const oldVideos = collectVideos(target.root.dir, target.full);
        fs.rmSync(target.full, { recursive: true, force: true });
        migrateProgress(oldVideos.map((vRel) => [vRel, null]));
        refreshLibraryCache({ warmup: false });
        return sendJson(res, { ok: true });
      }

      return sendJson(res, { error: '不支持的文件操作' }, 404);
    }

    // 跨设备同步「我的标签」与「我的片单」（持久化在 SQLite user_state 表）
    if (p === '/api/user-state' && req.method === 'GET') {
      return sendJson(res, mediaStore.getUserState());
    }

    if (p === '/api/user-state' && req.method === 'POST') {
      const payload = JSON.parse((await readBody(req)) || '{}');
      let nextTags;
      let nextWatchlist;
      if (payload.tags !== undefined) {
        if (!payload.tags || typeof payload.tags !== 'object' || Array.isArray(payload.tags)) {
          return sendJson(res, { error: 'tags 格式无效' }, 400);
        }
        nextTags = {};
        for (const [k, v] of Object.entries(payload.tags)) {
          if (!Array.isArray(v)) continue;
          const clean = [...new Set(v.map((x) => String(x).trim()).filter(Boolean))];
          if (clean.length) nextTags[k] = clean;
        }
      }
      if (payload.watchlist !== undefined) {
        if (!Array.isArray(payload.watchlist)) {
          return sendJson(res, { error: 'watchlist 格式无效' }, 400);
        }
        nextWatchlist = [...new Set(payload.watchlist.map((x) => String(x).trim()).filter(Boolean))];
      }
      const saved = mediaStore.setUserState({ tags: nextTags, watchlist: nextWatchlist });
      return sendJson(res, { ok: true, ...saved });
    }

    if (p === '/api/progress' && req.method === 'GET') {
      return sendJson(res, readProgress());
    }

    if (p === '/api/progress' && req.method === 'POST') {
      const raw = await readBody(req);
      const payload = JSON.parse(raw || '{}');
      const all = readProgress();
      if (!payload.id) {
        // 不带 id：清空全部播放记录（前端「清除播放记录」）
        writeProgress({});
        return sendJson(res, { ok: true, progress: {} });
      }
      {
        // 带 id：写入单条进度
        const prev = all[payload.id] || {};
        all[payload.id] = {
          position: Number(payload.position) || 0,
          duration: Number(payload.duration) || prev.duration || 0,
          completed: Boolean(payload.completed),
          updatedAt: Date.now(),
          title: payload.title || prev.title || '',
        };
        writeProgress(all);
      }
      return sendJson(res, { ok: true, progress: all[payload.id] });
    }

    if (p.startsWith('/video/') && (req.method === 'GET' || req.method === 'HEAD')) {
      return serveVideo(req, res, decodeURIComponent(p.slice('/video/'.length)));
    }

    if (p === '/api/health') {
      return sendJson(res, { ok: true, time: Date.now() });
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      return serveStatic(req, res, p, url, authed);
    }

    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
  } catch (err) {
    console.error('[错误]', err);
    if (!res.headersSent) sendJson(res, { error: String(err.message || err) }, 500);
    else res.end();
  }
});

server.listen(CONFIG.port, '0.0.0.0', () => {
  const snap = refreshLibraryCache();
  const count = snap.movies.length;
  console.log('\n  影片盒子已启动');
  console.log('  ─────────────────────────────────────────');
  console.log(`  本机访问：   http://localhost:${CONFIG.port}`);
  for (const ip of localIPs()) console.log(`  局域网访问： http://${ip}:${CONFIG.port}`);
  console.log(`  影片目录：   ${CONFIG.movieDirs.join(', ')}`);
  console.log(`  扫描结果：   ${count > 0 ? `${count} 部影片` : '未发现影片（在 config.json 里把 libraryDir / shortsDir 指向你的目录，或运行 npm run demo:videos 生成演示影库）'}`);
  console.log(`  索引引擎：   ${mediaStore.engine.toUpperCase()}（${mediaCache.ffmpegAvailable ? 'ffmpeg 已就绪，已启用服务端封面/预览缓存' : '未检测到 ffmpeg，前端自动回退抽帧'}）`);
  if (AUTH_ENABLED) {
    console.log(`  访问口令：   ${CONFIG.accessPassword}${CONFIG.accessPassword === 'filmbox' ? '  ← 默认口令，请在 config.json 修改' : ''}`);
  } else {
    console.log('  访问口令：   未启用（config.json 的 accessPassword 为空）');
  }
  console.log('  停止服务：   Ctrl + C 或直接关闭此窗口\n');
  if (process.argv.includes('--open')) {
    const localUrl = `http://localhost:${CONFIG.port}`;
    try {
      if (process.platform === 'win32') {
        spawn('cmd', ['/c', 'start', '', localUrl], { windowsHide: true, stdio: 'ignore' }).unref();
      } else if (process.platform === 'darwin') {
        spawn('open', [localUrl], { stdio: 'ignore' }).unref();
      } else {
        spawn('xdg-open', [localUrl], { stdio: 'ignore' }).unref();
      }
    } catch { /* 忽略无法唤起浏览器的情况 */ }
  }
});
