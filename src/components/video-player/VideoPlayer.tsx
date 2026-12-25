import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { isHLSProvider, MediaPlayer, MediaProvider, useMediaPlayer, useMediaRemote, useMediaState, type MediaPlayerInstance, type MediaProviderAdapter } from '@vidstack/react'
import Hls from 'hls.js'
import { ArrowLeft, Maximize, Minimize, Pause, Play, RotateCcw, RotateCw, Volume2, VolumeX } from 'lucide-react'
import type { Movie, ProgressItem } from '@/types'
import { seekSecPerWidth, videoSrc } from '@/mobile/contract'
import { cn, fmtTime } from '@/lib/utils'

/* =====================================================================
   影院风通用播放器（PC / 移动端共用）：
   底层复用 Vidstack 无头内核，控制层完全自绘以契合映室视觉语言——
   - 上下丝滑渐隐暗幕 + 刘海/底部安全区适配；
   - 中央三键（-10s / 播放暂停 / +10s）+ 独立缓冲环；
   - 映室红细进度条（带缓冲轨、拖拽加粗与悬浮时间气泡）；
   - 右下固定倍速菜单（永远向上展开）与全屏横屏切换；
   - 画面手势：单击显隐控制层、双击左右 ±10 秒、横滑相对时间拖拽。
   ===================================================================== */

export type PlayerVariant = 'mobile' | 'desktop'

export interface VideoPlayerProps {
  movie: Movie
  savedProgress?: ProgressItem
  variant: PlayerVariant
  /** 内嵌模式（PC 观影页左栏舞台）：铺满父容器而非整页遮罩，Esc 不直接关闭页面 */
  embedded?: boolean
  onClose?: () => void
  onEnded?: () => void
  onProgress: (id: string, position: number, duration: number, title: string, completed: boolean) => void
}

const RATES = [0.75, 1, 1.25, 1.5, 2]
const REPORT_EVERY = 4000
const AUTO_HIDE_MS_MOBILE = 3200
const AUTO_HIDE_MS_DESKTOP = 2000
const SEEK_STEP = 10

function rateText(r: number) { return r.toFixed(2).replace(/0$/, '') }

/** 过滤掉空值与无效占位（如 '—'） */
function validMeta(v: string | number | null | undefined): string | null {
  if (v == null) return null
  const s = String(v).trim()
  return !s || s === '—' || s === '-' ? null : s
}

/* =====================================================================
   移动端影院专用精致图标：大开口 10s 快退/快进弧线（数字不碰线）+ 柔和圆角暂停/播放
   ===================================================================== */

function SkipBack10Icon({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
      <path
        d="M11.6 7.4A10.5 10.5 0 1 1 6.3 19.6"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path
        d="M12.2 4.2L9.4 7.7L13.4 9.5"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text
        x="16.2"
        y="20.4"
        textAnchor="middle"
        fill="currentColor"
        fontSize="9.6"
        fontWeight="700"
        fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
      >
        10
      </text>
    </svg>
  )
}

function SkipForward10Icon({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
      <path
        d="M20.4 7.4A10.5 10.5 0 1 0 25.7 19.6"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path
        d="M19.8 4.2L22.6 7.7L18.6 9.5"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text
        x="15.8"
        y="20.4"
        textAnchor="middle"
        fill="currentColor"
        fontSize="9.6"
        fontWeight="700"
        fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
      >
        10
      </text>
    </svg>
  )
}

function SoftPauseIcon({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <rect x="6" y="4.5" width="4.2" height="15" rx="1.8" />
      <rect x="13.8" y="4.5" width="4.2" height="15" rx="1.8" />
    </svg>
  )
}

function SoftPlayIcon({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden className="translate-x-[1.5px]">
      <path d="M7.6 4.86C6.73 4.35 5.65 4.98 5.65 5.98V18.02C5.65 19.02 6.73 19.65 7.6 19.14L17.92 13.12C18.78 12.62 18.78 11.38 17.92 10.88L7.6 4.86Z" />
    </svg>
  )
}

/** CSS 横屏：整个播放器旋转 90° 铺满屏幕（浏览器不支持方向锁定时兜底） */
const ROTATED_STYLE: CSSProperties & Record<`--${string}`, string | number | undefined> = {
  position: 'fixed', top: 0, left: 0, width: '100vh', height: '100vw',
  transform: 'rotate(90deg) translateY(-100%)', transformOrigin: 'top left', zIndex: 100,
}

export function VideoPlayer({ movie, savedProgress, variant, embedded = false, onClose, onEnded, onProgress }: VideoPlayerProps) {
  const player = useRef<MediaPlayerInstance | null>(null)
  const lastReport = useRef(0)
  const resumed = useRef(false)
  const finished = useRef(false)
  const cache = useRef({ pos: 0, dur: 0 })
  const live = useRef({ movie, onProgress, onClose, onEnded })
  live.current = { movie, onProgress, onClose, onEnded }

  const [rotated, setRotated] = useState(false)
  useEffect(() => {
    const reset = () => {
      if (!document.fullscreenElement && !(document as unknown as { webkitFullscreenElement?: Element }).webkitFullscreenElement) {
        setRotated(false)
      }
    }
    const onOrient = () => { if (window.innerWidth > window.innerHeight) setRotated(false) }
    document.addEventListener('fullscreenchange', reset)
    document.addEventListener('webkitfullscreenchange', reset)
    window.addEventListener('orientationchange', onOrient)
    window.addEventListener('resize', onOrient)
    return () => {
      document.removeEventListener('fullscreenchange', reset)
      document.removeEventListener('webkitfullscreenchange', reset)
      window.removeEventListener('orientationchange', onOrient)
      window.removeEventListener('resize', onOrient)
    }
  }, [])

  const enterFullscreen = useCallback(async () => {
    try { await player.current?.enterFullscreen() } catch { return }
    await new Promise((r) => setTimeout(r, 200))
    const doc = document as unknown as { fullscreenElement?: Element; webkitFullscreenElement?: Element }
    if (!doc.fullscreenElement && !doc.webkitFullscreenElement) return
    const orient = (screen as unknown as { orientation?: { lock?: (o: string) => Promise<void>; unlock?: () => void } }).orientation
    let locked = false
    if (orient?.lock) { try { await orient.lock('landscape'); locked = true } catch { /* 不支持 */ } }
    const touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches
    if (!locked && touch && window.innerHeight > window.innerWidth) setRotated(true)
  }, [])

  const exitFullscreen = useCallback(async () => {
    setRotated(false)
    const orient = (screen as unknown as { orientation?: { unlock?: () => void } }).orientation
    try { orient?.unlock?.() } catch { /* 忽略 */ }
    await player.current?.exitFullscreen()
  }, [])

  const report = useCallback(() => {
    const p = player.current
    const pos = p ? p.currentTime : cache.current.pos
    const dur = p ? p.duration : cache.current.dur
    const m = live.current.movie
    if (!m || !(dur > 0) || pos <= 0) return
    live.current.onProgress(m.id, pos, dur, m.title, pos >= dur * 0.98)
    lastReport.current = Date.now()
  }, [])
  const finish = useCallback(() => { if (finished.current) return; finished.current = true; report() }, [report])
  const close = useCallback(() => { finish(); live.current.onClose?.() }, [finish])
  const handleEnded = useCallback(() => { report(); live.current.onEnded?.() }, [report])

  const resume = useCallback(() => {
    const p = player.current
    if (!p || resumed.current || !savedProgress) return
    const dur = p.duration || savedProgress.duration || movie.duration || 0
    if (dur > 0 && savedProgress.position > 5 && savedProgress.position < dur * 0.98) {
      resumed.current = true
      p.currentTime = savedProgress.position
    }
  }, [savedProgress, movie.duration])

  const onTime = () => {
    const p = player.current
    if (!p) return
    cache.current = { pos: p.currentTime, dur: p.duration }
    if (!p.paused && Date.now() - lastReport.current >= REPORT_EVERY) report()
  }

  useLayoutEffect(() => { finished.current = false; return () => finish() }, [finish])

  // 键盘快捷键：Esc 关闭（仅全屏遮罩模式），空格播放/暂停，左右 ±10 秒，M 静音，F 全屏
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return
      const p = player.current
      if (e.key === 'Escape' && !document.fullscreenElement) {
        if (!embedded && live.current.onClose) { e.preventDefault(); close() }
        return
      }
      if (!p) return
      if (e.key === ' ') { e.preventDefault(); if (p.paused) p.play().catch(() => {}); else p.pause() }
      else if (e.key === 'ArrowRight') { e.preventDefault(); p.currentTime = Math.min(p.duration || Infinity, p.currentTime + SEEK_STEP) }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); p.currentTime = Math.max(0, p.currentTime - SEEK_STEP) }
      else if (e.key === 'm' || e.key === 'M') { p.muted = !p.muted }
      else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault()
        if (document.fullscreenElement) exitFullscreen(); else enterFullscreen()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close, embedded, enterFullscreen, exitFullscreen])

  const meta = [
    validMeta(movie.studio),
    validMeta(movie.year),
    validMeta(movie.resolution),
  ].filter(Boolean).join(' · ')

  const onProviderChange = useCallback((provider: MediaProviderAdapter | null) => {
    // 为 HLS 实时转流（AVI / MKV 等）绑定离线打包的 hls.js，局域网无外网也能稳定播放与拖动
    if (isHLSProvider(provider)) {
      provider.library = Hls
      provider.config = {
        maxBufferLength: 20,
        maxMaxBufferLength: 40,
        backBufferLength: 20,
        startFragPrefetch: true,
      }
    }
    resume()
  }, [resume])

  const playerSrc = movie.streamUrl
    ? { src: movie.streamUrl, type: 'application/x-mpegurl' as const }
    : videoSrc(movie)

  return (
    <div className={cn('bg-black text-[#f2f3f5]', embedded ? 'relative h-full w-full overflow-hidden' : 'pointer-events-auto fixed inset-0 z-[70]')}>
      <MediaPlayer
        ref={player}
        src={playerSrc}
        title={movie.title}
        autoPlay
        playsInline
        streamType="on-demand"
        fullscreenOrientation="landscape"
        onProviderChange={onProviderChange}
        onCanPlay={resume}
        onTimeUpdate={onTime}
        onPause={report}
        onEnded={handleEnded}
        style={rotated ? ROTATED_STYLE : undefined}
        className="relative h-full w-full overflow-hidden bg-black"
      >
        <MediaProvider className="h-full w-full" />
        <PlayerOverlay
          title={movie.title}
          meta={meta}
          variant={variant}
          embedded={embedded}
          rotated={rotated}
          onClose={onClose ? close : undefined}
          onEnterFs={enterFullscreen}
          onExitFs={exitFullscreen}
        />
      </MediaPlayer>
      <style>{`
        [data-media-player] [data-media-provider],
        [data-media-player] video {
          width: 100%;
          height: 100%;
          object-fit: contain;
        }
      `}</style>
    </div>
  )
}

/* =====================================================================
   自绘影院控制层 + 手势层
   ===================================================================== */

interface OverlayProps {
  title: string
  meta: string
  variant: PlayerVariant
  embedded: boolean
  rotated: boolean
  onClose?: () => void
  onEnterFs: () => void
  onExitFs: () => void
}

function PlayerOverlay({ title, meta, variant, embedded, rotated, onClose, onEnterFs, onExitFs }: OverlayProps) {
  const player = useMediaPlayer()
  const remote = useMediaRemote()
  const paused = useMediaState('paused')
  const waiting = useMediaState('waiting')
  const canPlay = useMediaState('canPlay')
  const muted = useMediaState('muted')
  const currentTime = useMediaState('currentTime')
  const duration = useMediaState('duration')
  const bufferedEnd = useMediaState('bufferedEnd')
  const rate = useMediaState('playbackRate')
  const fullscreen = useMediaState('fullscreen')

  const [visible, setVisible] = useState(true)
  const [speedOpen, setSpeedOpen] = useState(false)
  const [scrubTime, setScrubTime] = useState<number | null>(null)
  const [hint, setHint] = useState<{ dir?: 'back' | 'fwd'; text: string; sub: string; pct?: number } | null>(null)

  const hideTimer = useRef(0)
  const hintTimer = useRef(0)
  const speedRef = useRef<HTMLDivElement>(null)
  const lastMouse = useRef({ x: -1, y: -1 })
  const gesture = useRef({ x: 0, y: 0, start: 0, down: false, dragging: false, lastApply: 0, lastTap: 0, tapTimer: 0 })

  const holdOpen = paused || speedOpen || scrubTime !== null
  const hideDelay = variant === 'desktop' ? AUTO_HIDE_MS_DESKTOP : AUTO_HIDE_MS_MOBILE

  const clearHide = useCallback(() => window.clearTimeout(hideTimer.current), [])
  const armHide = useCallback(() => {
    clearHide()
    if (holdOpen) return
    hideTimer.current = window.setTimeout(() => setVisible(false), hideDelay)
  }, [clearHide, holdOpen, hideDelay])

  // 暂停、拖进度条或打开倍速菜单时保持控制层可见；恢复播放后重新计时自动隐藏
  useEffect(() => {
    if (holdOpen) {
      clearHide()
      if (paused) setVisible(true)
    } else if (visible) {
      armHide()
    }
    return clearHide
  }, [holdOpen, paused, visible, armHide, clearHide])

  useEffect(() => () => {
    window.clearTimeout(hideTimer.current)
    window.clearTimeout(hintTimer.current)
    window.clearTimeout(gesture.current.tapTimer)
  }, [])

  // 点击倍速菜单外部自动收起
  useEffect(() => {
    if (!speedOpen) return
    const onDown = (e: PointerEvent) => {
      if (!speedRef.current?.contains(e.target as Node)) setSpeedOpen(false)
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [speedOpen])

  const poke = useCallback(() => {
    setVisible(true)
    armHide()
  }, [armHide])

  // 桌面端统一在播放器根容器监听鼠标真实移动（≥4px）与移出：
  // 1) 记录全区域坐标（含顶栏/底栏/中央按钮），避免隐藏瞬间浏览器在原位补发合成 pointermove 重新唤起控制层；
  // 2) 鼠标移出播放区域时立刻收起控制层。
  useEffect(() => {
    if (variant !== 'desktop') return
    const el = player?.el
    if (!el) return
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || gesture.current.down) return
      const dx = e.clientX - lastMouse.current.x
      const dy = e.clientY - lastMouse.current.y
      if (lastMouse.current.x < 0 || dx * dx + dy * dy >= 16) {
        lastMouse.current = { x: e.clientX, y: e.clientY }
        poke()
      }
    }
    const onLeave = () => {
      lastMouse.current = { x: -1, y: -1 }
      if (holdOpen) return
      clearHide()
      setVisible(false)
    }
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerleave', onLeave)
    return () => {
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerleave', onLeave)
    }
  }, [variant, player, holdOpen, clearHide, poke])

  const showHint = (next: { dir?: 'back' | 'fwd'; text: string; sub: string; pct?: number }, ms = 900) => {
    window.clearTimeout(hintTimer.current)
    setHint(next)
    hintTimer.current = window.setTimeout(() => setHint(null), ms)
  }

  const clampTime = (t: number) => Math.max(0, Math.min(duration || player?.duration || Infinity, t))

  const skip = (delta: number) => {
    if (!player) return
    const target = clampTime(player.currentTime + delta)
    remote.seek(target)
    showHint({
      dir: delta > 0 ? 'fwd' : 'back',
      text: delta > 0 ? `快进 ${Math.abs(delta)} 秒` : `后退 ${Math.abs(delta)} 秒`,
      sub: fmtTime(target),
    })
    poke()
  }

  const togglePlay = () => {
    if (paused) remote.play()
    else remote.pause()
    poke()
  }

  /* ---------- 画面手势：横滑相对时间拖拽 / 单击显隐控制层 / 双击 ±10s ---------- */
  const onSurfaceDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current
    g.x = e.clientX; g.y = e.clientY
    g.start = player?.currentTime || 0
    g.down = true; g.dragging = false; g.lastApply = 0
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* 忽略 */ }
  }

  const onSurfaceMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current
    if (!g.down || !player) return
    const dx = e.clientX - g.x, dy = e.clientY - g.y
    if (!g.dragging) {
      if (Math.abs(dx) < 12 || Math.abs(dy) > Math.abs(dx)) return
      g.dragging = true
    }
    e.preventDefault()
    const dur = player.duration || duration || 0
    const target = clampTime(g.start + (dx / e.currentTarget.clientWidth) * seekSecPerWidth(dur))
    const now = performance.now()
    if (now - g.lastApply > 100) { g.lastApply = now; player.currentTime = target }
    const diff = target - g.start
    showHint({
      dir: diff >= 0 ? 'fwd' : 'back',
      text: diff >= 0 ? `+${Math.abs(Math.round(diff))} 秒` : `-${Math.abs(Math.round(diff))} 秒`,
      sub: `${fmtTime(target)} / ${fmtTime(dur)}`,
      pct: dur > 0 ? Math.min(100, (target / dur) * 100) : undefined,
    }, 120000)
  }

  const onSurfaceUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current
    if (!g.down) return
    g.down = false
    if (g.dragging || !player) {
      if (player) {
        const dur = player.duration || duration || 0
        player.currentTime = clampTime(g.start + ((e.clientX - g.x) / e.currentTarget.clientWidth) * seekSecPerWidth(dur))
      }
      g.dragging = false
      window.clearTimeout(hintTimer.current)
      hintTimer.current = window.setTimeout(() => setHint(null), 700)
      return
    }
    if (speedOpen) { setSpeedOpen(false); return }
    const now = performance.now()
    // 桌面端鼠标交互：单击画面播放/暂停，双击画面全屏；移动端：单击显隐控制层，双击左右 ±10s
    if (variant === 'desktop' && e.pointerType === 'mouse') {
      if (now - g.lastTap < 260) {
        window.clearTimeout(g.tapTimer)
        g.lastTap = 0
        if (fullscreen) onExitFs(); else onEnterFs()
      } else {
        g.lastTap = now
        g.tapTimer = window.setTimeout(() => {
          if (g.lastTap !== now) return
          g.lastTap = 0
          togglePlay()
        }, 220)
      }
      return
    }
    if (now - g.lastTap < 280) {
      window.clearTimeout(g.tapTimer)
      g.lastTap = 0
      const r = e.currentTarget.getBoundingClientRect()
      skip(e.clientX - r.left > r.width / 2 ? SEEK_STEP : -SEEK_STEP)
    } else {
      g.lastTap = now
      g.tapTimer = window.setTimeout(() => {
        if (g.lastTap !== now) return
        g.lastTap = 0
        setVisible((v) => {
          const next = !v
          if (next) armHide()
          else clearHide()
          return next
        })
      }, 280)
    }
  }

  const displayTime = scrubTime ?? currentTime
  const buffering = waiting || !canPlay

  return (
    <>
      {/* 画面手势层（桌面端自动隐藏时同步隐藏鼠标指针） */}
      <div
        className={cn('absolute inset-0 z-[1] touch-none select-none', variant === 'desktop' && !visible && 'cursor-none')}
        onPointerDown={onSurfaceDown}
        onPointerMove={onSurfaceMove}
        onPointerUp={onSurfaceUp}
        onPointerCancel={onSurfaceUp}
        onContextMenu={(e) => e.preventDefault()}
      />

      {/* 缓冲指示（控制层收起时也可见，与播放键互斥不重叠） */}
      {buffering && !paused && (
        <div className="pointer-events-none absolute inset-0 z-[2] grid place-items-center">
          <span className="h-11 w-11 animate-spin rounded-full border-[2.5px] border-white/20 border-t-[#f2f3f5]" />
        </div>
      )}

      {/* 快进 / 后退磨砂提示胶囊 */}
      {hint && (
        <div className="pointer-events-none absolute left-1/2 top-[15%] z-[4] min-w-[136px] -translate-x-1/2 rounded-2xl border border-white/10 bg-black/70 px-4 py-2.5 text-center shadow-[0_12px_32px_rgba(0,0,0,.55)] backdrop-blur-md">
          <div className="inline-flex items-center justify-center gap-1.5 text-[14px] font-semibold leading-tight text-white">
            {hint.dir === 'back' && <RotateCcw size={14} className="text-white/80" />}
            {hint.dir === 'fwd' && <RotateCw size={14} className="text-white/80" />}
            <span>{hint.text}</span>
          </div>
          <div className="mt-1 text-[12px] tabular-nums text-white/70">{hint.sub}</div>
          {hint.pct !== undefined && (
            <div className="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-white/20">
              <div className="h-full rounded-full bg-[#e50914]" style={{ width: `${hint.pct}%` }} />
            </div>
          )}
        </div>
      )}

      {/* 控制层总容器 */}
      <div
        className={cn(
          'pointer-events-none absolute inset-0 z-[3] flex flex-col justify-between transition-opacity duration-200',
          visible ? 'opacity-100' : 'opacity-0',
        )}
      >
        {/* 顶栏渐隐暗幕：移动端或全屏时展示返回与标题；PC 内嵌非全屏时页面下方已有完整标题，保持画面顶部通透 */}
        {(!embedded || fullscreen) ? (
          <header
            className={cn(
              'flex items-center gap-2 bg-gradient-to-b from-black/75 via-black/30 to-transparent pb-8',
              'pl-[calc(env(safe-area-inset-left,0px)+8px)] pr-[calc(env(safe-area-inset-right,0px)+12px)] pt-[calc(env(safe-area-inset-top,0px)+8px)]',
              visible && 'pointer-events-auto',
            )}
            onPointerDown={(e) => { e.stopPropagation(); poke() }}
          >
            {onClose && (
              <button type="button" onClick={fullscreen ? onExitFs : onClose} aria-label={fullscreen ? '退出全屏' : '返回'}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition-transform hover:bg-white/10 active:scale-90 active:bg-white/15">
                <ArrowLeft size={22} />
              </button>
            )}
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-[16px] font-semibold leading-[1.3] text-[#f2f3f5]">{title}</h1>
              {meta && <p className="mt-0.5 truncate text-[12px] leading-[1.35] text-white/60">{meta}</p>}
            </div>
            {variant === 'mobile' && (
              <button type="button" onClick={() => { if (player) player.muted = !muted; poke() }}
                aria-label={muted ? '取消静音' : '静音'}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white/90 transition-transform active:scale-90 active:bg-white/10">
                {muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
              </button>
            )}
          </header>
        ) : (
          <div aria-hidden />
        )}

        {/* 中央控件：移动端采用通透 10s 悬浮图标 + 统一磨砂玻璃主按钮；PC 端播放时画面完全干净，仅暂停时呈现极简磨砂播放徽章 */}
        {variant === 'mobile' ? (
          <div className="flex items-center justify-center gap-10 sm:gap-14">
            <button
              type="button"
              onClick={() => skip(-SEEK_STEP)}
              aria-label={`后退 ${SEEK_STEP} 秒`}
              className={cn(
                'inline-flex h-14 w-14 items-center justify-center rounded-full text-white/90 drop-shadow-[0_2px_10px_rgba(0,0,0,.65)] transition-all duration-150 active:scale-90 active:bg-white/15 active:text-white',
                visible && 'pointer-events-auto',
              )}
            >
              <SkipBack10Icon size={32} />
            </button>

            {!(buffering && !paused) ? (
              <button
                type="button"
                onClick={togglePlay}
                aria-label={paused ? '播放' : '暂停'}
                className={cn(
                  'inline-flex h-[64px] w-[64px] items-center justify-center rounded-full bg-black/45 text-[#f2f3f5] ring-1 ring-white/20 shadow-[0_12px_32px_rgba(0,0,0,.5)] backdrop-blur-md transition-all duration-150 active:scale-90 active:bg-black/65',
                  visible && 'pointer-events-auto',
                )}
              >
                {paused ? <SoftPlayIcon size={28} /> : <SoftPauseIcon size={25} />}
              </button>
            ) : (
              <span className="h-[64px] w-[64px]" />
            )}

            <button
              type="button"
              onClick={() => skip(SEEK_STEP)}
              aria-label={`快进 ${SEEK_STEP} 秒`}
              className={cn(
                'inline-flex h-14 w-14 items-center justify-center rounded-full text-white/90 drop-shadow-[0_2px_10px_rgba(0,0,0,.65)] transition-all duration-150 active:scale-90 active:bg-white/15 active:text-white',
                visible && 'pointer-events-auto',
              )}
            >
              <SkipForward10Icon size={32} />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-center">
            {paused && (
              <button
                type="button"
                onClick={togglePlay}
                aria-label="播放"
                className={cn(
                  'inline-flex h-16 w-16 items-center justify-center rounded-full bg-black/50 text-[#f2f3f5] ring-1 ring-white/20 shadow-[0_12px_32px_rgba(0,0,0,.55)] backdrop-blur-md transition-transform hover:scale-105 hover:bg-black/65 active:scale-95',
                  visible && 'pointer-events-auto',
                )}
              >
                <SoftPlayIcon size={28} />
              </button>
            )}
          </div>
        )}

        {/* 底部渐隐暗幕 + 影院进度条 + 控件行 */}
        <footer
          className={cn(
            'bg-gradient-to-t from-black/85 via-black/40 to-transparent pt-10',
            variant === 'desktop'
              ? 'px-4 pb-3'
              : 'pl-[calc(env(safe-area-inset-left,0px)+16px)] pr-[calc(env(safe-area-inset-right,0px)+12px)] pb-[calc(env(safe-area-inset-bottom,0px)+12px)]',
            visible && 'pointer-events-auto',
          )}
          onPointerDown={(e) => { e.stopPropagation(); poke() }}
        >
          <ScrubBar
            time={displayTime}
            duration={duration}
            buffered={bufferedEnd}
            scrubbing={scrubTime !== null}
            rotated={rotated}
            onScrubStart={(t) => setScrubTime(t)}
            onScrubMove={(t) => setScrubTime(t)}
            onScrubEnd={(t) => {
              setScrubTime(null)
              if (player) player.currentTime = t
              poke()
            }}
          />

          <div className="mt-0.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              {variant === 'desktop' && (
                <>
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label={paused ? '播放' : '暂停'}
                    title={paused ? '播放（空格）' : '暂停（空格）'}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-full text-white transition-colors hover:bg-white/10 active:scale-95"
                  >
                    {paused ? <Play size={18} fill="currentColor" className="translate-x-px" /> : <Pause size={18} fill="currentColor" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => skip(-SEEK_STEP)}
                    aria-label={`后退 ${SEEK_STEP} 秒`}
                    title={`后退 ${SEEK_STEP} 秒（←）`}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white active:scale-95"
                  >
                    <RotateCcw size={17} strokeWidth={1.9} />
                  </button>
                  <button
                    type="button"
                    onClick={() => skip(SEEK_STEP)}
                    aria-label={`快进 ${SEEK_STEP} 秒`}
                    title={`快进 ${SEEK_STEP} 秒（→）`}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white active:scale-95"
                  >
                    <RotateCw size={17} strokeWidth={1.9} />
                  </button>
                  <button
                    type="button"
                    onClick={() => { if (player) player.muted = !muted; poke() }}
                    aria-label={muted ? '取消静音' : '静音'}
                    title={muted ? '取消静音（M）' : '静音（M）'}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-full text-white/85 transition-colors hover:bg-white/10 hover:text-white active:scale-95"
                  >
                    {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
                  </button>
                </>
              )}
              <div className={cn('flex items-center gap-1.5 text-[12px] font-medium tabular-nums', variant === 'desktop' && 'ml-1.5')}>
                <span className="text-[#f2f3f5]">{fmtTime(displayTime)}</span>
                <span className="text-white/35">/</span>
                <span className="text-white/55">{fmtTime(duration)}</span>
              </div>
            </div>

            <div className="flex items-center gap-1">
              {/* 倍速菜单：永远固定在底栏右下角向上弹出 */}
              <div ref={speedRef} className="relative inline-flex">
                <button
                  type="button"
                  onClick={() => { setSpeedOpen((v) => !v); poke() }}
                  aria-haspopup="menu"
                  aria-expanded={speedOpen}
                  aria-label={`倍速，当前 ${rateText(rate)} 倍`}
                  className={cn(
                    'inline-flex items-center justify-center rounded-full font-semibold tabular-nums transition-colors active:scale-95',
                    variant === 'desktop'
                      ? 'h-8 min-w-[44px] px-2.5 text-[12.5px]'
                      : 'h-9 min-w-[52px] px-3 text-[13px]',
                    speedOpen || rate !== 1
                      ? 'bg-white/[.18] text-white ring-1 ring-white/20'
                      : variant === 'desktop'
                        ? 'text-white/85 hover:bg-white/10 hover:text-white'
                        : 'bg-white/10 text-white/90 hover:bg-white/15',
                  )}
                >
                  {rateText(rate)}<span className="ml-px text-[11px] opacity-75">×</span>
                </button>

                {speedOpen && (
                  <div
                    role="menu"
                    aria-label="选择倍速"
                    className="absolute bottom-[calc(100%+38px)] right-0 z-[20] w-[96px] rounded-[14px] border border-white/15 bg-[#191b22]/95 p-1.5 shadow-[0_14px_36px_rgba(0,0,0,.65)] backdrop-blur-md"
                  >
                    {RATES.map((r) => {
                      const active = Math.abs(r - rate) < 0.01
                      return (
                        <button
                          key={r}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          onClick={() => { if (player) player.playbackRate = r; setSpeedOpen(false); poke() }}
                          className={cn(
                            'flex h-10 w-full items-center justify-center rounded-[10px] text-[14px] tabular-nums transition-colors',
                            active
                              ? 'bg-[#f2f3f5] font-semibold text-[#0e0f12]'
                              : 'font-medium text-[#aeb1ba] hover:bg-white/10 hover:text-white active:bg-white/15',
                          )}
                        >
                          {rateText(r)}×
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => { if (fullscreen) onExitFs(); else onEnterFs(); poke() }}
                aria-label={fullscreen ? '退出全屏' : '全屏'}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full text-white/90 transition-transform active:scale-90 active:bg-white/10"
              >
                {fullscreen ? <Minimize size={20} /> : <Maximize size={20} />}
              </button>
            </div>
          </div>
        </footer>
      </div>
    </>
  )
}

/* =====================================================================
   自绘进度条：36px 触控热区、缓冲轨、映室红进度条、拖拽加粗 + 悬浮时间气泡
   ===================================================================== */

interface ScrubBarProps {
  time: number
  duration: number
  buffered: number
  scrubbing: boolean
  rotated: boolean
  onScrubStart: (t: number) => void
  onScrubMove: (t: number) => void
  onScrubEnd: (t: number) => void
}

function ScrubBar({ time, duration, buffered, scrubbing, rotated, onScrubStart, onScrubMove, onScrubEnd }: ScrubBarProps) {
  const barRef = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)

  const calc = (clientX: number, clientY: number) => {
    const el = barRef.current
    if (!el || !duration) return 0
    const r = el.getBoundingClientRect()
    const ratio = rotated
      ? Math.max(0, Math.min(1, (clientY - r.top) / Math.max(1, r.height)))
      : Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width)))
    return ratio * duration
  }

  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!duration) return
    e.stopPropagation()
    dragging.current = true
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* 忽略 */ }
    onScrubStart(calc(e.clientX, e.clientY))
  }

  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return
    e.stopPropagation()
    onScrubMove(calc(e.clientX, e.clientY))
  }

  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return
    e.stopPropagation()
    dragging.current = false
    onScrubEnd(calc(e.clientX, e.clientY))
  }

  const pct = duration > 0 ? Math.max(0, Math.min(100, (time / duration) * 100)) : 0
  const bufPct = duration > 0 ? Math.max(0, Math.min(100, (buffered / duration) * 100)) : 0

  return (
    <div
      ref={barRef}
      role="slider"
      aria-label="播放进度"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration || 0)}
      aria-valuenow={Math.round(time || 0)}
      tabIndex={0}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      className="relative flex h-9 cursor-pointer touch-none items-center select-none"
    >
      {/* 拖拽时的悬浮时间气泡 */}
      {scrubbing && (
        <div
          className="pointer-events-none absolute -top-9 -translate-x-1/2 rounded-lg border border-white/15 bg-[#191b22]/95 px-2.5 py-1 text-[12px] font-semibold tabular-nums text-white shadow-lg backdrop-blur-md"
          style={{ left: `clamp(32px, ${pct}%, calc(100% - 32px))` }}
        >
          {fmtTime(time)}
        </div>
      )}

      {/* 轨道 */}
      <div className={cn('relative w-full rounded-full bg-white/20 transition-[height] duration-150', scrubbing ? 'h-[6px]' : 'h-[3.5px]')}>
        <div className="absolute inset-y-0 left-0 rounded-full bg-white/30" style={{ width: `${bufPct}%` }} />
        <div className="absolute inset-y-0 left-0 rounded-full bg-[#e50914]" style={{ width: `${pct}%` }} />
        <span
          className={cn(
            'absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#f2f3f5] shadow-[0_1px_6px_rgba(0,0,0,.6)] transition-transform duration-150',
            scrubbing ? 'h-4 w-4 scale-100' : 'h-3 w-3 scale-100',
          )}
          style={{ left: `${pct}%` }}
        />
      </div>
    </div>
  )
}
