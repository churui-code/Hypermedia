import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Check, ChevronDown, ChevronUp, Film, FolderOpen, Play, Repeat, Shuffle, User, Volume2, VolumeX, X } from 'lucide-react'
import type { Movie } from '@/types'
import { cn, fmtTime } from '@/lib/utils'
import { PreviewVideo, previewStart, useInView } from '@/mobile/PreviewVideo'
import { buildClipFeed, clipAuthorKey, clipAuthors, videoSrc } from '@/mobile/contract'

export interface ShortsViewProps {
  movies: Movie[]
  autoNext: boolean
  onAutoNextChange: (on: boolean) => void
  onManageFiles?: () => void
}

/** 桌面端短视频剧场：铺满播放区（横屏/竖屏自适应）+ 悬浮上下切条按钮（支持方向键/滚轮）+ 右侧播放队列 */
export function ShortsView({ movies, autoNext, onAutoNextChange, onManageFiles }: ShortsViewProps) {
  const authors = useMemo(() => clipAuthors(movies), [movies])
  const [authorKey, setAuthorKey] = useState<string | null>(null)
  const [list, setList] = useState<Movie[]>(() => buildClipFeed(movies, null))
  const [pickerOpen, setPickerOpen] = useState(false)
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const [muted, setMuted] = useState(false)
  const [time, setTime] = useState(0)
  const [dur, setDur] = useState(0)
  const videoRef = useRef<HTMLVideoElement>(null)
  const pickerRef = useRef<HTMLDivElement>(null)
  const prevMoviesRef = useRef(movies)
  const wheelLock = useRef(0)
  const draggingRef = useRef(false)

  useEffect(() => {
    if (prevMoviesRef.current === movies) return
    prevMoviesRef.current = movies
    const validKey = authorKey && movies.some((m) => clipAuthorKey(m) === authorKey) ? authorKey : null
    if (validKey !== authorKey) setAuthorKey(validKey)
    setList(buildClipFeed(movies, validKey))
    setIndex(0)
  }, [movies, authorKey])

  useEffect(() => {
    if (!pickerOpen) return
    const onDown = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setPickerOpen(false)
    }
    const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') setPickerOpen(false) }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onEsc)
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onEsc) }
  }, [pickerOpen])

  const activeAuthor = useMemo(
    () => (authorKey ? authors.find((a) => a.key === authorKey) || null : null),
    [authors, authorKey],
  )

  const currentIndex = index < list.length ? index : 0
  const current = list[currentIndex] || null
  const single = list.length <= 1

  const selectAuthor = useCallback((nextKey: string | null, keepCurrent = false) => {
    setAuthorKey(nextKey)
    setList(buildClipFeed(movies, nextKey, keepCurrent ? current?.id : null))
    setIndex(0)
    setPickerOpen(false)
    if (!keepCurrent) setPaused(false)
  }, [movies, current?.id])

  const go = useCallback((delta: number) => {
    if (list.length <= 1) return
    setPaused(false)
    setIndex((i) => ((i < list.length ? i : 0) + delta + list.length) % list.length)
  }, [list.length])

  useEffect(() => {
    setTime(0)
    setDur(current?.duration || 0)
  }, [current?.id, current?.duration])

  useEffect(() => {
    const v = videoRef.current
    if (!v || !current) return
    v.loop = !autoNext || single
    if (!paused) {
      v.muted = muted
      v.play().catch(() => {
        if (!muted) { setMuted(true); v.muted = true; v.play().catch(() => {}) }
      })
    } else {
      v.pause()
    }
  }, [current?.id, paused, muted, autoNext, single])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return
      if (e.key === 'ArrowDown' || e.key === 'PageDown') { e.preventDefault(); go(1) }
      else if (e.key === 'ArrowUp' || e.key === 'PageUp') { e.preventDefault(); go(-1) }
      else if (e.key === 'ArrowRight') {
        const v = videoRef.current
        if (v && v.duration) { e.preventDefault(); v.currentTime = Math.min(v.duration, v.currentTime + 5); setTime(v.currentTime) }
      } else if (e.key === 'ArrowLeft') {
        const v = videoRef.current
        if (v && v.duration) { e.preventDefault(); v.currentTime = Math.max(0, v.currentTime - 5); setTime(v.currentTime) }
      } else if (e.key === ' ') { e.preventDefault(); setPaused((p) => !p) }
      else if (e.key === 'm' || e.key === 'M') setMuted((m) => !m)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go])

  const onWheel = (e: React.WheelEvent) => {
    if (Math.abs(e.deltaY) < 28) return
    const now = Date.now()
    if (now - wheelLock.current < 380) return
    wheelLock.current = now
    go(e.deltaY > 0 ? 1 : -1)
  }

  const seekByClientX = (el: HTMLDivElement, clientX: number) => {
    const v = videoRef.current
    if (!v || !v.duration) return
    const r = el.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width)))
    v.currentTime = ratio * v.duration
    setTime(v.currentTime)
  }

  const onSeekDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    draggingRef.current = true
    e.currentTarget.setPointerCapture(e.pointerId)
    seekByClientX(e.currentTarget, e.clientX)
  }

  const onSeekMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return
    seekByClientX(e.currentTarget, e.clientX)
  }

  const onSeekUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return
    draggingRef.current = false
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
  }

  if (!current) {
    return (
      <div className="flex h-screen items-center justify-center text-[15px] text-m-fg-2">
        还没有短视频，可在设置页配置短视频目录
      </div>
    )
  }

  const currentAuthorKey = clipAuthorKey(current)
  const author = current.author && current.author !== '其他' ? current.author : null
  const studio = current.studio && current.studio !== '其他' ? current.studio : null
  const desc = current.desc && current.desc.trim() !== '来自本地硬盘的影片' ? current.desc.trim() : ''
  const pct = dur > 0 ? Math.min(100, (time / dur) * 100) : 0

  return (
    <div className="flex h-screen overflow-hidden">
      {/* 主播放舞台：画面 100% 铺满区域，控件悬浮半透明叠加（类似 TikTok 桌面端） */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-black" onWheel={onWheel}>
        <div
          className="relative h-full w-full cursor-pointer select-none overflow-hidden bg-black"
          onClick={() => setPaused((p) => !p)}
        >
          <video
            key={current.id}
            ref={videoRef}
            src={videoSrc(current)}
            muted={muted}
            playsInline
            onTimeUpdate={(e) => {
              const v = e.currentTarget
              if (!draggingRef.current) setTime(v.currentTime)
              if (v.duration && isFinite(v.duration)) setDur(v.duration)
            }}
            onEnded={() => { if (autoNext && !single) go(1) }}
            className="h-full w-full object-contain"
          />

          {/* 磨砂玻璃暂停圆徽 */}
          <div
            aria-hidden
            className={cn(
              'pointer-events-none absolute left-1/2 top-1/2 inline-flex h-[72px] w-[72px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-[#f2f3f5] ring-1 ring-white/20 shadow-[0_12px_32px_rgba(0,0,0,.5)] backdrop-blur-md transition-all duration-150',
              paused ? 'scale-100 opacity-100' : 'scale-90 opacity-0',
            )}
          >
            <Play size={28} fill="currentColor" strokeWidth={1.6} strokeLinejoin="round" className="translate-x-0.5" />
          </div>

          {/* 右侧悬浮上下切换按钮（同时支持 ↑ / ↓ 方向键与滚轮） */}
          {list.length > 1 && (
            <div
              className="absolute right-5 top-1/2 z-20 flex -translate-y-1/2 flex-col gap-2.5"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => go(-1)}
                aria-label="上一条"
                title="上一条（↑）"
                className="grid h-11 w-11 place-items-center rounded-full bg-black/35 text-white/90 ring-1 ring-white/15 backdrop-blur-md transition-colors hover:bg-black/60 hover:text-white"
              >
                <ChevronUp size={20} />
              </button>
              <button
                type="button"
                onClick={() => go(1)}
                aria-label="下一条"
                title="下一条（↓）"
                className="grid h-11 w-11 place-items-center rounded-full bg-black/35 text-white/90 ring-1 ring-white/15 backdrop-blur-md transition-colors hover:bg-black/60 hover:text-white"
              >
                <ChevronDown size={20} />
              </button>
            </div>
          )}

          {/* 底部悬浮透明渐变信息 + 控件（不裁切画面，横竖屏统一贴底） */}
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/80 via-black/35 to-transparent px-6 pb-4 pt-20"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2.5 max-w-[75%]">
              <h2 className="line-clamp-2 text-[19px] font-semibold leading-snug text-white drop-shadow-[0_1px_6px_rgba(0,0,0,.55)]">
                {current.title}
              </h2>
              {(currentAuthorKey || studio) && (
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px] text-white/80 drop-shadow-[0_1px_4px_rgba(0,0,0,.55)]">
                  {currentAuthorKey && (
                    <button
                      type="button"
                      onClick={() => selectAuthor(authorKey === currentAuthorKey ? null : currentAuthorKey, true)}
                      title={authorKey === currentAuthorKey ? '点击切回全部随机' : '只循环播放该博主视频'}
                      className={cn(
                        'pointer-events-auto inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-medium backdrop-blur-md transition-colors',
                        authorKey === currentAuthorKey
                          ? 'bg-m-btn text-m-btn-fg'
                          : 'bg-white/15 text-white hover:bg-white/25',
                      )}
                    >
                      <User size={11} />
                      <span>{author || current.author}</span>
                      <span className="opacity-75">{authorKey === currentAuthorKey ? '· 循环中' : '· 只看TA'}</span>
                    </button>
                  )}
                  {studio && <span>{studio}</span>}
                </div>
              )}
              {desc && (
                <p className="mt-1 line-clamp-2 text-[13px] text-white/75 drop-shadow-[0_1px_4px_rgba(0,0,0,.55)]">{desc}</p>
              )}
            </div>

            {/* 悬浮进度条 */}
            <div
              role="slider"
              aria-label="播放进度"
              aria-valuemin={0}
              aria-valuemax={Math.round(dur)}
              aria-valuenow={Math.round(time)}
              onPointerDown={onSeekDown}
              onPointerMove={onSeekMove}
              onPointerUp={onSeekUp}
              onPointerCancel={onSeekUp}
              className="group/bar pointer-events-auto flex h-6 cursor-pointer touch-none items-center"
            >
              <div className="relative h-[3px] w-full rounded-full bg-white/25 transition-[height] duration-150 group-hover/bar:h-[5px]">
                <div className="absolute inset-y-0 left-0 rounded-full bg-m-accent" style={{ width: `${pct}%` }}>
                  <span className="absolute -right-1.5 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full bg-white opacity-90 shadow transition-transform duration-150 group-hover/bar:scale-110" />
                </div>
              </div>
            </div>

            {/* 悬浮底栏控制行 */}
            <div className="pointer-events-auto mt-1 flex items-center justify-between text-[12px] text-white/75">
              <div className="flex items-center gap-3">
                <span className="tabular-nums drop-shadow-[0_1px_4px_rgba(0,0,0,.6)]">{fmtTime(time)} / {fmtTime(dur)}</span>
                {list.length > 1 && (
                  <span className="hidden text-[11px] text-white/55 sm:inline">↑ / ↓ 切换 · 空格 暂停</span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {authors.length > 0 && (
                  <div
                    ref={pickerRef}
                    className="relative flex items-center gap-1"
                    onWheel={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => setPickerOpen((o) => !o)}
                      className={cn(
                        'inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium backdrop-blur-md transition-colors',
                        activeAuthor
                          ? 'bg-m-btn text-m-btn-fg'
                          : 'bg-black/35 text-white/85 ring-1 ring-white/15 hover:bg-black/55 hover:text-white',
                      )}
                    >
                      {activeAuthor ? <User size={12} /> : <Shuffle size={12} />}
                      <span className="max-w-[120px] truncate">
                        {activeAuthor ? activeAuthor.name : '全部随机'}
                      </span>
                      <ChevronUp size={12} className={cn('transition-transform', pickerOpen && 'rotate-180')} />
                    </button>
                    {activeAuthor && (
                      <button
                        type="button"
                        onClick={() => selectAuthor(null, true)}
                        aria-label="退出博主循环"
                        title="切回全部随机"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/35 text-white/85 ring-1 ring-white/15 backdrop-blur-md transition-colors hover:bg-black/55 hover:text-white"
                      >
                        <X size={13} />
                      </button>
                    )}

                    {pickerOpen && (
                      <div className="no-scrollbar absolute bottom-9 right-0 z-30 max-h-[55vh] w-[228px] overflow-y-auto rounded-xl border border-white/10 bg-m-surface/95 p-1.5 text-[12px] text-m-fg shadow-[0_16px_40px_rgba(0,0,0,.65)] backdrop-blur-xl">
                        <button
                          type="button"
                          onClick={() => selectAuthor(null, false)}
                          className={cn(
                            'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors',
                            !authorKey ? 'bg-white/10 font-medium text-m-fg' : 'text-m-fg-2 hover:bg-white/[.06] hover:text-m-fg',
                          )}
                        >
                          <span className="inline-flex items-center gap-2 truncate">
                            <Shuffle size={13} className="shrink-0 opacity-75" />全部随机
                          </span>
                          <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] tabular-nums text-m-fg-3">
                            {movies.length}
                            {!authorKey && <Check size={13} className="text-m-fg" />}
                          </span>
                        </button>
                        <div className="my-1 h-px bg-white/[.07]" />
                        {authors.map((a) => {
                          const active = a.key === authorKey
                          return (
                            <button
                              key={a.key}
                              type="button"
                              onClick={() => selectAuthor(a.key, false)}
                              className={cn(
                                'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors',
                                active ? 'bg-white/10 font-medium text-m-fg' : 'text-m-fg-2 hover:bg-white/[.06] hover:text-m-fg',
                              )}
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block truncate">{a.name}</span>
                                {a.studio && a.studio !== '其他' && (
                                  <span className="block truncate text-[11px] text-m-fg-3">{a.studio}</span>
                                )}
                              </span>
                              <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] tabular-nums text-m-fg-3">
                                {a.count}
                                {active && <Check size={13} className="text-m-fg" />}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => onAutoNextChange(!autoNext)}
                  className={cn(
                    'inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium backdrop-blur-md transition-colors',
                    autoNext
                      ? 'bg-m-btn text-m-btn-fg'
                      : 'bg-black/35 text-white/85 ring-1 ring-white/15 hover:bg-black/55 hover:text-white',
                  )}
                >
                  <Repeat size={12} />{autoNext ? '自动连播' : '单条循环'}
                </button>
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  aria-label={muted ? '取消静音' : '静音'}
                  title={muted ? '取消静音（M）' : '静音（M）'}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/35 text-white/85 ring-1 ring-white/15 backdrop-blur-md transition-colors hover:bg-black/55 hover:text-white"
                >
                  {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 右侧播放队列（大屏显示） */}
      <aside className="hidden w-[300px] shrink-0 flex-col border-l border-m-line bg-[#111217]/80 xl:flex">
        <div className="flex h-14 items-center justify-between border-b border-m-line px-4">
          <div className="flex min-w-0 items-baseline gap-2">
            <h2 className="truncate text-[14px] font-semibold text-m-fg">{activeAuthor ? activeAuthor.name : '短视频列表'}</h2>
            <span className="shrink-0 text-[12px] tabular-nums text-m-fg-3">{currentIndex + 1} / {list.length}</span>
          </div>
          {onManageFiles && (
            <button
              type="button"
              onClick={onManageFiles}
              className="inline-flex h-8 items-center gap-1 rounded-full bg-white/[.06] px-2.5 text-[12px] font-medium text-m-fg-2 transition-colors hover:bg-white/[.12] hover:text-m-fg"
            >
              <FolderOpen size={13} />管理文件
            </button>
          )}
        </div>
        <div className="no-scrollbar flex-1 space-y-1 overflow-y-auto p-3">
          {list.map((m, i) => (
            <ShortQueueItem
              key={m.id}
              movie={m}
              active={i === currentIndex}
              onClick={() => { setPaused(false); setIndex(i) }}
            />
          ))}
        </div>
      </aside>
    </div>
  )
}

function ShortQueueItem({ movie, active, onClick }: { movie: Movie; active: boolean; onClick: () => void }) {
  const [ref, inView] = useInView<HTMLButtonElement>(0.15)
  const author = movie.author && movie.author !== '其他' ? movie.author : null
  const studio = movie.studio && movie.studio !== '其他' ? movie.studio : null
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors',
        active ? 'bg-white/[.1] ring-1 ring-white/15' : 'hover:bg-white/[.05]',
      )}
    >
      <span className="relative h-12 w-16 shrink-0 overflow-hidden rounded-lg bg-m-surface">
        <span className="grid h-full w-full place-items-center text-m-fg-3/45"><Film size={15} /></span>
        {inView && movie.playable && movie.format.toLowerCase() !== 'mkv' && (
          <PreviewVideo movie={movie} mode="frame" at={previewStart(movie) * (movie.duration || 1)} active noCover className="absolute inset-0 bg-transparent" />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate text-[13px]', active ? 'font-semibold text-m-fg' : 'font-medium text-m-fg-2')}>{movie.title}</span>
        <span className="mt-0.5 block truncate text-[11px] text-m-fg-3">{[author, studio, movie.sizeText].filter(Boolean).join(' · ')}</span>
      </span>
    </button>
  )
}
