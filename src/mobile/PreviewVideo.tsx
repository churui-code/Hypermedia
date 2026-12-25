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
  /** 底下不铺排版封面，只留底色（片库的小方格里字放不下） */
  noCover?: boolean
}

/** 每部片固定的预览起点：50%–70% 之间，按 id 散开，避免所有片都从同一比例开始 */
export function previewStart(movie: Movie): number {
  let h = 0
  for (const ch of movie.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return 0.5 + (h % 21) / 100
}

/* =====================================================================
   关键帧提取队列 + 内存缩略图缓存（mode === 'frame'）：
   同时最多只跑 2 路离屏 <video> 抽帧，抽完画到小尺寸 canvas 转 JPEG DataURL
   后立刻销毁 <video> 释放 HTTP 连接与硬件解码器，彻底避免片库多卡片挤爆
   浏览器 6 并发连接上限导致点播放卡死。
   ===================================================================== */

const MAX_CONCURRENT_FRAMES = 2
const MAX_FRAME_CACHE = 160
const FRAME_TIMEOUT_MS = 6000
const frameCache = new Map<string, string>()

type FrameJob = {
  key: string
  src: string
  at: number
  cancelled: boolean
  resolve: (url: string | null) => void
}
const frameQueue: FrameJob[] = []
let activeJobs = 0

function setCachedFrame(key: string, dataUrl: string) {
  if (frameCache.size >= MAX_FRAME_CACHE) {
    const oldest = frameCache.keys().next().value
    if (oldest !== undefined) frameCache.delete(oldest)
  }
  frameCache.set(key, dataUrl)
}

function pumpQueue() {
  while (activeJobs < MAX_CONCURRENT_FRAMES && frameQueue.length > 0) {
    const job = frameQueue.shift()!
    if (job.cancelled) continue
    const hit = frameCache.get(job.key)
    if (hit) { job.resolve(hit); continue }
    activeJobs++
    extractSingleFrame(job.src, job.at)
      .then((url) => {
        if (url) setCachedFrame(job.key, url)
        if (!job.cancelled) job.resolve(url)
      })
      .finally(() => {
        activeJobs--
        pumpQueue()
      })
  }
}

function enqueueFrame(key: string, src: string, at: number, onDone: (url: string | null) => void): () => void {
  const hit = frameCache.get(key)
  if (hit) {
    onDone(hit)
    return () => {}
  }
  const job: FrameJob = { key, src, at, cancelled: false, resolve: onDone }
  frameQueue.push(job)
  pumpQueue()
  return () => { job.cancelled = true }
}

function extractSingleFrame(src: string, at: number): Promise<string | null> {
  return new Promise((resolve) => {
    const v = document.createElement('video')
    v.muted = true
    v.playsInline = true
    v.preload = 'metadata'

    let settled = false
    const finish = (result: string | null) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      v.onloadedmetadata = null
      v.onloadeddata = null
      v.onseeked = null
      v.onerror = null
      // 显式清空 src 并触发 load，立即中断 HTTP Range 连接并释放解码器
      try {
        v.pause()
        v.removeAttribute('src')
        v.load()
      } catch { /* 忽略 */ }
      resolve(result)
    }

    const timer = window.setTimeout(() => finish(null), FRAME_TIMEOUT_MS)

    const capture = () => {
      try {
        const vw = v.videoWidth
        const vh = v.videoHeight
        if (!vw || !vh) { finish(null); return }
        const maxW = 360
        const scale = vw > maxW ? maxW / vw : 1
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(vw * scale))
        canvas.height = Math.max(1, Math.round(vh * scale))
        const ctx = canvas.getContext('2d')
        if (!ctx) { finish(null); return }
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height)
        finish(canvas.toDataURL('image/jpeg', 0.76))
      } catch {
        finish(null)
      }
    }

    v.onerror = () => finish(null)
    v.onloadedmetadata = () => {
      const target = v.duration && isFinite(v.duration)
        ? Math.max(0, Math.min(at, Math.max(0, v.duration - 0.1)))
        : 0
      if (target <= 0.05) {
        if (v.readyState >= 2) capture()
        else v.onloadeddata = capture
      } else {
        v.onseeked = capture
        try { v.currentTime = target } catch { capture() }
      }
    }

    v.src = src
    v.load()
  })
}

/**
 * 卡片画面：底层是静态封面（没图就是排版封面），active 时呈现真实影片画面——
 * - frame 模式：优先直出服务端 SSD 缓存封面（movie.thumbUrl，零浏览器 4K 抽帧）；未装 ffmpeg 或加载失败时自动回退到 2 并发抽帧队列；
 * - clip 模式：优先播放服务端轻量 720p 静音短片（movie.previewUrl，约 400KB）；不可用时回退原片静音循环预览，失活或卸载时立即释放连接。
 */
export function PreviewVideo({ movie, mode, startAt = 0, at = 0, active, kind = 'still', size = 'md', className, objectPosition, noCover = false }: PreviewVideoProps) {
  const [serverThumbFailed, setServerThumbFailed] = useState(false)
  const [serverPreviewFailed, setServerPreviewFailed] = useState(false)
  useEffect(() => {
    setServerThumbFailed(false)
    setServerPreviewFailed(false)
  }, [movie.id, movie.thumbUrl, movie.previewUrl])

  const useServerThumb = mode === 'frame' && active && !!movie.thumbUrl && !serverThumbFailed
  const useServerPreview = mode === 'clip' && active && !!movie.previewUrl && !serverPreviewFailed

  // 仅浏览器原生格式（非 HLS 转流）才走离屏 <video> 抽帧；非原生格式装有 ffmpeg 时走服务端封面/短片
  const canBrowserExtract = active && movie.playable && !movie.transcode && movie.format.toLowerCase() !== 'mkv'
  const canClipPlay = active && (useServerPreview || canBrowserExtract)
  const frameKey = `${movie.id}@${Math.round(at)}`
  const [frameUrl, setFrameUrl] = useState<string | null>(() => (mode === 'frame' ? frameCache.get(frameKey) || null : null))

  // frame 模式：服务端封面不可用时才走浏览器抽帧队列
  useEffect(() => {
    if (mode !== 'frame' || useServerThumb) return
    const cached = frameCache.get(frameKey) || null
    setFrameUrl(cached)
    if (!canBrowserExtract || cached) return
    return enqueueFrame(frameKey, videoSrc(movie), at, (url) => {
      if (url) setFrameUrl(url)
    })
  }, [mode, useServerThumb, frameKey, canBrowserExtract, movie, at])

  // clip 模式：内联静音循环视频（优先轻量服务端短片，失败回退原片）
  const ref = useRef<HTMLVideoElement>(null)
  const [clipReady, setClipReady] = useState(false)
  const clipSrc = useServerPreview ? (movie.previewUrl as string) : videoSrc(movie)
  useEffect(() => {
    if (mode !== 'clip') return
    const v = ref.current
    if (!v) return
    if (canClipPlay) {
      setClipReady(false)
      v.muted = true
      const seek = () => {
        if (!useServerPreview && v.duration && isFinite(v.duration)) {
          try { v.currentTime = startAt * v.duration } catch { /* 忽略 */ }
        }
        v.play().catch(() => { /* 浏览器不让播就保持静态封面 */ })
      }
      if (v.readyState >= 1) seek()
      else {
        v.addEventListener('loadedmetadata', seek, { once: true })
        v.load()
      }
    } else {
      try {
        v.pause()
        v.removeAttribute('src')
        v.load()
      } catch { /* 忽略 */ }
      setClipReady(false)
    }
    return () => {
      try {
        v.pause()
        v.removeAttribute('src')
        v.load()
      } catch { /* 忽略 */ }
    }
  }, [mode, canClipPlay, useServerPreview, startAt, movie.id, clipSrc])

  // 若有服务端封面（即使是 MKV 也能由 ffmpeg 抽封面）依然允许渲染图片
  if (!movie.playable && !useServerThumb) {
    return noCover
      ? <span className={cn('block overflow-hidden bg-m-surface', className)} />
      : <Cover movie={movie} kind={kind} size={size} className={className} />
  }

  return (
    <span className={cn('relative block overflow-hidden bg-m-surface', className)}>
      {!noCover && <Cover movie={movie} kind={kind} size={size} className="absolute inset-0" />}
      {mode === 'frame' ? (
        useServerThumb ? (
          <img
            src={movie.thumbUrl as string}
            alt=""
            aria-hidden
            loading="lazy"
            draggable={false}
            onError={() => setServerThumbFailed(true)}
            className="absolute inset-0 h-full w-full object-cover"
            style={{ objectPosition: objectPosition || 'center' }}
          />
        ) : frameUrl ? (
          <img
            src={frameUrl}
            alt=""
            aria-hidden
            draggable={false}
            className="absolute inset-0 h-full w-full object-cover"
            style={{ objectPosition: objectPosition || 'center' }}
          />
        ) : null
      ) : (
        <video
          ref={ref}
          src={canClipPlay ? clipSrc : undefined}
          muted playsInline loop preload="none" disablePictureInPicture
          onLoadedData={() => setClipReady(true)}
          onSeeked={() => setClipReady(true)}
          onError={() => { if (useServerPreview) setServerPreviewFailed(true) }}
          aria-hidden
          className={cn('absolute inset-0 h-full w-full object-cover transition-opacity duration-300', clipReady ? 'opacity-100' : 'opacity-0')}
          style={{ objectPosition: objectPosition || 'center' }}
        />
      )}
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
