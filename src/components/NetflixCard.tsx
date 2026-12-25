import { Play, Plus, ChevronDown } from 'lucide-react'
import type { Movie, ProgressItem } from '@/types'
import { episodeLabel, fmtTime } from '@/lib/utils'
import { Art } from './Art'

interface NetflixCardProps {
  movie: Movie
  progress?: ProgressItem
  onDetail: (m: Movie) => void
  onPlay: (m: Movie) => void
  onActor: (actor: string) => void
  /**  Continue watching 行：显示进度条 */
  showProgress?: boolean
}

export function NetflixCard({ movie, progress, onDetail, onPlay, onActor, showProgress = false }: NetflixCardProps) {
  const pct = progress && progress.duration && progress.position > 5 && progress.position < progress.duration * 0.98
    ? Math.min(100, Math.round((progress.position / progress.duration) * 100))
    : 0
  const ep = episodeLabel(movie)
  const showBar = showProgress || pct > 0

  return (
    <div className="group relative w-[220px] shrink-0 sm:w-[260px] lg:w-[290px]">
      <div
        role="button"
        tabIndex={0}
        onClick={() => onDetail(movie)}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onDetail(movie))}
        className="relative aspect-video w-full cursor-pointer overflow-hidden rounded bg-card outline-none transition-transform duration-300 ease-out group-hover:z-10 group-hover:scale-[1.06] group-hover:shadow-2xl group-hover:shadow-black/80 group-focus-visible:ring-2 group-focus-visible:ring-primary"
      >
        <Art movie={movie} />

        {/* 左上分类 / 季集 */}
        <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5">
          {ep && <span className="rounded bg-primary px-1.5 py-0.5 text-[10px] font-bold text-white">{ep}</span>}
          <span className="rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white/90 backdrop-blur-sm">
            {movie.category}
          </span>
        </div>

        {/* 居中片名（常态） */}
        <div className="pointer-events-none absolute inset-x-3 bottom-3">
          <div className="font-serif text-sm font-semibold tracking-wide text-white drop-shadow-md sm:text-base">
            {movie.title}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-white/70">
            <span>{movie.year || '—'}</span><span className="opacity-50">·</span>
            <span>{movie.durationText}</span>
          </div>
        </div>

        {/* 悬停展开的信息层（Netflix 式） */}
        <div className="absolute inset-0 flex flex-col justify-end bg-gradient-to-t from-black via-black/80 to-transparent p-3 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={(e) => (e.stopPropagation(), onPlay(movie))}
              className="grid h-8 w-8 place-items-center rounded-full bg-white text-black transition-transform hover:scale-110" aria-label="播放">
              <Play className="ml-0.5 h-4 w-4 fill-current" />
            </button>
            <button type="button" onClick={(e) => (e.stopPropagation(), onDetail(movie))}
              className="grid h-8 w-8 place-items-center rounded-full border border-white/50 bg-black/50 text-white transition-colors hover:border-white" aria-label="更多信息">
              <ChevronDown className="h-4 w-4" />
            </button>
            <button type="button" onClick={(e) => (e.stopPropagation(), onDetail(movie))}
              className="ml-auto grid h-8 w-8 place-items-center rounded-full border border-white/50 bg-black/50 text-white transition-colors hover:border-white" aria-label="添加">
              <Plus className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-2 flex items-center gap-2 text-[11px]">
            <span className="rounded border border-white/40 px-1 text-[9px] text-white/70">{movie.resolution || 'HD'}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px] text-white/75">
            {(movie.genres || []).slice(0, 2).map((g, i) => (
              <span key={g}>{i > 0 && <span className="mr-1 opacity-50">·</span>}{g}</span>
            ))}
          </div>
          {(movie.actors || []).length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {(movie.actors || []).slice(0, 2).map((a) => (
                <button key={a} type="button" onClick={(e) => (e.stopPropagation(), onActor(a))}
                  className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/90 hover:bg-white/20">
                  {a}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 续播进度条 */}
        {showBar && (
          <div className="absolute inset-x-0 bottom-0 z-10 h-[3px] bg-white/25">
            <div className="h-full bg-primary" style={{ width: `${pct || 100}%` }} />
          </div>
        )}
      </div>
      {showProgress && progress && (
        <div className="mt-1.5 flex items-center gap-1.5 text-[10px] text-muted-foreground">
          <span>看到 {fmtTime(progress.position)}</span>
          <span className="opacity-40">·</span>
          <span>还剩 {fmtTime(Math.max(0, (progress.duration || 0) - progress.position))}</span>
        </div>
      )}
    </div>
  )
}

