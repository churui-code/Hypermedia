import { useEffect, useMemo, useRef } from 'react'
import { Search, X } from 'lucide-react'
import type { Movie, ProgressMap } from '@/types'
import { Button } from '@/components/ui/button'
import { NetflixCard } from '@/components/NetflixCard'

interface SearchPageProps {
  movies: Movie[]
  progress: ProgressMap
  query: string
  onQueryChange: (q: string) => void
  onDetail: (m: Movie) => void
  onPlay: (m: Movie) => void
  onActor: (actor: string) => void
}

export function SearchPage({ movies, progress, query, onQueryChange: setQuery, onDetail, onPlay, onActor }: SearchPageProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => { inputRef.current?.focus() }, [])

  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return movies.filter((m) =>
      `${m.title} ${m.original || ''} ${m.category} ${(m.genres || []).join(' ')} ${(m.actors || []).join(' ')} ${m.desc || ''}`
        .toLowerCase().includes(q)
    )
  }, [movies, query])

  return (
    <div className="px-4 pb-16 pt-8 sm:px-8">
      <div className="mx-auto max-w-2xl pb-6">
        <h1 className="mb-6 text-center text-2xl font-bold tracking-wide text-white">搜索影库</h1>
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-white/50" />
          <input
            ref={inputRef}
            data-search-input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="片名、演员、类型、简介…"
            className="h-14 w-full rounded border border-white/25 bg-card pl-12 pr-12 text-base text-white outline-none transition-colors placeholder:text-white/40 focus:border-primary"
          />
          {query && (
            <button type="button" onClick={() => { setQuery(''); inputRef.current?.focus() }}
              className="absolute right-4 top-1/2 -translate-y-1/2 rounded-full p-1 text-white/60 hover:text-white" aria-label="清除">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <p className="mt-3 text-center text-xs text-white/45">
          支持按片名、原名、演员、分类、类型标签搜索
        </p>
      </div>

      {query.trim() && (
        <div className="mb-5 text-sm text-white/60">
          找到 <span className="font-semibold text-white">{results.length}</span> 部影片
        </div>
      )}

      {query.trim() && results.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded border border-dashed border-white/15 py-24 text-center">
          <div className="mb-3 text-3xl opacity-40">🔍</div>
          <div className="text-base text-white/70">没有找到「{query}」</div>
          <p className="mt-1 text-xs text-white/40">换个关键词试试</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {results.map((m) => (
            <div key={m.id} className="[&>div]:w-full">
              <NetflixCard movie={m} progress={progress[m.id]}
                onDetail={onDetail} onPlay={onPlay} onActor={onActor} />
            </div>
          ))}
        </div>
      )}

      {!query.trim() && (
        <div className="mx-auto max-w-md pt-8 text-center">
          <div className="mb-4 flex flex-wrap justify-center gap-2">
            {Array.from(new Set(movies.flatMap((m) => m.actors || []))).slice(0, 10).map((a) => (
              <Button key={a} variant="outline" size="sm" className="rounded-full border-white/25 text-xs text-white/80 hover:bg-white/10"
                onClick={() => setQuery(a)}>
                {a}
              </Button>
            ))}
          </div>
          <p className="text-xs text-white/40">点击演员名快速试试</p>
        </div>
      )}
    </div>
  )
}
