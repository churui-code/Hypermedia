import type { MovieResponse, ProgressMap, ProgressItem, BrowseRoot, BrowseResponse } from '@/types'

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

export async function fetchMovies(): Promise<MovieResponse> {
  const r = await fetch('/api/movies')
  if (!r.ok) return parseError(r)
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
