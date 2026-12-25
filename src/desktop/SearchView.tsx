import { useMemo, useState } from 'react'
import { ChevronRight, Film, Folder, Lock, Play, Tag, Trash2, X } from 'lucide-react'
import type { BrowseRoot, Movie, ProgressMap } from '@/types'
import type { TagMap } from '@/lib/local'
import { cn } from '@/lib/utils'
import { PreviewVideo, previewStart, useInView } from '@/mobile/PreviewVideo'
import { isHidden, progressPct, searchMatch, workProgress } from '@/mobile/contract'

export interface SearchViewProps {
  query: string
  movies: Movie[]
  roots: BrowseRoot[]
  folders: Array<{ root: number; entries: Array<{ name: string; rel: string }> }>
  progress: ProgressMap
  tags: TagMap
  allTags: string[]
  history: string[]
  onQueryChange: (q: string) => void
  onSaveHistory: (q: string) => void
  onDeleteHistory: (q: string) => void
  onClearHistory: () => void
  onOpenFolder: (root: number, path: string) => void
  onDetail: (m: Movie) => void
  onPlay: (m: Movie) => void
}

interface FolderItem {
  root: number
  rootName: string
  rel: string
  name: string
}

export function SearchView({
  query, movies, roots, folders, progress, tags, allTags, history,
  onQueryChange, onSaveHistory, onDeleteHistory, onClearHistory, onOpenFolder, onDetail, onPlay,
}: SearchViewProps) {
  const [rootFilter, setRootFilter] = useState('全部')
  const rootNameMap = useMemo(() => new Map(roots.map((r) => [r.id, r.name])), [roots])

  const allFolders = useMemo<FolderItem[]>(() => {
    const map = new Map<string, FolderItem>()
    const add = (root: number, rel: string) => {
      if (!rel) return
      const k = `${root}:${rel}`
      if (map.has(k)) return
      const parts = rel.split('/')
      map.set(k, { root, rootName: rootNameMap.get(root) || '片库', rel, name: parts[parts.length - 1] })
    }
    folders.forEach((f) => f.entries.forEach((e) => add(f.root, e.rel)))
    movies.forEach((m) => {
      if (m.root == null || !m.dir) return
      const parts = m.dir.split('/')
      for (let i = 0; i < parts.length; i++) add(m.root, parts.slice(0, i + 1).join('/'))
    })
    return Array.from(map.values())
  }, [folders, movies, rootNameMap])

  const quickFolders = useMemo<FolderItem[]>(() => {
    const out: FolderItem[] = []
    folders.forEach((f) => {
      const rootName = rootNameMap.get(f.root) || '片库'
      f.entries.forEach((e) => out.push({ root: f.root, rootName, rel: e.rel, name: e.name }))
    })
    return out
  }, [folders, rootNameMap])

  const q = query.trim()
  const ql = q.toLowerCase()

  const { matchedFolders, matchedMovies } = useMemo(() => {
    if (!ql) return { matchedFolders: [] as FolderItem[], matchedMovies: [] as Movie[] }
    return {
      matchedFolders: allFolders.filter((f) =>
        f.name.toLowerCase().includes(ql) || f.rel.toLowerCase().includes(ql) || f.rootName.toLowerCase().includes(ql),
      ),
      matchedMovies: movies.filter((m) => !isHidden(m) && searchMatch(m, q, tags[m.id])),
    }
  }, [ql, q, allFolders, movies, tags])

  const resultRoots = useMemo(() => {
    const set = new Set<string>()
    matchedFolders.forEach((f) => set.add(f.rootName))
    matchedMovies.forEach((m) => { if (m.root != null) set.add(rootNameMap.get(m.root) || '片库') })
    return set.size > 1 ? ['全部', ...Array.from(set)] : []
  }, [matchedFolders, matchedMovies, rootNameMap])

  const activeRoot = resultRoots.includes(rootFilter) ? rootFilter : '全部'
  const visibleFolders = activeRoot === '全部' ? matchedFolders : matchedFolders.filter((f) => f.rootName === activeRoot)
  const visibleMovies = activeRoot === '全部'
    ? matchedMovies
    : matchedMovies.filter((m) => (m.root != null ? rootNameMap.get(m.root) || '片库' : '片库') === activeRoot)

  const openDir = (r: number, rel: string) => { if (q) onSaveHistory(q); onOpenFolder(r, rel) }
  const openMovie = (m: Movie) => { if (q) onSaveHistory(q); onDetail(m) }

  return (
    <div className="mx-auto max-w-[1100px] px-8 py-7">
      {!q ? (
        <div className="space-y-8">
          <div>
            <h1 className="text-[24px] font-semibold tracking-tight text-m-fg">搜索片库</h1>
            <p className="mt-1 text-[13px] text-m-fg-3">在左侧输入框输入片名、文件夹名或自定义标签即可实时查找</p>
          </div>

          {history.length > 0 && (
            <section>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-[13px] font-semibold text-m-fg-3">最近搜索</h2>
                <button type="button" onClick={onClearHistory} className="inline-flex items-center gap-1 text-[12px] text-m-fg-3 hover:text-m-fg">
                  <Trash2 size={13} />清空
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {history.map((item) => (
                  <span key={item} className="inline-flex h-8 items-center rounded-full bg-m-glass pl-3.5 pr-1.5 ring-1 ring-white/10">
                    <button type="button" onClick={() => onQueryChange(item)} className="pr-1 text-[13px] text-m-fg hover:text-white">
                      {item}
                    </button>
                    <button type="button" onClick={() => onDeleteHistory(item)} aria-label={`删除 ${item}`} className="rounded-full p-1 text-m-fg-3 hover:text-m-fg">
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            </section>
          )}

          {allTags.length > 0 && (
            <section>
              <h2 className="mb-3 text-[13px] font-semibold text-m-fg-3">我的标签</h2>
              <div className="flex flex-wrap gap-2">
                {allTags.map((t) => (
                  <button key={t} type="button" onClick={() => { onQueryChange(t); onSaveHistory(t) }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full bg-m-glass px-3.5 text-[13px] text-m-fg ring-1 ring-white/10 transition-colors hover:bg-white/15">
                    <Tag size={13} className="text-m-fg-3" />{t}
                  </button>
                ))}
              </div>
            </section>
          )}

          {quickFolders.length > 0 && (
            <section>
              <h2 className="mb-3 text-[13px] font-semibold text-m-fg-3">快速进入目录</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {quickFolders.map((f) => (
                  <button
                    key={`${f.root}:${f.rel}`}
                    type="button"
                    onClick={() => openDir(f.root, f.rel)}
                    className="flex items-center gap-3 rounded-xl bg-white/[.04] px-3.5 py-3 text-left ring-1 ring-white/[.06] transition-colors hover:bg-white/[.08]"
                  >
                    <Folder size={18} className="shrink-0 text-m-fg-2" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium text-m-fg">{f.name}</span>
                      <span className="block truncate text-[11px] text-m-fg-3">{f.rootName}</span>
                    </span>
                    <ChevronRight size={14} className="shrink-0 text-m-fg-3" />
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-[22px] font-semibold text-m-fg">「{q}」的搜索结果</h1>
              <p className="mt-0.5 text-[13px] text-m-fg-3">
                {[
                  visibleFolders.length > 0 ? `${visibleFolders.length} 个文件夹` : '',
                  visibleMovies.length > 0 ? `${visibleMovies.length} 部影片` : '',
                ].filter(Boolean).join(' · ') || '没有找到匹配项'}
              </p>
            </div>
            {resultRoots.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {resultRoots.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRootFilter(r)}
                    className={cn(
                      'h-8 rounded-full px-3.5 text-[12px] font-medium transition-colors',
                      activeRoot === r ? 'bg-m-btn font-semibold text-m-btn-fg' : 'bg-m-glass text-m-fg-2 hover:text-m-fg',
                    )}
                  >
                    {r}
                  </button>
                ))}
              </div>
            )}
          </div>

          {visibleFolders.length === 0 && visibleMovies.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-m-line py-24 text-center">
              <p className="text-[15px] font-medium text-m-fg">没有找到「{q}」</p>
              <p className="mt-1.5 text-[13px] text-m-fg-3">试试换个片名、目录名或自定义标签</p>
            </div>
          ) : (
            <>
              {visibleFolders.length > 0 && (
                <section>
                  <h2 className="mb-3 text-[13px] font-semibold text-m-fg-3">文件夹</h2>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                    {visibleFolders.map((f) => (
                      <button
                        key={`${f.root}:${f.rel}`}
                        type="button"
                        onClick={() => openDir(f.root, f.rel)}
                        className="flex items-center gap-3 rounded-xl bg-white/[.04] px-3.5 py-3 text-left ring-1 ring-white/[.07] transition-colors hover:bg-white/[.09]"
                      >
                        <Folder size={18} className="shrink-0 text-m-fg-2" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[14px] font-medium text-m-fg">
                            <Highlight text={f.name} q={q} />
                          </span>
                          <span className="block truncate text-[11px] text-m-fg-3">
                            {f.rel.includes('/') ? `${f.rootName} / ${f.rel.slice(0, f.rel.lastIndexOf('/'))}` : f.rootName}
                          </span>
                        </span>
                        <ChevronRight size={14} className="shrink-0 text-m-fg-3" />
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {visibleMovies.length > 0 && (
                <section>
                  {visibleFolders.length > 0 && <h2 className="mb-3 text-[13px] font-semibold text-m-fg-3">影片</h2>}
                  <div className="divide-y divide-m-line rounded-2xl border border-m-line bg-white/[.02]">
                    {visibleMovies.map((m) => (
                      <SearchMovieRow
                        key={m.id}
                        movie={m}
                        q={q}
                        rootName={m.root != null ? rootNameMap.get(m.root) : undefined}
                        movieTags={tags[m.id] || []}
                        progress={progress}
                        onDetail={openMovie}
                        onPlay={(x) => { if (q) onSaveHistory(q); onPlay(x) }}
                      />
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}

function Highlight({ text, q }: { text: string; q: string }) {
  const i = text.toLowerCase().indexOf(q.toLowerCase())
  if (i < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded-sm bg-white/15 px-0.5 text-m-fg">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  )
}

function SearchMovieRow({
  movie, q, rootName, movieTags, progress, onDetail, onPlay,
}: {
  movie: Movie
  q: string
  rootName?: string
  movieTags: string[]
  progress: ProgressMap
  onDetail: (m: Movie) => void
  onPlay: (m: Movie) => void
}) {
  const [ref, inView] = useInView<HTMLDivElement>(0.15)
  const episodes = movie.episodes || []
  const playable = movie.playable || episodes.some((e) => e.playable)
  const wp = workProgress(movie, progress)
  const previewTarget = episodes.length
    ? { ...movie, id: (episodes.find((e) => e.playable) || episodes[0]).id }
    : movie
  const pct = wp ? Math.round(progressPct(wp)) : 0
  const sub = [
    [rootName, movie.dir].filter(Boolean).join(' / '),
    episodes.length ? `共 ${episodes.length} 集` : movie.durationText,
    movie.sizeText,
  ].filter(Boolean).join(' · ')

  return (
    <div ref={ref} className="group flex items-center gap-4 px-4 py-3 transition-colors hover:bg-white/[.04]">
      <button type="button" onClick={() => onDetail(movie)} className="flex min-w-0 flex-1 items-center gap-4 text-left">
        <span className={cn('relative h-[68px] w-[120px] shrink-0 overflow-hidden rounded-lg bg-m-surface ring-1 ring-white/[.07]', !playable && 'opacity-55')}>
          <span className="grid h-full w-full place-items-center text-m-fg-3/45">
            {playable ? <Film size={18} /> : <Lock size={16} />}
          </span>
          {inView && playable && previewTarget.format.toLowerCase() !== 'mkv' && (
            <PreviewVideo movie={previewTarget} mode="frame" at={wp ? wp.position : previewStart(movie) * (movie.duration || 1)} active noCover className="absolute inset-0 bg-transparent" />
          )}
          {pct > 0 && (
            <span className="absolute inset-x-0 bottom-0 h-[3px] bg-white/20">
              <span className="block h-full bg-m-accent" style={{ width: `${pct}%` }} />
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-medium text-m-fg">
            <Highlight text={movie.title} q={q} />
          </span>
          {sub && <span className="mt-1 block truncate text-[12px] text-m-fg-3">{sub}</span>}
          {movieTags.length > 0 && (
            <span className="mt-1.5 flex flex-wrap gap-1">
              {movieTags.slice(0, 4).map((t) => (
                <span key={t} className="rounded-full bg-white/[.07] px-2 py-0.5 text-[11px] text-m-fg-2">{t}</span>
              ))}
            </span>
          )}
        </span>
      </button>
      {playable && (
        <button
          type="button"
          onClick={() => onPlay(movie)}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-4 text-[13px] font-medium text-m-fg opacity-0 transition-all hover:bg-m-btn hover:text-m-btn-fg group-hover:opacity-100"
        >
          <Play size={13} fill="currentColor" />播放
        </button>
      )}
    </div>
  )
}
