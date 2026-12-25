import type { ReactNode } from 'react'
import type { Movie } from '@/types'
import { cn } from '@/lib/utils'

export type CoverKind = 'poster' | 'still' | 'tall'
export type CoverSize = 'sm' | 'md' | 'lg'

const BG: [number, number, number] = [14, 15, 18]
function hexRgb(c: string): [number, number, number] {
  const m = c.replace('#', '')
  return [parseInt(m.slice(0, 2), 16) || 0, parseInt(m.slice(2, 4), 16) || 0, parseInt(m.slice(4, 6), 16) || 0]
}
/** 把片子的主色往背景色压一压，做安静的渐变底 */
function mix(hex: string, t: number): string {
  const a = hexRgb(hex)
  return `rgb(${Math.round(a[0] * (1 - t) + BG[0] * t)},${Math.round(a[1] * (1 - t) + BG[1] * t)},${Math.round(a[2] * (1 - t) + BG[2] * t)})`
}

const SIZE: Record<CoverSize, { title: string; pad: string }> = {
  sm: { title: 'text-[17px] leading-[1.3]', pad: 'px-3' },
  md: { title: 'text-[17px] leading-[1.3]', pad: 'px-4' },
  lg: { title: 'text-2xl leading-[1.3]', pad: 'px-5' },
}

export interface CoverProps {
  movie: Movie
  /** 画面种类：有对应图片字段就用图，否则用无封面方案 */
  kind?: CoverKind
  size?: CoverSize
  /** 无封面时标题下面的小字，默认年份；传 null 不显示 */
  sub?: ReactNode
  className?: string
  imgClassName?: string
  eager?: boolean
}

/**
 * 影片画面：有封面用图片，没封面用「两主色渐变 + 居中片名」的排版封面。
 * 外层由调用方给尺寸（如 aspect-[2/3] w-[104px]），这里负责填满。
 */
export function Cover({ movie, kind = 'still', size = 'md', sub = movie.year ? String(movie.year) : null, className, imgClassName, eager }: CoverProps) {
  const src = movie[kind]
  if (src) {
    return (
      <span className={cn('relative block overflow-hidden bg-m-surface', className)}>
        <img src={src} alt={movie.title} loading={eager ? 'eager' : 'lazy'} decoding="async"
          className={cn('absolute inset-0 h-full w-full object-cover', imgClassName)} draggable={false} />
      </span>
    )
  }
  const s = SIZE[size]
  const bg = `radial-gradient(120% 100% at 18% 0%, ${mix(movie.colors?.[1] || '#3a4150', 0.26)} 0%, ${mix(movie.colors?.[0] || '#1b2230', 0.36)} 78%)`
  return (
    <span role="img" aria-label={movie.title} style={{ background: bg }}
      className={cn('relative flex flex-col items-center justify-center overflow-hidden px-3 py-4 text-center text-m-fg', className)}>
      <span className={cn('line-clamp-2 max-w-full font-semibold', s.title, s.pad)}>{movie.title}</span>
      <span aria-hidden className="mt-3 block h-px w-6 flex-none bg-m-fg/[.86]" />
      {sub != null && <span className="mt-3 block text-[12px] leading-[1.4] tracking-[.01em] text-m-on-img">{sub}</span>}
    </span>
  )
}
