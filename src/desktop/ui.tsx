import type { ReactNode } from 'react'
import { Bookmark, BookmarkCheck, Film, Lock, Play } from 'lucide-react'
import type { Movie, ProgressItem, ProgressMap } from '@/types'
import { cn } from '@/lib/utils'
import { PreviewVideo, previewStart, useInView } from '@/mobile/PreviewVideo'
import { metaParts, progressPct, remainText, workProgress } from '@/mobile/contract'

/** 深炭蓝双层微立体文件夹卡片（aspect-[16/10]），与视频缩略图同比例对齐 */
export function FolderTile({ name, sub, badge, onOpen }: { name: string; sub?: string; badge?: ReactNode; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="group block w-full min-w-0 text-left text-m-fg outline-none">
      <div className="relative aspect-[16/10] w-full pt-[8%] transition-transform duration-200 ease-out group-hover:-translate-y-0.5">
        <span aria-hidden className="absolute left-0 top-0 h-[28%] w-[42%] rounded-tl-[9px] rounded-tr-[6px] bg-[#242733] shadow-[inset_0_1px_0_rgba(255,255,255,.08)]" />
        <span aria-hidden className="absolute inset-x-0 bottom-0 top-[8%] rounded-[12px] rounded-tl-[4px] bg-[#242733]" />
        <span
          aria-hidden
          className="absolute inset-x-0 bottom-0 top-[17%] flex items-center justify-center rounded-[12px] shadow-[inset_0_1px_0_rgba(255,255,255,.13),0_8px_22px_rgba(0,0,0,.32)] transition-all duration-200 group-hover:brightness-110 group-focus-visible:ring-2 group-focus-visible:ring-white/40"
          style={{ background: 'linear-gradient(180deg, #323645 0%, #222530 100%)' }}
        >
          {badge && <span className="text-white/30 transition-colors group-hover:text-white/45">{badge}</span>}
        </span>
      </div>
      <div className="mt-2.5 line-clamp-2 text-[14px] font-medium leading-[1.35] text-m-fg group-hover:text-white">{name}</div>
      {sub && <div className="mt-0.5 truncate text-[12px] text-m-fg-3">{sub}</div>}
    </button>
  )
}

/** 视频网格卡片（aspect-[16/10]）：真实关键帧 + hover 播放/收藏按钮 + 观看进度条 */
export function VideoTile({
  movie, titleOverride, subtitleOverride, progress, inWatchlist = false, onDetail, onPlay, onToggleWatchlist,
}: {
  movie: Movie
  titleOverride?: string
  subtitleOverride?: string
  progress?: ProgressMap
  inWatchlist?: boolean
  onDetail: (m: Movie) => void
  onPlay: (m: Movie) => void
  onToggleWatchlist?: (m: Movie) => void
}) {
  const [ref, inView] = useInView<HTMLDivElement>(0.15)
  const episodes = movie.episodes || []
  const playable = movie.playable || episodes.some((e) => e.playable)
  const wp: (ProgressItem & { episodeId?: string }) | undefined = progress ? workProgress(movie, progress) : undefined
  const previewTarget = episodes.length
    ? { ...movie, id: (episodes.find((e) => e.id === wp?.episodeId) || episodes.find((e) => e.playable) || episodes[0]).id }
    : movie
  const frame = inView && playable && previewTarget.format.toLowerCase() !== 'mkv'
  const pct = wp ? Math.round(progressPct(wp)) : 0
  const sub = subtitleOverride ?? metaParts(movie, ['studio', 'episodes', 'duration', 'size']).slice(0, 2).join(' · ')

  const openPrimary = () => (playable ? onPlay(movie) : onDetail(movie))

  return (
    <div ref={ref} className={cn('group min-w-0', !playable && 'opacity-55')}>
      <div
        role="button"
        tabIndex={0}
        onClick={openPrimary}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openPrimary())}
        className="relative aspect-[16/10] w-full cursor-pointer overflow-hidden rounded-[12px] bg-m-surface shadow-[inset_0_0_0_1px_rgba(255,255,255,.07)] outline-none transition-all duration-200 group-hover:shadow-[inset_0_0_0_1px_rgba(255,255,255,.22),0_12px_28px_rgba(0,0,0,.45)] focus-visible:ring-2 focus-visible:ring-white/40"
      >
        <span aria-hidden className="grid h-full w-full place-items-center text-m-fg-3/40">
          {playable ? <Film size={22} /> : <Lock size={18} className="text-m-fg-2" />}
        </span>
        {frame && (
          <PreviewVideo
            movie={previewTarget}
            mode="frame"
            at={wp ? wp.position : previewStart(movie) * (movie.duration || 1)}
            active
            noCover
            className="absolute inset-0 bg-transparent transition-transform duration-300 ease-out group-hover:scale-[1.04]"
          />
        )}

        {/* 悬停轻暗幕 + 快捷播放 / 收藏 */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
        <div className="absolute inset-x-2.5 bottom-2.5 flex items-center justify-between opacity-0 transition-opacity duration-200 group-hover:opacity-100">
          {playable ? (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onPlay(movie) }}
              aria-label={`播放 ${movie.title}`}
              className="inline-flex h-8 items-center gap-1 rounded-full bg-m-btn px-3 text-[12px] font-semibold text-m-btn-fg shadow transition-transform hover:scale-105 active:scale-95"
            >
              <Play size={13} fill="currentColor" />播放
            </button>
          ) : (
            <span className="rounded-full bg-black/60 px-2.5 py-1 text-[11px] text-m-fg-2 backdrop-blur-sm">
              {movie.format.toUpperCase()}
            </span>
          )}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onDetail(movie) }}
              className="inline-flex h-8 items-center rounded-full bg-black/55 px-2.5 text-[11px] font-medium text-m-fg ring-1 ring-white/20 backdrop-blur-md transition-colors hover:bg-black/80"
            >
              详情
            </button>
            {onToggleWatchlist && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onToggleWatchlist(movie) }}
                aria-label={inWatchlist ? '移出片单' : '加入片单'}
                className={cn(
                  'inline-flex h-8 w-8 items-center justify-center rounded-full backdrop-blur-md transition-colors',
                  inWatchlist
                    ? 'bg-m-btn text-m-btn-fg'
                    : 'bg-black/55 text-m-fg ring-1 ring-white/20 hover:bg-black/80',
                )}
              >
                {inWatchlist ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}
              </button>
            )}
          </div>
        </div>

        {/* 底部观看进度条 */}
        {pct > 0 && (
          <span aria-hidden className="absolute inset-x-0 bottom-0 z-10 h-[3px] bg-white/20">
            <span className="block h-full bg-m-accent" style={{ width: `${pct}%` }} />
          </span>
        )}
      </div>

      <button type="button" onClick={openPrimary} className="mt-2.5 block w-full text-left">
        <div className="line-clamp-2 text-[14px] font-medium leading-[1.35] text-m-fg group-hover:text-white">
          {titleOverride || movie.title}
        </div>
        {sub && <div className="mt-0.5 truncate text-[12px] text-m-fg-3">{sub}</div>}
      </button>
    </div>
  )
}

/** 继续观看宽卡（16:9）：点击直接接着播，右上角提供详情入口 */
export function ContinueTile({
  movie, progress, onPlay, onDetail,
}: {
  movie: Movie
  progress: ProgressMap
  onPlay: (m: Movie) => void
  onDetail: (m: Movie) => void
}) {
  const [ref, inView] = useInView<HTMLDivElement>(0.15)
  const p = workProgress(movie, progress)
  const ep = p?.episodeId && movie.episodes ? movie.episodes.find((e) => e.id === p.episodeId) : undefined
  const previewTarget = ep ? { ...movie, id: ep.id, playable: ep.playable, format: ep.format } : movie
  const frame = !!p && inView && previewTarget.playable && previewTarget.format.toLowerCase() !== 'mkv'
  const rest = Math.max(0, (p?.duration || movie.duration) - (p?.position || 0))
  const pct = p ? Math.round(progressPct(p)) : 0
  const sub = [ep?.label, remainText(rest)].filter(Boolean).join(' · ')

  return (
    <div ref={ref} className="group relative min-w-0">
      <button
        type="button"
        onClick={() => onPlay(movie)}
        className="relative block aspect-video w-full overflow-hidden rounded-[12px] bg-m-surface text-left shadow-[inset_0_0_0_1px_rgba(255,255,255,.07)] outline-none transition-all duration-200 group-hover:shadow-[inset_0_0_0_1px_rgba(255,255,255,.22),0_12px_28px_rgba(0,0,0,.45)]"
      >
        {frame ? (
          <PreviewVideo movie={previewTarget} mode="frame" at={p?.position || 0} active noCover
            className="absolute inset-0 transition-transform duration-300 group-hover:scale-[1.03]" />
        ) : (
          <span className="grid h-full w-full place-items-center text-m-fg-3/40"><Film size={24} /></span>
        )}
        <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent" />
        <span aria-hidden className="absolute left-1/2 top-1/2 inline-flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-m-fg ring-1 ring-white/25 backdrop-blur-md transition-all duration-200 group-hover:scale-110 group-hover:bg-m-btn group-hover:text-m-btn-fg">
          <Play size={18} fill="currentColor" className="translate-x-0.5" />
        </span>
        <span className="absolute bottom-3 left-3 right-3 block">
          <span className="block truncate text-[14px] font-semibold text-m-fg">{movie.title}</span>
          <span className="mt-0.5 block truncate text-[12px] text-m-on-img">{sub}</span>
        </span>
        <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] bg-white/20">
          <span className="block h-full bg-m-accent" style={{ width: `${pct}%` }} />
        </span>
      </button>
      <button
        type="button"
        onClick={() => onDetail(movie)}
        className="absolute right-2.5 top-2.5 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-medium text-m-fg opacity-0 ring-1 ring-white/15 backdrop-blur-md transition-opacity hover:bg-black/80 group-hover:opacity-100"
      >
        详情
      </button>
    </div>
  )
}
