import type { MovieResponse, ProgressMap, ProgressItem, BrowseRoot, BrowseResponse, CacheStatus, ConvertJob, StoryboardMeta } from '@/types'

const LS_KEY = 'filmbox_progress_v1'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function parseError(r: Response): Promise<never> {
  let message = `HTTP ${r.status}`
  try {
    const body = await r.json()
    if (body?.error) message = body.error
  } catch { /* 忽略非 JSON 响应 */ }
  throw new ApiError(r.status, message)
}

export async function checkSession(): Promise<{ authenticated: boolean; passwordRequired: boolean }> {
  const r = await fetch('/api/session')
  if (!r.ok) return parseError(r)
  return r.json()
}

export async function login(password: string): Promise<void> {
  const r = await fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  })
  if (!r.ok) return parseError(r)
}

export async function logout(): Promise<void> {
  try {
    await fetch('/api/logout', { method: 'POST' })
  } catch { /* 忽略 */ }
}

export async function fetchMovies(refresh = false): Promise<MovieResponse> {
  const r = await fetch(refresh ? '/api/movies?refresh=1' : '/api/movies')
  if (!r.ok) return parseError(r)
  return r.json()
}

export async function fetchCacheStatus(): Promise<CacheStatus> {
  const r = await fetch('/api/cache/status')
  if (!r.ok) return parseError(r)
  return r.json()
}

export async function warmMediaCache(includePreviews = true): Promise<{ ok: true; queued: number; status: CacheStatus }> {
  const r = await fetch('/api/cache/warm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ includePreviews }),
  })
  if (!r.ok) return parseError(r)
  return r.json()
}

export async function clearMediaCache(): Promise<{ ok: true; status: CacheStatus }> {
  const r = await fetch('/api/cache/clear', { method: 'POST' })
  if (!r.ok) return parseError(r)
  return r.json()
}

/* ---------- 一键转为标准 MP4 ---------- */

export async function startConvertToMp4(id: string, replaceOriginal = false): Promise<{ ok: true; job: ConvertJob }> {
  const r = await fetch('/api/convert', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, replaceOriginal }),
  })
  if (!r.ok) return parseError(r)
  return r.json()
}

export async function fetchConvertStatus(): Promise<ConvertJob[]> {
  const r = await fetch('/api/convert/status')
  if (!r.ok) return parseError(r)
  const data = await r.json()
  return data.jobs || []
}

/** 将播放器当前画面上传保存为影片自定义封面 */
export async function saveCustomThumb(id: string, dataUrl: string): Promise<{ ok: true; thumbUrl: string }> {
  const r = await fetch(`/api/thumb/${encodeURIComponent(id)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dataUrl }),
  })
  if (!r.ok) return parseError(r)
  return r.json()
}

export async function fetchStoryboard(id: string): Promise<StoryboardMeta> {
  const r = await fetch(`/api/storyboard/${encodeURIComponent(id)}`)
  if (!r.ok) return { ready: false, generating: false, ffmpeg: false }
  return r.json()
}

/** 目录浏览：根目录列表 */
export async function fetchRoots(): Promise<BrowseRoot[]> {
  const r = await fetch('/api/browse')
  if (!r.ok) return parseError(r)
  return (await r.json()).roots
}

/** 目录浏览：某个根目录下的子文件夹和视频（path 为根内相对路径） */
export async function fetchBrowse(root: number, path: string): Promise<BrowseResponse> {
  const r = await fetch(`/api/browse?root=${root}&path=${encodeURIComponent(path)}`)
  if (!r.ok) return parseError(r)
  return r.json()
}

export async function fetchProgress(): Promise<ProgressMap> {
  const r = await fetch('/api/progress')
  if (!r.ok) return parseError(r)
  return r.json()
}

export function loadLocalProgress(): ProgressMap {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) || '{}')
  } catch {
    return {}
  }
}

export function saveLocalProgress(p: ProgressMap) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(p))
  } catch {
    /* 忽略 */
  }
}

export async function pushProgress(
  id: string,
  item: ProgressItem
): Promise<void> {
  try {
    await fetch('/api/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, ...item }),
    })
  } catch {
    /* 离线时仅保留本地 */
  }
}

export async function clearProgress(): Promise<void> {
  try {
    await fetch('/api/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
  } catch {
    /* 忽略 */
  }
}

/* ---------- 跨设备同步「我的标签」与「我的片单」 ---------- */

export interface UserState {
  tags: Record<string, string[]>
  watchlist: string[]
}

export async function fetchUserState(): Promise<UserState> {
  const r = await fetch('/api/user-state')
  if (!r.ok) return parseError(r)
  return r.json()
}

export async function pushUserState(patch: Partial<UserState>): Promise<void> {
  try {
    await fetch('/api/user-state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    })
  } catch {
    /* 离线时仅保留本地 */
  }
}

/* ---------- 文件与文件夹管理 API ---------- */

export interface DirTreeRoot {
  id: number
  kind: 'library' | 'shorts'
  name: string
  dirs: Array<{ name: string; rel: string; depth: number }>
}

export async function fetchDirTree(): Promise<DirTreeRoot[]> {
  const r = await fetch('/api/fs/dirs')
  if (!r.ok) return parseError(r)
  const data = await r.json()
  return data.roots || []
}

export async function createFolder(root: number, path: string, name: string): Promise<{ ok: true; rel: string }> {
  const r = await fetch('/api/fs/mkdir', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ root, path, name }),
  })
  if (!r.ok) return parseError(r)
  return r.json()
}

export async function renameFsItem(root: number, rel: string, newName: string): Promise<{ ok: true; newRel: string; name: string }> {
  const r = await fetch('/api/fs/rename', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ root, rel, newName }),
  })
  if (!r.ok) return parseError(r)
  return r.json()
}

export async function moveFsItem(
  srcRoot: number,
  srcRel: string,
  dstRoot: number,
  dstDir: string,
): Promise<{ ok: true; newRoot: number; newRel: string }> {
  const r = await fetch('/api/fs/move', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ srcRoot, srcRel, dstRoot, dstDir }),
  })
  if (!r.ok) return parseError(r)
  return r.json()
}

export async function deleteFsItem(root: number, rel: string): Promise<{ ok: true }> {
  const r = await fetch('/api/fs/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ root, rel }),
  })
  if (!r.ok) return parseError(r)
  return r.json()
}

export async function updateLibraryDirs(
  libraryDir: string,
  shortsDir: string,
): Promise<{ ok: true; libraryDir: string; shortsDir: string }> {
  const r = await fetch('/api/config/dirs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ libraryDir, shortsDir }),
  })
  if (!r.ok) return parseError(r)
  return r.json()
}
