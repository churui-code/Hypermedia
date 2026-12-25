import { useRef, useState, useEffect } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Movie, ProgressItem } from '@/types'
import { NetflixCard } from './NetflixCard'

interface RowProps {
  title: string
  subtitle?: string
  movies: Movie[]
  progress?: ProgressMapLite
  onDetail: (m: Movie) => void
  onPlay: (m: Movie) => void
  onActor: (actor: string) => void
  showProgress?: boolean
}

type ProgressMapLite = Record<string, ProgressItem>

export function Row({ title, subtitle, movies, progress, onDetail, onPlay, onActor, showProgress }: RowProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [canLeft, setCanLeft] = useState(false)
  const [canRight, setCanRight] = useState(false)

  const check = () => {
    const el = ref.current
    if (!el) return
    setCanLeft(el.scrollLeft > 12)
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 12)
  }
  useEffect(() => { check(); window.addEventListener('resize', check); return () => window.removeEventListener('resize', check) }, [movies.length])
  if (!movies.length) return null

  const scrollBy = (dir: number) => ref.current?.scrollBy({ left: dir * (ref.current.clientWidth * 0.82), behavior: 'smooth' })

  return (
    <section className="row-wrap relative mb-8 sm:mb-10">
      <div className="mb-2 flex items-baseline gap-2.5 px-4 sm:px-8">
        <h2 className="text-lg font-bold tracking-wide text-white sm:text-xl">{title}</h2>
        {subtitle && <span className="text-xs text-white/45">{subtitle}</span>}
      </div>
      <div className="relative">
        <button type="button" onClick={() => scrollBy(-1)} disabled={!canLeft}
          className="row-arrow left-0" aria-label="向左滚动"><ChevronLeft className="h-8 w-8" /></button>
        <div ref={ref} onScroll={check} className="row-scroller no-scrollbar px-4 sm:px-8">
          {movies.map((m) => (
            <NetflixCard key={m.id} movie={m} progress={progress?.[m.id]}
              onDetail={onDetail} onPlay={onPlay} onActor={onActor}
              showProgress={showProgress} />
          ))}
        </div>
        <button type="button" onClick={() => scrollBy(1)} disabled={!canRight}
          className="row-arrow right-0" aria-label="向右滚动"><ChevronRight className="h-8 w-8" /></button>
      </div>
    </section>
  )
}
