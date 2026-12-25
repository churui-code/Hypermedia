/**
 * 跨平台媒体缓存引擎（Windows / macOS / Linux）：
 * - 自动探测系统 PATH 或配置中的 ffmpeg / ffprobe（全部使用 windowsHide: true，Windows 下绝不弹黑框）；
 * - 封面（.cache/thumbs/<id>.jpg）与静音动态短片（.cache/previews/<id>.mp4）集中缓存在本机 SSD，不污染外接硬盘；
 * - 同目录存在手动封面（同名图 / cover / poster / folder）时优先直出手动封面；
 * - 4K 播放 I/O 避让：检测到有正片视频流在读取时自动暂停后台批量生成，把外接硬盘带宽全让给播放；
 * - 支持按需插队（当前屏幕请求的封面/预览优先）与后台低并发（concurrency = 1）慢慢补全。
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const MANUAL_IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.webp'];
const STREAM_COOLDOWN_MS = 2500;
const PROBE_TIMEOUT_MS = 12000;
const THUMB_TIMEOUT_MS = 20000;
const PREVIEW_TIMEOUT_MS = 50000;
const STORYBOARD_TIMEOUT_MS = 90000;
const SB_COLS = 8;
const SB_ROWS = 6;
const SB_MAX_FRAMES = SB_COLS * SB_ROWS; // 48 帧拼成 1 张 8×6 雪碧图
const SB_TILE_W = 160;
const SB_TILE_H = 90;

function detectBinary(configuredPath, fallbackName, runtimeDir) {
  const isWin = process.platform === 'win32';
  const exeName = isWin ? `${fallbackName}.exe` : fallbackName;
  const runtimeCandidates = runtimeDir
    ? [
        path.join(runtimeDir, exeName),
        path.join(runtimeDir, 'bin', exeName),
        path.join(runtimeDir, 'ffmpeg', 'bin', exeName),
      ]
    : [];
  const candidates = [configuredPath, ...runtimeCandidates, fallbackName].filter(Boolean);
  for (const bin of candidates) {
    // 带路径分隔符的候选先校验文件是否存在，避免无谓 spawn
    if ((bin.includes('/') || bin.includes('\\')) && !fs.existsSync(bin)) continue;
    try {
      const res = spawnSync(bin, ['-version'], {
        windowsHide: true,
        timeout: 4000,
        encoding: 'utf8',
      });
      if (!res.error && res.status === 0) {
        const firstLine = String(res.stdout || '').split(/\r?\n/)[0]?.trim() || '';
        return { bin, available: true, version: firstLine };
      }
    } catch { /* 继续尝试下一个 */ }
  }
  return { bin: null, available: false, version: '' };
}

function runSpawn(bin, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let finished = false;
    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      try { child.kill('SIGKILL'); } catch { /* 忽略 */ }
      reject(new Error(`执行超时 (${timeoutMs}ms)`));
    }, timeoutMs);

    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', (err) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(stderr.trim() || `退出码 ${code}`));
    });
  });
}

export function formatResolution(width, height) {
  const w = Number(width) || 0;
  const h = Number(height) || 0;
  if (!w && !h) return '—';
  if (w >= 3600 || h >= 2000) return '4K';
  if (w >= 2400 || h >= 1350) return '2K';
  if (w >= 1800 || h >= 1000) return '1080P';
  if (w >= 1150 || h >= 680) return '720P';
  return h ? `${h}P` : `${w}px`;
}

/** 查找影片所在目录是否已有用户手动放置的封面图片 */
export function findManualCover(videoFullPath, allowFolderNames = true) {
  if (!videoFullPath) return null;
  const dir = path.dirname(videoFullPath);
  const base = path.basename(videoFullPath, path.extname(videoFullPath));
  const names = [base];
  if (allowFolderNames) names.push('poster', 'cover', 'folder', 'thumb');
  for (const n of names) {
    for (const ext of MANUAL_IMAGE_EXTS) {
      const candidate = path.join(dir, `${n}${ext}`);
      try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return candidate;
        }
      } catch { /* 忽略 */ }
    }
  }
  return null;
}

export function createMediaCache({ cacheDir, runtimeDir, store, ffmpegPath, ffprobePath, onMetadataUpdated }) {
  const thumbsDir = path.join(cacheDir, 'thumbs');
  const previewsDir = path.join(cacheDir, 'previews');
  const storyboardsDir = path.join(cacheDir, 'storyboards');
  fs.mkdirSync(thumbsDir, { recursive: true });
  fs.mkdirSync(previewsDir, { recursive: true });
  fs.mkdirSync(storyboardsDir, { recursive: true });

  const ffmpeg = detectBinary(ffmpegPath, 'ffmpeg', runtimeDir);
  const ffprobe = detectBinary(ffprobePath, 'ffprobe', runtimeDir);

  let activeStreams = 0;
  let lastStreamEndedAt = 0;

  // 按需请求去重（同 id 同类型并发请求共享同一个 Promise）
  const inflight = new Map();
  // 后台预热任务队列（并发固定为 1，播放正片时自动避让）
  const bgQueue = [];
  const bgQueuedKeys = new Set();
  let bgRunning = false;
  let bgTimer = null;

  const thumbPathOf = (id) => path.join(thumbsDir, `${id}.jpg`);
  const previewPathOf = (id) => path.join(previewsDir, `${id}.mp4`);
  const storyboardImgOf = (id) => path.join(storyboardsDir, `${id}.jpg`);
  const storyboardMetaOf = (id) => path.join(storyboardsDir, `${id}.json`);

  const hasThumbFile = (id) => fs.existsSync(thumbPathOf(id));
  const thumbMtimeMs = (id) => {
    try { return Math.round(fs.statSync(thumbPathOf(id)).mtimeMs); } catch { return 0; }
  };
  const hasPreviewFile = (id) => fs.existsSync(previewPathOf(id));

  const isPlaybackBusy = () => activeStreams > 0 || (Date.now() - lastStreamEndedAt) < STREAM_COOLDOWN_MS;

  const scheduleBgPump = (delayMs = 200) => {
    if (bgTimer) return;
    bgTimer = setTimeout(() => {
      bgTimer = null;
      pumpBackground();
    }, delayMs);
  };

  async function probeMovie(movie) {
    if (!ffprobe.available || !movie?.path || !fs.existsSync(movie.path)) return null;
    const key = `probe:${movie.id}`;
    if (inflight.has(key)) return inflight.get(key);

    const task = (async () => {
      try {
        const { stdout } = await runSpawn(ffprobe.bin, [
          '-v', 'quiet',
          '-print_format', 'json',
          '-show_format',
          '-show_streams',
          movie.path,
        ], PROBE_TIMEOUT_MS);
        const parsed = JSON.parse(stdout || '{}');
        const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
        const vStream = streams.find((s) => s.codec_type === 'video');
        const aStream = streams.find((s) => s.codec_type === 'audio');
        const duration = Math.round(Number(parsed.format?.duration || vStream?.duration || 0));
        const width = Number(vStream?.width || 0);
        const height = Number(vStream?.height || 0);
        const resolution = formatResolution(width, height);
        const info = {
          duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
          width,
          height,
          resolution: resolution === '—' ? '' : resolution,
          vcodec: vStream?.codec_name || '',
          acodec: aStream?.codec_name || '',
          status: 'done',
        };
        store.updateProbe(movie.id, info);
        onMetadataUpdated?.(movie.id, info);
        return info;
      } catch {
        store.updateProbe(movie.id, { status: 'error' });
        return null;
      } finally {
        inflight.delete(key);
      }
    })();

    inflight.set(key, task);
    return task;
  }

  /** 计算合理的抽帧/预览起始秒数（按 id 散开在 22%–42%，短片避开黑屏首尾） */
  function pickSeekSec(movie, ratioMin, ratioSpan) {
    const rec = store.get(movie.id);
    const dur = (rec?.duration > 0 ? rec.duration : movie.duration) || 0;
    if (dur <= 3) return 0;
    let h = 0;
    for (const ch of movie.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const ratio = ratioMin + ((h % 100) / 100) * ratioSpan;
    return Math.max(1, Math.min(dur - 1.5, Math.round(dur * ratio * 10) / 10));
  }

  async function ensureThumb(movie) {
    if (!movie?.path || !fs.existsSync(movie.path)) return null;
    const target = thumbPathOf(movie.id);
    const rec = store.get(movie.id);
    // 1. 若用户手动点击「将当前画面设为封面」，优先展示自定义封面
    if (rec?.thumbStatus === 'custom' && fs.existsSync(target)) return target;

    // 2. 其次查找目录内用户手动放的封面图
    const allowFolderNames = (movie.dir || '').includes('/');
    const manual = findManualCover(movie.path, allowFolderNames);
    if (manual) return manual;

    // 3. 命中本机 SSD 缓存
    if (fs.existsSync(target)) return target;
    if (!ffmpeg.available) return null;

    const key = `thumb:${movie.id}`;
    if (inflight.has(key)) return inflight.get(key);

    const task = (async () => {
      const tmp = `${target}.${process.pid}.${Date.now()}.tmp.jpg`;
      try {
        // 先确保拿到准确时长以便精准跳帧（不会越界）
        const rec = store.get(movie.id);
        if (ffprobe.available && (!rec || rec.probeStatus === 'pending')) {
          await probeMovie(movie);
        }
        const seekSec = pickSeekSec(movie, 0.22, 0.22);
        // -ss 放在 -i 之前：输入定位直接跳关键帧，4K 电影抽 1 帧仅需 0.1~0.3 秒
        await runSpawn(ffmpeg.bin, [
          '-hide_banner', '-loglevel', 'error',
          '-ss', String(seekSec),
          '-i', movie.path,
          '-frames:v', '1',
          '-vf', 'scale=480:-2:flags=fast_bilinear',
          '-q:v', '4',
          '-y', tmp,
        ], THUMB_TIMEOUT_MS);

        if (!fs.existsSync(tmp) || fs.statSync(tmp).size === 0) {
          // 兜底从 0 秒再抽一次（兼容极短或无关键帧索引视频）
          await runSpawn(ffmpeg.bin, [
            '-hide_banner', '-loglevel', 'error',
            '-i', movie.path,
            '-frames:v', '1',
            '-vf', 'scale=480:-2:flags=fast_bilinear',
            '-q:v', '4',
            '-y', tmp,
          ], THUMB_TIMEOUT_MS);
        }

        if (fs.existsSync(tmp) && fs.statSync(tmp).size > 0) {
          fs.renameSync(tmp, target);
          store.updateThumbStatus(movie.id, 'done');
          onMetadataUpdated?.(movie.id, { hasThumb: true });
          return target;
        }
        store.updateThumbStatus(movie.id, 'error');
        return null;
      } catch {
        try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch { /* 忽略 */ }
        store.updateThumbStatus(movie.id, 'error');
        return null;
      } finally {
        inflight.delete(key);
      }
    })();

    inflight.set(key, task);
    return task;
  }

  async function ensurePreview(movie) {
    if (!movie?.path || !fs.existsSync(movie.path)) return null;
    const target = previewPathOf(movie.id);
    if (fs.existsSync(target)) return target;
    if (!ffmpeg.available) return null;

    const key = `preview:${movie.id}`;
    if (inflight.has(key)) return inflight.get(key);

    const task = (async () => {
      const tmp = `${target}.${process.pid}.${Date.now()}.tmp.mp4`;
      try {
        const rec = store.get(movie.id);
        if (ffprobe.available && (!rec || rec.probeStatus === 'pending')) {
          await probeMovie(movie);
        }
        const seekSec = pickSeekSec(movie, 0.30, 0.25);
        // 抽取 4.5 秒静音 720px 低码率 H.264 预览短片（+faststart），约 250~500KB，彻底避免首页预览拉 4K 原流
        await runSpawn(ffmpeg.bin, [
          '-hide_banner', '-loglevel', 'error',
          '-ss', String(seekSec),
          '-i', movie.path,
          '-t', '4.5',
          '-an',
          '-vf', 'scale=min(720\\,iw):-2:flags=fast_bilinear,fps=18',
          '-c:v', 'libx264',
          '-preset', 'veryfast',
          '-crf', '30',
          '-pix_fmt', 'yuv420p',
          '-movflags', '+faststart',
          '-y', tmp,
        ], PREVIEW_TIMEOUT_MS);

        if (fs.existsSync(tmp) && fs.statSync(tmp).size > 0) {
          fs.renameSync(tmp, target);
          store.updatePreviewStatus(movie.id, 'done');
          onMetadataUpdated?.(movie.id, { hasPreview: true });
          return target;
        }
        store.updatePreviewStatus(movie.id, 'error');
        return null;
      } catch {
        try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch { /* 忽略 */ }
        store.updatePreviewStatus(movie.id, 'error');
        return null;
      } finally {
        inflight.delete(key);
      }
    })();

    inflight.set(key, task);
    return task;
  }

  function readStoryboardMeta(id) {
    try {
      const img = storyboardImgOf(id);
      const metaFile = storyboardMetaOf(id);
      if (!fs.existsSync(img) || !fs.existsSync(metaFile)) return null;
      const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
      if (meta && meta.count > 0 && meta.cols > 0) return meta;
    } catch { /* 忽略 */ }
    return null;
  }

  /** 按需生成进度条雪碧图（8×6 网格 160×90，仅解关键帧，单张约 150~250KB，存在本机 SSD） */
  function ensureStoryboard(movie) {
    if (!movie?.path || !fs.existsSync(movie.path)) return { ready: false, generating: false, ffmpeg: ffmpeg.available };
    const cached = readStoryboardMeta(movie.id);
    if (cached) {
      return {
        ready: true,
        generating: false,
        ffmpeg: ffmpeg.available,
        imageUrl: `/api/storyboard/${encodeURIComponent(movie.id)}/sprite.jpg?v=${cached.version || 1}`,
        ...cached,
      };
    }
    if (!ffmpeg.available) {
      return { ready: false, generating: false, ffmpeg: false };
    }

    const key = `storyboard:${movie.id}`;
    if (!inflight.has(key)) {
      const task = (async () => {
        const targetImg = storyboardImgOf(movie.id);
        const targetMeta = storyboardMetaOf(movie.id);
        const tmpImg = `${targetImg}.${process.pid}.${Date.now()}.tmp.jpg`;
        try {
          let rec = store.get(movie.id);
          if (ffprobe.available && (!rec || rec.probeStatus !== 'done' || !(rec.duration > 0))) {
            await probeMovie(movie);
            rec = store.get(movie.id);
          }
          const duration = Math.max(4, (rec?.duration > 0 ? rec.duration : movie.duration) || 60);
          const targetCount = Math.max(6, Math.min(SB_MAX_FRAMES, Math.round(duration / 3)));
          const interval = Math.max(0.5, duration / targetCount);
          const cols = Math.min(SB_COLS, targetCount);
          const rows = Math.ceil(targetCount / cols);

          const vf = `fps=1/${interval.toFixed(3)},scale=${SB_TILE_W}:${SB_TILE_H}:force_original_aspect_ratio=decrease:flags=fast_bilinear,pad=${SB_TILE_W}:${SB_TILE_H}:(ow-iw)/2:(oh-ih)/2:black,tile=${cols}x${rows}`;
          await runSpawn(ffmpeg.bin, [
            '-hide_banner', '-loglevel', 'error',
            '-skip_frame', 'nokey',
            '-i', movie.path,
            '-an', '-sn',
            '-vf', vf,
            '-frames:v', '1',
            '-q:v', '6',
            '-y', tmpImg,
          ], STORYBOARD_TIMEOUT_MS);

          if (fs.existsSync(tmpImg) && fs.statSync(tmpImg).size > 0) {
            fs.renameSync(tmpImg, targetImg);
            const meta = {
              cols,
              rows,
              count: targetCount,
              width: SB_TILE_W,
              height: SB_TILE_H,
              duration,
              interval,
              version: Date.now(),
            };
            fs.writeFileSync(targetMeta, JSON.stringify(meta), 'utf8');
          }
        } catch {
          try { if (fs.existsSync(tmpImg)) fs.unlinkSync(tmpImg); } catch { /* 忽略 */ }
        } finally {
          inflight.delete(key);
        }
      })();
      inflight.set(key, task);
    }

    return { ready: false, generating: true, ffmpeg: true };
  }

  async function pumpBackground() {
    if (bgRunning) return;
    if (!bgQueue.length) return;
    // 正在播放正片流时暂停后台预热，把外接硬盘 I/O 全让给观影
    if (isPlaybackBusy()) {
      scheduleBgPump(1500);
      return;
    }

    bgRunning = true;
    try {
      while (bgQueue.length > 0) {
        if (isPlaybackBusy()) {
          scheduleBgPump(1500);
          break;
        }
        const job = bgQueue.shift();
        bgQueuedKeys.delete(job.key);
        if (!job.movie?.path || !fs.existsSync(job.movie.path)) continue;
        if (job.kind === 'probe') await probeMovie(job.movie);
        else if (job.kind === 'thumb') await ensureThumb(job.movie);
        else if (job.kind === 'preview') await ensurePreview(job.movie);
        // 每个任务之间稍作喘息，避免连续打满外接硬盘
        await new Promise((r) => setTimeout(r, 120));
      }
    } finally {
      bgRunning = false;
    }
  }

  /** 将缺少元数据/封面/动态短片的影片加入后台队列（先 probe + thumb，再 preview） */
  function enqueueWarmup(movies, { includePreviews = false } = {}) {
    if (!ffmpeg.available && !ffprobe.available) return 0;
    let added = 0;
    const pushJob = (kind, movie) => {
      const key = `${kind}:${movie.id}`;
      if (bgQueuedKeys.has(key) || inflight.has(key)) return;
      bgQueuedKeys.add(key);
      bgQueue.push({ key, kind, movie });
      added++;
    };

    for (const m of movies) {
      if (!m.path) continue;
      const rec = store.get(m.id);
      if (ffprobe.available && (!rec || rec.probeStatus === 'pending')) {
        pushJob('probe', m);
      }
      if (ffmpeg.available && !hasThumbFile(m.id) && (!rec || rec.thumbStatus !== 'error')) {
        pushJob('thumb', m);
      }
    }
    if (includePreviews && ffmpeg.available) {
      for (const m of movies) {
        if (!m.path || m.category === '短视频') continue;
        const rec = store.get(m.id);
        if (!hasPreviewFile(m.id) && (!rec || rec.previewStatus !== 'error')) {
          pushJob('preview', m);
        }
      }
    }
    if (added > 0) scheduleBgPump(300);
    return added;
  }

  function removeCache(id) {
    for (const f of [thumbPathOf(id), previewPathOf(id), storyboardImgOf(id), storyboardMetaOf(id)]) {
      try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch { /* 忽略 */ }
    }
  }

  function migrateCache(oldId, newId) {
    if (!oldId) return;
    if (!newId) { removeCache(oldId); return; }
    if (oldId === newId) return;
    const pairs = [
      [thumbPathOf(oldId), thumbPathOf(newId)],
      [previewPathOf(oldId), previewPathOf(newId)],
      [storyboardImgOf(oldId), storyboardImgOf(newId)],
      [storyboardMetaOf(oldId), storyboardMetaOf(newId)],
    ];
    for (const [src, dst] of pairs) {
      try {
        if (fs.existsSync(src)) fs.renameSync(src, dst);
      } catch { /* 忽略 */ }
    }
  }

  function clearAll() {
    bgQueue.length = 0;
    bgQueuedKeys.clear();
    for (const dir of [thumbsDir, previewsDir, storyboardsDir]) {
      try {
        for (const name of fs.readdirSync(dir)) {
          try { fs.unlinkSync(path.join(dir, name)); } catch { /* 忽略 */ }
        }
      } catch { /* 忽略 */ }
    }
    store.resetMediaCacheFlags();
  }

  function dirStats(dir) {
    let count = 0;
    let bytes = 0;
    try {
      for (const name of fs.readdirSync(dir)) {
        if (name.includes('.tmp.')) continue;
        try {
          const st = fs.statSync(path.join(dir, name));
          if (st.isFile()) { count++; bytes += st.size; }
        } catch { /* 忽略 */ }
      }
    } catch { /* 忽略 */ }
    return { count, bytes };
  }

  /** 将播放器截下的当前画面保存为本机 SSD 自定义封面 */
  function saveCustomThumb(id, buffer) {
    const target = thumbPathOf(id);
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp.jpg`;
    fs.writeFileSync(tmp, buffer);
    fs.renameSync(tmp, target);
    store.updateThumbStatus(id, 'custom');
    const ver = thumbMtimeMs(id) || Date.now();
    onMetadataUpdated?.(id, { hasThumb: true, thumbVersion: ver });
    return { path: target, version: ver };
  }

  return {
    ffmpegBin: ffmpeg.bin,
    ffprobeBin: ffprobe.bin,
    ffmpegAvailable: ffmpeg.available,
    ffprobeAvailable: ffprobe.available,
    ffmpegVersion: ffmpeg.version,
    ffprobeVersion: ffprobe.version,
    cacheDir,
    hasThumbFile,
    thumbMtimeMs,
    hasPreviewFile,
    saveCustomThumb,
    beginStream() {
      activeStreams++;
    },
    endStream() {
      activeStreams = Math.max(0, activeStreams - 1);
      lastStreamEndedAt = Date.now();
      if (activeStreams === 0 && bgQueue.length > 0) {
        scheduleBgPump(STREAM_COOLDOWN_MS + 200);
      }
    },
    ensureThumb,
    ensurePreview,
    ensureStoryboard,
    storyboardImgOf,
    probeMovie,
    enqueueWarmup,
    removeCache,
    migrateCache,
    clearAll,
    status() {
      const dbStats = store.stats();
      const thumbFiles = dirStats(thumbsDir);
      const previewFiles = dirStats(previewsDir);
      const sbFiles = dirStats(storyboardsDir);
      return {
        engine: dbStats.engine,
        ffmpeg: ffmpeg.available,
        ffprobe: ffprobe.available,
        ffmpegVersion: ffmpeg.version,
        totalFiles: dbStats.total,
        probedFiles: dbStats.probed,
        thumbCount: thumbFiles.count,
        previewCount: previewFiles.count,
        cacheBytes: thumbFiles.bytes + previewFiles.bytes + sbFiles.bytes,
        queueLength: bgQueue.length,
        activeStreams,
        warming: bgRunning || bgQueue.length > 0,
      };
    },
  };
}
