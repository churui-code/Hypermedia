import { useEffect, useRef, useState } from 'react'
import { animate, motion, useMotionValue, useReducedMotion, useTransform, type MotionValue } from 'motion/react'
import { Play, Shuffle } from 'lucide-react'
import type { Movie, ProgressMap } from '@/types'
import { cn } from '@/lib/utils'
import { Cover } from '@/components/Cover'
import { PreviewVideo, previewStart } from './PreviewVideo'
import { hasProgress, metaParts, progressPct } from '@/mobile/contract'
import { Meta, Pill } from '@/mobile/ui'

/* =====================================================================
   抽卡牌堆（方向 C）
   同时挂 3 张（顶张可拖）+ 正在飞出的 1 张。每张按「绝对序号」做 key，
   推进序号时旧元素留在原位做动画，不会被 React 重建，motion value 得以延续。
   ===================================================================== */

export interface DeckProps {
  cards: Movie[]
  progress: ProgressMap
  size?: 'md' | 'lg'
  loading?: boolean
  onPlay: (m: Movie) => void
  onDetail: (m: Movie) => void
  className?: string
  /** 顶张卡片用真实影片片段当画面 */
  preview?: boolean
}

type Slot = 0 | 1 | 2 | 3
/** 当前槽位；-1 = 正在飞出 */
type Pos = Slot | -1

/** 各槽位的 y / 缩放 / 透明度：0 顶张，1、2 在后面，3 是新牌进入前的起点 */
const POS: ReadonlyArray<{ y: number; s: number; o: number }> = [
  { y: 0, s: 1, o: 1 },
  { y: -10, s: 0.94, o: 0.6 },
  { y: -20, s: 0.88, o: 0.3 },
  { y: -28, s: 0.82, o: 0 },
]
const Z: Record<Pos, number> = { '-1': 40, 0: 30, 1: 20, 2: 10, 3: 0 }

const BOX = { md: 'h-[calc(min(400px,54dvh)+20px)]', lg: 'h-[calc(min(427px,56dvh)+20px)]' } as const
/** 水平居中靠 inset-x-0 mx-auto，不占用 transform（transform 归 motion 管），兼容小屏 / 矮屏自适应 */
const CARD = {
  md: 'h-[min(400px,54dvh)] w-[min(300px,calc(100vw-48px))]',
  lg: 'h-[min(427px,56dvh)] w-[min(320px,calc(100vw-48px))]',
} as const

const EASE: [number, number, number, number] = [0.2, 0, 0, 1]
const TWEEN = { duration: 0.22, ease: EASE }
const SPRING = { type: 'spring', stiffness: 480, damping: 32 } as const
/** 保护范围：松手时水平位移不超过它就弹回原位，超过才飞出。只看位移不看速度——motion 给的速度是 px/s，早先按 px/ms 的数值比较，等于没有阈值 */
const SWIPE_X = 120
/** 飞出动画时长 + 一点余量，之后才卸载那张牌 */
const FLIGHT = 280
const SHADE = 'linear-gradient(180deg, rgba(14,15,18,0), rgba(14,15,18,.66) 48%, rgba(14,15,18,.95))'

interface StackCardProps {
  m: Movie
  /** 顶张卡片用真实影片片段当画面（静音循环预览） */
  preview: boolean
  /** 挂载时所在的槽位（动画起点） */
  from: Slot
  pos: Pos
  /** 飞出方向，pos === -1 时有效 */
  dir: 1 | -1
  size: 'md' | 'lg'
  eager: boolean
  reduced: boolean | null
  /** 底边进度条宽度 %，null = 不显示 */
  bar: number | null
  onOpen: (m: Movie) => void
  onSwipe: (dir: 1 | -1) => void
}

function StackCard({ m, preview, from, pos, dir, size, eager, reduced, bar, onOpen, onSwipe }: StackCardProps) {
  const videoTop = preview && pos === 0 && m.playable && m.format.toLowerCase() !== 'mkv'
  const x = useMotionValue(0)
  const rotate = useMotionValue(0)
  const y = useMotionValue(POS[from].y)
  const scale = useMotionValue(POS[from].s)
  const opacity = useMotionValue(POS[from].o)
  // 横滑超过 36px 时浮现轻量的「换一部」状态提示，松手触发阈值时达到满不透明度
  const swipeHintOpacity = useTransform(x, [-SWIPE_X, -36, 0, 36, SWIPE_X], [1, 0, 0, 0, 1])
  const dragEndAt = useRef(0)
  const top = pos === 0

  const move = (v: MotionValue<number>, to: number) => animate(v, to, reduced ? { duration: 0 } : TWEEN)

  // 槽位变化：要么沿方向飞出，要么滑到新槽位
  useEffect(() => {
    if (pos === -1) {
      move(x, dir * 480)
      move(rotate, dir * 8)
      move(opacity, 0)
    } else {
      move(y, POS[pos].y)
      move(scale, POS[pos].s)
      move(opacity, POS[pos].o)
    }
  }, [pos, dir])

  const onDrag = () => {
    const v = x.get()
    rotate.set(v * 0.028)
    opacity.set(1 - Math.min(Math.abs(v) / 560, 0.4))
  }
  const onDragEnd = () => {
    dragEndAt.current = Date.now()
    const xv = x.get()
    if (Math.abs(xv) > SWIPE_X) onSwipe(xv < 0 ? -1 : 1)
    else if (reduced) {
      x.set(0); rotate.set(0); opacity.set(1)
    } else {
      animate(x, 0, SPRING); animate(rotate, 0, SPRING); animate(opacity, 1, SPRING)
    }
  }
  const onClick = () => {
    // 拖动后 300ms 内浏览器还会补一次 click，忽略
    if (!top || Date.now() - dragEndAt.current < 300) return
    onOpen(m)
  }

  return (
    <motion.button type="button" aria-label={m.title} aria-hidden={!top} disabled={!top}
      drag="x" dragListener={top} dragMomentum={false} onDrag={onDrag} onDragEnd={onDragEnd} onClick={onClick}
      style={{ x, y, rotate, scale, opacity, originX: 0.5, originY: 0, zIndex: Z[pos], pointerEvents: top ? 'auto' : 'none' }}
      className={cn('absolute inset-x-0 top-5 mx-auto block overflow-hidden rounded-[18px] bg-m-surface p-0 text-left text-m-fg shadow-[0_14px_34px_rgba(0,0,0,.42)] will-change-transform', CARD[size])}>
      {videoTop
        ? <PreviewVideo movie={m} mode="clip" startAt={previewStart(m)} active className="absolute inset-0" kind="tall" size="lg" />
        : <Cover movie={m} kind="tall" size="lg" className="absolute inset-0" eager={eager}
            sub={[m.studio, m.durationText].filter(Boolean).join(' / ') || null} />}
      {top && (
        <motion.span aria-hidden style={{ opacity: swipeHintOpacity }}
          className="pointer-events-none absolute left-1/2 top-4 z-10 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/65 px-3.5 py-1.5 text-[13px] font-medium text-m-fg backdrop-blur-md">
          <Shuffle size={14} />换一部
        </motion.span>
      )}
      {(m.tall || videoTop) && (
        <>
          <span aria-hidden className="absolute inset-x-0 bottom-0 h-[60%]" style={{ background: SHADE }} />
          <span className="absolute inset-x-0 bottom-0 block px-[18px] pb-5 pt-4">
            <span className="line-clamp-2 block text-[22px] font-semibold leading-[1.3]">{m.title}</span>
            <Meta parts={metaParts(m)} className="mt-1.5 block text-[12px] tracking-[.01em] text-m-on-img" />
          </span>
        </>
      )}
      {bar != null && (
        <span aria-hidden className="absolute bottom-0 left-0 h-[3px] bg-m-accent" style={{ width: `${bar}%` }} />
      )}
    </motion.button>
  )
}

export function Deck({ cards, progress, size = 'md', loading = false, onPlay, onDetail, className, preview = false }: DeckProps) {
  const reduced = useReducedMotion()
  const [seen, setSeen] = useState(cards)
  /** gen：牌堆代号，cards 变化时 +1 让所有牌重新挂载；i：顶张的绝对序号；floor：仍挂载的最小序号，小于 i 说明有一张正在飞出 */
  const [st, setSt] = useState({ gen: 0, i: 0, floor: 0 })
  const { gen, i, floor } = st
  const [dir, setDir] = useState<1 | -1>(1)
  const timer = useRef<number | undefined>(undefined)

  // cards 引用变化：整堆重置到第 0 张
  if (seen !== cards) {
    setSeen(cards); setSt((s) => ({ gen: s.gen + 1, i: 0, floor: 0 }))
  }

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const n = cards.length
  const at = (p: number): Movie | null => (n ? cards[p % n] : null)
  const top = at(i)

  const advance = (d: 1 | -1) => {
    if (!n || i !== floor) return // 上一张还在飞
    setDir(d)
    setSt((s) => ({ ...s, floor: s.i, i: s.i + 1 }))
    // 飞完再卸载那张牌；期间若牌堆已被重置（floor 不再小于 i）则不动
    timer.current = window.setTimeout(
      () => setSt((s) => (s.floor < s.i ? { ...s, floor: s.i } : s)),
      reduced ? 0 : FLIGHT,
    )
  }

  const mounted: Array<{ key: string; m: Movie; pos: Pos; from: Slot }> = []
  if (n) {
    const entering = floor < i
    for (let p = floor; p <= i + 2; p++) {
      const pos: Pos = p < i ? -1 : (p - i) as Slot
      const from: Slot = entering && p === i + 2 ? 3 : pos === -1 ? 0 : pos
      mounted.push({ key: `${gen}:${p}`, m: cards[p % n], pos, from })
    }
  }

  return (
    <div className={cn('mt-3', className)}>
      <div className={cn('relative', BOX[size])}>
        {loading ? (
          <div className={cn('absolute inset-x-0 top-5 mx-auto animate-pulse rounded-[18px] bg-m-surface', CARD[size])} />
        ) : n === 0 ? (
          <div className="absolute inset-x-4 bottom-0 top-5 flex items-center justify-center rounded-[18px] bg-m-surface">
            <p className="px-6 text-center text-[15px] leading-[1.5] text-m-fg-2">这里还没有能抽的影片</p>
          </div>
        ) : mounted.map(({ key: k, m, pos, from }) => {
          const prog = progress[m.id]
          return (
            <StackCard key={k} m={m} preview={preview} pos={pos} from={from} dir={dir} size={size}
              eager={pos === 0 || pos === 1}
              bar={hasProgress(prog, m.duration) && prog ? progressPct(prog) : null}
              reduced={reduced} onOpen={onDetail} onSwipe={advance} />
          )
        })}
      </div>
      <div className="mt-3.5 flex gap-3 px-4">
        <Pill variant="glass" className="flex-1" disabled={loading || !n} onClick={() => advance(-1)}>
          <Shuffle size={20} />换一部
        </Pill>
        <Pill variant="solid" className="flex-1" disabled={loading || !n} onClick={() => top && onPlay(top)}>
          <Play size={20} fill="currentColor" />就看这部
        </Pill>
      </div>
    </div>
  )
}
