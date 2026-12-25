import { useState } from 'react'
import { Bookmark, BookmarkCheck, Play, Plus, TriangleAlert, X } from 'lucide-react'
import type { Episode, Movie, ProgressItem, ProgressMap } from '@/types'
import { cn } from '@/lib/utils'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Cover } from '@/components/Cover'
import { ConvertMp4Button, useConvertJob } from '@/components/ConvertMp4Action'
import { PreviewVideo, previewStart, useInView } from '@/mobile/PreviewVideo'
import {
  episodeAsMovie, hasProgress, isPlayable, metaParts, progressPct, resumeText, seriesKey, seriesOf, workProgress,
} from '@/mobile/contract'
import { Meta } from '@/mobile/ui'

export interface DetailSheetProps {
  movie: Movie | null
  movies?: Movie[]
  progressMap?: ProgressMap
  inWatchlist?: boolean
  tags?: string[]
  allTags?: string[]
  locked?: boolean
  onClose: () => void
  onPlay: (m: Movie) => void
  onActor: (keyword: string) => void
  onDetail?: (m: Movie) => void
  onToggleWatchlist?: (m: Movie) => void
  onTagsChange?: (m: Movie, next: string[]) => void
  onConvertMp4?: (m: Movie) => void
  onConverted?: () => void
}

const HERO_SHADE = 'linear-gradient(180deg, rgba(23,24,28,0.12) 0%, rgba(23,24,28,0.55) 68%, #17181c 98%)'

/** 桌面端影片详情弹窗：真实关键帧头图 + 续播/片单 + 分集进度 + 手动标签 + 来源/同系列 */
export function DetailSheet({
  movie, movies = [], progressMap = {}, inWatchlist = false, tags = [], allTags = [], locked = false,
  onClose, onPlay, onActor, onDetail, onToggleWatchlist, onTagsChange, onConvertMp4, onConverted,
}: DetailSheetProps) {
  return (
    <Dialog open={!!movie} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        onFocusOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => { if (locked) e.preventDefault() }}
        className="max-h-[88vh] max-w-[780px] gap-0 overflow-hidden rounded-2xl border border-m-line bg-m-surface p-0 text-m-fg shadow-[0_32px_90px_rgba(0,0,0,.65)] [&>button]:hidden"
      >
        {movie && (
          <DetailBody
            key={movie.id}
            movie={movie}
            movies={movies}
            progressMap={progressMap}
            inWatchlist={inWatchlist}
            tags={tags}
            allTags={allTags}
            onClose={onClose}
            onPlay={onPlay}
            onActor={onActor}
            onDetail={onDetail}
            onToggleWatchlist={onToggleWatchlist}
            onTagsChange={onTagsChange}
            onConvertMp4={onConvertMp4}
            onConverted={onConverted}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function DetailBody({
  movie: m, movies, progressMap, inWatchlist, tags, allTags, onClose, onPlay, onActor, onDetail, onToggleWatchlist, onTagsChange, onConvertMp4, onConverted,
}: Required<Pick<DetailSheetProps, 'movies' | 'progressMap' | 'inWatchlist' | 'tags' | 'allTags' | 'onClose' | 'onPlay' | 'onActor'>> & {
  movie: Movie
  onDetail?: (m: Movie) => void
  onToggleWatchlist?: (m: Movie) => void
  onTagsChange?: (m: Movie, next: string[]) => void
  onConvertMp4?: (m: Movie) => void
  onConverted?: () => void
}) {
  const episodes = m.episodes || []
  const playable = isPlayable(m) || episodes.some((e) => e.playable)
  const { job: convertJob } = useConvertJob(
    !episodes.length && m.format.toLowerCase() !== 'mp4' ? m.id : null,
    onConverted,
  )
  const wp = workProgress(m, progressMap)
  const heroAt = wp ? wp.position : previewStart(m) * (m.duration || 0)
  const heroTarget = episodes.length
    ? episodeAsMovie(m, episodes.find((e) => e.id === wp?.episodeId) || episodes.find((e) => e.playable) || episodes[0])
    : m
  const meta = metaParts(m, ['year', 'duration', 'resolution', 'format', 'size'])
  const desc = m.desc && m.desc.trim() !== '来自本地硬盘的影片' ? m.desc.trim() : ''
  const actors = m.actors || []
  const seriesName = m.series?.name || seriesKey(m)
  const siblings = seriesOf(m, movies)

  return (
    <div className="no-scrollbar max-h-[88vh] overflow-y-auto">
      <DialogTitle className="sr-only">{m.title}</DialogTitle>
      <DialogDescription className="sr-only">{desc || m.title}</DialogDescription>

      {/* 顶部真实视频帧头图 */}
      <div className="relative aspect-[21/9] w-full overflow-hidden bg-m-bg">
        {playable ? (
          <PreviewVideo movie={heroTarget} mode="frame" at={heroAt} active className="absolute inset-0 h-full w-full" objectPosition="50% 35%" />
        ) : (
          <Cover movie={m} kind="still" size="lg" sub={null} className="absolute inset-0 h-full w-full" />
        )}
        <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: HERO_SHADE }} />
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭"
          className="absolute right-4 top-4 z-10 inline-flex h-10 w-10 items-center justify-center rounded-full bg-black/50 text-m-fg ring-1 ring-white/15 backdrop-blur-md transition-colors hover:bg-black/75"
        >
          <X size={19} />
        </button>

        <div className="absolute bottom-4 left-7 right-7">
          <h2 className="line-clamp-2 text-[28px] font-semibold leading-[1.2] text-m-fg drop-shadow">{m.title}</h2>
          {m.original && <p className="mt-1 text-[13px] text-m-fg-3">{m.original}</p>}
          {meta.length > 0 && (
            <div className="mt-2 text-[12px] text-m-fg-2">
              <Meta parts={meta} />
            </div>
          )}
        </div>
      </div>

      {/* 主体内容 */}
      <div className="px-7 pb-7 pt-4">
        <div className="flex flex-wrap items-center gap-3">
          {playable ? (
            <button
              type="button"
              onClick={() => onPlay(m)}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-m-btn px-6 text-[15px] font-semibold text-m-btn-fg transition-transform hover:opacity-95 active:scale-[.98]"
            >
              <Play size={18} fill="currentColor" />
              {wp ? (
                <span>
                  继续播放
                  <span className="ml-2 text-[12px] font-medium opacity-70">
                    {episodes.length && wp.episodeId ? `${episodes.find((e) => e.id === wp.episodeId)?.label || ''} · ` : ''}
                    {resumeText(wp.position)}
                  </span>
                </span>
              ) : episodes.length ? `播放 ${episodes.find((e) => e.playable)?.label || '第一集'}` : '立即播放'}
            </button>
          ) : (
            <button type="button" disabled className="inline-flex h-11 cursor-not-allowed items-center rounded-full bg-m-surface-2 px-6 text-[15px] font-medium text-m-fg-3">
              无法播放
            </button>
          )}

          {onToggleWatchlist && (
            <button
              type="button"
              onClick={() => onToggleWatchlist(m)}
              aria-pressed={inWatchlist}
              className={cn(
                'inline-flex h-11 items-center gap-2 rounded-full px-4 text-[14px] font-medium transition-colors',
                inWatchlist
                  ? 'bg-white/15 text-m-fg ring-1 ring-white/25'
                  : 'bg-m-glass text-m-fg-2 ring-1 ring-white/10 hover:bg-white/[.12] hover:text-m-fg',
              )}
            >
              {inWatchlist ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
              {inWatchlist ? '已在片单' : '加入片单'}
            </button>
          )}

          {onConvertMp4 && !episodes.length && (
            <ConvertMp4Button
              format={m.format}
              job={convertJob}
              onClick={() => onConvertMp4(m)}
              className="h-11 px-4 text-[14px]"
            />
          )}
        </div>

        {!playable && (
          <p className="mt-3 flex items-center gap-2 rounded-xl bg-white/[.04] px-3.5 py-2.5 text-[13px] text-m-fg-2">
            <TriangleAlert size={15} className="shrink-0 text-m-fg-2" />
            <span>{m.format.toUpperCase()} 格式浏览器无法直接播放；在服务端安装 ffmpeg 后可直接在线播，或点击「转为标准 MP4」。</span>
          </p>
        )}

        {desc && <p className="mt-4 text-[14px] leading-relaxed text-m-fg-2">{desc}</p>}

        {/* 分集列表 */}
        {episodes.length > 0 && (
          <section className="mt-6">
            <h3 className="mb-2 text-[13px] font-semibold text-m-fg-3">分集 · 共 {episodes.length} 集</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {episodes.map((e) => (
                <EpisodeItem
                  key={e.id}
                  e={e}
                  parent={m}
                  progress={progressMap[e.id]}
                  current={wp?.episodeId === e.id}
                  onPlay={onPlay}
                />
              ))}
            </div>
          </section>
        )}

        {/* 标签 + 来源/主演 */}
        <div className="mt-6 grid gap-5 sm:grid-cols-2">
          {onTagsChange && (
            <section>
              <h3 className="mb-2 text-[13px] font-semibold text-m-fg-3">我的标签</h3>
              <DesktopTagEditor tags={tags} suggestions={allTags} onChange={(next) => onTagsChange(m, next)} />
            </section>
          )}

          {(m.studio || actors.length > 0) && (
            <section>
              <h3 className="mb-2 text-[13px] font-semibold text-m-fg-3">
                {m.studio && actors.length > 0 ? '来源与主演' : m.studio ? '来源目录' : '主演'}
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {m.studio && m.studio !== '其他' && (
                  <button
                    type="button"
                    onClick={() => { onClose(); onActor(m.studio!) }}
                    className="inline-flex h-8 items-center rounded-full bg-m-glass px-3 text-[13px] text-m-fg ring-1 ring-white/10 transition-colors hover:bg-white/15"
                  >
                    {m.studio}
                  </button>
                )}
                {actors.map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => { onClose(); onActor(a) }}
                    className="inline-flex h-8 items-center rounded-full bg-m-glass px-3 text-[13px] text-m-fg ring-1 ring-white/10 transition-colors hover:bg-white/15"
                  >
                    {a}
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* 同系列 */}
        {siblings.length > 0 && seriesName && onDetail && (
          <section className="mt-6">
            <h3 className="mb-2.5 text-[13px] font-semibold text-m-fg-3">同系列《{seriesName}》</h3>
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
              {siblings.map((x) => (
                <button key={x.id} type="button" onClick={() => onDetail(x)} className="group text-left">
                  <div className="relative aspect-video overflow-hidden rounded-lg bg-m-bg ring-1 ring-white/[.07]">
                    <PreviewVideo movie={x} mode="frame" at={previewStart(x) * (x.duration || 1)} active className="h-full w-full transition-transform duration-300 group-hover:scale-105" />
                  </div>
                  <div className="mt-1.5 truncate text-[13px] font-medium text-m-fg">{x.title}</div>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}

function EpisodeItem({ e, parent, progress, current, onPlay }: { e: Episode; parent: Movie; progress?: ProgressItem; current: boolean; onPlay: (m: Movie) => void }) {
  const [ref, inView] = useInView<HTMLButtonElement>(0.2)
  const ep = episodeAsMovie(parent, e)
  const dur = progress?.duration || e.duration || 0
  const done = !!progress && (progress.completed || (dur > 0 && progress.position >= dur * 0.98))
  const inProg = hasProgress(progress, e.duration)
  const pct = done ? 100 : inProg && progress ? Math.round(progressPct(progress)) : 0
  const status = !e.playable ? '无法播放' : current ? `上次看到 ${pct}%` : done ? '已看完' : inProg ? `看到 ${pct}%` : null

  return (
    <button
      ref={ref}
      type="button"
      disabled={!e.playable}
      onClick={() => onPlay(ep)}
      className={cn(
        'flex items-center gap-3 rounded-xl bg-white/[.03] p-2 text-left transition-colors',
        current && 'ring-1 ring-white/25',
        e.playable ? 'hover:bg-white/[.07]' : 'cursor-not-allowed opacity-50',
      )}
    >
      <span className="relative h-14 w-24 shrink-0 overflow-hidden rounded-lg bg-m-bg">
        <PreviewVideo movie={ep} mode="frame" at={inProg && progress ? progress.position : previewStart(parent) * (e.duration || 1)} active={inView} className="h-full w-full" />
        {pct > 0 && (
          <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] bg-white/20">
            <span className="block h-full bg-m-accent" style={{ width: `${pct}%` }} />
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium text-m-fg">{e.title || e.label}</span>
        <span className="mt-0.5 block truncate text-[12px] text-m-fg-3">
          {[e.sizeText, status].filter(Boolean).join(' · ')}
        </span>
      </span>
    </button>
  )
}

function DesktopTagEditor({ tags, suggestions, onChange }: { tags: string[]; suggestions: string[]; onChange: (next: string[]) => void }) {
  const [value, setValue] = useState('')
  const q = value.trim()
  const matches = q ? suggestions.filter((t) => !tags.includes(t) && t.toLowerCase().includes(q.toLowerCase())).slice(0, 6) : []
  const add = (t: string) => {
    const v = t.trim().replace(/^#/, '')
    if (!v || tags.includes(v)) { setValue(''); return }
    onChange([...tags, v])
    setValue('')
  }
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {tags.map((t) => (
          <span key={t} className="inline-flex h-8 items-center gap-1 rounded-full bg-m-glass pl-3 pr-1 text-[13px] font-medium text-m-fg ring-1 ring-white/10">
            {t}
            <button type="button" onClick={() => onChange(tags.filter((x) => x !== t))} aria-label={`删除标签 ${t}`}
              className="inline-flex h-6 w-6 items-center justify-center rounded-full text-m-fg-2 hover:bg-white/10 hover:text-m-fg">
              <X size={13} />
            </button>
          </span>
        ))}
        <label className="inline-flex h-8 items-center gap-1 rounded-full bg-m-glass pl-2.5 pr-2 text-[13px] text-m-fg-2 ring-1 ring-white/10 focus-within:ring-white/30">
          <Plus size={14} />
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(q) } }}
            placeholder="添加标签"
            aria-label="添加标签"
            maxLength={12}
            className="w-[88px] bg-transparent text-[13px] text-m-fg outline-none placeholder:text-m-fg-3"
          />
        </label>
      </div>
      {matches.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {matches.map((t) => (
            <button key={t} type="button" onClick={() => add(t)}
              className="h-7 rounded-full bg-white/[.04] px-2.5 text-[12px] text-m-fg-2 hover:bg-white/10 hover:text-m-fg">
              + {t}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
