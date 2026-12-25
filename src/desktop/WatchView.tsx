import { useMemo, useState } from 'react'
import {
  ArrowLeft, Bookmark, Check, ChevronLeft, ChevronRight, Film, FolderOpen,
  Info, Layers, Play, Plus, Repeat, Shuffle, Tag, X,
} from 'lucide-react'
import type { Movie, ProgressMap } from '@/types'
import { cn } from '@/lib/utils'
import {
  episodeAsMovie, isHidden, isPlayable, progressPct, workProgress,
} from '@/mobile/contract'
import { PreviewVideo, previewStart, useInView } from '@/mobile/PreviewVideo'
import { VideoPlayer } from '@/components/video-player/VideoPlayer'
import { WatchStoryboardStrip } from '@/components/video-player/StoryboardStrip'
import { VideoTile } from '@/desktop/ui'
import { ConvertMp4Button, useConvertJob } from '@/components/ConvertMp4Action'
import type { TagMap } from '@/lib/local'

function validMeta(v: string | number | null | undefined): string | null {
  if (v == null) return null
  const s = String(v).trim()
  return !s || s === '—' || s === '-' ? null : s
}

/** 按 seed 做稳定伪随机打乱，点「换一批」时可稳定刷新推荐顺序 */
function seededHash(str: string, seed: number): number {
  let h = (2166136261 ^ seed) >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0) / 4294967295
}

export interface WatchViewProps {
  /** 当前正在播放的视频（若是合集，则已展开为具体某一集） */
  movie: Movie
  /** 若当前是分集，则为其所属合集；否则与 movie 相同 */
  parentMovie: Movie
  /** 影库全部非短视频影片（用于计算相关与推荐） */
  movies: Movie[]
  progress: ProgressMap
  watchlist: string[]
  tags: TagMap
  allTags: string[]
  onBack: () => void
  onSelectMovie: (m: Movie) => void
  onOpenFolder?: (root: number, path: string) => void
  onOpenDetail: (m: Movie) => void
  onOpenActor: (keyword: string) => void
  onToggleWatchlist: (m: Movie) => void
  onTagsChange: (m: Movie, next: string[]) => void
  onConvertMp4?: (m: Movie) => void
  onConverted?: () => void
  onThumbUpdated?: () => void
  onProgress: (id: string, position: number, duration: number, title: string, completed: boolean) => void
}

const THEATER_LS_KEY = 'filmbox_pc_theater_v1'

/** PC 端影库观影页：默认左播右推荐，支持一键「剧场宽屏（T）」将播放器横向铺满主舞台 */
export function WatchView({
  movie, parentMovie, movies, progress, watchlist, tags, allTags,
  onBack, onSelectMovie, onOpenFolder, onOpenDetail, onOpenActor,
  onToggleWatchlist, onTagsChange, onConvertMp4, onConverted, onThumbUpdated, onProgress,
}: WatchViewProps) {
  const [autoNextEp, setAutoNextEp] = useState(true)
  const [addingTag, setAddingTag] = useState(false)
  const [tagDraft, setTagDraft] = useState('')
  const [recSeed, setRecSeed] = useState(0)
  const [liveTime, setLiveTime] = useState(0)
  const [liveDur, setLiveDur] = useState(movie.duration || 0)
  const [seekReq, setSeekReq] = useState<{ time: number; seq: number } | null>(null)
  const [theater, setTheater] = useState(() => {
    try { return localStorage.getItem(THEATER_LS_KEY) === '1' } catch { return false }
  })
  const toggleTheater = () => {
    setTheater((prev) => {
      const next = !prev
      try { localStorage.setItem(THEATER_LS_KEY, next ? '1' : '0') } catch { /* 忽略 */ }
      return next
    })
  }
  const { job: convertJob } = useConvertJob(movie.format.toLowerCase() !== 'mp4' ? movie.id : null, onConverted)

  const episodes = parentMovie.episodes && parentMovie.episodes.length > 1 ? parentMovie.episodes : null
  const epIndex = episodes ? episodes.findIndex((e) => e.id === movie.id) : -1
  const prevEp = episodes && epIndex > 0 ? episodes[epIndex - 1] : null
  const nextEp = episodes && epIndex >= 0 && epIndex < episodes.length - 1 ? episodes[epIndex + 1] : null

  const movieTags = tags[parentMovie.id] || []
  const inWatchlist = watchlist.includes(parentMovie.id)
  const curStudio = parentMovie.studio && parentMovie.studio !== '其他' ? parentMovie.studio : null

  // 1. 左下方「相关影片」：同目录 / 同片源优先，不足 6 部时按同题材补足（横向卡片网格）
  const { relatedMovies, relatedLabel } = useMemo(() => {
    const curId = parentMovie.id
    const curDir = parentMovie.dir || ''
    const curGenres = new Set((parentMovie.genres || []).filter((g) => g && g !== '其他'))
    const pool = movies.filter((m) => m.id !== curId && m.id !== movie.id && !isHidden(m))

    const sameSource = pool
      .filter((m) => (curDir && m.dir === curDir) || (curStudio && m.studio === curStudio))
      .sort((a, b) => {
        const aSameDir = curDir && a.dir === curDir ? 1 : 0
        const bSameDir = curDir && b.dir === curDir ? 1 : 0
        return bSameDir - aSameDir || (b.addedAt || 0) - (a.addedAt || 0)
      })

    const pickedIds = new Set(sameSource.map((m) => m.id))
    let combined = sameSource.slice(0, 9)

    if (combined.length < 6) {
      const sameGenre = pool
        .filter((m) => !pickedIds.has(m.id) && (m.genres || []).some((g) => curGenres.has(g)))
        .sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0))
      for (const m of sameGenre) {
        if (combined.length >= 6) break
        combined.push(m)
        pickedIds.add(m.id)
      }
    }

    if (combined.length < 6) {
      const rest = pool
        .filter((m) => !pickedIds.has(m.id))
        .sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0))
      for (const m of rest) {
        if (combined.length >= 6) break
        combined.push(m)
      }
    }

    const label = curStudio && sameSource.length > 0 ? `同片源 · ${curStudio}` : '相关影片'
    return { relatedMovies: combined, relatedLabel: label }
  }, [movies, parentMovie, movie.id, curStudio])

  // 2. 右侧「为你推荐」：有标签按标签匹配；无标签或不足时按「未看完 > 我的片单 > 同题材/近期 > 随机发现」兜底，尽量错开左下方相关影片
  const { recommendations, recSubtitle } = useMemo(() => {
    const limit = episodes ? 7 : 10
    const curId = parentMovie.id
    const curTags = new Set(tags[curId] || [])
    const curGenres = new Set((parentMovie.genres || []).filter((g) => g && g !== '其他'))
    const wlSet = new Set(watchlist)
    const relatedIds = new Set(relatedMovies.map((m) => m.id))

    const pool = movies.filter((m) => m.id !== curId && m.id !== movie.id && !isHidden(m))

    type Scored = { movie: Movie; score: number; reason: string | null; tagHit: boolean; dupRelated: boolean }
    const scored: Scored[] = pool.map((m) => {
      const mTags = tags[m.id] || []
      const sharedTags = mTags.filter((t) => curTags.has(t))
      const wp = workProgress(m, progress)
      const pct = wp ? progressPct(wp) : 0
      const unfinished = pct >= 1 && pct < 98
      const watched = pct >= 98
      const inWl = wlSet.has(m.id) && !watched
      const sharedGenre = (m.genres || []).find((g) => curGenres.has(g))
      const playable = isPlayable(m) || !!m.episodes?.some((e) => e.playable)
      const dupRelated = relatedIds.has(m.id)

      // 没点「换一批」(recSeed === 0) 时严格按意图排序；点「换一批」时加大随机扰动以明显换出新一批推荐
      const jitter = seededHash(m.id, recSeed) * (recSeed === 0 ? 1.5 : 24)
      let score = jitter
      if (playable) score += 2
      if (!watched) score += 3
      if (!dupRelated) score += 4

      let reason: string | null = null
      if (sharedTags.length > 0) {
        score += 30 + sharedTags.length * 6
        reason = `# ${sharedTags[0]}`
      } else if (unfinished) {
        score += 18
      } else if (inWl) {
        score += 14
        reason = '在片单中'
      } else if (sharedGenre) {
        score += 9
        reason = sharedGenre
      }

      return { movie: m, score, reason, tagHit: sharedTags.length > 0, dupRelated }
    })

    scored.sort((a, b) => b.score - a.score)
    const picked = scored.slice(0, limit)
    const tagHitCount = picked.filter((x) => x.tagHit).length
    const subtitle = curTags.size > 0 && tagHitCount > 0
      ? `按标签「${[...curTags].slice(0, 2).join('、')}」推荐`
      : '片单与未看推荐'

    return { recommendations: picked, recSubtitle: subtitle }
  }, [movies, parentMovie.id, movie.id, episodes, tags, watchlist, progress, relatedMovies, recSeed])

  const playEpisode = (ep: NonNullable<Movie['episodes']>[number]) => {
    onSelectMovie(episodeAsMovie(parentMovie, ep))
  }

  const handleEnded = () => {
    if (autoNextEp && nextEp && nextEp.playable) {
      playEpisode(nextEp)
    }
  }

  const addTag = (raw: string) => {
    const v = raw.trim()
    if (!v || movieTags.includes(v)) { setTagDraft(''); setAddingTag(false); return }
    onTagsChange(parentMovie, [...movieTags, v])
    setTagDraft('')
    setAddingTag(false)
  }

  const removeTag = (t: string) => {
    onTagsChange(parentMovie, movieTags.filter((x) => x !== t))
  }

  const metaParts = [
    validMeta(parentMovie.studio),
    validMeta(parentMovie.year),
    validMeta(movie.resolution),
    movie.format ? movie.format.toUpperCase() : null,
    validMeta(movie.sizeText),
    validMeta(movie.durationText),
  ].filter(Boolean) as string[]

  const rawDesc = (parentMovie.desc || '').trim()
  const cleanDesc = rawDesc && rawDesc !== '来自本地硬盘的影片' && !/^共\s*\d+\s*集$/.test(rawDesc)
    ? rawDesc
    : ''
  const suggestedTags = allTags.filter((t) => !movieTags.includes(t)).slice(0, 6)
  const canOpenFolder = typeof parentMovie.root === 'number' && onOpenFolder
  const currentEpLabel = epIndex >= 0 && episodes ? episodes[epIndex].label : null

  const playerBox = (
    <div>
      <div
        className={cn(
          'relative w-full overflow-hidden rounded-2xl border border-white/[.08] bg-black shadow-[0_20px_60px_rgba(0,0,0,.55)]',
          theater ? 'aspect-video max-h-[76vh]' : 'aspect-video',
        )}
      >
        <VideoPlayer
          key={movie.id}
          movie={movie}
          savedProgress={progress[movie.id]}
          variant="desktop"
          embedded
          theater={theater}
          seekRequest={seekReq}
          onTimeTick={(t, d) => { setLiveTime(t); if (d > 0) setLiveDur(d) }}
          onToggleTheater={toggleTheater}
          onThumbUpdated={onThumbUpdated}
          onEnded={handleEnded}
          onProgress={onProgress}
        />
      </div>
      <WatchStoryboardStrip
        movie={movie}
        currentTime={liveTime}
        duration={liveDur || movie.duration || 0}
        onSeek={(sec) => {
          setLiveTime(sec)
          setSeekReq({ time: sec, seq: Date.now() })
        }}
      />
    </div>
  )

  return (
    <div className="mx-auto max-w-[1520px] px-7 pb-14 pt-5">
      {/* 顶部轻导航：返回 + 所在片源位置 */}
      <div className="mb-4 flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white/[.06] px-3.5 text-[13px] font-medium text-m-fg transition-colors hover:bg-white/[.12]"
          >
            <ArrowLeft size={15} />返回
          </button>
          {canOpenFolder && (
            <button
              type="button"
              onClick={() => onOpenFolder(parentMovie.root as number, parentMovie.dir || '')}
              className="inline-flex min-w-0 items-center gap-1.5 truncate rounded-full px-2.5 py-1 text-[13px] text-m-fg-3 transition-colors hover:bg-white/[.06] hover:text-m-fg"
              title="打开所在目录"
            >
              <FolderOpen size={14} className="shrink-0" />
              <span className="truncate">{parentMovie.dir || '影库'}</span>
            </button>
          )}
        </div>

        {episodes && (
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              disabled={!prevEp}
              onClick={() => prevEp && playEpisode(prevEp)}
              className="inline-flex h-8 items-center gap-1 rounded-full bg-white/[.06] px-3 text-[12px] font-medium text-m-fg-2 transition-colors hover:bg-white/[.12] hover:text-m-fg disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ChevronLeft size={14} />上一集
            </button>
            <button
              type="button"
              disabled={!nextEp}
              onClick={() => nextEp && playEpisode(nextEp)}
              className="inline-flex h-8 items-center gap-1 rounded-full bg-white/[.06] px-3 text-[12px] font-medium text-m-fg-2 transition-colors hover:bg-white/[.12] hover:text-m-fg disabled:cursor-not-allowed disabled:opacity-35"
            >
              下一集<ChevronRight size={14} />
            </button>
          </div>
        )}
      </div>

      {/* 剧场宽屏模式：播放器全宽置顶，下方仍保持左信息/相关影片 + 右选集/推荐两栏 */}
      {theater && <div className="mb-6">{playerBox}</div>}

      {/* 主体两栏：普通模式左播+下相关/右推荐；宽屏模式左信息+下相关/右选集+推荐 */}
      <div className="flex flex-col gap-7 lg:flex-row lg:items-start">
        {/* 左栏：播放器（非宽屏时）+ 影片信息 + 下方相关影片 */}
        <div className="min-w-0 flex-1">
          {!theater && playerBox}

          {/* 标题与元信息 */}
          <div className={cn(!theater && 'mt-4')}>
            <div className="flex flex-wrap items-baseline gap-2.5">
              <h1 className="text-[22px] font-semibold leading-snug tracking-tight text-m-fg">
                {parentMovie.title}
              </h1>
              {currentEpLabel && (
                <span className="inline-flex items-center rounded-full bg-white/[.08] px-2.5 py-0.5 text-[12px] font-medium text-m-fg-2">
                  {currentEpLabel}
                </span>
              )}
              {movie.transcode && (
                <span className="inline-flex items-center rounded-full bg-white/[.07] px-2.5 py-0.5 text-[11px] font-medium text-m-fg-3 ring-1 ring-white/10">
                  {movie.format.toUpperCase()} 实时转流
                </span>
              )}
            </div>

            {metaParts.length > 0 && (
              <p className="mt-1.5 text-[13px] text-m-fg-3">
                {metaParts.join(' · ')}
              </p>
            )}

            {/* 快捷操作行 */}
            <div className="mt-4 flex flex-wrap items-center gap-2 border-b border-m-line pb-4">
              <button
                type="button"
                onClick={() => onToggleWatchlist(parentMovie)}
                className={cn(
                  'inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium transition-colors',
                  inWatchlist
                    ? 'bg-m-btn text-m-btn-fg'
                    : 'bg-white/[.07] text-m-fg hover:bg-white/[.13]',
                )}
              >
                {inWatchlist ? <Check size={15} /> : <Bookmark size={15} />}
                {inWatchlist ? '已在片单' : '加入片单'}
              </button>

              {canOpenFolder && (
                <button
                  type="button"
                  onClick={() => onOpenFolder(parentMovie.root as number, parentMovie.dir || '')}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white/[.07] px-3.5 text-[13px] font-medium text-m-fg-2 transition-colors hover:bg-white/[.13] hover:text-m-fg"
                >
                  <FolderOpen size={15} />打开目录
                </button>
              )}

              <button
                type="button"
                onClick={() => onOpenDetail(parentMovie)}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white/[.07] px-3.5 text-[13px] font-medium text-m-fg-2 transition-colors hover:bg-white/[.13] hover:text-m-fg"
              >
                <Info size={15} />影片详情
              </button>

              {onConvertMp4 && (
                <ConvertMp4Button
                  format={movie.format}
                  job={convertJob}
                  onClick={() => onConvertMp4(movie)}
                />
              )}
            </div>

            {/* 我的标签（观影时可随手打标，同时驱动右侧按标签推荐） */}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[12px] text-m-fg-3">
                <Tag size={13} />标签
              </span>
              {movieTags.map((t) => (
                <span
                  key={t}
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-white/[.08] pl-2.5 pr-1.5 text-[12px] font-medium text-m-fg"
                >
                  {t}
                  <button
                    type="button"
                    onClick={() => removeTag(t)}
                    aria-label={`移除标签 ${t}`}
                    className="grid h-4 w-4 place-items-center rounded-full text-m-fg-3 hover:bg-white/[.12] hover:text-m-fg"
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}

              {addingTag ? (
                <form
                  onSubmit={(e) => { e.preventDefault(); addTag(tagDraft) }}
                  className="inline-flex items-center gap-1"
                >
                  <input
                    autoFocus
                    value={tagDraft}
                    onChange={(e) => setTagDraft(e.target.value)}
                    onBlur={() => { if (!tagDraft.trim()) setAddingTag(false) }}
                    onKeyDown={(e) => { if (e.key === 'Escape') { setTagDraft(''); setAddingTag(false) } }}
                    placeholder="输入标签名…"
                    className="h-7 w-28 rounded-full bg-white/[.08] px-2.5 text-[12px] text-m-fg outline-none ring-1 ring-white/25 placeholder:text-m-fg-3"
                  />
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setAddingTag(true)}
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-white/[.05] px-2.5 text-[12px] text-m-fg-2 ring-1 ring-white/[.08] transition-colors hover:bg-white/[.1] hover:text-m-fg"
                >
                  <Plus size={12} />添加标签
                </button>
              )}

              {suggestedTags.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => addTag(t)}
                  className="inline-flex h-7 items-center rounded-full border border-dashed border-white/[.12] px-2.5 text-[12px] text-m-fg-3 transition-colors hover:border-white/30 hover:text-m-fg"
                >
                  + {t}
                </button>
              ))}
            </div>

            {/* 简介与演职员 */}
            {(cleanDesc || (parentMovie.actors && parentMovie.actors.length > 0)) && (
              <div className="mt-4 rounded-xl border border-m-line bg-m-surface/50 p-4">
                {cleanDesc && (
                  <p className="text-[13.5px] leading-relaxed text-m-fg-2">{cleanDesc}</p>
                )}
                {parentMovie.actors && parentMovie.actors.length > 0 && (
                  <div className={cn('flex flex-wrap items-center gap-1.5', cleanDesc && 'mt-3')}>
                    <span className="mr-1 text-[12px] text-m-fg-3">相关人物</span>
                    {parentMovie.actors.map((a) => (
                      <button
                        key={a}
                        type="button"
                        onClick={() => onOpenActor(a)}
                        className="rounded-full bg-white/[.06] px-2.5 py-0.5 text-[12px] text-m-fg-2 transition-colors hover:bg-white/[.12] hover:text-m-fg"
                      >
                        {a}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 播放器下方：同片源 / 相关影片网格（平衡左右高度，消除底部大面积留空） */}
          {relatedMovies.length > 0 && (
            <section className="mt-8 border-t border-m-line pt-6">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div className="flex items-baseline gap-2.5">
                  <h2 className="text-[16px] font-semibold text-m-fg">{relatedLabel}</h2>
                  <span className="text-[12px] text-m-fg-3">{relatedMovies.length} 部</span>
                </div>
                {canOpenFolder && curStudio && (
                  <button
                    type="button"
                    onClick={() => onOpenFolder(parentMovie.root as number, curStudio)}
                    className="inline-flex items-center gap-0.5 text-[12.5px] text-m-fg-3 transition-colors hover:text-m-fg"
                  >
                    查看全部<ChevronRight size={14} />
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3">
                {relatedMovies.map((m) => (
                  <VideoTile
                    key={m.id}
                    movie={m}
                    progress={progress}
                    inWatchlist={watchlist.includes(m.id)}
                    onPlay={onSelectMovie}
                    onDetail={onOpenDetail}
                    onToggleWatchlist={onToggleWatchlist}
                  />
                ))}
              </div>
            </section>
          )}
        </div>

        {/* 右栏：多集时顶部放选集；单部影片直接从「为你推荐」开始 */}
        <aside className="w-full shrink-0 space-y-5 lg:w-[340px] xl:w-[372px]">
          {episodes && (
            <section className="overflow-hidden rounded-2xl border border-m-line bg-[#14161c]/85">
              <div className="flex items-center justify-between border-b border-m-line px-4 py-3">
                <div className="flex items-center gap-2">
                  <Layers size={15} className="text-m-fg-2" />
                  <h2 className="text-[14px] font-semibold text-m-fg">选集</h2>
                  <span className="text-[12px] tabular-nums text-m-fg-3">
                    {epIndex >= 0 ? `${epIndex + 1} / ${episodes.length}` : `共 ${episodes.length} 集`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setAutoNextEp((v) => !v)}
                  className={cn(
                    'inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition-colors',
                    autoNextEp ? 'bg-m-btn text-m-btn-fg' : 'bg-white/[.07] text-m-fg-3 hover:text-m-fg',
                  )}
                >
                  <Repeat size={11} />自动连播
                </button>
              </div>
              <div className="no-scrollbar max-h-[300px] space-y-1 overflow-y-auto p-2">
                {episodes.map((ep, idx) => {
                  const active = ep.id === movie.id
                  const epProg = progress[ep.id]
                  const epPct = epProg ? progressPct(epProg) : 0
                  return (
                    <button
                      key={ep.id}
                      type="button"
                      onClick={() => playEpisode(ep)}
                      className={cn(
                        'relative flex w-full items-center gap-2.5 overflow-hidden rounded-xl px-3 py-2.5 text-left transition-colors',
                        active
                          ? 'bg-white/[.1] ring-1 ring-white/15'
                          : 'hover:bg-white/[.05]',
                      )}
                    >
                      <span className={cn(
                        'grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold tabular-nums',
                        active ? 'bg-m-accent text-white' : 'bg-white/[.07] text-m-fg-3',
                      )}>
                        {active ? <Play size={11} fill="currentColor" className="translate-x-px" /> : idx + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={cn('block truncate text-[13px]', active ? 'font-semibold text-m-fg' : 'font-medium text-m-fg-2')}>
                          {ep.label || ep.title}
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] text-m-fg-3">
                          {[ep.durationText, ep.sizeText, ep.playable ? null : `${ep.format.toUpperCase()} 需转码`].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                      {epPct > 0 && (
                        <span className="absolute inset-x-0 bottom-0 h-[2px] bg-white/10">
                          <span className="block h-full bg-m-accent" style={{ width: `${epPct}%` }} />
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </section>
          )}

          {/* 为你推荐列表（长度受控，带换一批） */}
          <section>
            <div className="mb-3 flex items-center justify-between gap-2 px-1">
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold text-m-fg">为你推荐</h2>
                <p className="mt-0.5 truncate text-[12px] text-m-fg-3">{recSubtitle}</p>
              </div>
              {recommendations.length > 0 && (
                <button
                  type="button"
                  onClick={() => setRecSeed((s) => s + 1)}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-white/[.06] px-2.5 text-[11.5px] font-medium text-m-fg-2 transition-colors hover:bg-white/[.12] hover:text-m-fg"
                >
                  <Shuffle size={12} />换一批
                </button>
              )}
            </div>

            {recommendations.length === 0 ? (
              <div className="rounded-2xl border border-m-line bg-m-surface/40 px-4 py-8 text-center text-[13px] text-m-fg-3">
                片库里暂时没有其它影片
              </div>
            ) : (
              <div className="space-y-2">
                {recommendations.map(({ movie: m, reason }) => (
                  <RecommendedMovieRow
                    key={m.id}
                    movie={m}
                    reason={reason}
                    progress={progress}
                    onClick={() => onSelectMovie(m)}
                  />
                ))}
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}

function RecommendedMovieRow({
  movie, reason, progress, onClick,
}: {
  movie: Movie
  reason: string | null
  progress: ProgressMap
  onClick: () => void
}) {
  const [ref, inView] = useInView<HTMLButtonElement>(0.15)
  const epCount = movie.episodes?.length || 0
  const wp = workProgress(movie, progress)
  const pct = wp ? progressPct(wp) : 0
  const previewTarget = epCount && movie.episodes?.[0] ? episodeAsMovie(movie, movie.episodes[0]) : movie
  const canPreview = previewTarget.playable && previewTarget.format.toLowerCase() !== 'mkv'
  const studio = movie.studio && movie.studio !== '其他' ? movie.studio : null
  const badge = epCount ? `共 ${epCount} 集` : (movie.durationText || null)

  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      className="group flex w-full items-start gap-3 rounded-xl p-1.5 text-left transition-colors hover:bg-white/[.06]"
    >
      <span className="relative aspect-video w-[144px] shrink-0 overflow-hidden rounded-lg bg-m-surface ring-1 ring-white/[.06]">
        <span className="grid h-full w-full place-items-center text-m-fg-3/40">
          <Film size={18} />
        </span>
        {inView && canPreview && (
          <PreviewVideo
            movie={previewTarget}
            mode="frame"
            at={previewStart(previewTarget) * (previewTarget.duration || 1)}
            active
            noCover
            className="absolute inset-0 bg-transparent transition-transform duration-300 group-hover:scale-[1.03]"
          />
        )}
        {badge && (
          <span className="absolute bottom-1.5 right-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-white/95 backdrop-blur-sm">
            {badge}
          </span>
        )}
        {pct > 0 && (
          <span className="absolute inset-x-0 bottom-0 h-[2.5px] bg-white/20">
            <span className="block h-full bg-m-accent" style={{ width: `${pct}%` }} />
          </span>
        )}
      </span>

      <span className="min-w-0 flex-1 py-0.5">
        <span className="line-clamp-2 text-[13.5px] font-medium leading-snug text-m-fg transition-colors group-hover:text-white">
          {movie.title}
        </span>
        <span className="mt-1 block truncate text-[12px] text-m-fg-3">
          {[studio, validMeta(movie.year), movie.sizeText].filter(Boolean).join(' · ')}
        </span>
        <span className="mt-1 flex items-center gap-1.5">
          {pct >= 98 ? (
            <span className="text-[11px] text-m-fg-3/80">已看完</span>
          ) : Math.round(pct) >= 1 ? (
            <span className="text-[11px] text-m-accent">已看 {Math.round(pct)}%</span>
          ) : reason ? (
            <span className="rounded bg-white/[.06] px-1.5 py-0.5 text-[10.5px] text-m-fg-3">{reason}</span>
          ) : null}
        </span>
      </span>
    </button>
  )
}
