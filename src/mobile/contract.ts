import type { Episode, Movie, ProgressItem, ProgressMap } from '@/types'
import type { TagMap } from '@/lib/local'

/* =====================================================================
   移动端（方向 C · 抽卡决策）共享契约
   页面组件只做展示；状态与动作由 src/layouts/MobileLayout.tsx 的外壳持有。
   ===================================================================== */

/** 一级视图：首页是根，搜索 / 我的 是二级页，短视频是全屏模式（都没有底栏） */
export type Tab = 'home' | 'clips' | 'search' | 'mine' | 'browse'

export type PickCat = '全部' | string
export type SearchCat = string

/** 每个页面都会拿到的动作 */
export interface MobileActions {
  onDetail: (m: Movie) => void
  /** 进入播放器；不可播放的影片由外壳负责提示，页面不必判断 */
  onPlay: (m: Movie) => void
  onToggleWatchlist: (m: Movie) => void
  /** 带着这个词进搜索 Tab 并提交 */
  onSearch: (q: string) => void
  /** 打开全屏抽卡（可限定分类） */
  onOpenPick: (cat?: PickCat) => void
  /** 切换一级 Tab */
  onTab: (t: Tab) => void
  onToast: (msg: string) => void
}

/* ---------- 判断与格式化 ---------- */
export function isClip(m: Movie): boolean { return m.category === '短视频' }
/** 是否可直接播放：服务端原生格式始终为 true；装有 ffmpeg 时 AVI/MKV 等通过实时转流也为 true */
export function isPlayable(m: Movie): boolean { return Boolean(m.playable) }

export function hasProgress(p: ProgressItem | undefined, duration?: number): boolean {
  if (!p) return false
  const d = p.duration || duration || Infinity
  return p.position > 5 && p.position < d * 0.98
}
export function progressPct(p: ProgressItem): number {
  return Math.min(100, (p.position / Math.max(1, p.duration)) * 100)
}
/** 「剩余 x 分钟」/「x小时y分」 */
export function remainText(sec: number): string {
  sec = Math.max(0, Math.round(sec))
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60)
  if (h) return `剩余 ${h}小时${String(m).padStart(2, '0')}分`
  return `剩余 ${Math.max(1, m)}分钟`
}
/** 「从 x 分继续」 */
export function resumeText(sec: number): string {
  const m = Math.max(1, Math.round(sec / 60))
  return m >= 60 ? `从 ${Math.floor(m / 60)}小时${String(m % 60).padStart(2, '0')}分 继续` : `从 ${m}分钟 继续`
}
/** 元信息各段（过滤空值及无效占位如「—」「其他」），页面用细竖线分隔，不用「·」 */
export function metaParts(m: Movie, parts: Array<'year' | 'duration' | 'resolution' | 'format' | 'size' | 'category' | 'genre' | 'studio' | 'episodes'> = ['studio', 'episodes', 'year', 'duration', 'genre']): string[] {
  const out: string[] = []
  const push = (v: string | null | undefined) => {
    if (!v) return
    const s = v.trim()
    if (!s || s === '—' || s === '-' || s === '其他' || out.includes(s)) return
    out.push(s)
  }
  for (const k of parts) {
    if (k === 'year' && m.year) push(String(m.year))
    else if (k === 'duration' && m.durationText) push(m.durationText)
    else if (k === 'resolution') push(m.resolution)
    else if (k === 'format' && m.format) push(m.format.toUpperCase())
    else if (k === 'size' && m.sizeText) push(m.sizeText)
    else if (k === 'category') push(m.category)
    else if (k === 'genre') push(m.genres?.find((g) => g && g !== '其他'))
    else if (k === 'studio') push(m.studio)
    else if (k === 'episodes' && m.episodes?.length) push(`共 ${m.episodes.length} 集`)
  }
  return out
}
export function videoSrc(m: Movie): string { return m.streamUrl || `/video/${encodeURIComponent(m.id)}` }
/** 画面上横滑一屏对应的秒数（相对时间拖拽）：随片长自适应，片长 ÷ 15，夹在 60 秒到 3 分钟之间 */
export function seekSecPerWidth(duration: number): number {
  if (!duration || !isFinite(duration)) return 60
  return Math.max(60, Math.min(180, duration / 15))
}

/* ---------- 片单 ---------- */
/** 分集条目不进任何片单（它们属于所属作品） */
export function isHidden(m: Movie): boolean { return !!m.parentId }

/** 作品的进度：合集取最近看的那一集；普通片取自己的 */
export function workProgress(m: Movie, progress: ProgressMap): (ProgressItem & { episodeId?: string }) | undefined {
  if (m.episodes?.length) {
    let best: (ProgressItem & { episodeId: string }) | undefined
    for (const e of m.episodes) {
      const p = progress[e.id]
      if (p && hasProgress(p, e.duration) && (!best || (p.updatedAt || 0) > (best.updatedAt || 0))) best = { ...p, episodeId: e.id }
    }
    return best
  }
  const p = progress[m.id]
  return hasProgress(p, m.duration) ? p : undefined
}

/** 该播哪一集：有没看完的就接着那集，否则第一集（跳过不能播的） */
export function episodeToPlay(m: Movie, progress: ProgressMap): Episode | undefined {
  const eps = m.episodes || []
  const wp = workProgress(m, progress)
  if (wp?.episodeId) return eps.find((e) => e.id === wp.episodeId)
  return eps.find((e) => e.playable) || eps[0]
}

/** 分集包装成可播放的影片对象（id 用分集自己的，进度按集记） */
export function episodeAsMovie(m: Movie, e: Episode): Movie {
  return { ...m, id: e.id, episode: e.episode ?? undefined, season: e.season ?? undefined,
    duration: e.duration || m.duration, durationText: e.durationText, size: e.size, sizeText: e.sizeText,
    format: e.format, playable: e.playable, transcode: e.transcode, streamUrl: e.streamUrl,
    subtitles: e.subtitles,
    episodes: undefined, parentId: m.id, desc: `${e.label} · ${m.title}` }
}

export function continueList(movies: Movie[], progress: ProgressMap): Movie[] {
  return movies
    .filter((m) => !isClip(m) && !isHidden(m))
    .map((m) => ({ m, p: workProgress(m, progress) }))
    .filter((x): x is { m: Movie; p: ProgressItem } => !!x.p)
    .sort((a, b) => (b.p.updatedAt || 0) - (a.p.updatedAt || 0))
    .map((x) => x.m)
}
/** 抽卡牌堆池：短视频、MKV、分集条目不进牌堆；「全部」抽全部，其余按用户手动标签筛选 */
export function pickPool(movies: Movie[], cat: PickCat, _progress?: ProgressMap, tags: TagMap = {}): Movie[] {
  return movies.filter((m) => {
    if (isClip(m) || isHidden(m) || !isPlayable(m)) return false
    if (cat === '全部') return true
    return (tags[m.id] || []).includes(cat)
  })
}
/** 分类芯片：纯手动标签体系——没有自定义标签时返回空数组（整行隐藏），有标签时返回「全部」+ 按使用数排序的标签 */
export function pickCatsFor(movies: Movie[], tags: TagMap = {}): PickCat[] {
  const count = new Map<string, number>()
  for (const m of movies) {
    if (isClip(m) || isHidden(m) || !isPlayable(m)) continue
    for (const t of tags[m.id] || []) count.set(t, (count.get(t) || 0) + 1)
  }
  if (count.size === 0) return []
  return ['全部', ...[...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN')).map(([t]) => t)]
}
/** 所有打过的标签（添加时做联想） */
export function allTags(tags: TagMap): string[] {
  return [...new Set(Object.values(tags).flat())].sort((a, b) => a.localeCompare(b, 'zh-CN'))
}

/* ---------- 系列：优先服务端字段，否则从片名尾数推断（教父2 → 教父） ---------- */
export function seriesKey(m: Movie): string {
  if (m.series?.name) return m.series.name
  const base = (m.title || '').replace(/[\s：:]*([2-9]|[ⅡⅢⅣⅥⅦⅧⅨ]|第[2-9]部)\s*$/u, '')
  return base && base !== m.title ? base : ''
}
export function seriesOf(m: Movie, movies: Movie[]): Movie[] {
  const key = seriesKey(m)
  if (!key) return []
  return movies
    .filter((x) => x.id !== m.id && seriesKey(x) === key)
    .sort((a, b) => (a.series?.index || titleIndex(a)) - (b.series?.index || titleIndex(b)))
}
function titleIndex(m: Movie): number {
  const mm = (m.title || '').match(/([2-9])\s*$/)
  return mm ? Number(mm[1]) : 1
}

/* ---------- 搜索 ---------- */
export function searchMatch(m: Movie, q: string, movieTags: string[] = []): boolean {
  if (isHidden(m)) return false
  const ql = q.trim().toLowerCase()
  if (!ql) return false
  return m.title.toLowerCase().includes(ql)
    || (m.original || '').toLowerCase().includes(ql)
    || m.category.toLowerCase().includes(ql)
    || (m.studio || '').toLowerCase().includes(ql)
    || (m.author || '').toLowerCase().includes(ql)
    || (m.genres || []).some((g) => g.toLowerCase().includes(ql))
    || (m.actors || []).some((a) => a.toLowerCase().includes(ql))
    || (!!m.series && m.series.name.toLowerCase().includes(ql))
    || (m.dir || '').split('/').some((seg) => seg.toLowerCase().includes(ql))
    || movieTags.some((t) => t.toLowerCase().includes(ql))
}
/** 首页「按主演翻看」那一行的演员：出演最多的那位 */
export function topActor(movies: Movie[]): { actor: string; list: Movie[] } | null {
  const count = new Map<string, number>()
  movies.filter((m) => !isClip(m)).forEach((m) => (m.actors || []).forEach((a) => count.set(a, (count.get(a) || 0) + 1)))
  let best = '', n = 0
  count.forEach((c, a) => { if (c > n || (c === n && (best === '' || a < best))) { best = a; n = c } })
  if (!best || n < 2) return null
  return { actor: best, list: movies.filter((m) => (m.actors || []).includes(best)) }
}

/* ---------- 随机 ---------- */
export function shuffle<T>(arr: T[]): T[] {
  const a = arr.slice()
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

/* ---------- 短视频博主（对应 短视频/片源名称/作者/ 文件夹层级） ---------- */
export interface ClipAuthor {
  key: string
  name: string
  studio: string | null
  count: number
}

export function clipAuthorKey(m: Movie): string | null {
  return m.author ? `${m.studio || ''}/${m.author}` : null
}

export function clipAuthors(movies: Movie[]): ClipAuthor[] {
  const map = new Map<string, ClipAuthor>()
  for (const m of movies) {
    const key = clipAuthorKey(m)
    if (!key || !m.author) continue
    const hit = map.get(key)
    if (hit) hit.count++
    else map.set(key, { key, name: m.author, studio: m.studio || null, count: 1 })
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))
}

export function buildClipFeed(movies: Movie[], authorKey: string | null, keepId?: string | null): Movie[] {
  const pool = authorKey ? movies.filter((m) => clipAuthorKey(m) === authorKey) : movies
  const picked = pool.length ? pool : movies
  if (keepId) {
    const cur = picked.find((m) => m.id === keepId)
    if (cur) return [cur, ...shuffle(picked.filter((m) => m.id !== keepId))]
  }
  return shuffle(picked)
}
