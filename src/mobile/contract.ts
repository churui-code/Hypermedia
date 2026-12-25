import type { Episode, Movie, ProgressItem, ProgressMap } from '@/types'
import type { TagMap } from '@/lib/local'

/* =====================================================================
   移动端（方向 C · 抽卡决策）共享契约
   页面组件只做展示；状态与动作由 src/layouts/MobileLayout.tsx 的外壳持有。
   ===================================================================== */

/** 一级视图：首页是根，搜索 / 我的 是二级页，短视频是全屏模式（都没有底栏） */
export type Tab = 'home' | 'clips' | 'search' | 'mine' | 'browse'

export type PickCat = '全部' | '没看完的' | string
export const PICK_CATS: ReadonlyArray<PickCat> = ['全部', '没看完的']
export const SEARCH_CATS = ['全部', '电影', '动画', '纪录片'] as const
export type SearchCat = (typeof SEARCH_CATS)[number]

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
export function isPlayable(m: Movie): boolean { return m.playable && m.format.toLowerCase() !== 'mkv' }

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
/** 元信息各段（过滤空值），页面用细竖线分隔，不用「·」 */
export function metaParts(m: Movie, parts: Array<'year' | 'duration' | 'resolution' | 'format' | 'size' | 'category' | 'genre'> = ['year', 'duration', 'genre']): string[] {
  const out: string[] = []
  for (const k of parts) {
    if (k === 'year' && m.year) out.push(String(m.year))
    else if (k === 'duration' && m.durationText) out.push(m.durationText)
    else if (k === 'resolution' && m.resolution) out.push(m.resolution)
    else if (k === 'format' && m.format) out.push(m.format.toUpperCase())
    else if (k === 'size' && m.sizeText) out.push(m.sizeText)
    else if (k === 'category' && m.category) out.push(m.category)
    else if (k === 'genre' && m.genres?.[0]) out.push(m.genres[0])
  }
  return out
}
export function videoSrc(m: Movie): string { return `/video/${encodeURIComponent(m.id)}` }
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
    duration: e.duration || m.duration, durationText: e.durationText, size: e.size, sizeText: e.sizeText, format: e.format, playable: e.playable,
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
/** 抽卡牌堆池：短视频、MKV、分集条目不进牌堆；「没看完的」只抽有进度的；其它按标签 */
export function pickPool(movies: Movie[], cat: PickCat, progress: ProgressMap, tags: TagMap = {}): Movie[] {
  return movies.filter((m) => {
    if (isClip(m) || isHidden(m) || !isPlayable(m)) return false
    if (cat === '全部') return true
    if (cat === '没看完的') return !!workProgress(m, progress)
    return (tags[m.id] || []).includes(cat)
  })
}
/** 分类芯片：「全部」「没看完的」+ 用户打过的标签（按用的影片数排序） */
export function pickCatsFor(movies: Movie[], tags: TagMap = {}): PickCat[] {
  const count = new Map<string, number>()
  for (const m of movies) for (const t of tags[m.id] || []) count.set(t, (count.get(t) || 0) + 1)
  return ['全部', '没看完的', ...[...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN')).map(([t]) => t)]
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
export type Suggestion = { text: string; type: '影片' | '演员' | '类型' | '分类'; head: boolean }
export function searchMatch(m: Movie, q: string): boolean {
  if (isHidden(m)) return false
  const ql = q.toLowerCase()
  return m.title.includes(q)
    || (m.original || '').toLowerCase().includes(ql)
    || m.category === q
    || (m.genres || []).some((g) => g.includes(q))
    || (m.actors || []).some((a) => a.includes(q))
    || (!!m.series && m.series.name.includes(q))
    || (m.dir || '').split('/').some((seg) => seg.includes(q))
}
export function suggest(movies: Movie[], q: string): Suggestion[] {
  const out: Suggestion[] = [], seen = new Set<string>()
  const add = (text: string, type: Suggestion['type']) => {
    if (!text || seen.has(text)) return
    seen.add(text); out.push({ text, type, head: text.startsWith(q) })
  }
  movies.forEach((m) => { if (m.title.includes(q) || (m.original || '').toLowerCase().includes(q.toLowerCase())) add(m.title, '影片') })
  movies.forEach((m) => (m.actors || []).forEach((a) => { if (a.includes(q)) add(a, '演员') }))
  movies.forEach((m) => (m.genres || []).forEach((g) => { if (g.includes(q)) add(g, '类型') }))
  movies.forEach((m) => { if (m.category.includes(q)) add(m.category, '分类') })
  return out.sort((a, b) => Number(b.head) - Number(a.head)).slice(0, 8)
}
/** 热门搜索词：片名（按内部权重排序，不展示评分）、演员、类型，附结果数 */
export function trendingWords(movies: Movie[]): Array<{ word: string; count: number }> {
  const words: string[] = []
  const works = movies.filter((m) => !isHidden(m))
  ;[...works].sort((a, b) => (b.rating || 0) - (a.rating || 0)).slice(0, 3).forEach((m) => words.push(m.title))
  works.forEach((m) => m.studio && words.push(m.studio))
  works.forEach((m) => (m.actors || []).slice(0, 1).forEach((a) => words.push(a)))
  return Array.from(new Set(words)).slice(0, 5).map((w) => ({ word: w, count: movies.filter((m) => searchMatch(m, w)).length }))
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
