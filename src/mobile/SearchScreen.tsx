import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ChevronRight, Film, Folder, Lock, Search, Tag, Trash2, X } from 'lucide-react'
import type { BrowseRoot, Movie, ProgressItem, ProgressMap } from '@/types'
import type { TagMap } from '@/lib/local'
import { cn } from '@/lib/utils'
import { isHidden, progressPct, searchMatch, workProgress, type MobileActions } from '@/mobile/contract'
import { IconButton, PAGE_BOTTOM, PickChips, TextButton } from '@/mobile/ui'
import { PreviewVideo, previewStart, useInView } from './PreviewVideo'

/* =====================================================================
   片库搜索（与文件夹浏览同一套视觉）：
   - 输入即实时出结果，取消繁琐的两步提交；
   - 支持「全部片库 / 仅当前目录」范围切换；
   - 空态展示最近搜索 + 我的标签 + 快速直达目录（全部来自真实硬盘目录，无假榜单）；
   - 结果区同时列出匹配的文件夹（点进目录）和影片列表（真实关键帧 + 路径 + 进度条）。
   ===================================================================== */

export interface SearchScope {
  root: number
  path: string
  label: string
}

export type SearchScreenProps = {
  movies: Movie[]
  roots: BrowseRoot[]
  folders: Array<{ root: number; entries: Array<{ name: string; rel: string }> }>
  progress: ProgressMap
  tags: TagMap
  allTags: string[]
  value: string
  history: string[]
  /** 从片库某个子目录内点搜索时传入，支持在「当前目录」与「全部片库」间切换 */
  scope?: SearchScope | null
  onChange: (q: string) => void
  onSaveHistory: (q: string) => void
  onClear: () => void
  onDeleteHistory: (q: string) => void
  onClearHistory: () => void
  onOpenFolder: (root: number, path: string) => void
  onBack: () => void
} & Pick<MobileActions, 'onDetail'>

interface FolderEntry {
  root: number
  rootName: string
  rel: string
  name: string
}

function inScope(root: number | null | undefined, rel: string | undefined, scope: SearchScope): boolean {
  if (root !== scope.root) return false
  if (!scope.path) return true
  const r = rel || ''
  return r === scope.path || r.startsWith(`${scope.path}/`)
}

export function SearchScreen({
  movies, roots, folders, progress, tags, allTags, value, history, scope,
  onChange, onSaveHistory, onClear, onDeleteHistory, onClearHistory, onDetail, onOpenFolder, onBack,
}: SearchScreenProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [scopedOnly, setScopedOnly] = useState(Boolean(scope))
  const [rootFilter, setRootFilter] = useState<string>('全部')
  const [pageRef, pageVisible] = useInView<HTMLDivElement>(0)

  // scope 变化时同步默认范围
  useEffect(() => { setScopedOnly(Boolean(scope)) }, [scope])
  // 搜索词变化时重置根目录筛选
  useEffect(() => { setRootFilter('全部') }, [value])

  const rootNameMap = useMemo(() => new Map(roots.map((r) => [r.id, r.name])), [roots])

  // 汇总全部可跳转文件夹（根目录一级子文件夹 + 影片所在的多级子目录）
  const allFolders = useMemo<FolderEntry[]>(() => {
    const map = new Map<string, FolderEntry>()
    const add = (root: number, rel: string) => {
      if (!rel) return
      const key = `${root}:${rel}`
      if (map.has(key)) return
      const parts = rel.split('/')
      map.set(key, {
        root,
        rootName: rootNameMap.get(root) || '片库',
        rel,
        name: parts[parts.length - 1],
      })
    }
    for (const f of folders) {
      for (const e of f.entries) add(f.root, e.rel)
    }
    for (const m of movies) {
      if (m.root == null || !m.dir) continue
      const parts = m.dir.split('/')
      for (let i = 0; i < parts.length; i++) add(m.root, parts.slice(0, i + 1).join('/'))
    }
    return Array.from(map.values())
  }, [folders, movies, rootNameMap])

  // 顶层快捷目录（用于空态快速逛目录；处于子目录内时排除当前目录自身）
  const quickFolders = useMemo<FolderEntry[]>(() => {
    const out: FolderEntry[] = []
    for (const f of folders) {
      const rootName = rootNameMap.get(f.root) || '片库'
      for (const e of f.entries) {
        if (scope && scopedOnly) {
          if (!inScope(f.root, e.rel, scope)) continue
          if (f.root === scope.root && e.rel === scope.path) continue
        }
        out.push({ root: f.root, rootName, rel: e.rel, name: e.name })
      }
    }
    return out
  }, [folders, rootNameMap, scope, scopedOnly])

  const q = value.trim()
  const ql = q.toLowerCase()

  const { matchedFolders, matchedMovies, globalCount } = useMemo(() => {
    if (!ql) return { matchedFolders: [] as FolderEntry[], matchedMovies: [] as Movie[], globalCount: 0 }
    const activeScope = scope && scopedOnly ? scope : null

    const fAll = allFolders.filter((f) =>
      f.name.toLowerCase().includes(ql)
      || f.rel.toLowerCase().includes(ql)
      || f.rootName.toLowerCase().includes(ql),
    )
    const mAll = movies.filter((m) => !isHidden(m) && searchMatch(m, q, tags[m.id]))

    const fFiltered = activeScope
      ? fAll.filter((f) => inScope(f.root, f.rel, activeScope) && !(f.root === activeScope.root && f.rel === activeScope.path))
      : fAll
    const mFiltered = activeScope
      ? mAll.filter((m) => inScope(m.root, m.dir, activeScope))
      : mAll

    return {
      matchedFolders: fFiltered,
      matchedMovies: mFiltered,
      globalCount: fAll.length + mAll.length,
    }
  }, [ql, q, allFolders, movies, tags, scope, scopedOnly])

  // 多根目录筛选芯片（仅在未锁定单一目录且结果跨越多个根目录时展示）
  const resultRoots = useMemo(() => {
    if (scope && scopedOnly) return []
    const names = new Set<string>()
    matchedFolders.forEach((f) => names.add(f.rootName))
    matchedMovies.forEach((m) => { if (m.root != null) names.add(rootNameMap.get(m.root) || '片库') })
    return names.size > 1 ? ['全部', ...Array.from(names)] : []
  }, [scope, scopedOnly, matchedFolders, matchedMovies, rootNameMap])

  const activeRoot = resultRoots.includes(rootFilter) ? rootFilter : '全部'
  const visibleFolders = activeRoot === '全部' ? matchedFolders : matchedFolders.filter((f) => f.rootName === activeRoot)
  const visibleMovies = activeRoot === '全部'
    ? matchedMovies
    : matchedMovies.filter((m) => (m.root != null ? rootNameMap.get(m.root) || '片库' : '片库') === activeRoot)

  const openMovie = (m: Movie) => {
    if (q) onSaveHistory(q)
    onDetail(m)
  }
  const openDir = (root: number, rel: string) => {
    if (q) onSaveHistory(q)
    onOpenFolder(root, rel)
  }

  return (
    <div ref={pageRef} className={cn('mx-auto max-w-[820px]', PAGE_BOTTOM)}>
      {/* 顶栏：返回 + 胶囊搜索框（h-14，与片库页头等高无缝衔接） */}
      <div className="flex h-14 items-center gap-1 pl-2 pr-4">
        <button type="button" onClick={onBack} aria-label="返回"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center text-m-fg active:opacity-60">
          <ArrowLeft size={22} />
        </button>
        <div className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-full bg-m-glass pl-3.5 pr-1 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.14)] focus-within:shadow-[inset_0_0_0_1px_rgba(242,243,245,0.34)]">
          <Search size={18} className="shrink-0 text-m-fg-3" />
          <input
            ref={inputRef}
            id="search-input" type="text" value={value} autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false}
            enterKeyHint="search" aria-label="搜索片库"
            placeholder={scope && scopedOnly ? `在「${scope.label}」中搜索` : '搜片名、文件夹或标签'}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                if (q) onSaveHistory(q)
                inputRef.current?.blur()
              }
            }}
            className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-m-fg outline-none placeholder:text-m-fg-3"
          />
          {value && (
            <IconButton label="清除" onClick={() => { onClear(); inputRef.current?.focus() }}
              className="h-9 w-9 bg-transparent text-m-fg-2 shadow-none">
              <X size={16} />
            </IconButton>
          )}
        </div>
      </div>

      {/* 当从片库子目录进入搜索时：固定 h-10 范围切换栏（与面包屑栏高度一致，零跳动） */}
      {scope && (
        <div className="flex h-10 items-center gap-2 border-b border-m-line px-4">
          <ScopeChip active={scopedOnly} onClick={() => setScopedOnly(true)}>仅在「{scope.label}」</ScopeChip>
          <ScopeChip active={!scopedOnly} onClick={() => setScopedOnly(false)}>全部片库</ScopeChip>
        </div>
      )}

      {/* 空态：最近搜索 + 我的标签 + 快速直达目录 */}
      {!q ? (
        <div className="pt-2">
          {history.length > 0 && (
            <section>
              <SectionTitle title="最近搜索" right={
                <TextButton className="-mr-2 text-m-fg-2" onClick={onClearHistory}><Trash2 size={15} />清空</TextButton>
              } />
              <div className="no-scrollbar flex gap-1.5 overflow-x-auto px-4 pb-1">
                {history.map((item) => (
                  <span key={item} className="inline-flex h-8 shrink-0 items-center rounded-full bg-m-glass pl-3 pr-1 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.1)]">
                    <button type="button" onClick={() => { onChange(item); onSaveHistory(item) }}
                      className="pr-1 text-[13px] font-medium text-m-fg active:opacity-70">{item}</button>
                    <button type="button" onClick={() => onDeleteHistory(item)} aria-label={`删除${item}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full text-m-fg-3 active:opacity-70">
                      <X size={13} />
                    </button>
                  </span>
                ))}
              </div>
            </section>
          )}

          {allTags.length > 0 && (
            <section className="mt-2">
              <SectionTitle title="我的标签" />
              <div className="flex flex-wrap gap-2 px-4">
                {allTags.map((t) => (
                  <button key={t} type="button" onClick={() => { onChange(t); onSaveHistory(t) }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full bg-m-glass px-3 text-[13px] font-medium text-m-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,0.1)] active:opacity-70">
                    <Tag size={13} className="text-m-fg-3" />{t}
                  </button>
                ))}
              </div>
            </section>
          )}

          {quickFolders.length > 0 && (
            <section className="mt-3">
              <SectionTitle title={scope && scopedOnly ? `「${scope.label}」下的目录` : '快速进入目录'} />
              <div className="grid grid-cols-2 gap-2 px-4 sm:grid-cols-3">
                {quickFolders.map((f) => (
                  <button key={`${f.root}:${f.rel}`} type="button" onClick={() => openDir(f.root, f.rel)}
                    className="flex items-center gap-2.5 rounded-xl bg-white/[.04] px-3 py-2.5 text-left text-m-fg transition-opacity active:opacity-70">
                    <Folder size={18} className="shrink-0 text-m-fg-2" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium leading-[1.3]">{f.name}</span>
                      {!(scope && scopedOnly) && (
                        <span className="block truncate text-[11px] leading-[1.4] text-m-fg-3">{f.rootName}</span>
                      )}
                    </span>
                    <ChevronRight size={14} className="shrink-0 text-m-fg-3" />
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : visibleFolders.length === 0 && visibleMovies.length === 0 ? (
        <div className="flex flex-col items-center px-6 pt-16 text-center">
          <p className="text-[16px] font-semibold text-m-fg">没有找到「{q}」</p>
          {scope && scopedOnly && globalCount > 0 ? (
            <>
              <p className="mt-2 text-[14px] text-m-fg-2">在全部片库中有 {globalCount} 条匹配结果</p>
              <button type="button" onClick={() => setScopedOnly(false)}
                className="mt-4 inline-flex h-10 items-center rounded-full bg-m-btn px-5 text-[14px] font-semibold text-m-btn-fg active:scale-[.97]">
                在全部片库中查看
              </button>
            </>
          ) : (
            <p className="mt-2 text-[14px] text-m-fg-2">试试换个片名、文件夹名或标签关键词</p>
          )}
        </div>
      ) : (
        <div className="pt-2">
          {/* 结果概览与根目录筛选 */}
          <div className="flex items-center justify-between px-4 py-1.5 text-[12px] text-m-fg-3">
            <span>
              {[
                visibleFolders.length > 0 ? `${visibleFolders.length} 个文件夹` : '',
                visibleMovies.length > 0 ? `${visibleMovies.length} 部影片` : '',
              ].filter(Boolean).join(' · ')}
            </span>
          </div>

          {resultRoots.length > 0 && (
            <div className="px-4">
              <PickChips items={resultRoots} value={activeRoot} onChange={setRootFilter} ariaLabel="按影库筛选" />
            </div>
          )}

          {/* 匹配的文件夹 */}
          {visibleFolders.length > 0 && (
            <section className="mt-1">
              <SectionTitle title="文件夹" />
              <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 pb-1">
                {visibleFolders.map((f) => (
                  <button key={`${f.root}:${f.rel}`} type="button" onClick={() => openDir(f.root, f.rel)}
                    className="flex shrink-0 items-center gap-2.5 rounded-xl bg-white/[.05] px-3 py-2.5 text-left text-m-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,.07)] active:opacity-70">
                    <Folder size={18} className="shrink-0 text-m-fg-2" />
                    <span className="max-w-[160px]">
                      <span className="block truncate text-[14px] font-medium leading-[1.3]">
                        <Highlight text={f.name} q={q} />
                      </span>
                      <span className="block truncate text-[11px] leading-[1.4] text-m-fg-3">
                        {f.rel.includes('/') ? `${f.rootName} / ${f.rel.slice(0, f.rel.lastIndexOf('/'))}` : f.rootName}
                      </span>
                    </span>
                    <ChevronRight size={14} className="shrink-0 text-m-fg-3" />
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* 匹配的影片：16:9 真实视频帧 + 路径 + 进度条 */}
          {visibleMovies.length > 0 && (
            <section className="mt-2">
              {visibleFolders.length > 0 && <SectionTitle title="影片" />}
              <ul className="px-4">
                {visibleMovies.map((m) => (
                  <MovieResultRow
                    key={m.id}
                    movie={m}
                    q={q}
                    rootName={m.root != null ? rootNameMap.get(m.root) : undefined}
                    movieTags={tags[m.id] || []}
                    prog={workProgress(m, progress)}
                    pageVisible={pageVisible}
                    onOpen={openMovie}
                  />
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  )
}

function ScopeChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cn(
        'inline-flex h-7 items-center rounded-full px-3 text-[12px] font-medium transition-colors',
        active ? 'bg-m-btn font-semibold text-m-btn-fg' : 'bg-m-glass text-m-fg-2',
      )}>
      {children}
    </button>
  )
}

function SectionTitle({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <div className="flex min-h-10 items-center justify-between gap-3 px-4">
      <h2 className="text-[13px] font-semibold tracking-[.01em] text-m-fg-3">{title}</h2>
      {right}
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

/** 影片搜索结果行：112×63 真实视频帧 + 高亮片名 + 所在目录/时长/大小 + 自定义标签 */
function MovieResultRow({ movie, q, rootName, movieTags, prog, pageVisible, onOpen }: {
  movie: Movie
  q: string
  rootName?: string
  movieTags: string[]
  prog?: ProgressItem
  pageVisible: boolean
  onOpen: (m: Movie) => void
}) {
  const [ref, inView] = useInView<HTMLLIElement>(0.2)
  const playable = movie.playable || !!movie.episodes?.some((e) => e.playable)
  const previewTarget = movie.episodes?.length
    ? { ...movie, id: (movie.episodes.find((e) => e.playable) || movie.episodes[0]).id }
    : movie
  const frame = pageVisible && inView && playable && previewTarget.format.toLowerCase() !== 'mkv'
  const pct = prog ? Math.round(progressPct(prog)) : 0
  const pathText = [rootName, movie.dir].filter(Boolean).join(' / ')
  const sub = [
    pathText,
    movie.episodes?.length ? `共 ${movie.episodes.length} 集` : movie.durationText,
    movie.sizeText,
  ].filter(Boolean).join(' · ')

  return (
    <li ref={ref}>
      <button type="button" onClick={() => onOpen(movie)}
        className="flex w-full items-center gap-3 border-t border-m-line py-2.5 text-left text-m-fg first:border-t-0 active:opacity-75">
        <span className={cn(
          'relative h-[63px] w-[112px] shrink-0 overflow-hidden rounded-[8px] bg-m-surface shadow-[inset_0_0_0_1px_rgba(255,255,255,.07)]',
          !playable && 'opacity-60',
        )}>
          <span aria-hidden className="grid h-full w-full place-items-center text-m-fg-3/45">
            {playable ? <Film size={18} /> : <Lock size={16} className="text-m-fg-2" />}
          </span>
          {frame && (
            <PreviewVideo movie={previewTarget} mode="frame" at={prog ? prog.position : previewStart(movie) * (movie.duration || 1)}
              active noCover className="absolute inset-0 bg-transparent" />
          )}
          {pct > 0 && (
            <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] bg-white/20">
              <span className="block h-full bg-m-accent" style={{ width: `${pct}%` }} />
            </span>
          )}
        </span>

        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 block text-[15px] font-medium leading-[1.35] text-m-fg">
            <Highlight text={movie.title} q={q} />
          </span>
          {sub && <span className="mt-1 block truncate text-[12px] leading-[1.4] text-m-fg-3">{sub}</span>}
          {movieTags.length > 0 && (
            <span className="mt-1 flex flex-wrap gap-1">
              {movieTags.slice(0, 3).map((t) => (
                <span key={t} className="rounded-full bg-white/[.07] px-2 py-0.5 text-[11px] text-m-fg-2">{t}</span>
              ))}
            </span>
          )}
        </span>
      </button>
    </li>
  )
}
