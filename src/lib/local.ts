const WL_KEY = 'filmbox_watchlist_v1'
const HISTORY_KEY = 'filmbox_search_history_v1'

export function loadWatchlist(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(WL_KEY) || '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

export function saveWatchlist(list: string[]) {
  try { localStorage.setItem(WL_KEY, JSON.stringify(list)) } catch { /* 忽略 */ }
}

export function loadSearchHistory(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function saveSearchHistory(list: string[]) {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(list)) } catch { /* 忽略 */ }
}

const CLIPS_AUTONEXT_KEY = 'filmbox_clips_autonext_v1'

/** 短视频「自动连播」开关：默认关（每条循环播放），开启后播完自动滑到下一条 */
export function loadClipsAutonext(): boolean {
  try { return localStorage.getItem(CLIPS_AUTONEXT_KEY) === '1' } catch { return false }
}

export function saveClipsAutonext(on: boolean) {
  try { localStorage.setItem(CLIPS_AUTONEXT_KEY, on ? '1' : '0') } catch { /* 忽略 */ }
}

const CARD_PREVIEW_KEY = 'filmbox_card_preview_v1'

/** 首页卡片用真实影片片段当画面（静音循环预览）；默认开 */
export function loadCardPreview(): boolean {
  try { return localStorage.getItem(CARD_PREVIEW_KEY) !== '0' } catch { return true }
}

export function saveCardPreview(on: boolean) {
  try { localStorage.setItem(CARD_PREVIEW_KEY, on ? '1' : '0') } catch { /* 忽略 */ }
}

const TAGS_KEY = 'filmbox_tags_v1'

/** 用户手动打的标签：影片 id → 标签列表（首页牌堆的分类就是这些标签） */
export type TagMap = Record<string, string[]>

export function loadTags(): TagMap {
  try {
    const v = JSON.parse(localStorage.getItem(TAGS_KEY) || '{}')
    const out: TagMap = {}
    for (const [k, list] of Object.entries(v || {})) if (Array.isArray(list)) out[k] = list.filter((x): x is string => typeof x === 'string')
    return out
  } catch {
    return {}
  }
}

export function saveTags(map: TagMap) {
  try { localStorage.setItem(TAGS_KEY, JSON.stringify(map)) } catch { /* 忽略 */ }
}
