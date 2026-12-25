/**
 * 媒体增量索引存储（跨平台零编译依赖）：
 * - Node >= 22.5 优先使用内置 node:sqlite（单文件 data/library.db，WAL 模式，支持并发与单条原子更新）
 * - 旧版 Node 自动优雅降级为 data/index.json（原子写回）
 *
 * 作用：
 *   1. 按 (size, mtimeMs) 做增量扫盘对比，未变动文件直接复用已探测的真实时长、分辨率、编码及缓存标记；
 *   2. 让 /video/:id、/api/thumb/:id、/api/preview/:id 做到 O(1) 查询，避免每次 Range 请求全盘扫外接硬盘；
 *   3. 文件重命名 / 移动 / 删除时同步迁移索引行，保留已有缓存。
 */

import fs from 'node:fs';
import path from 'node:path';

export async function createMediaStore(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });

  // 尝试加载 Node 内置 node:sqlite（Node 22.5+ / 24 零依赖）
  let DatabaseSync = null;
  try {
    const mod = await import('node:sqlite');
    if (mod && typeof mod.DatabaseSync === 'function') {
      DatabaseSync = mod.DatabaseSync;
    }
  } catch {
    DatabaseSync = null;
  }

  if (DatabaseSync) {
    try {
      return createSqliteStore(DatabaseSync, path.join(dataDir, 'library.db'));
    } catch (err) {
      console.warn('[索引] node:sqlite 初始化失败，已回退 JSON 索引：', err?.message || err);
    }
  }
  return createJsonStore(path.join(dataDir, 'index.json'));
}

function normalizeRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    rootId: row.root_id ?? row.rootId ?? 0,
    rel: row.rel || '',
    fullPath: row.full_path ?? row.fullPath ?? '',
    size: Number(row.size) || 0,
    mtimeMs: Number(row.mtime_ms ?? row.mtimeMs) || 0,
    duration: Number(row.duration) || 0,
    width: Number(row.width) || 0,
    height: Number(row.height) || 0,
    resolution: row.resolution || '',
    vcodec: row.vcodec || '',
    acodec: row.acodec || '',
    probeStatus: row.probe_status ?? row.probeStatus ?? 'pending',
    thumbStatus: row.thumb_status ?? row.thumbStatus ?? 'pending',
    previewStatus: row.preview_status ?? row.previewStatus ?? 'pending',
    updatedAt: Number(row.updated_at ?? row.updatedAt) || 0,
  };
}

function createSqliteStore(DatabaseSync, dbFile) {
  const db = new DatabaseSync(dbFile);
  // 优先 WAL 提升并发性能；在部分 exFAT 移动硬盘上 WAL 锁不支持时自动回退到 DELETE 模式
  try {
    db.exec('PRAGMA journal_mode = WAL;');
  } catch {
    try { db.exec('PRAGMA journal_mode = DELETE;'); } catch { /* 忽略 */ }
  }
  db.exec(`
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS media_files (
      id TEXT PRIMARY KEY,
      root_id INTEGER NOT NULL,
      rel TEXT NOT NULL,
      full_path TEXT NOT NULL,
      size INTEGER NOT NULL,
      mtime_ms INTEGER NOT NULL,
      duration REAL NOT NULL DEFAULT 0,
      width INTEGER NOT NULL DEFAULT 0,
      height INTEGER NOT NULL DEFAULT 0,
      resolution TEXT NOT NULL DEFAULT '',
      vcodec TEXT NOT NULL DEFAULT '',
      acodec TEXT NOT NULL DEFAULT '',
      probe_status TEXT NOT NULL DEFAULT 'pending',
      thumb_status TEXT NOT NULL DEFAULT 'pending',
      preview_status TEXT NOT NULL DEFAULT 'pending',
      updated_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_media_root_rel ON media_files(root_id, rel);
    CREATE TABLE IF NOT EXISTS user_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL DEFAULT 0
    );
  `);

  const stmtAll = db.prepare('SELECT * FROM media_files');
  const stmtGet = db.prepare('SELECT * FROM media_files WHERE id = ?');
  const stmtUpsert = db.prepare(`
    INSERT INTO media_files (
      id, root_id, rel, full_path, size, mtime_ms,
      duration, width, height, resolution, vcodec, acodec,
      probe_status, thumb_status, preview_status, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      root_id = excluded.root_id,
      rel = excluded.rel,
      full_path = excluded.full_path,
      size = excluded.size,
      mtime_ms = excluded.mtime_ms,
      duration = excluded.duration,
      width = excluded.width,
      height = excluded.height,
      resolution = excluded.resolution,
      vcodec = excluded.vcodec,
      acodec = excluded.acodec,
      probe_status = excluded.probe_status,
      thumb_status = excluded.thumb_status,
      preview_status = excluded.preview_status,
      updated_at = excluded.updated_at
  `);
  const stmtDelete = db.prepare('DELETE FROM media_files WHERE id = ?');
  const stmtUpdateProbe = db.prepare(`
    UPDATE media_files
    SET duration = ?, width = ?, height = ?, resolution = ?, vcodec = ?, acodec = ?, probe_status = ?, updated_at = ?
    WHERE id = ?
  `);
  const stmtUpdateThumb = db.prepare('UPDATE media_files SET thumb_status = ?, updated_at = ? WHERE id = ?');
  const stmtUpdatePreview = db.prepare('UPDATE media_files SET preview_status = ?, updated_at = ? WHERE id = ?');
  const stmtResetMediaCache = db.prepare("UPDATE media_files SET thumb_status = 'pending', preview_status = 'pending', updated_at = ?");
  const stmtGetState = db.prepare('SELECT value FROM user_state WHERE key = ?');
  const stmtSetState = db.prepare(`
    INSERT INTO user_state (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `);

  const readStateKey = (key, fallback) => {
    try {
      const row = stmtGetState.get(key);
      return row ? JSON.parse(row.value) : fallback;
    } catch {
      return fallback;
    }
  };
  const writeStateKey = (key, val) => {
    stmtSetState.run(key, JSON.stringify(val), Date.now());
  };

  const getAllMap = () => {
    const map = new Map();
    for (const r of stmtAll.all()) {
      const n = normalizeRow(r);
      map.set(n.id, n);
    }
    return map;
  };

  return {
    engine: 'sqlite',
    file: dbFile,
    getAllMap,
    get(id) {
      return normalizeRow(stmtGet.get(id));
    },
    /**
     * 增量同步扫描到的文件列表：
     * - 未变动的文件（size 与 mtimeMs 一致）保留已有 probe / thumb / preview 记录；
     * - 新增或变更的文件重置为 pending；
     * - 磁盘上已不存在的旧记录清理掉，并返回 removedIds 与 changedIds 供缓存目录同步清理。
     */
    syncScanned(scannedList) {
      const existing = getAllMap();
      const seen = new Set();
      const now = Date.now();
      const changedIds = [];
      const removedIds = [];
      const merged = new Map();

      db.exec('BEGIN');
      try {
        for (const item of scannedList) {
          seen.add(item.id);
          const mtimeInt = Math.round(item.mtimeMs || 0);
          const prev = existing.get(item.id);
          const unchanged = prev
            && prev.size === item.size
            && Math.round(prev.mtimeMs) === mtimeInt
            && prev.fullPath === item.fullPath;

          if (unchanged) {
            merged.set(item.id, prev);
            continue;
          }
          if (prev) changedIds.push(item.id);
          const next = {
            id: item.id,
            rootId: item.rootId,
            rel: item.rel,
            fullPath: item.fullPath,
            size: item.size,
            mtimeMs: mtimeInt,
            duration: 0,
            width: 0,
            height: 0,
            resolution: '',
            vcodec: '',
            acodec: '',
            probeStatus: 'pending',
            thumbStatus: 'pending',
            previewStatus: 'pending',
            updatedAt: now,
          };
          stmtUpsert.run(
            next.id, next.rootId, next.rel, next.fullPath, next.size, next.mtimeMs,
            next.duration, next.width, next.height, next.resolution, next.vcodec, next.acodec,
            next.probeStatus, next.thumbStatus, next.previewStatus, next.updatedAt,
          );
          merged.set(item.id, next);
        }

        for (const oldId of existing.keys()) {
          if (!seen.has(oldId)) {
            stmtDelete.run(oldId);
            removedIds.push(oldId);
          }
        }
        db.exec('COMMIT');
      } catch (err) {
        try { db.exec('ROLLBACK'); } catch { /* 忽略 */ }
        throw err;
      }

      return { records: merged, changedIds, removedIds };
    },
    updateProbe(id, info) {
      stmtUpdateProbe.run(
        info.duration || 0,
        info.width || 0,
        info.height || 0,
        info.resolution || '',
        info.vcodec || '',
        info.acodec || '',
        info.status || 'done',
        Date.now(),
        id,
      );
    },
    updateThumbStatus(id, status) {
      stmtUpdateThumb.run(status, Date.now(), id);
    },
    updatePreviewStatus(id, status) {
      stmtUpdatePreview.run(status, Date.now(), id);
    },
    resetMediaCacheFlags() {
      stmtResetMediaCache.run(Date.now());
    },
    migrateEntry(oldId, newEntry) {
      const prev = normalizeRow(stmtGet.get(oldId));
      if (!prev) return false;
      db.exec('BEGIN');
      try {
        if (!newEntry) {
          stmtDelete.run(oldId);
        } else {
          if (newEntry.id !== oldId) stmtDelete.run(oldId);
          stmtUpsert.run(
            newEntry.id,
            newEntry.rootId ?? prev.rootId,
            newEntry.rel ?? prev.rel,
            newEntry.fullPath ?? prev.fullPath,
            prev.size,
            prev.mtimeMs,
            prev.duration,
            prev.width,
            prev.height,
            prev.resolution,
            prev.vcodec,
            prev.acodec,
            prev.probeStatus,
            prev.thumbStatus,
            prev.previewStatus,
            Date.now(),
          );
        }
        db.exec('COMMIT');
        return true;
      } catch (err) {
        try { db.exec('ROLLBACK'); } catch { /* 忽略 */ }
        throw err;
      }
    },
    stats() {
      const rows = stmtAll.all();
      let probed = 0;
      let thumbs = 0;
      let previews = 0;
      for (const r of rows) {
        if (r.probe_status === 'done') probed++;
        if (r.thumb_status === 'done') thumbs++;
        if (r.preview_status === 'done') previews++;
      }
      return { engine: 'sqlite', total: rows.length, probed, thumbs, previews };
    },
    getUserState() {
      const tags = readStateKey('tags', {});
      const watchlist = readStateKey('watchlist', []);
      return {
        tags: tags && typeof tags === 'object' && !Array.isArray(tags) ? tags : {},
        watchlist: Array.isArray(watchlist) ? watchlist : [],
      };
    },
    setUserState({ tags, watchlist }) {
      const cur = this.getUserState();
      const nextTags = tags !== undefined ? tags : cur.tags;
      const nextWl = watchlist !== undefined ? watchlist : cur.watchlist;
      if (tags !== undefined) writeStateKey('tags', nextTags);
      if (watchlist !== undefined) writeStateKey('watchlist', nextWl);
      return { tags: nextTags, watchlist: nextWl };
    },
    migrateUserStateIds(idPairs) {
      if (!idPairs.length) return;
      const cur = this.getUserState();
      const nextTags = { ...cur.tags };
      let nextWl = [...cur.watchlist];
      let tagsChanged = false;
      let wlChanged = false;
      for (const [oldId, newId] of idPairs) {
        if (oldId in nextTags) {
          if (newId && newId !== oldId) nextTags[newId] = nextTags[oldId];
          if (!newId || newId !== oldId) { delete nextTags[oldId]; tagsChanged = true; }
        }
        if (nextWl.includes(oldId)) {
          nextWl = newId ? [...new Set(nextWl.map((x) => (x === oldId ? newId : x)))] : nextWl.filter((x) => x !== oldId);
          wlChanged = true;
        }
      }
      if (tagsChanged) writeStateKey('tags', nextTags);
      if (wlChanged) writeStateKey('watchlist', nextWl);
    },
  };
}

function createJsonStore(jsonFile) {
  const stateFile = path.join(path.dirname(jsonFile), 'user-state.json');
  const readJsonState = () => {
    try {
      const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      return {
        tags: parsed?.tags && typeof parsed.tags === 'object' && !Array.isArray(parsed.tags) ? parsed.tags : {},
        watchlist: Array.isArray(parsed?.watchlist) ? parsed.watchlist : [],
      };
    } catch {
      return { tags: {}, watchlist: [] };
    }
  };
  const writeJsonState = (st) => {
    const tmp = `${stateFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(st, null, 2), 'utf8');
    fs.renameSync(tmp, stateFile);
  };
  let cache = new Map();
  try {
    const raw = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
    if (raw && typeof raw === 'object') {
      for (const [id, r] of Object.entries(raw)) {
        cache.set(id, normalizeRow({ ...r, id }));
      }
    }
  } catch { /* 首次运行 */ }

  const flush = () => {
    const obj = {};
    for (const [id, r] of cache.entries()) obj[id] = r;
    const tmp = `${jsonFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(obj), 'utf8');
    fs.renameSync(tmp, jsonFile);
  };

  return {
    engine: 'json',
    file: jsonFile,
    getAllMap() {
      return new Map(cache);
    },
    get(id) {
      return cache.get(id) || null;
    },
    syncScanned(scannedList) {
      const seen = new Set();
      const now = Date.now();
      const changedIds = [];
      const removedIds = [];
      let dirty = false;

      for (const item of scannedList) {
        seen.add(item.id);
        const mtimeInt = Math.round(item.mtimeMs || 0);
        const prev = cache.get(item.id);
        const unchanged = prev
          && prev.size === item.size
          && Math.round(prev.mtimeMs) === mtimeInt
          && prev.fullPath === item.fullPath;
        if (unchanged) continue;
        if (prev) changedIds.push(item.id);
        cache.set(item.id, {
          id: item.id,
          rootId: item.rootId,
          rel: item.rel,
          fullPath: item.fullPath,
          size: item.size,
          mtimeMs: mtimeInt,
          duration: 0,
          width: 0,
          height: 0,
          resolution: '',
          vcodec: '',
          acodec: '',
          probeStatus: 'pending',
          thumbStatus: 'pending',
          previewStatus: 'pending',
          updatedAt: now,
        });
        dirty = true;
      }

      for (const oldId of [...cache.keys()]) {
        if (!seen.has(oldId)) {
          cache.delete(oldId);
          removedIds.push(oldId);
          dirty = true;
        }
      }
      if (dirty) flush();
      return { records: new Map(cache), changedIds, removedIds };
    },
    updateProbe(id, info) {
      const prev = cache.get(id);
      if (!prev) return;
      cache.set(id, {
        ...prev,
        duration: info.duration || 0,
        width: info.width || 0,
        height: info.height || 0,
        resolution: info.resolution || '',
        vcodec: info.vcodec || '',
        acodec: info.acodec || '',
        probeStatus: info.status || 'done',
        updatedAt: Date.now(),
      });
      flush();
    },
    updateThumbStatus(id, status) {
      const prev = cache.get(id);
      if (!prev) return;
      prev.thumbStatus = status;
      prev.updatedAt = Date.now();
      flush();
    },
    updatePreviewStatus(id, status) {
      const prev = cache.get(id);
      if (!prev) return;
      prev.previewStatus = status;
      prev.updatedAt = Date.now();
      flush();
    },
    resetMediaCacheFlags() {
      const now = Date.now();
      for (const r of cache.values()) {
        r.thumbStatus = 'pending';
        r.previewStatus = 'pending';
        r.updatedAt = now;
      }
      flush();
    },
    migrateEntry(oldId, newEntry) {
      const prev = cache.get(oldId);
      if (!prev) return false;
      cache.delete(oldId);
      if (newEntry) {
        cache.set(newEntry.id, {
          ...prev,
          id: newEntry.id,
          rootId: newEntry.rootId ?? prev.rootId,
          rel: newEntry.rel ?? prev.rel,
          fullPath: newEntry.fullPath ?? prev.fullPath,
          updatedAt: Date.now(),
        });
      }
      flush();
      return true;
    },
    stats() {
      let probed = 0;
      let thumbs = 0;
      let previews = 0;
      for (const r of cache.values()) {
        if (r.probeStatus === 'done') probed++;
        if (r.thumbStatus === 'done') thumbs++;
        if (r.previewStatus === 'done') previews++;
      }
      return { engine: 'json', total: cache.size, probed, thumbs, previews };
    },
    getUserState: readJsonState,
    setUserState({ tags, watchlist }) {
      const cur = readJsonState();
      const next = {
        tags: tags !== undefined ? tags : cur.tags,
        watchlist: watchlist !== undefined ? watchlist : cur.watchlist,
      };
      writeJsonState(next);
      return next;
    },
    migrateUserStateIds(idPairs) {
      if (!idPairs.length) return;
      const cur = readJsonState();
      const nextTags = { ...cur.tags };
      let nextWl = [...cur.watchlist];
      let changed = false;
      for (const [oldId, newId] of idPairs) {
        if (oldId in nextTags) {
          if (newId && newId !== oldId) nextTags[newId] = nextTags[oldId];
          if (!newId || newId !== oldId) { delete nextTags[oldId]; changed = true; }
        }
        if (nextWl.includes(oldId)) {
          nextWl = newId ? [...new Set(nextWl.map((x) => (x === oldId ? newId : x)))] : nextWl.filter((x) => x !== oldId);
          changed = true;
        }
      }
      if (changed) writeJsonState({ tags: nextTags, watchlist: nextWl });
    },
  };
}
