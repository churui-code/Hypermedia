#!/usr/bin/env node
/**
 * 批量整理脚本：把「系列/主角/影片名称/文件」这类多级目录
 * 转换为标准媒体库结构：类型/片名 (年份)/[Season 01/]片名 - S01E01.mp4
 *
 * 安全设计：
 *   - 默认 dry-run，只打印计划，不改动任何文件
 *   - 必须显式加 --apply 才真正移动
 *   - 移动前检测目标冲突，自动加后缀避免覆盖
 *   - 全程记录操作日志到 data/organize-log.json，可用 --rollback 回滚
 *   - 只移动视频/字幕文件，不碰其他文件
 *   - 提取「主角」目录层为演员标签，写入 data/metadata.json
 *
 * 用法：
 *   node organize.js --source /Volumes/盘/影片 --target /Volumes/盘/媒体库
 *   node organize.js --source ... --target ... --apply
 *   node organize.js --source ... --target ... --apply --actor-level 2   # 第2级目录是演员
 *   node organize.js --rollback
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const LOG_FILE = path.join(ROOT, 'data', 'organize-log.json');
const META_FILE = path.join(ROOT, 'data', 'metadata.json');
const VIDEO_EXTS = new Set(['mp4', 'm4v', 'webm', 'mov', 'ogv', 'ogg', 'mkv', 'avi', 'flv', 'wmv', 'ts', 'm2ts', 'rmvb', 'mpg', 'mpeg', '3gp']);
const SUB_EXTS = new Set(['srt', 'ass', 'ssa', 'vtt', 'sub']);

// 读取已有元数据（多次整理时合并，不清空）
function readMetadata() {
  try { return JSON.parse(fs.readFileSync(META_FILE, 'utf8')); } catch { return {}; }
}
function writeMetadata(data) {
  fs.mkdirSync(path.dirname(META_FILE), { recursive: true });
  fs.writeFileSync(META_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply' || a === '--rollback' || a === '--help') args[a.slice(2)] = true;
    else if (a === '--source' || a === '--target') args[a.slice(2)] = argv[++i];
    else if (a === '--type') args.type = argv[++i];
    else if (a === '--actor-level') args.actorLevel = Number(argv[++i]);
  }
  return args;
}

function isMedia(file) {
  const ext = path.extname(file).slice(1).toLowerCase();
  return VIDEO_EXTS.has(ext) || SUB_EXTS.has(ext);
}

function cleanName(s) {
  return String(s)
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeCategory(raw) {
  const map = {
    '电影': '电影', 'movie': '电影', 'movies': '电影',
    '电视剧': '电视剧', '剧集': '电视剧', 'tv': '电视剧', 'series': '电视剧',
    '纪录片': '纪录片', 'documentary': '纪录片',
    '动画': '动画', 'anime': '动画', 'cartoon': '动画',
    '短视频': '短视频', 'shorts': '短视频',
  };
  return map[raw] || map[String(raw).toLowerCase()] || null;
}

const KNOWN_EXT = new Set([...VIDEO_EXTS, ...SUB_EXTS]);
function stripExt(base) {
  const ext = path.extname(base).slice(1).toLowerCase();
  return KNOWN_EXT.has(ext) ? base.slice(0, -(ext.length + 1)) : base;
}

// 从文件名提取片名和年份，例：功夫 (2004).mkv / 星际穿越.2014.1080p.mp4 / 老友记.S01E01.mp4
function parseTitleYear(base) {
  let s = stripExt(base).replace(/[._]+/g, ' ').trim();
  s = s.replace(/\b(1080p|720p|2160p|4K|蓝光|BluRay|WEB-DL|H264|H265|x264|AAC|AC3|国配|中字|双语)\b/gi, ' ');
  s = s.replace(/\bS\s*\d{1,2}\s*E\s*\d{1,2}\b/gi, ' ');
  s = s.replace(/第\s*\d+\s*集/g, ' ');
  s = s.replace(/\bE\s*\d{1,2}\b/gi, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  let year = null;
  const m = s.match(/[\(（]?\s*((?:19|20)\d{2})\s*[\)）]?\s*$/);
  if (m) {
    year = Number(m[1]);
    s = s.slice(0, m.index).replace(/[\(（\)）\-\s]+$/, '').trim();
  }
  return { title: cleanName(s) || cleanName(base), year };
}

// 从目录层级里找真正的片名目录，跳过 Season 01 这类层级
function findWorkFolder(dirs) {
  for (let i = dirs.length - 1; i >= 0; i--) {
    const d = dirs[i];
    if (/^\s*(season\s*\d+|第\s*\d+\s*季|s\d{1,2})\s*$/i.test(d)) continue;
    if (/^\s*(cd\s*\d+|disk\s*\d+|dvd\s*\d+)\s*$/i.test(d)) continue;
    return d;
  }
  return '';
}

// 从目录层级提取演员。
// 规则：排除第 1 级（系列/类型）、片名层、季层、画质层；剩下的目录视为演员。
// 也可用 --actor-level N 精确指定某一级为演员层。
function extractActors(dirs, actorLevel) {
  const candidates = [];
  if (actorLevel !== null && actorLevel !== undefined && !Number.isNaN(actorLevel)) {
    const d = dirs[actorLevel - 1];
    if (d) candidates.push(d);
  } else {
    // 找出片名层：含画质/年份标注的目录，或最深一级目录
    const work = findWorkFolder(dirs);
    const workTitle = parseTitleYear(work).title;
    const isSeasonOrTech = (d) =>
      /^\s*(season\s*\d+|第\s*\d+\s*季|s\d{1,2}|cd\s*\d+|disk\s*\d+|dvd\s*\d+)\s*$/i.test(d) ||
      /\b(1080p|720p|2160p|4k|bluray|web-dl|h264|h265|x264)\b/i.test(d);
    for (let i = 0; i < dirs.length; i++) {
      if (i === 0) continue;                       // 第 1 级：系列/类型
      const d = dirs[i];
      if (isSeasonOrTech(d)) continue;
      // 排除片名层本身，以及片名层去掉画质标注后的形式
      if (d === work) continue;
      const dt = parseTitleYear(d).title;
      if (workTitle && (dt === workTitle || d.includes(workTitle))) continue;
      candidates.push(d);
    }
  }
  // 一个目录里可能写多个演员：用 / 、 , 、 & 分隔
  const actors = [];
  for (const c of candidates) {
    for (const a of String(c).split(/[\/、,，&]+/)) {
      const name = cleanName(a);
      if (name && name.length <= 20 && !actors.includes(name)) actors.push(name);
    }
  }
  return actors;
}

// 从文件名提取季集，例：S01E02 / 第2集 / E02
function parseEpisode(base) {
  let m = base.match(/S\s*(\d{1,2})\s*E\s*(\d{1,2})/i);
  if (m) return { season: Number(m[1]), episode: Number(m[2]) };
  m = base.match(/第\s*(\d+)\s*集/i);
  if (m) return { season: 1, episode: Number(m[1]) };
  m = base.match(/\bE\s*(\d{1,2})\b/i);
  if (m) return { season: 1, episode: Number(m[1]) };
  return null;
}

function scanSource(sourceDir) {
  const files = [];
  function walk(dir, depth) {
    if (depth > 8) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else if (e.isFile() && isMedia(e.name)) files.push(full);
    }
  }
  walk(sourceDir, 0);
  return files;
}

// 判断源路径是否已经是标准结构，是则跳过
function isAlreadyStandard(relParts) {
  return relParts.length > 0 && Boolean(sanitizeCategory(relParts[0]));
}

function uniqueTarget(target) {
  if (!fs.existsSync(target)) return target;
  const ext = path.extname(target);
  const base = target.slice(0, -ext.length);
  let i = 2;
  while (fs.existsSync(`${base} (${i})${ext}`)) i++;
  return `${base} (${i})${ext}`;
}

function buildPlan(sourceDir, targetDir, forcedType, actorLevel) {
  const files = scanSource(sourceDir);
  const plan = [];
  const skipped = [];
  for (const file of files) {
    const rel = path.relative(sourceDir, file);
    const parts = rel.split(path.sep);
    if (isAlreadyStandard(parts)) {
      skipped.push({ file: rel, reason: '已是标准结构' });
      continue;
    }
    const dirs = parts.slice(0, -1);
    const fileName = path.basename(file);
    const ext = path.extname(fileName).slice(1).toLowerCase();
    const isSub = SUB_EXTS.has(ext);
    // 片名优先取文件名（去掉画质/集数后），其次取「影片名称」那层目录
    const workFolder = findWorkFolder(dirs);
    const fileMeta = parseTitleYear(fileName);
    const folderMeta = parseTitleYear(workFolder);
    const meta = fileMeta.title.length >= 2 ? fileMeta : folderMeta;
    if (!meta.year && folderMeta.year) meta.year = folderMeta.year;
    const ep = parseEpisode(fileName) || parseEpisode(dirs[dirs.length - 1] || '');
    let category = forcedType ? sanitizeCategory(forcedType) : null;
    if (!category) {
      // 未指定类型时，从任一级目录名猜测
      for (const d of dirs) {
        const c = sanitizeCategory(d);
        if (c) { category = c; break; }
      }
    }
    if (!category) category = ep ? '电视剧' : '电影';

    let destParts;
    if (category === '电视剧' && ep) {
      const seasonDir = `Season ${String(ep.season).padStart(2, '0')}`;
      const epName = `${meta.title} - S${String(ep.season).padStart(2, '0')}E${String(ep.episode).padStart(2, '0')}${path.extname(fileName)}`;
      destParts = [category, `${meta.title}${meta.year ? ` (${meta.year})` : ''}`, seasonDir, epName];
    } else {
      const name = `${meta.title}${meta.year ? ` (${meta.year})` : ''}${path.extname(fileName)}`;
      destParts = [category, `${meta.title}${meta.year ? ` (${meta.year})` : ''}`, name];
    }
    const dest = uniqueTarget(path.join(targetDir, ...destParts));
    const actors = extractActors(dirs, actorLevel);
    // 用目标文件相对路径作为元数据 key，路径变了也能对上
    const metaKey = path.relative(targetDir, dest).split(path.sep).join('/');
    plan.push({ from: file, to: dest, rel, isSub, actors, metaKey });
  }
  return { plan, skipped };
}

function printPlan(plan, skipped, apply) {
  console.log(`\n  共 ${plan.length} 个媒体文件待整理，${skipped.length} 个已跳过\n`);
  const groups = {};
  for (const item of plan) {
    const g = path.basename(path.dirname(item.to)) || '其他';
    (groups[g] ||= []).push(item);
  }
  for (const [g, items] of Object.entries(groups)) {
    console.log(`  【${g}】 ${items.length} 个`);
    for (const it of items.slice(0, 8)) {
      console.log(`    ${it.rel}`);
      console.log(`      → ${it.to}`);
      if (it.actors?.length) console.log(`      演员：${it.actors.join('、')}`);
    }
    if (items.length > 8) console.log(`    … 另有 ${items.length - 8} 个`);
  }
  if (skipped.length) {
    console.log(`\n  跳过 ${skipped.length} 个：`);
    for (const s of skipped.slice(0, 5)) console.log(`    ${s.rel} (${s.reason})`);
  }
  console.log(apply ? '\n  ⚠️  正在执行移动…\n' : '\n  以上为预览，未改动任何文件。确认无误后加 --apply 执行。\n');
}

function applyPlan(plan) {
  const log = { time: Date.now(), moves: [], metaBackup: null };
  const metadata = readMetadata();
  // 写入前先备份这些 key 的旧值，供回滚恢复
  const metaKeys = [...new Set(plan.filter((p) => !p.isSub && p.actors?.length).map((p) => p.metaKey))];
  const metaBackup = Object.fromEntries(metaKeys.map((k) => [k, metadata[k] ?? null]));
  let ok = 0, fail = 0, actorCount = 0;
  for (const item of plan) {
    try {
      fs.mkdirSync(path.dirname(item.to), { recursive: true });
      fs.renameSync(item.from, item.to);
      log.moves.push({ from: item.from, to: item.to });
      // 视频文件才写演员，字幕跟随视频
      if (!item.isSub && item.actors?.length) {
        metadata[item.metaKey] = { ...(metadata[item.metaKey] || {}), actors: item.actors };
        actorCount++;
      }
      ok++;
    } catch (e) {
      console.error(`  失败：${item.rel} → ${e.message}`);
      fail++;
    }
  }
  log.metaKeys = metaKeys;
  log.metaBackup = metaBackup;
  fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
  fs.writeFileSync(LOG_FILE, JSON.stringify(log, null, 2), 'utf8');
  if (log.metaKeys.length) writeMetadata(metadata);
  console.log(`  完成：成功 ${ok}，失败 ${fail}，写入演员标签 ${actorCount} 条`);
  console.log(`  操作日志：${LOG_FILE}（可用 --rollback 回滚）`);
  if (log.metaKeys.length) console.log(`  演员元数据：${META_FILE}`);
}

function rollback() {
  let log;
  try { log = JSON.parse(fs.readFileSync(LOG_FILE, 'utf8')); } catch {
    console.error('未找到操作日志，无法回滚');
    process.exit(1);
  }
  let ok = 0, fail = 0;
  for (const m of [...log.moves].reverse()) {
    try {
      fs.mkdirSync(path.dirname(m.from), { recursive: true });
      fs.renameSync(m.to, m.from);
      ok++;
    } catch (e) {
      console.error(`  回滚失败：${m.to} → ${e.message}`);
      fail++;
    }
  }
  // 撤销本次写入的元数据
  if (fail === 0 && log.metaKeys?.length) {
    const metadata = readMetadata();
    for (const k of log.metaKeys) {
      const prev = log.metaBackup?.[k];
      if (prev) metadata[k] = prev;
      else delete metadata[k];
    }
    writeMetadata(metadata);
  }
  console.log(`  回滚完成：成功 ${ok}，失败 ${fail}`);
  if (fail === 0) fs.unlinkSync(LOG_FILE);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(`
  用法：
    node organize.js --source <源目录> --target <目标目录> [--type 类型] [--actor-level N]
    node organize.js --source ... --target ... --apply
    node organize.js --rollback

  说明：
    - 默认只预览，不加 --apply 不会改动文件
    - --type 可强制把所有文件归为某一类型
    - 不加 --type 时，从目录名猜测类型，猜不出则按有无集数归为电视剧/电影
    - --actor-level N 指定第 N 级目录是演员（如「系列/主角/片名/文件」中是 2）
      不指定则自动提取：跳过系列层、片名层、季层，其余目录名作为演员
    - 演员信息写入 data/metadata.json，播放系统可据此搜索演员
    - 已是标准结构的目录会被跳过
    - --rollback 恢复文件位置并撤销演员元数据
`);
    return;
  }
  if (args.rollback) return rollback();
  if (!args.source || !args.target) {
    console.error('请提供 --source 和 --target（加 --help 查看用法）');
    process.exit(1);
  }
  const sourceDir = path.resolve(args.source);
  const targetDir = path.resolve(args.target);
  if (!fs.existsSync(sourceDir)) {
    console.error(`源目录不存在：${sourceDir}`);
    process.exit(1);
  }
  if (sourceDir === targetDir || targetDir.startsWith(sourceDir + path.sep)) {
    console.error('目标目录不能是源目录本身或其子目录');
    process.exit(1);
  }
  const { plan, skipped } = buildPlan(sourceDir, targetDir, args.type, args.actorLevel);
  if (!plan.length) {
    console.log('没有需要整理的文件');
    return;
  }
  printPlan(plan, skipped, Boolean(args.apply));
  if (args.apply) applyPlan(plan);
}

main();
