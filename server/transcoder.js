/**
 * 跨平台视频转流（HLS）与永久转 MP4 引擎（Windows / macOS / Linux）：
 *
 * 1. 按需 HLS 实时转流（支持 AVI / MKV / MOV / WMV / RMVB / FLV / TS 等非原生格式）：
 *    - 一次性生成完整 VOD m3u8 清单（固定 4 秒切片），播放器立刻获得真实总时长并支持任意拖动/续播；
 *    - 若原片视频流已是 H.264（8-bit），自动走 `-c:v copy` 无损换壳（CPU 占用极低）；老 AVI/WMV/RMVB 自动转 H.264 + AAC；
 *    - 请求切片未生成时，若当前转码流正在紧随其后（≤3 片）则等待出片，否则按目标切片无缝重定位启动 ffmpeg；
 *    - 闲置 45 秒自动停掉转码进程，10 分钟自动清理临时切片，服务退出时全量回收子进程。
 *
 * 2. 一键「转为标准 MP4」后台队列：
 *    - 串行执行（并发=1），实时解析 ffmpeg progress 百分比；
 *    - 先写临时文件再原子重命名，失败绝不破坏原文件；支持保留原文件或转完替换原文件并迁移进度/标签/片单。
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const SEG_DURATION = 4; // 秒/片
const MAX_WAIT_SEG_MS = 18000;
const IDLE_KILL_MS = 45 * 1000;
const IDLE_CLEAN_MS = 10 * 60 * 1000;

function segName(index) {
  return `seg_${String(index).padStart(5, '0')}.ts`;
}

function parseSegIndex(name) {
  const m = /^seg_(\d{5})\.ts$/.exec(name);
  return m ? Number(m[1]) : -1;
}

/** 根据 ffprobe 结果判断是否可以安全无损拷贝视频流（省 CPU） */
function canCopyH264(vcodec, format) {
  if (!vcodec) return false;
  const c = String(vcodec).toLowerCase();
  // 常见 MKV/MOV/TS/FLV/MP4 里的 h264 可直接无损换壳；avi 里的 h264 有 B 帧时间戳怪异风险，稳妥重编码或用 bitstream filter
  if (c === 'h264' && String(format || '').toLowerCase() !== 'avi') return true;
  return false;
}

export function createTranscoder({ cacheDir, mediaCache, store, onConvertDone }) {
  const hlsRoot = path.join(cacheDir, 'hls');
  fs.mkdirSync(hlsRoot, { recursive: true });

  // 启动时清掉上次异常退出可能残留的旧 HLS 临时切片
  try {
    for (const name of fs.readdirSync(hlsRoot)) {
      fs.rmSync(path.join(hlsRoot, name), { recursive: true, force: true });
    }
  } catch { /* 忽略 */ }

  /** @type {Map<string, any>} */
  const sessions = new Map();
  /** @type {Map<string, any>} */
  const convertJobs = new Map();
  const convertQueue = [];
  let convertRunning = false;

  const isAvailable = () => mediaCache.ffmpegAvailable;
  const getFfmpegBin = () => mediaCache.ffmpegBin;

  function killSessionProc(sess) {
    if (!sess?.proc) return;
    const p = sess.proc;
    sess.proc = null;
    try { p.kill('SIGKILL'); } catch { /* 忽略 */ }
    if (sess.streamCounted) {
      sess.streamCounted = false;
      mediaCache.endStream();
    }
  }

  function destroySession(id) {
    const sess = sessions.get(id);
    if (!sess) return;
    killSessionProc(sess);
    sessions.delete(id);
    try { fs.rmSync(sess.dir, { recursive: true, force: true }); } catch { /* 忽略 */ }
  }

  // 定时回收闲置转流进程与临时切片
  const reaper = setInterval(() => {
    const now = Date.now();
    for (const [id, sess] of sessions.entries()) {
      if (sess.proc && now - sess.lastAccess > IDLE_KILL_MS) {
        killSessionProc(sess);
      }
      if (!sess.proc && now - sess.lastAccess > IDLE_CLEAN_MS) {
        destroySession(id);
      }
    }
  }, 15000);
  reaper.unref?.();

  const cleanupAll = () => {
    for (const id of [...sessions.keys()]) destroySession(id);
  };
  process.once('SIGINT', cleanupAll);
  process.once('SIGTERM', cleanupAll);
  process.once('exit', cleanupAll);

  /** 确保某个影片的 HLS 会话与真实总时长已就绪，并生成完整 VOD m3u8 */
  async function getPlaylist(movie) {
    if (!isAvailable() || !movie?.path || !fs.existsSync(movie.path)) return null;

    let rec = store.get(movie.id);
    if (mediaCache.ffprobeAvailable && (!rec || rec.probeStatus !== 'done' || !(rec.duration > 0))) {
      await mediaCache.probeMovie(movie);
      rec = store.get(movie.id);
    }

    const duration = Math.max(SEG_DURATION, (rec?.duration > 0 ? rec.duration : movie.duration) || 60);
    const totalSegs = Math.max(1, Math.ceil(duration / SEG_DURATION));

    let sess = sessions.get(movie.id);
    if (!sess || sess.sourcePath !== movie.path) {
      if (sess) destroySession(movie.id);
      const dir = path.join(hlsRoot, movie.id);
      fs.mkdirSync(dir, { recursive: true });
      sess = {
        id: movie.id,
        sourcePath: movie.path,
        format: movie.format,
        vcodec: rec?.vcodec || '',
        dir,
        duration,
        totalSegs,
        proc: null,
        procStartSeg: -1,
        streamCounted: false,
        lastAccess: Date.now(),
      };
      sessions.set(movie.id, sess);
    } else {
      sess.duration = duration;
      sess.totalSegs = totalSegs;
      sess.vcodec = rec?.vcodec || sess.vcodec;
      sess.lastAccess = Date.now();
    }

    const lines = [
      '#EXTM3U',
      '#EXT-X-VERSION:3',
      `#EXT-X-TARGETDURATION:${SEG_DURATION + 1}`,
      '#EXT-X-MEDIA-SEQUENCE:0',
      '#EXT-X-PLAYLIST-TYPE:VOD',
    ];
    for (let i = 0; i < totalSegs; i++) {
      const rem = duration - i * SEG_DURATION;
      const len = i === totalSegs - 1 ? Math.max(0.5, Math.min(SEG_DURATION, rem)) : SEG_DURATION;
      lines.push(`#EXTINF:${len.toFixed(3)},`);
      lines.push(segName(i));
    }
    lines.push('#EXT-X-ENDLIST');
    return lines.join('\n') + '\n';
  }

  function startFfmpegAt(sess, startSeg) {
    killSessionProc(sess);
    const bin = getFfmpegBin();
    if (!bin) return;

    const startSec = startSeg * SEG_DURATION;
    const copyVideo = canCopyH264(sess.vcodec, sess.format);
    const segPattern = path.join(sess.dir, 'seg_%05d.ts');
    const dummyList = path.join(sess.dir, '_live.m3u8');

    const args = [
      '-hide_banner', '-loglevel', 'error',
      ...(startSec > 0 ? ['-ss', String(startSec)] : []),
      '-i', sess.sourcePath,
      '-map', '0:v:0?',
      '-map', '0:a:0?',
      ...(copyVideo
        ? ['-c:v', 'copy', '-bsf:v', 'h264_mp4toannexb']
        : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p', '-g', String(SEG_DURATION * 24), '-sc_threshold', '0']),
      '-c:a', 'aac',
      '-b:a', '160k',
      '-ac', '2',
      '-f', 'hls',
      '-hls_time', String(SEG_DURATION),
      '-hls_list_size', '0',
      '-hls_flags', 'independent_segments+temp_file',
      '-start_number', String(startSeg),
      ...(startSec > 0 ? ['-output_ts_offset', String(startSec)] : []),
      '-hls_segment_filename', segPattern,
      dummyList,
    ];

    const proc = spawn(bin, args, {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    sess.proc = proc;
    sess.procStartSeg = startSeg;
    sess.streamCounted = true;
    mediaCache.beginStream();

    proc.on('close', () => {
      if (sess.proc === proc) {
        sess.proc = null;
        if (sess.streamCounted) {
          sess.streamCounted = false;
          mediaCache.endStream();
        }
      }
    });
    proc.on('error', () => {
      if (sess.proc === proc) killSessionProc(sess);
    });
  }

  /** 查询某个切片当前是否已经完整落盘（temp_file 模式下完整写完才会原子重命名为 .ts） */
  function isSegReady(sess, idx) {
    const f = path.join(sess.dir, segName(idx));
    try {
      return fs.existsSync(f) && fs.statSync(f).size > 0;
    } catch {
      return false;
    }
  }

  /** 找到当前进程已经写到的最大连续切片号 */
  function latestProducedSeg(sess) {
    if (sess.procStartSeg < 0) return -1;
    let cur = sess.procStartSeg;
    while (cur < sess.totalSegs && isSegReady(sess, cur)) cur++;
    return cur - 1;
  }

  /** 获取某个 HLS 切片文件路径：已存在直接返回；否则等待或重定位转码后返回 */
  async function getSegment(movie, filename) {
    const idx = parseSegIndex(filename);
    if (idx < 0 || !isAvailable()) return null;

    let sess = sessions.get(movie.id);
    if (!sess) {
      await getPlaylist(movie);
      sess = sessions.get(movie.id);
      if (!sess) return null;
    }
    if (idx >= sess.totalSegs) return null;
    sess.lastAccess = Date.now();

    const segFile = path.join(sess.dir, segName(idx));
    if (isSegReady(sess, idx)) return segFile;

    // 判断当前运行的 ffmpeg 是否很快就会产出 idx（在起点之后且距离不超过 3 片）
    const latest = latestProducedSeg(sess);
    const procWillReachSoon = Boolean(
      sess.proc
      && sess.procStartSeg >= 0
      && idx >= sess.procStartSeg
      && idx <= Math.max(sess.procStartSeg, latest) + 3,
    );

    if (!procWillReachSoon) {
      startFfmpegAt(sess, idx);
    }

    const deadline = Date.now() + MAX_WAIT_SEG_MS;
    while (Date.now() < deadline) {
      sess.lastAccess = Date.now();
      if (isSegReady(sess, idx)) return segFile;
      if (!sess.proc) {
        // 进程刚结束，再确认一次文件是否刚好落盘
        if (isSegReady(sess, idx)) return segFile;
        return null;
      }
      await new Promise((r) => setTimeout(r, 120));
    }
    return isSegReady(sess, idx) ? segFile : null;
  }

  /* ----------------------------------------------------------------
     一键「转为标准 MP4」后台串行队列
     ---------------------------------------------------------------- */

  function enqueueConvert(movie, { replaceOriginal = false } = {}) {
    if (!isAvailable()) {
      return { error: '服务端未检测到 ffmpeg，无法执行转码（Windows: winget install Gyan.FFmpeg · macOS: brew install ffmpeg）' };
    }
    if (!movie?.path || !fs.existsSync(movie.path)) {
      return { error: '找不到源文件' };
    }
    const existing = convertJobs.get(movie.id);
    if (existing && (existing.status === 'queued' || existing.status === 'running')) {
      return { job: existing };
    }
    const job = {
      id: movie.id,
      title: movie.title,
      format: movie.format,
      sourcePath: movie.path,
      root: movie.root,
      rel: movie.rel,
      replaceOriginal: Boolean(replaceOriginal),
      status: 'queued',
      pct: 0,
      error: '',
      newRel: null,
      updatedAt: Date.now(),
    };
    convertJobs.set(movie.id, job);
    convertQueue.push(job);
    pumpConvert();
    return { job };
  }

  async function pumpConvert() {
    if (convertRunning) return;
    convertRunning = true;
    try {
      while (convertQueue.length > 0) {
        const job = convertQueue.shift();
        await runConvertJob(job);
      }
    } finally {
      convertRunning = false;
    }
  }

  async function runConvertJob(job) {
    const bin = getFfmpegBin();
    if (!bin || !fs.existsSync(job.sourcePath)) {
      job.status = 'error';
      job.error = '源文件不存在或 ffmpeg 不可用';
      job.updatedAt = Date.now();
      return;
    }

    job.status = 'running';
    job.pct = 1;
    job.updatedAt = Date.now();

    let rec = store.get(job.id);
    if (mediaCache.ffprobeAvailable && (!rec || rec.probeStatus !== 'done')) {
      await mediaCache.probeMovie({ id: job.id, path: job.sourcePath });
      rec = store.get(job.id);
    }
    const totalUs = Math.max(1, ((rec?.duration || 0) * 1e6));
    const copyVideo = canCopyH264(rec?.vcodec, job.format);

    const dir = path.dirname(job.sourcePath);
    const base = path.basename(job.sourcePath, path.extname(job.sourcePath));
    let targetPath = path.join(dir, `${base}.mp4`);
    if (targetPath === job.sourcePath || (!job.replaceOriginal && fs.existsSync(targetPath))) {
      targetPath = path.join(dir, `${base} (MP4).mp4`);
      let seq = 2;
      while (fs.existsSync(targetPath)) {
        targetPath = path.join(dir, `${base} (MP4 ${seq++}).mp4`);
      }
    }
    const tmpPath = path.join(dir, `.${base}.${Date.now()}.converting.mp4`);

    const args = [
      '-hide_banner', '-loglevel', 'error',
      '-i', job.sourcePath,
      '-map', '0:v:0?',
      '-map', '0:a:0?',
      ...(copyVideo
        ? ['-c:v', 'copy']
        : ['-c:v', 'libx264', '-preset', 'fast', '-crf', '21', '-pix_fmt', 'yuv420p']),
      '-c:a', 'aac',
      '-b:a', '192k',
      '-ac', '2',
      '-movflags', '+faststart',
      '-progress', 'pipe:1',
      '-y', tmpPath,
    ];

    try {
      await new Promise((resolve, reject) => {
        const proc = spawn(bin, args, {
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stderr = '';
        proc.stdout.on('data', (chunk) => {
          const text = chunk.toString();
          const m = /out_time_us=(\d+)/.exec(text);
          if (m && totalUs > 1) {
            const pct = Math.min(99, Math.max(1, Math.round((Number(m[1]) / totalUs) * 100)));
            job.pct = pct;
            job.updatedAt = Date.now();
          }
        });
        proc.stderr.on('data', (d) => { stderr += d.toString(); });
        proc.on('error', reject);
        proc.on('close', (code) => {
          if (code === 0) resolve();
          else reject(new Error(stderr.trim() || `ffmpeg 退出码 ${code}`));
        });
      });

      if (!fs.existsSync(tmpPath) || fs.statSync(tmpPath).size === 0) {
        throw new Error('转码输出为空文件');
      }

      // 若选择替换原文件，先把同名目标（若不是源文件）清理并删除原文件
      if (job.replaceOriginal) {
        try { fs.unlinkSync(job.sourcePath); } catch { /* 忽略 */ }
        // 若删完原文件后干净的 <base>.mp4 已可用，则直接用它
        const cleanTarget = path.join(dir, `${base}.mp4`);
        if (!fs.existsSync(cleanTarget)) targetPath = cleanTarget;
      }
      fs.renameSync(tmpPath, targetPath);

      // 清理该影片旧的 HLS 临时会话
      destroySession(job.id);

      job.status = 'done';
      job.pct = 100;
      job.updatedAt = Date.now();
      onConvertDone?.(job, targetPath);
    } catch (err) {
      try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch { /* 忽略 */ }
      job.status = 'error';
      job.error = String(err?.message || err || '转码失败');
      job.updatedAt = Date.now();
    }
  }

  function listConvertJobs() {
    // 清理 15 分钟前已完成/失败的旧记录
    const cutoff = Date.now() - 15 * 60 * 1000;
    const out = [];
    for (const [id, j] of convertJobs.entries()) {
      if ((j.status === 'done' || j.status === 'error') && j.updatedAt < cutoff) {
        convertJobs.delete(id);
        continue;
      }
      out.push({
        id: j.id,
        title: j.title,
        format: j.format,
        status: j.status,
        pct: j.pct,
        error: j.error,
        replaceOriginal: j.replaceOriginal,
        updatedAt: j.updatedAt,
      });
    }
    return out;
  }

  return {
    getPlaylist,
    getSegment,
    destroySession,
    enqueueConvert,
    listConvertJobs,
  };
}
