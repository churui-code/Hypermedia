import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Film, LayoutGrid, X } from 'lucide-react'
import type { Movie, StoryboardMeta } from '@/types'
import { fetchStoryboard } from '@/lib/api'
import { videoSrc } from '@/mobile/contract'
import { cn, fmtTime } from '@/lib/utils'

const CLIENT_FALLBACK_MAX_BYTES = 150 * 1024 * 1024

export interface StoryboardFrame {
  index: number
  sec: number
}

export interface MovieStoryboardState {
  meta: StoryboardMeta | null
  frames: StoryboardFrame[]
  clientUrls: Record<number, string>
  loading: boolean
  hasSource: boolean
  isLargeNoFfmpeg: boolean
}

// 模块级共享帧缓存：进度条悬停、播放器下方速览条、全屏图墙共用同一份帧，绝不重复抽帧
const storyboardMetaCache = new Map<string, StoryboardMeta>()
const clientFramesCache = new Map<string, Record<number, string>>()
const clientExtracting = new Set<string>()
const clientListeners = new Map<string, Set<() => void>>()

function notifyClientFrames(movieId: string) {
  const set = clientListeners.get(movieId)
  if (set) for (const fn of set) fn()
}

function startClientStripExtraction(movie: Movie, slots: number[]) {
  if (clientExtracting.has(movie.id) || !slots.length) return
  const existing = clientFramesCache.get(movie.id) || {}
  const missing = slots.filter((s) => !existing[s])
  if (!missing.length) return

  clientExtracting.add(movie.id)
  const v = document.createElement('video')
  v.muted = true
  v.playsInline = true
  v.preload = 'metadata'
  v.src = videoSrc(movie)

  let idx = 0
  let finished = false
  const cleanup = () => {
    if (finished) return
    finished = true
    clientExtracting.delete(movie.id)
    v.onloadedmetadata = null
    v.onseeked = null
    v.onerror = null
    try { v.pause(); v.removeAttribute('src'); v.load() } catch { /* 忽略 */ }
  }

  const next = () => {
    if (finished || idx >= missing.length) {
      cleanup()
      return
    }
    const sec = missing[idx++]
    const totalDur = v.duration || movie.duration || sec
    // 第 0 秒常为黑屏淡入，抽帧时自动向前偏移一点取首段有效画面（点击仍跳回 0:00）
    const sampleSec = sec === 0 && totalDur > 4 ? Math.min(2, totalDur * 0.02) : sec
    const target = Math.max(0, Math.min(sampleSec, Math.max(0, totalDur - 0.1)))
    const timer = window.setTimeout(() => {
      v.onseeked = null
      next()
    }, 3000)

    const capture = () => {
      window.clearTimeout(timer)
      v.onseeked = null
      try {
        if (v.videoWidth && v.videoHeight) {
          const cw = 160
          const ch = 90
          const canvas = document.createElement('canvas')
          canvas.width = cw
          canvas.height = ch
          const ctx = canvas.getContext('2d')
          if (ctx) {
            ctx.fillStyle = '#000'
            ctx.fillRect(0, 0, cw, ch)
            const scale = Math.min(cw / v.videoWidth, ch / v.videoHeight)
            const dw = Math.round(v.videoWidth * scale)
            const dh = Math.round(v.videoHeight * scale)
            ctx.drawImage(v, Math.round((cw - dw) / 2), Math.round((ch - dh) / 2), dw, dh)
            const cur = { ...(clientFramesCache.get(movie.id) || {}), [sec]: canvas.toDataURL('image/jpeg', 0.72) }
            clientFramesCache.set(movie.id, cur)
            notifyClientFrames(movie.id)
          }
        }
      } catch { /* 忽略单帧错误 */ }
      // 稍微让出主线程，避免抽帧时拖动或播放掉帧
      window.setTimeout(next, 30)
    }

    v.onseeked = capture
    try {
      if (Math.abs(v.currentTime - target) < 0.08 && v.readyState >= 2) capture()
      else v.currentTime = target
    } catch {
      window.clearTimeout(timer)
      next()
    }
  }

  const globalTimer = window.setTimeout(cleanup, 35000)
  v.onerror = () => { window.clearTimeout(globalTimer); cleanup() }
  v.onloadedmetadata = () => {
    v.onloadedmetadata = null
    next()
  }
  v.load()
}

/** 共享整片缩略图数据钩子：优先服务端 ffmpeg 雪碧图；无 ffmpeg 时对 <150MB 原生 MP4 抽 16 帧兜底 */
export function useMovieStoryboard(movie: Movie, durationHint: number, enabled = true): MovieStoryboardState {
  const [meta, setMeta] = useState<StoryboardMeta | null>(() => storyboardMetaCache.get(movie.id) || null)
  const [tick, setTick] = useState(0)

  const duration = (meta?.ready && meta.duration ? meta.duration : 0) || durationHint || movie.duration || 0
  const isNativeSmall = movie.playable
    && !movie.transcode
    && movie.format.toLowerCase() !== 'mkv'
    && (movie.size || 0) < CLIENT_FALLBACK_MAX_BYTES

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    let pollTimer = 0
    let tries = 0
    const cached = storyboardMetaCache.get(movie.id)
    if (cached?.ready) {
      setMeta(cached)
      return
    }
    const load = async () => {
      const m = await fetchStoryboard(movie.id)
      if (cancelled) return
      storyboardMetaCache.set(movie.id, m)
      setMeta(m)
      if (!m.ready && m.generating && tries < 10) {
        tries++
        pollTimer = window.setTimeout(load, 2500)
      }
    }
    load()
    return () => {
      cancelled = true
      window.clearTimeout(pollTimer)
    }
  }, [enabled, movie.id])

  const frames = useMemo<StoryboardFrame[]>(() => {
    if (meta?.ready && meta.count && meta.interval) {
      return Array.from({ length: meta.count }, (_, index) => ({
        index,
        sec: Math.min(duration || meta.duration || index * meta.interval!, Math.round(index * meta.interval!)),
      }))
    }
    if (!duration || duration < 4) return []
    const count = Math.max(8, Math.min(16, Math.round(duration / 15)))
    const step = duration / count
    return Array.from({ length: count }, (_, index) => ({
      index,
      sec: Math.round(index * step),
    }))
  }, [meta, duration])

  const canUseClient = !!meta && !meta.ready && !meta.generating && isNativeSmall && frames.length > 0
  const useClient = enabled && canUseClient

  useEffect(() => {
    if (!useClient) return
    let set = clientListeners.get(movie.id)
    if (!set) { set = new Set(); clientListeners.set(movie.id, set) }
    const onUpdate = () => setTick((n) => n + 1)
    set.add(onUpdate)
    startClientStripExtraction(movie, frames.map((f) => f.sec))
    return () => { set?.delete(onUpdate) }
  }, [useClient, movie, frames])

  const clientUrls = useMemo(() => clientFramesCache.get(movie.id) || {}, [movie.id, tick])
  // hasSource 表示该片具备缩略图来源（不随折叠态 enabled=false 翻转，避免收起时整栏消失）
  const hasSource = Boolean(meta?.ready || canUseClient)
  const isLargeNoFfmpeg = Boolean(meta && !meta.ready && !meta.generating && !meta.ffmpeg && !isNativeSmall)

  return {
    meta,
    frames,
    clientUrls,
    loading: !meta || Boolean(meta.generating),
    hasSource,
    isLargeNoFfmpeg,
  }
}

/** 单格缩略图渲染（兼容服务端雪碧图与本地帧缓存） */
export function StoryboardTileGraphic({
  sec,
  meta,
  clientUrls,
  width,
  height,
}: {
  sec: number
  meta: StoryboardMeta | null
  clientUrls: Record<number, string>
  width: number
  height: number
}) {
  if (meta?.ready && meta.imageUrl && meta.cols && meta.rows && meta.count && meta.interval) {
    const idx = Math.max(0, Math.min(meta.count - 1, Math.floor(sec / meta.interval)))
    const col = idx % meta.cols
    const row = Math.floor(idx / meta.cols)
    return (
      <div
        className="h-full w-full bg-black"
        style={{
          backgroundImage: `url(${meta.imageUrl})`,
          backgroundRepeat: 'no-repeat',
          backgroundSize: `${meta.cols * width}px ${meta.rows * height}px`,
          backgroundPosition: `-${col * width}px -${row * height}px`,
        }}
      />
    )
  }

  // 找最接近的本地抽帧图
  let bestUrl: string | undefined = clientUrls[sec]
  if (!bestUrl) {
    let bestDiff = Infinity
    for (const [k, u] of Object.entries(clientUrls)) {
      const diff = Math.abs(Number(k) - sec)
      if (diff < bestDiff) { bestDiff = diff; bestUrl = u }
    }
  }
  if (bestUrl) {
    return <img src={bestUrl} alt="" aria-hidden draggable={false} className="h-full w-full object-cover" />
  }
  return (
    <div className="grid h-full w-full place-items-center bg-[#161820] text-m-fg-3/30">
      <Film size={16} />
    </div>
  )
}

/** 找出当前播放时间对应的帧序号 */
function activeFrameIndex(frames: StoryboardFrame[], currentTime: number): number {
  if (!frames.length) return -1
  let active = 0
  for (let i = 0; i < frames.length; i++) {
    if (frames[i].sec <= currentTime + 1) active = i
    else break
  }
  return active
}

/* =====================================================================
   1. PC 观影页播放器正下方：整片画面速览条（支持一键展开成多行图墙 / 收起）
   ===================================================================== */

export function WatchStoryboardStrip({
  movie,
  currentTime,
  duration,
  onSeek,
}: {
  movie: Movie
  currentTime: number
  duration: number
  onSeek: (sec: number) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const sb = useMovieStoryboard(movie, duration, !collapsed)
  const rowRef = useRef<HTMLDivElement>(null)

  const activeIdx = activeFrameIndex(sb.frames, currentTime)

  // 无画面来源且非加载中（例如未装 ffmpeg 的 4K 大片）时不占观影页空间
  if (!sb.loading && !sb.hasSource) return null

  return (
    <section className="mt-3.5 rounded-2xl border border-m-line bg-white/[.025] px-3.5 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <LayoutGrid size={14} className="text-m-fg-3" />
          <span className="text-[13px] font-semibold text-m-fg">整片画面速览</span>
          <span className="text-[11.5px] text-m-fg-3">
            {collapsed
              ? '已收起，点击右侧箭头展开'
              : sb.loading
                ? '正在生成画面缩略图…'
                : '点击任意画面直接跳转'}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {!collapsed && sb.frames.length > 0 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-white/[.06] px-2.5 text-[11.5px] font-medium text-m-fg-2 transition-colors hover:bg-white/[.12] hover:text-m-fg"
            >
              {expanded ? '收为横条' : `展开全部 (${sb.frames.length})`}
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? '展开画面速览' : '收起画面速览'}
            title={collapsed ? '展开画面速览' : '收起画面速览'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-m-fg-3 transition-colors hover:bg-white/[.08] hover:text-m-fg"
          >
            {collapsed ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          </button>
        </div>
      </div>

      {!collapsed && sb.frames.length > 0 && (
        expanded ? (
          <div
            key="storyboard-grid"
            className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6"
          >
            {sb.frames.map((f) => {
              const active = f.index === activeIdx
              return (
                <button
                  key={f.index}
                  type="button"
                  onClick={() => onSeek(f.sec)}
                  className={cn(
                    'group relative aspect-video w-full overflow-hidden rounded-lg bg-black text-left transition-[box-shadow,transform] active:scale-[.97]',
                    active ? 'ring-2 ring-m-accent' : 'ring-1 ring-white/[.08] hover:ring-white/35',
                  )}
                >
                  <StoryboardTileGraphic sec={f.sec} meta={sb.meta} clientUrls={sb.clientUrls} width={160} height={90} />
                  <span className={cn(
                    'absolute bottom-1 right-1 rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums backdrop-blur-sm',
                    active ? 'bg-m-accent text-white' : 'bg-black/75 text-white/90',
                  )}>
                    {fmtTime(f.sec)}
                  </span>
                </button>
              )
            })}
          </div>
        ) : (
          <div
            key="storyboard-strip"
            ref={rowRef}
            className="no-scrollbar mt-2 -mx-1 flex flex-nowrap gap-2 overflow-x-auto p-1"
          >
            {sb.frames.map((f) => {
              const active = f.index === activeIdx
              return (
                <button
                  key={f.index}
                  type="button"
                  onClick={() => onSeek(f.sec)}
                  className={cn(
                    'group relative h-[72px] w-[128px] min-w-[128px] shrink-0 overflow-hidden rounded-lg bg-black text-left transition-[box-shadow,transform] active:scale-[.97]',
                    active ? 'ring-2 ring-m-accent' : 'ring-1 ring-white/[.08] hover:ring-white/40',
                  )}
                >
                  <StoryboardTileGraphic sec={f.sec} meta={sb.meta} clientUrls={sb.clientUrls} width={128} height={72} />
                  <span className={cn(
                    'absolute bottom-1 right-1 rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums backdrop-blur-sm',
                    active ? 'bg-m-accent text-white' : 'bg-black/75 text-white/90',
                  )}>
                    {fmtTime(f.sec)}
                  </span>
                </button>
              )
            })}
          </div>
        )
      )}
    </section>
  )
}

/* =====================================================================
   2. 播放器内部浮层：整片缩略图墙（PC 全屏 & 移动端通用）
   ===================================================================== */

export function PlayerStoryboardOverlay({
  movie,
  currentTime,
  duration,
  onSelectTime,
  onClose,
}: {
  movie: Movie
  currentTime: number
  duration: number
  onSelectTime: (sec: number) => void
  onClose: () => void
}) {
  const sb = useMovieStoryboard(movie, duration, true)
  const activeIdx = activeFrameIndex(sb.frames, currentTime)

  return (
    <div
      role="dialog"
      aria-label="整片画面速览"
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); onClose() }}
      className="pointer-events-auto absolute inset-0 z-[18] flex flex-col overflow-hidden bg-black/[.84] px-4 pb-[calc(env(safe-area-inset-bottom,0px)+16px)] pt-[calc(env(safe-area-inset-top,0px)+16px)] backdrop-blur-md sm:p-6"
    >
      <div
        className="mx-auto flex min-h-0 h-full w-full max-w-[1040px] flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex shrink-0 items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <LayoutGrid size={16} className="text-white/80" />
            <h2 className="text-[15px] font-semibold text-white">整片画面速览</h2>
            <span className="text-[12px] text-white/55">点选画面直接跳转</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭画面速览"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
          >
            <X size={18} />
          </button>
        </div>

        {sb.isLargeNoFfmpeg ? (
          <div className="flex min-h-0 flex-1 items-center justify-center text-center text-[13px] leading-relaxed text-white/70">
            <div>
              <p>该片体积较大，当前服务端未检测到 ffmpeg，已暂停本地抽帧以保护播放带宽。</p>
              <p className="mt-1 text-[12px] text-white/45">安装 ffmpeg（或放入便携版 runtime/）后即可秒开 4K 整片画面速览。</p>
            </div>
          </div>
        ) : sb.frames.length === 0 ? (
          <div className="flex min-h-0 flex-1 items-center justify-center text-[13px] text-white/60">
            {sb.loading ? '正在生成整片缩略图…' : '暂无可用预览画面'}
          </div>
        ) : (
          <div
            style={{ WebkitOverflowScrolling: 'touch' }}
            className="no-scrollbar min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain p-1 pb-6"
          >
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-5">
              {sb.frames.map((f) => {
                const active = f.index === activeIdx
                return (
                  <button
                    key={f.index}
                    type="button"
                    onClick={() => { onSelectTime(f.sec); onClose() }}
                    className={cn(
                      'group relative aspect-video w-full overflow-hidden rounded-xl bg-black text-left transition-[box-shadow,transform] active:scale-[.97]',
                      active ? 'ring-2 ring-m-accent' : 'ring-1 ring-white/15 hover:ring-white/50',
                    )}
                  >
                    <StoryboardTileGraphic sec={f.sec} meta={sb.meta} clientUrls={sb.clientUrls} width={160} height={90} />
                    <span className={cn(
                      'absolute bottom-1.5 right-1.5 rounded px-1.5 py-0.5 text-[11px] font-semibold tabular-nums backdrop-blur-sm',
                      active ? 'bg-m-accent text-white' : 'bg-black/75 text-white/90',
                    )}>
                      {fmtTime(f.sec)}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
