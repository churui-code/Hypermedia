import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { MediaPlayer, MediaProvider, Menu, useMediaPlayer, useMediaRemote, useMediaState, type MediaPlayerInstance, type MenuInstance } from '@vidstack/react'
import { DefaultVideoLayout, defaultLayoutIcons, type DefaultLayoutTranslations } from '@vidstack/react/player/layouts/default'
import '@vidstack/react/player/styles/default/theme.css'
import '@vidstack/react/player/styles/default/layouts/video.css'
import { ArrowLeft, Maximize, Minimize, Pause, Play } from 'lucide-react'
import type { Movie, ProgressItem } from '@/types'
import { seekSecPerWidth, videoSrc } from '@/mobile/contract'
import { cn, fmtTime } from '@/lib/utils'

/* =====================================================================
   通用播放器（PC / 移动端共用）：底层是 Vidstack，控制层用它的默认布局——
   进度条可拖动、控制层无操作 3 秒自动隐藏、点画面切换显示（不碰播放）、全屏时锁横屏，
   都不用自己写。这里只做三件事：顶栏放「返回 + 片名」、把设置齿轮换成直接的
   倍速菜单、把进度上报给外壳。演示影片现在也是真实 MP4，走同一条路。
   ===================================================================== */

export type PlayerVariant = 'mobile' | 'desktop'

export interface VideoPlayerProps {
  movie: Movie
  savedProgress?: ProgressItem
  variant: PlayerVariant
  onClose: () => void
  onProgress: (id: string, position: number, duration: number, title: string, completed: boolean) => void
}

/** 控制层的无障碍标签 / 提示文案（Vidstack 默认是英文） */
const ZH: DefaultLayoutTranslations = {
  'Announcements': '通知', 'Accessibility': '无障碍', 'AirPlay': '隔空播放', 'Audio': '音频', 'Auto': '自动',
  'Boost': '增强', 'Captions': '字幕', 'Caption Styles': '字幕样式', 'Captions look like this': '字幕显示成这样',
  'Chapters': '章节', 'Closed-Captions Off': '关闭字幕', 'Closed-Captions On': '开启字幕', 'Connected': '已连接',
  'Continue': '继续', 'Connecting': '连接中', 'Default': '默认', 'Disabled': '已禁用', 'Disconnected': '已断开',
  'Display Background': '显示背景', 'Download': '下载', 'Enter Fullscreen': '进入全屏', 'Enter PiP': '进入画中画',
  'Exit Fullscreen': '退出全屏', 'Exit PiP': '退出画中画', 'Font': '字体', 'Family': '字体', 'Fullscreen': '全屏',
  'Google Cast': '投射', 'Keyboard Animations': '键盘操作提示', 'LIVE': '直播', 'Loop': '循环', 'Mute': '静音',
  'Normal': '正常', 'Off': '关', 'Pause': '暂停', 'Play': '播放', 'Playback': '播放', 'PiP': '画中画',
  'Quality': '画质', 'Replay': '重播', 'Reset': '重置', 'Seek Backward': '后退', 'Seek Forward': '快进', 'Seek': '跳转',
  'Settings': '设置', 'Skip To Live': '回到直播', 'Speed': '倍速', 'Size': '大小', 'Color': '颜色', 'Opacity': '透明度',
  'Shadow': '阴影', 'Text': '文字', 'Text Background': '文字背景', 'Track': '轨道', 'Unmute': '取消静音', 'Volume': '音量',
}

const RATES = [0.75, 1, 1.25, 1.5, 2]
const REPORT_EVERY = 4000
/** 画面上横向拖拽是相对时间，一屏对应的秒数随片长自适应（见 seekSecPerWidth）；进度条上拖才是绝对位置 */
const SEEK_STEP = 10

/** 主题变量要用 `--video-*`：默认布局在 .vds-video-layout 上把 --media-brand 重定义为 var(--video-brand) */
const THEME: React.CSSProperties & Record<`--${string}`, string> = {
  '--video-brand': '#f2f3f5',
  '--video-font-family': 'inherit',
  '--video-controls-color': '#f2f3f5',
  '--video-border': '0',
  '--video-border-radius': '0',
}

function rateText(r: number) { return r.toFixed(2).replace(/0$/, '') }

export function VideoPlayer({ movie, savedProgress, variant, onClose, onProgress }: VideoPlayerProps) {
  const player = useRef<MediaPlayerInstance | null>(null)
  const lastReport = useRef(0)
  const resumed = useRef(false)
  const finished = useRef(false)
  const cache = useRef({ pos: 0, dur: 0 })
  // 回调里永远拿最新的 movie / onProgress / onClose，避免闭包过期
  const live = useRef({ movie, onProgress, onClose })
  live.current = { movie, onProgress, onClose }
  // 竖屏全屏时用 CSS 把整个播放器转成横屏（浏览器不支持方向锁定时的兜底）
  const [rotated, setRotated] = useState(false)
  useEffect(() => {
    const reset = () => { if (!document.fullscreenElement && !(document as unknown as { webkitFullscreenElement?: Element }).webkitFullscreenElement) setRotated(false) }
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
    try { await player.current?.enterFullscreen() } catch { return } // 浏览器拒绝全屏请求（如非用户手势）就什么都不做
    await new Promise((r) => setTimeout(r, 200))
    const doc = document as unknown as { fullscreenElement?: Element; webkitFullscreenElement?: Element }
    if (!doc.fullscreenElement && !doc.webkitFullscreenElement) return // iOS 原生视频全屏：系统自己转横屏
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
  const close = useCallback(() => { finish(); live.current.onClose() }, [finish])

  // 续播：provider 就绪后再设 currentTime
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

  // 卸载时上报最后一段进度
  useLayoutEffect(() => { finished.current = false; return () => finish() }, [finish])

  // Esc：移动端直接关闭；桌面端由外层 Dialog 处理
  useLayoutEffect(() => {
    if (variant !== 'mobile') return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) { e.preventDefault(); live.current.onClose() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [variant])

  const meta = [movie.year, movie.durationText, movie.resolution].filter(Boolean).join(' / ')

  return (
    <div className={cn('bg-black text-white', variant === 'mobile' ? 'fixed inset-0 z-[60]' : 'relative w-full')}>
        {/* 移动端：播放器铺满整屏，视频在中间 object-contain 自适应，控制层贴屏幕上下边；桌面端是 16:9 弹窗 */}
        <MediaPlayer
          ref={player} src={videoSrc(movie)} title={movie.title} autoPlay playsInline streamType="on-demand"
          controlsDelay={3000} fullscreenOrientation="landscape"
          onProviderChange={resume} onCanPlay={resume} onTimeUpdate={onTime} onPause={report} onEnded={report}
          style={rotated ? { ...THEME, ...ROTATED_STYLE } : THEME} className={variant === 'mobile' ? 'h-full w-full' : 'aspect-video w-full'}
        >
          <MediaProvider />
          {/* 画面层：横滑 = 相对时间拖拽，点一下 = 切换控制层，双击 = ±10 秒（关掉 Vidstack 自带的百分比滑动） */}
          <SeekSurface />
          <DefaultVideoLayout
            icons={defaultLayoutIcons} colorScheme="dark" translations={ZH} seekStep={SEEK_STEP} playbackRates={RATES} noGestures
            slots={{
              // 移动端在顶栏放返回；桌面端外层弹窗自带关闭叉，不重复
              topControlsGroupStart: variant === 'mobile' ? (
                <button type="button" onClick={close} aria-label="返回"
                  className="pointer-events-auto inline-flex h-11 w-11 items-center justify-center rounded-full text-white active:bg-white/10">
                  <ArrowLeft size={22} />
                </button>
              ) : undefined,
              topControlsGroupCenter: (
                <div className="min-w-0">
                  <div className="truncate text-[15px] font-semibold leading-[1.3] text-white">{movie.title}</div>
                  <div className="truncate text-[12px] leading-[1.5] tracking-[.01em] text-white/75">{meta}</div>
                </div>
              ),
              // 中央播放 / 暂停键：只在控制层可见时出现；控制层收起后中间留空，点画面一下就是唤回控制层
              centerControlsGroupCenter: <CenterButton />,
              // 全屏：自己接管，竖屏时转横屏
              fullscreenButton: <FsButton onEnter={enterFullscreen} onExit={exitFullscreen} />,
              // 把设置齿轮换成直接的倍速菜单：点一下弹出倍速列表
              settingsMenu: <SpeedMenu />,
            }}
          />
        </MediaPlayer>
      <SpeedMenuStyle />
    </div>
  )
}

/** CSS 横屏：整个播放器旋转 90° 铺满屏幕（宽高互换） */
const ROTATED_STYLE: CSSProperties = {
  position: 'fixed', top: 0, left: 0, width: '100vh', height: '100vw',
  transform: 'rotate(90deg) translateY(-100%)', transformOrigin: 'top left', zIndex: 100,
}

/** 全屏键：图标随全屏状态切换 */
function FsButton({ onEnter, onExit }: { onEnter: () => void; onExit: () => void }) {
  const fs = useMediaState('fullscreen')
  return (
    <button type="button" onClick={fs ? onExit : onEnter} aria-label={fs ? '退出全屏' : '全屏'}
      className="pointer-events-auto inline-flex h-11 w-11 items-center justify-center rounded-full text-white active:bg-white/10">
      {fs ? <Minimize size={22} /> : <Maximize size={22} />}
    </button>
  )
}

/** 中央播放 / 暂停键（72px）：暂停时是米白实心播放键，播放时是半透明暂停键；控制层隐藏时不出现 */
function CenterButton() {
  const remote = useMediaRemote()
  const paused = useMediaState('paused')
  const visible = useMediaState('controlsVisible')
  if (!visible) return null
  return paused ? (
    <button type="button" onClick={() => remote.play()} aria-label="播放"
      className="pointer-events-auto inline-flex h-[72px] w-[72px] items-center justify-center rounded-full bg-[#f2f3f5] text-[#0e0f12] shadow-lg transition-transform duration-150 active:scale-95">
      <Play size={28} fill="currentColor" className="translate-x-px" />
    </button>
  ) : (
    <button type="button" onClick={() => remote.pause()} aria-label="暂停"
      className="pointer-events-auto inline-flex h-[72px] w-[72px] items-center justify-center rounded-full border border-white/40 bg-black/40 text-white transition-transform duration-150 active:scale-95">
      <Pause size={28} fill="currentColor" />
    </button>
  )
}

/** 一屏宽换算成秒，取整显示 */
function fmtDelta(sec: number) { return `${Math.abs(Math.round(sec))} 秒` }

/**
 * 画面层手势：横向拖动按「相对时间」前进 / 后退（一屏 60 秒到 3 分钟，随片长自适应），拖的时候顶部提示快进 / 后退多少秒；
 * 单击切换控制层；双击左半边后退 10 秒、右半边快进 10 秒。
 */
function SeekSurface() {
  const player = useMediaPlayer()
  const remote = useMediaRemote()
  const controlsVisible = useMediaState('controlsVisible')
  const [hint, setHint] = useState<{ text: string; sub: string } | null>(null)
  const g = useRef({ x: 0, y: 0, start: 0, down: false, dragging: false, lastApply: 0, lastTap: 0, tapTimer: 0, hideAt: 0 })
  const hintTimer = useRef(0)

  const showHint = (text: string, sub: string, ms = 900) => {
    window.clearTimeout(hintTimer.current)
    setHint({ text, sub })
    hintTimer.current = window.setTimeout(() => setHint(null), ms)
  }
  const clamp = (t: number) => Math.max(0, Math.min(player?.duration || Infinity, t))

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = g.current
    s.x = e.clientX; s.y = e.clientY; s.start = player?.currentTime || 0; s.down = true; s.dragging = false; s.lastApply = 0
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* 忽略 */ }
  }
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = g.current
    if (!s.down || !player) return
    const dx = e.clientX - s.x, dy = e.clientY - s.y
    if (!s.dragging) {
      if (Math.abs(dx) < 12 || Math.abs(dy) > Math.abs(dx)) return
      s.dragging = true
      remote.pauseControls()
    }
    e.preventDefault()
    const perWidth = seekSecPerWidth(player.duration)
    const target = clamp(s.start + (dx / e.currentTarget.clientWidth) * perWidth)
    // 拖动中节流地应用，松手再落到最终位置
    const now = performance.now()
    if (now - s.lastApply > 120) { s.lastApply = now; player.currentTime = target }
    showHint(target >= s.start ? `快进 ${fmtDelta(target - s.start)}` : `后退 ${fmtDelta(s.start - target)}`, fmtTime(target), 120000)
  }
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = g.current
    if (!s.down) return
    s.down = false
    if (s.dragging || !player) {
      if (player) {
        const dx = e.clientX - s.x
        player.currentTime = clamp(s.start + (dx / e.currentTarget.clientWidth) * seekSecPerWidth(player.duration))
        remote.resumeControls()
      }
      s.dragging = false
      window.clearTimeout(hintTimer.current)
      hintTimer.current = window.setTimeout(() => setHint(null), 900)
      return
    }
    // 单击 / 双击：等 300ms 判断是不是双击
    const now = performance.now()
    if (now - s.lastTap < 300) {
      window.clearTimeout(s.tapTimer)
      s.lastTap = 0
      const r = e.currentTarget.getBoundingClientRect()
      const forward = e.clientX - r.left > r.width / 2
      remote.seek(player.currentTime + (forward ? SEEK_STEP : -SEEK_STEP))
      showHint(forward ? `快进 ${SEEK_STEP} 秒` : `后退 ${SEEK_STEP} 秒`, fmtTime(player.currentTime + (forward ? SEEK_STEP : -SEEK_STEP)))
    } else {
      s.lastTap = now
      s.tapTimer = window.setTimeout(() => {
        if (s.lastTap !== now) return
        s.lastTap = 0
        // 单击画面 = 收起 / 唤回控制层（不碰播放）。暂停态下 resumeControls 不会把控制层叫回来，直接 show
        if (controlsVisible) player?.controls.hide(0); else player?.controls.show(0)
      }, 300)
    }
  }

  return (
    <>
      <div className="absolute inset-0 z-[1] touch-none select-none" onPointerDown={onPointerDown} onPointerMove={onPointerMove}
        onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onContextMenu={(e) => e.preventDefault()} />
      {hint && <SeekHint {...hint} />}
    </>
  )
}

/** 顶部提示：快进 / 后退多少秒 + 目标时间 */
function SeekHint({ text, sub }: { text: string; sub: string }) {
  return (
    <div className="pointer-events-none absolute left-1/2 top-[16%] z-[2] -translate-x-1/2 rounded-full bg-black/60 px-4 py-2 text-center text-white">
      <div className="text-[14px] font-semibold leading-[1.3]">{text}</div>
      <div className="text-[12px] tabular-nums leading-[1.4] text-white/70">{sub}</div>
    </div>
  )
}

/** 倍速菜单：按钮显示当前倍速，点开是 0.75 / 1 / 1.25 / 1.5 / 2 列表 */
function SpeedMenu() {
  const player = useMediaPlayer()
  const rate = useMediaState('playbackRate')
  const menu = useRef<MenuInstance | null>(null)
  return (
    // 默认布局把 .vds-menu 设成 display:contents，菜单的定位交给这层包裹
    <span className="relative inline-flex">
    <Menu.Root ref={menu} className="vds-menu speed-menu">
      <Menu.Button className="speed-menu-btn" aria-label={`倍速，当前 ${rateText(rate)} 倍`}>
        {rateText(rate)}<span className="text-[0.8em] opacity-70">×</span>
      </Menu.Button>
      <Menu.Items className="speed-menu-items" placement="top">
        <Menu.RadioGroup value={String(rate)} onChange={(v) => { if (player) player.playbackRate = Number(v); menu.current?.close() }}>
          {RATES.map((r) => (
            <Menu.Radio key={r} value={String(r)} className="speed-menu-item" data-on={r === rate ? '' : undefined}>
              {rateText(r)}×
            </Menu.Radio>
          ))}
        </Menu.RadioGroup>
      </Menu.Items>
    </Menu.Root>
    </span>
  )
}

/** 菜单的样式：从按钮上方弹出，米白高亮当前项（红色不出现在这里） */
function SpeedMenuStyle() {
  return (
    <style>{`
      /* 小布局自带的中央播放键：播放时点它会变成暂停，和「点画面 = 收起控制层」冲突，换成只在暂停时出现的 CenterPlay */
      [data-media-player] .vds-play-button { display: none; }
      /* 铺满整屏时视频保持比例居中（上下或左右留黑） */
      [data-media-player] video, [data-media-player] .vds-provider { object-fit: contain; }
      .speed-menu-btn { display: inline-flex; align-items: center; height: 44px; min-width: 48px; justify-content: center; padding: 0 8px; border-radius: 999px; font-size: 13px; font-weight: 600; letter-spacing: .01em; color: #f2f3f5; font-variant-numeric: tabular-nums; }
      .speed-menu-btn:active { background: rgba(255,255,255,.12); }
      .speed-menu-items { position: absolute; right: 0; bottom: calc(100% + 8px); min-width: 92px; padding: 6px; border-radius: 14px; background: rgba(32,34,42,.96); border: 1px solid rgba(255,255,255,.1); box-shadow: 0 12px 32px rgba(0,0,0,.45); }
      .speed-menu-item { display: flex; align-items: center; justify-content: center; height: 44px; border-radius: 10px; font-size: 15px; font-weight: 500; color: #aeb1ba; }
      .speed-menu-item[data-on] { background: #f2f3f5; color: #0e0f12; font-weight: 600; }
      .speed-menu-item[data-focus] { background: rgba(255,255,255,.12); color: #f2f3f5; }
    `}</style>
  )
}
