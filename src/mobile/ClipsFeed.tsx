import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import SwiperCore from 'swiper'
import { Swiper, SwiperSlide, type SwiperClass } from 'swiper/react'
import { Keyboard, Mousewheel } from 'swiper/modules'
import 'swiper/css'
import 'swiper/css/mousewheel'
import { ArrowLeft, ChevronDown, ChevronUp, FolderOpen, Play, VolumeX } from 'lucide-react'
import type { Movie } from '@/types'
import { cn } from '@/lib/utils'
import { Cover } from '@/components/Cover'
import { seekSecPerWidth, videoSrc } from './contract'
import { Meta, TextButton } from './ui'
import { fmtTime } from '@/lib/utils'

SwiperCore.use([Mousewheel, Keyboard])

/* =====================================================================
   短视频（抖音式）：从首页右上角进入的全屏模式，没有底栏、没有按钮栏。
   上下滑动吸附切换（手指 / 滚轮 / 键盘），只播当前这一条；默认循环播放，
   「自动连播」在「我的 → 设置」里开。片库可能有上百条，所以只在当前条
   前后各一条挂载视频元素，其余只放封面占位。（演示短片也是真实 MP4）
   ===================================================================== */

export type ClipsFeedProps = {
  movies: Movie[]
  /** 自动连播：当前条播完滑到下一条；关闭时每条循环 */
  autoNext: boolean
  onBack: () => void
  /** 进入短视频目录管理文件 */
  onManageFiles?: () => void
}

/** 下 40% 渐变遮罩 */
const SHADE = 'linear-gradient(180deg, rgba(0,0,0,0), rgba(0,0,0,.78))'
const BOTTOM = 'bottom-[calc(env(safe-area-inset-bottom)+24px)]'

/* 长按调进度（抖音式）：按住 0.4 秒出现进度条，按着左右滑改进度；松手后再留 1.5 秒，
   这段时间直接左右滑也能调；超时隐藏。一屏对应的秒数随片长自适应（短片 60 秒）。 */
const LONG_PRESS_MS = 400
const BAR_LINGER_MS = 1500
const MOVE_TOLERANCE = 8

export function ClipsFeed({ movies, autoNext, onBack, onManageFiles }: ClipsFeedProps) {
  const swiper = useRef<SwiperClass | null>(null)
  const [index, setIndex] = useState(0)
  // 连播时当前条播完滑下一条（到末尾用 rewind 回到第一条）；滑不动就原地重播
  const next = useCallback(() => swiper.current?.slideNext(300) ?? false, [])

  if (!movies.length) {
    return (
      <div className="fixed inset-0 z-50 grid place-items-center bg-m-page text-[15px] text-m-fg-2">
        <BackButton onBack={onBack} />
        {onManageFiles && <ManageButton onClick={onManageFiles} />}
        还没有短视频
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-m-page">
      <Swiper
        direction="vertical" slidesPerView={1} spaceBetween={0} speed={300} rewind
        resistanceRatio={0.85} threshold={20} longSwipesRatio={0.6}
        mousewheel={{ forceToAxis: true }} keyboard={{ enabled: true, onlyInViewport: true }}
        className="h-full w-full"
        onSwiper={(s) => { swiper.current = s; setIndex(s.realIndex) }}
        onSlideChange={(s) => setIndex(s.realIndex)}
      >
        {movies.map((m, i) => (
          <SwiperSlide key={m.id}>
            {/* 只在当前条前后各一条挂载视频，上百条也不卡 */}
            <Clip m={m} current={i === index} near={Math.abs(i - index) <= 1} autoNext={autoNext} onNext={next}
              lockScroll={(lock) => { const s = swiper.current; if (s) s.allowTouchMove = !lock }} />
          </SwiperSlide>
        ))}
      </Swiper>

      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-[2] h-28 bg-gradient-to-b from-black/60 to-transparent" />
      <BackButton onBack={onBack} />
      {onManageFiles && <ManageButton onClick={onManageFiles} />}
    </div>
  )
}

function ManageButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label="管理短视频文件"
      className="absolute right-3 top-[calc(env(safe-area-inset-top)+8px)] z-[3] inline-flex h-10 w-10 items-center justify-center rounded-full bg-black/35 text-m-fg ring-1 ring-white/10 backdrop-blur-md transition-transform active:scale-90 active:bg-black/50">
      <FolderOpen size={18} />
    </button>
  )
}

function BackButton({ onBack }: { onBack: () => void }) {
  return (
    <button type="button" onClick={onBack} aria-label="返回"
      className="absolute left-3 top-[calc(env(safe-area-inset-top)+8px)] z-[3] inline-flex h-10 w-10 items-center justify-center rounded-full bg-black/35 text-m-fg ring-1 ring-white/10 backdrop-blur-md transition-transform active:scale-90 active:bg-black/50">
      <ArrowLeft size={20} />
    </button>
  )
}

interface ClipProps {
  m: Movie
  current: boolean
  near: boolean
  autoNext: boolean
  onNext: () => boolean
  /** 调进度期间锁住上下翻页 */
  lockScroll: (lock: boolean) => void
}

/** 一条短视频：只有当前页播放。点一下暂停 / 继续（进度条露着时点一下是收起进度条）；长按出进度条，左右滑调进度 */
function Clip({ m, current, near, autoNext, onNext, lockScroll }: ClipProps) {
  const video = useRef<HTMLVideoElement>(null)
  const [ready, setReady] = useState(false)
  const [paused, setPaused] = useState(false)
  const [muted, setMuted] = useState(false)
  const [blocked, setBlocked] = useState(false)
  // 长按调进度
  const [barVisible, setBarVisible] = useState(false)
  const [barTime, setBarTime] = useState(0)
  const [dur, setDur] = useState(m.duration || 0)
  const pressTimer = useRef<number | undefined>(undefined)
  const barTimer = useRef<number | undefined>(undefined)
  const gesture = useRef({ x: 0, y: 0, startTime: 0, down: false, longPressed: false, pendingSeek: false })
  const wasPlayingRef = useRef(false)
  // 手势判断用 ref，React state 只负责显示（pointerdown 后紧接着的 pointermove 还没等到重渲染）
  const seekingRef = useRef(false)
  const barVisibleRef = useRef(false)
  barVisibleRef.current = barVisible
  const tryPlay = useCallback((v: HTMLVideoElement) => {
    v.muted = muted
    v.play().catch(() => {
      // 浏览器不让带声音自动播：先静音播，等用户点一下再开声音
      if (!muted) { setMuted(true); setBlocked(true); v.muted = true; v.play().catch(() => {}) }
    })
  }, [muted])

  useEffect(() => {
    if (!near) return
    const v = video.current
    if (!v) return
    v.loop = !autoNext
    if (current && !paused) tryPlay(v)
    else if (!v.paused) v.pause()
  }, [near, current, paused, autoNext, tryPlay])

  const clearBarTimer = () => window.clearTimeout(barTimer.current)
  // 进度条出现后，松手再留 3 秒；期间再滑会重新计时
  const linger = useCallback(() => {
    clearBarTimer()
    barTimer.current = window.setTimeout(() => { setBarVisible(false); lockScroll(false) }, BAR_LINGER_MS)
  }, [lockScroll])
  const beginSeek = (clientX: number) => {
    const v = video.current
    gesture.current.startTime = v ? v.currentTime : 0
    gesture.current.x = clientX
    wasPlayingRef.current = v ? !v.paused : true
    v?.pause()
    clearBarTimer()
    seekingRef.current = true; barVisibleRef.current = true
    setBarVisible(true); lockScroll(true)
  }
  const seekBy = (clientX: number) => {
    const v = video.current
    if (!v || !v.duration) return
    const dx = clientX - gesture.current.x
    const t = Math.max(0, Math.min(v.duration, gesture.current.startTime + (dx / window.innerWidth) * seekSecPerWidth(v.duration)))
    v.currentTime = t
    setBarTime(t); setDur(v.duration || dur)
  }
  const endSeek = (resume: boolean) => {
    seekingRef.current = false
    const v = video.current
    if (resume && v && wasPlayingRef.current && !paused) v.play().catch(() => {})
    linger()
  }
  const stop = (e: ReactPointerEvent) => { e.stopPropagation(); e.preventDefault() }

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return
    if (!current) return
    const g = gesture.current
    g.x = e.clientX; g.y = e.clientY; g.down = true; g.longPressed = false
    // 抓住指针：手指滑出画面也能收到 move / up
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* 忽略 */ }
    // 进度条已经露着：不用长按，但也要等手指真的横向动了才算调进度——原地松手仍然是一次点击（暂停 / 继续）
    if (barVisibleRef.current) { g.pendingSeek = true; return }
    window.clearTimeout(pressTimer.current)
    pressTimer.current = window.setTimeout(() => {
      if (!g.down) return
      g.longPressed = true
      beginSeek(g.x)
    }, LONG_PRESS_MS)
  }
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current
    if (seekingRef.current) { seekBy(e.clientX); stop(e); return }
    if (!g.down) return
    const dx = Math.abs(e.clientX - g.x), dy = Math.abs(e.clientY - g.y)
    // 手指上下动了：这是翻页，不是长按
    if (dy > MOVE_TOLERANCE && dy >= dx) { window.clearTimeout(pressTimer.current); g.down = false; g.pendingSeek = false; return }
    // 进度条露着 + 横向动了：进入调进度
    if (g.pendingSeek && dx > MOVE_TOLERANCE) { g.pendingSeek = false; beginSeek(g.x); seekBy(e.clientX); stop(e); return }
  }
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current
    window.clearTimeout(pressTimer.current)
    if (seekingRef.current) { endSeek(true); g.down = false; stop(e); return }
    const wasDown = g.down
    g.down = false; g.pendingSeek = false
    if (!(wasDown && !g.longPressed && Math.abs(e.clientX - g.x) < MOVE_TOLERANCE && Math.abs(e.clientY - g.y) < MOVE_TOLERANCE)) {
      if (wasDown && barVisibleRef.current) linger()
      return
    }
    // 进度条露着时点一下：收起进度条，不动播放（否则和暂停冲突）
    if (barVisibleRef.current) { clearBarTimer(); barVisibleRef.current = false; setBarVisible(false); lockScroll(false); return }
    // 短按一下：暂停 / 继续；如果是因为自动播放策略静了音，点一下开声音
    if (blocked) { setBlocked(false); setMuted(false); setPaused(false); return }
    setPaused((p) => !p)
  }
  const onTimeUpdate = () => {
    if (barVisibleRef.current && !seekingRef.current) {
      const v = video.current
      if (v) { setBarTime(v.currentTime); setDur(v.duration || dur) }
    }
  }
  // 切走或卸载时收掉计时器
  useEffect(() => () => { window.clearTimeout(pressTimer.current); window.clearTimeout(barTimer.current) }, [])
  useEffect(() => { if (!current) { seekingRef.current = false; barVisibleRef.current = false; setBarVisible(false) } }, [current])

  if (!near) {
    return <Cover movie={m} kind="tall" size="lg" className="h-full w-full" sub={null} />
  }

  return (
    <div className="relative h-full w-full select-none overflow-hidden bg-m-surface [-webkit-touch-callout:none]"
      style={{ touchAction: 'none' }} onContextMenu={(e) => e.preventDefault()}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
      onPointerCancel={() => { if (seekingRef.current) endSeek(false); gesture.current.down = false }}>
      {/* 加载首帧前只铺柔和暗色渐变底，不放居中大字，避免和中央暂停圆徽重影 */}
      {!ready && (
        <div
          aria-hidden
          className="absolute inset-0"
          style={{
            background: `radial-gradient(120% 100% at 20% 10%, ${m.colors?.[1] || '#242936'}66 0%, ${m.colors?.[0] || '#12151d'} 75%)`,
          }}
        />
      )}
      <video ref={video} src={videoSrc(m)} muted={muted} playsInline preload="auto" onTimeUpdate={onTimeUpdate}
        onLoadedData={() => setReady(true)}
        onEnded={() => { const v = video.current; if (autoNext && onNext()) return; v?.play().catch(() => {}) }}
        className={cn('absolute inset-0 h-full w-full object-cover transition-opacity duration-200', ready ? 'opacity-100' : 'opacity-0')} />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[40%]" style={{ background: SHADE }} />
      {/* 长按 / 滑动调进度时出现的进度条 */}
      <div aria-hidden data-seek-bar className={cn('absolute inset-x-0 z-[4] px-4 transition-opacity duration-200', barVisible ? 'opacity-100' : 'opacity-0')}
        style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 10px)' }}>
        <div className="flex h-6 items-center gap-3 text-[12px] tabular-nums text-white">
          <span className="min-w-11">{fmtTime(barTime)}</span>
          <div className="relative h-[3.5px] flex-1 rounded-full bg-white/20">
            <div className="absolute inset-y-0 left-0 rounded-full bg-m-accent" style={{ width: `${dur ? Math.min(100, (barTime / dur) * 100) : 0}%` }}>
              <span className="absolute -right-1.5 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full bg-m-fg shadow-[0_1px_6px_rgba(0,0,0,.6)]" />
            </div>
          </div>
          <span className="min-w-11 text-right">{fmtTime(dur)}</span>
        </div>
      </div>
      {/* 暂停中：深色磨砂玻璃圆徽 + 圆润居中播放键，与影院播放器统一 */}
      <div
        aria-hidden
        className={cn(
          'pointer-events-none absolute left-1/2 top-1/2 z-[2] inline-flex h-[68px] w-[68px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-[#f2f3f5] ring-1 ring-white/20 shadow-[0_12px_32px_rgba(0,0,0,.48)] backdrop-blur-md transition-all duration-150',
          paused ? 'scale-100 opacity-100' : 'scale-90 opacity-0',
        )}
      >
        <Play size={26} fill="currentColor" strokeWidth={1.6} strokeLinejoin="round" className="translate-x-0.5" />
      </div>
      {blocked && (
        <div className={cn('pointer-events-none absolute left-1/2 z-[2] inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/55 px-3.5 py-1.5 text-[12px] text-white backdrop-blur-sm', 'top-[calc(env(safe-area-inset-top)+64px)]')}>
          <VolumeX size={14} />点一下开启声音
        </div>
      )}
      <ClipInfo m={m} lifted={barVisible} />
    </div>
  )
}

/** 过滤服务端给本地硬盘文件填的通用占位说明 */
const PLACEHOLDER_DESC = '来自本地硬盘的影片'

/** 左下信息：片名 / 来源与真实类型 / 自定义简介（超过两行可展开） */
function ClipInfo({ m, lifted }: { m: Movie; lifted: boolean }) {
  const desc = useRef<HTMLParagraphElement>(null)
  const [open, setOpen] = useState(false)
  const [canExpand, setCanExpand] = useState(false)
  const text = m.desc && m.desc.trim() !== PLACEHOLDER_DESC ? m.desc.trim() : ''
  const tags = [
    m.author && m.author !== '其他' ? m.author : null,
    m.studio && m.studio !== '其他' ? m.studio : null,
    ...(m.genres || []).filter((g) => g && g !== '其他' && g !== m.studio && g !== m.author),
  ].filter(Boolean)

  // 「展开」只在简介真的被截断时出现
  useLayoutEffect(() => {
    setOpen(false)
    setCanExpand(false)
  }, [m.id])
  useLayoutEffect(() => {
    if (open || !text) return
    const el = desc.current
    if (el && el.scrollHeight > el.clientHeight + 1) setCanExpand(true)
  }, [open, text])

  return (
    <div className={cn('pointer-events-none absolute left-4 right-16 z-[2] text-m-fg transition-transform duration-200', BOTTOM, lifted && '-translate-y-9')}>
      <h2 className="line-clamp-2 text-[19px] font-semibold leading-[1.3]">{m.title}</h2>
      {tags.length > 0 && <Meta parts={tags} className="mt-1 text-[12px] tracking-[.01em] text-m-on-img" />}
      {text && (
        <p ref={desc} className={cn('mt-2 text-[13px] leading-[1.55] tracking-[.01em] text-m-on-img', !open && 'line-clamp-2')}>{text}</p>
      )}
      {text && canExpand && (
        <TextButton className="pointer-events-auto -ml-2 -mt-1 text-m-on-img" onClick={(e) => { e.stopPropagation(); setOpen(!open) }}>
          {open ? <>收起<ChevronUp size={16} /></> : <>展开<ChevronDown size={16} /></>}
        </TextButton>
      )}
    </div>
  )
}
