import { Play, Info } from 'lucide-react'
import type { Movie, ProgressMap } from '@/types'
import { Button } from '@/components/ui/button'
import { Art } from '@/components/Art'
import { Row } from '@/components/Row'

interface HomePageProps {
  movies: Movie[]
  progress: ProgressMap
  source: 'disk' | 'demo'
  movieDirs: string[]
  onDetail: (m: Movie) => void
  onPlay: (m: Movie) => void
  onActor: (actor: string) => void
  onCategory: (category: string) => void
}

export function HomePage({ movies, progress, source, movieDirs, onDetail, onPlay, onActor, onCategory }: HomePageProps) {
  const featured = [...movies].sort((a, b) => (b.rating || 0) - (a.rating || 0))[0]

  const continueList = Object.entries(progress)
    .filter(([, p]) => p && p.position > 5 && p.position < (p.duration || Infinity) * 0.98)
    .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0))
    .map(([id]) => movies.find((m) => m.id === id))
    .filter((m): m is Movie => !!m)

  const byCategory = (c: string) => movies.filter((m) => m.category === c)
  const categories = Array.from(new Set(movies.map((m) => m.category)))
  const actors = Array.from(new Set(movies.flatMap((m) => m.actors || []))).slice(0, 6)
  const actorRows = actors.map((a) => ({ actor: a, movies: movies.filter((m) => (m.actors || []).includes(a)) })).filter((r) => r.movies.length >= 1)

  return (
    <div className="pb-14">
      {/* Netflix 全宽 Hero */}
      {featured && (
        <section className="relative h-[62vh] min-h-[420px] max-h-[720px] w-full overflow-hidden">
          <div className="absolute inset-0">
            <Art movie={featured} backdrop className="scale-105" />
            <div className="absolute inset-0 bg-gradient-to-r from-background via-background/70 to-transparent" />
            <div className="absolute inset-0 bg-gradient-to-t from-background via-background/20 to-background/40" />
          </div>
          <div className="relative flex h-full flex-col justify-end px-4 pb-16 sm:px-8 sm:pb-20">
            <div className="max-w-xl">
              <div className="mb-3 flex items-center gap-2">
                <span className="bg-primary px-2 py-0.5 text-[10px] font-black uppercase tracking-widest text-white">精选</span>
                <span className="text-xs font-medium text-white/70">{featured.category}</span>
              </div>
              <h1 className="font-serif text-4xl font-black tracking-wide text-white drop-shadow-lg sm:text-6xl">
                {featured.title}
              </h1>
              {featured.original && (
                <p className="mt-1 text-xs font-medium uppercase tracking-[0.24em] text-white/50">{featured.original}</p>
              )}
              <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-white/80">
                <span>{featured.year || '—'}</span>
                <span className="opacity-40">•</span><span>{featured.durationText}</span>
                <span className="opacity-40">•</span><span className="rounded border border-white/40 px-1.5 py-0.5 text-[10px]">{featured.resolution || 'HD'}</span>
              </div>
              <p className="mt-3 line-clamp-3 text-sm leading-6 text-white/80 sm:text-base">{featured.desc}</p>
              <div className="mt-6 flex items-center gap-3">
                <Button size="lg" className="rounded px-7 font-semibold" onClick={() => onPlay(featured)}>
                  <Play className="h-5 w-5 fill-current" />播放
                </Button>
                <Button size="lg" variant="secondary" className="rounded bg-white/25 px-6 font-semibold text-white backdrop-blur-sm hover:bg-white/35" onClick={() => onDetail(featured)}>
                  <Info className="h-5 w-5" />更多信息
                </Button>
              </div>
            </div>
          </div>
        </section>
      )}

      <div className="-mt-10 relative z-10 space-y-2">
        {continueList.length > 0 && (
          <Row title="继续观看" subtitle="从上次的位置接着看" movies={continueList} progress={progress}
            showProgress onDetail={onDetail} onPlay={onPlay} onActor={onActor} />
        )}

        <Row title="热门推荐" subtitle="近期热门" movies={[...movies].sort((a, b) => (b.rating || 0) - (a.rating || 0))}
          progress={progress} onDetail={onDetail} onPlay={onPlay} onActor={onActor} />

        {categories.map((c) => (
          <div key={c} onDoubleClick={() => onCategory(c)}>
            <Row title={c} subtitle={`${byCategory(c).length} 部`} movies={byCategory(c)} progress={progress}
              onDetail={onDetail} onPlay={onPlay} onActor={onActor} />
          </div>
        ))}

        {actorRows.slice(0, 4).map(({ actor, movies: list }) => (
          <Row key={actor} title={`${actor} 主演`} movies={list} progress={progress}
            onDetail={onDetail} onPlay={onPlay} onActor={onActor} />
        ))}
      </div>

      {source === 'demo' && (
        <div className="mx-4 mt-8 rounded border border-white/10 bg-card/60 p-4 text-xs text-white/60 sm:mx-8">
          当前为 <b className="text-white">演示数据</b>。将项目部署到存有影片的电脑、修改 <code className="rounded bg-white/10 px-1.5 py-0.5 text-white">config.json</code> 的 <code className="rounded bg-white/10 px-1.5 py-0.5 text-white">movieDirs</code> 后重启，即自动读取真实硬盘影片
          {movieDirs.length > 0 && <>（当前配置：{movieDirs.join('、')}）</>}。
        </div>
      )}
    </div>
  )
}
