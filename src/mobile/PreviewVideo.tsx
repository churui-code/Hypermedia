import { useEffect, useRef, useState } from 'react'
import type { Movie } from '@/types'
import { cn } from '@/lib/utils'
import { Cover, type CoverKind, type CoverSize } from '@/components/Cover'
import { videoSrc } from '@/mobile/contract'

export interface PreviewVideoProps {
  movie: Movie
  /** 为 true 时才加载（可见时） */
  active: boolean
  /** clip：从 startAt（全片时长的比例）开始静音循环播放；frame：只渲染 at（秒）那一帧当封面，不播放 */
  mode: 'clip' | 'frame'
  startAt?: number
  at?: number
  kind?: CoverKind
  size?: CoverSize
  className?: string
  /** 视频画面的裁切位置 */
  objectPosition?: string
}

/** 每部片固定的预览起点：50%–70% 之间，按 id 散开，避免所有片都从同一比例开始 */
export function previewStart(movie: Movie): number {
  let h = 0
  for (const ch of movie.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return 0.5 + (h % 21) / 100
}

/**
 * 卡片画面：底层是静态封面（没图就是排版封面），active 时在上面铺一个内联视频——
 * clip 模式静音循环播放片段，frame 模式只 seek 到某一帧停住当封面。
 * 画面就绪前视频是透明的，不会闪黑。只能播的格式才加载。
 */
export function PreviewVideo({ movie, mode, startAt = 0, at = 0, active, kind = 'still', size = 'md', className, objectPosition }: PreviewVideoProps) {
  const ref = useRef<HTMLVideoElement>(null)
  const [ready, setReady] = useState(false)
  const canPreview = active && movie.playable && movie.format.toLowerCase() !== 'mkv'

  useEffect(() => {
    const v = ref.current
    if (!v) return
    if (canPreview) {
      v.muted = true
      const seek = () => {
        if (v.duration && isFinite(v.duration)) {
          try { v.currentTime = mode === 'frame' ? Math.min(at, v.duration - 0.1) : startAt * v.duration } catch { /* 忽略 */ }
        }
        if (mode === 'frame') v.pause()
        else v.play().catch(() => { /* 浏览器不让播就保持静态封面 */ })
      }
      // preload=none 时光设 src 不会拉元数据，要显式 load()
      if (v.readyState >= 1) seek()
      else {
        v.addEventListener('loadedmetadata', seek, { once: true })
        v.load()
      }
    } else if (!v.paused) {
      v.pause()
    }
  }, [canPreview, mode, startAt, at, movie.id])

  if (!movie.playable) return <Cover movie={movie} kind={kind} size={size} className={className} />

  return (
    <span className={cn('relative block overflow-hidden bg-m-surface', className)}>
      <Cover movie={movie} kind={kind} size={size} className="absolute inset-0" />
      <video
        ref={ref}
        src={canPreview ? videoSrc(movie) : undefined}
        muted playsInline loop={mode === 'clip'} preload="none" disablePictureInPicture
        onLoadedData={() => setReady(true)} onSeeked={() => setReady(true)}
        aria-hidden
        className={cn('absolute inset-0 h-full w-full object-cover transition-opacity duration-300', ready ? 'opacity-100' : 'opacity-0')}
        style={{ objectPosition: objectPosition || 'center' }}
      />
    </span>
  )
}

/** 元素进入视口（≥ 60%）时为 true */
export function useInView<T extends Element>(threshold = 0.6): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null)
  const [inView, setInView] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((entries) => { for (const e of entries) setInView(e.isIntersecting) }, { threshold })
    io.observe(el)
    return () => io.disconnect()
  }, [threshold])
  return [ref, inView]
}
