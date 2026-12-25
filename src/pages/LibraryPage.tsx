import { useEffect, useMemo, useState } from 'react'
import { SlidersHorizontal, X, Search, LayoutGrid, List } from 'lucide-react'
import type { Movie, ProgressMap } from '@/types'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { NetflixCard } from '@/components/NetflixCard'
import { Art } from '@/components/Art'

interface LibraryPageProps {
  category: string
  movies: Movie[]
  actors: string[]
  progress: ProgressMap
  onDetail: (m: Movie) => void
  onPlay: (m: Movie) => void
  onActor: (actor: string) => void
}

export function LibraryPage({ category, movies, actors, progress, onDetail, onPlay, onActor }: LibraryPageProps) {
  const [genre, setGenre] = useState('全部')
  const [actor, setActor] = useState('全部')
  const [sort, setSort] = useState('recent')
  const [view, setView] = useState<'grid' | 'list'>('grid')
  const [filterOpen, setFilterOpen] = useState(false)
  const [quickFilter, setQuickFilter] = useState('')

  useEffect(() => {
    setGenre('全部'); setActor('全部'); setQuickFilter('')
  }, [category])

  const base = useMemo(() => category === '全部' ? movies : movies.filter((m) => m.category === category), [movies, category])
  const genres = useMemo(() => ['全部', ...Array.from(new Set(base.flatMap((m) => m.genres || [])))], [base])
  const availableActors = useMemo(() => actors.filter((a) => base.some((m) => (m.actors || []).includes(a))), [actors, base])

  const list = useMemo(() => {
    const q = quickFilter.trim().toLowerCase()
    const filtered = base.filter((m) => {
      if (genre !== '全部' && !(m.genres || []).includes(genre)) return false
      if (actor !== '全部' && !(m.actors || []).includes(actor)) return false
      if (q && !`${m.title} ${m.original || ''} ${(m.actors || []).join(' ')} ${(m.genres || []).join(' ')}`.toLowerCase().includes(q)) return false
      return true
    })
    const by: Record<string, (a: Movie, b: Movie) => number> = {
      recent: (a, b) => (b.addedAt || 0) - (a.addedAt || 0),
      title: (a, b) => a.title.localeCompare(b.title, 'zh-CN'),
      size: (a, b) => (b.size || 0) - (a.size || 0),
      year: (a, b) => (b.year || 0) - (a.year || 0),
    }
    return filtered.sort(by[sort] || by.recent)
  }, [base, genre, actor, sort, quickFilter])

  const activeFilters = (genre !== '全部' ? 1 : 0) + (actor !== '全部' ? 1 : 0)

  return (
    <div className="px-4 pb-16 pt-8 sm:px-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-wide text-white sm:text-3xl">{category === '全部' ? '全部影片' : category}</h1>
          <p className="mt-1 text-xs text-white/50">{list.length} 部影片</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant={filterOpen || activeFilters ? 'default' : 'outline'} size="sm" className="rounded"
            onClick={() => setFilterOpen((v) => !v)}>
            <SlidersHorizontal className="h-3.5 w-3.5" />筛选
            {activeFilters > 0 && <span className="ml-0.5 grid h-4 w-4 place-items-center rounded-full bg-white text-[10px] font-bold text-primary">{activeFilters}</span>}
          </Button>
          <Select value={sort} onValueChange={setSort}>
            <SelectTrigger className="h-8 w-[116px] rounded text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="recent">最近添加</SelectItem>
              <SelectItem value="title">片名 A–Z</SelectItem>
              <SelectItem value="size">文件最大</SelectItem>
              <SelectItem value="year">上映年份</SelectItem>
            </SelectContent>
          </Select>
          <div className="flex rounded border border-white/20 bg-card p-0.5">
            <button type="button" onClick={() => setView('grid')} aria-label="网格视图"
              className={cn('grid h-7 w-7 place-items-center rounded-sm', view === 'grid' ? 'bg-white/15 text-white' : 'text-white/50')}>
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={() => setView('list')} aria-label="列表视图"
              className={cn('grid h-7 w-7 place-items-center rounded-sm', view === 'list' ? 'bg-white/15 text-white' : 'text-white/50')}>
              <List className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {filterOpen && (
        <div className="mb-6 rounded border border-white/10 bg-card p-4">
          <div className="flex items-center gap-2">
            <Search className="h-3.5 w-3.5 text-white/50" />
            <Input value={quickFilter} onChange={(e) => setQuickFilter(e.target.value)}
              placeholder="在当前分类中快速过滤…" className="h-8 border-0 bg-transparent px-0 text-xs shadow-none focus-visible:ring-0" />
            {(quickFilter || activeFilters > 0) && (
              <Button variant="ghost" size="sm" className="h-7 text-xs text-white/60"
                onClick={() => { setQuickFilter(''); setGenre('全部'); setActor('全部') }}>
                <X className="h-3 w-3" />重置
              </Button>
            )}
          </div>
          <Separator className="my-3 bg-white/10" />
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-2 w-10 text-[11px] text-white/45">类型</span>
              {genres.map((g) => (
                <button key={g} type="button" onClick={() => setGenre(g)}
                  className={cn('rounded px-2.5 py-1 text-[11px] transition-colors',
                    genre === g ? 'bg-primary text-white' : 'bg-white/10 text-white/70 hover:bg-white/20')}>
                  {g}
                </button>
              ))}
            </div>
            {availableActors.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-2 w-10 text-[11px] text-white/45">演员</span>
                {['全部', ...availableActors].map((a) => (
                  <button key={a} type="button" onClick={() => setActor(a)}
                    className={cn('rounded px-2.5 py-1 text-[11px] transition-colors',
                      actor === a ? 'bg-primary text-white' : 'bg-white/10 text-white/70 hover:bg-white/20')}>
                    {a}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {list.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded border border-dashed border-white/15 py-24 text-center">
          <div className="mb-3 text-3xl opacity-40">🎞️</div>
          <div className="font-serif text-base text-white/70">没有符合条件的影片</div>
          <p className="mt-1 text-xs text-white/40">试试调整筛选条件</p>
        </div>
      ) : view === 'grid' ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {list.map((m) => (
            <div key={m.id} className="[&>div]:w-full">
              <NetflixCard movie={m} progress={progress[m.id]}
                onDetail={onDetail} onPlay={onPlay} onActor={onActor} />
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-2">
          {list.map((m) => (
            <button key={m.id} type="button" onClick={() => onDetail(m)}
              className="flex w-full items-center gap-4 rounded bg-card/70 p-2.5 text-left transition-colors hover:bg-card">
              <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded">
                <Art movie={m} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-serif text-sm font-semibold text-white">{m.title}</div>
                <div className="mt-1 text-[11px] text-white/50">
                  {m.year || '—'} · {m.category} · {m.durationText}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
