import { useEffect, useState, type ReactNode } from 'react'
import { ChevronRight, Folder, Lock } from 'lucide-react'
import type { BrowseEntry, BrowseResponse, Movie, ProgressMap } from '@/types'
import { ApiError, fetchBrowse } from '@/lib/api'
import { cn } from '@/lib/utils'
import { PAGE_BOTTOM, PageTop } from './ui'
import { PreviewVideo, previewStart, useInView } from './PreviewVideo'

export interface BrowseScreenProps {
  /** 打开时落在哪个根目录、哪个文件夹（根内相对路径，可为空） */
  root: number
  path: string
  /** 进某个文件夹 / 切根目录（外壳会压一条历史） */
  onNavigate: (root: number, path: string) => void
  /** 根目录列表（超过一个时顶部可切换） */
  roots: Array<{ id: number; name: string; kind: 'library' | 'shorts' }>
  movies: Movie[]
  progress: ProgressMap
  onBack: () => void
  onDetail: (m: Movie) => void
  onOpenClips: () => void
}

/** 把文件名去掉扩展名、把 . _ 换成空格，当标题显示 */
function titleOf(name: string) {
  return name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[._]+/g, ' ').trim() || name
}

/**
 * 片库目录：逐级进文件夹看片子，所有层级都是双列卡片——
 * 文件夹卡：实心文件夹图标（主题白）+ 名字 + 项数；视频卡：关键帧 + 文件名 + 来源 · 大小。点视频进详情，详情里再播。
 * 根目录（动漫 / 影片 / 短视频）是页头里的文字页签，当前项白色加粗 + 红色短下划线。
 */
export function BrowseScreen({ root, path, roots, movies, onBack, onNavigate, onDetail, onOpenClips }: BrowseScreenProps) {
  const loc = { root, path }
  const setLoc = (next: { root: number; path: string }) => onNavigate(next.root, next.path)
  const [data, setData] = useState<BrowseResponse | null>(null)
  const [error, setError] = useState('')
  const byId = new Map(movies.map((m) => [m.id, m]))
  const [gridRef, inView] = useInView<HTMLDivElement>(0)

  useEffect(() => {
    let alive = true
    setError('')
    fetchBrowse(loc.root, loc.path).then((d) => { if (alive) setData(d) }).catch((e) => {
      if (!alive) return
      setError(e instanceof ApiError ? e.message : '读取目录失败')
      setData(null)
    })
    return () => { alive = false }
  }, [loc.root, loc.path])

  const rootInfo = roots.find((r) => r.id === loc.root)
  const segments = loc.path ? loc.path.split('/') : []
  const jumpTo = (depth: number) => setLoc({ root: loc.root, path: segments.slice(0, depth).join('/') })
  const atRoot = segments.length === 0
  // 根目录不止一个时，页头标题的位置直接放切换页签
  const tabs = atRoot && roots.length > 1

  return (
    <div className={PAGE_BOTTOM}>
      <PageTop onBack={onBack} title={atRoot ? (tabs ? undefined : rootInfo?.name || '影库') : segments[segments.length - 1]}>
        {tabs && (
          <div role="tablist" aria-label="影库目录" className="no-scrollbar -ml-1 flex min-w-0 items-center overflow-x-auto">
            {roots.map((r) => {
              const on = r.id === loc.root
              return (
                <button key={r.id} type="button" role="tab" aria-selected={on} onClick={() => setLoc({ root: r.id, path: '' })}
                  className={cn('relative flex h-14 shrink-0 items-center px-2.5 text-[18px] active:opacity-70', on ? 'font-semibold text-m-fg' : 'font-medium text-m-fg-2')}>
                  {r.name}
                  {on && <span aria-hidden className="absolute inset-x-2.5 bottom-0 h-[3px] rounded-full bg-m-accent" />}
                </button>
              )
            })}
          </div>
        )}
      </PageTop>

      {/* 面包屑：纯文字路径，点了跳回那一级 */}
      {!atRoot && (
        <div className="no-scrollbar flex items-center overflow-x-auto pl-2 pr-4 text-[13px] font-medium">
          <Crumb onClick={() => jumpTo(0)}>{rootInfo?.name || '根目录'}</Crumb>
          {segments.map((seg, i) => (
            <span key={i} className="flex shrink-0 items-center">
              <ChevronRight size={14} className="text-m-fg-3" />
              {i === segments.length - 1
                ? <span className="px-2 text-m-fg">{seg}</span>
                : <Crumb onClick={() => jumpTo(i + 1)}>{seg}</Crumb>}
            </span>
          ))}
        </div>
      )}

      {error && <p className="px-4 pt-6 text-[14px] text-m-fg-2">{error}</p>}
      {!data && !error && <p className="px-4 pt-6 text-[14px] text-m-fg-2">正在读取…</p>}

      {data && data.entries.length === 0 && (
        <div className="px-4 pt-10 text-[14px] text-m-fg-2">
          这个文件夹是空的
          {rootInfo?.kind === 'shorts' && (
            <button type="button" onClick={onOpenClips} className="ml-2 font-medium text-m-fg underline-offset-2 active:opacity-70">去刷短视频</button>
          )}
        </div>
      )}

      <div ref={gridRef} className="grid grid-cols-2 gap-x-3 gap-y-4 px-4 pt-3">
        {data?.entries.map((e) => (
          e.kind === 'dir'
            ? <FolderCard key={e.rel} entry={e} onOpen={() => setLoc({ root: loc.root, path: e.rel })} />
            : <VideoCard key={e.rel} entry={e} movie={byId.get(e.movieId || '')} pageVisible={inView} onOpen={onDetail} />
        ))}
      </div>
    </div>
  )
}

/** 面包屑里可以点的一级（44 高触控区） */
function Crumb({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return <button type="button" onClick={onClick} className="h-11 shrink-0 px-2 text-m-fg-2 active:opacity-70">{children}</button>
}

/** 文件夹卡：上面是实心文件夹图标（主题白），下面名字 + 项数 */
function FolderCard({ entry, onOpen }: { entry: BrowseEntry; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="block w-full min-w-0 text-left text-m-fg active:opacity-70">
      <span className="grid aspect-video w-full place-items-center-start">
        <Folder size={88} strokeWidth={1} className="fill-current" />
      </span>
      <span className="mt-2 block truncate text-[15px] font-medium leading-[1.3]">{entry.name}</span>
      <span className="block truncate text-[12px] leading-[1.5] text-m-fg-3">{entry.count != null ? `${entry.count} 项` : ''}</span>
    </button>
  )
}

/** 视频卡：上面关键帧（进视野才取），下面文件名 + 来源 · 大小；点进详情 */
function VideoCard({ entry, movie, pageVisible, onOpen }: { entry: BrowseEntry; movie: Movie | undefined; pageVisible: boolean; onOpen: (m: Movie) => void }) {
  const [ref, inView] = useInView<HTMLButtonElement>(0.2)
  const playable = !movie || movie.playable
  const source = entry.rel.includes('/') ? entry.rel.split('/')[0] : ''
  const sizeText = movie?.sizeText || ''
  const frame = pageVisible && inView && playable && movie
  return (
    <button ref={ref} type="button" disabled={!movie} onClick={() => movie && onOpen(movie)}
      className={cn('relative block w-full min-w-0 text-left text-m-fg', playable ? 'active:opacity-70' : 'opacity-50')}>
      <span className="block aspect-video w-full overflow-hidden rounded-[10px] bg-m-surface">
        {frame
          ? <PreviewVideo movie={movie} mode="frame" at={previewStart(movie) * (movie.duration || 1)} active className="h-full w-full" />
          : <span className="grid h-full w-full place-items-center text-m-fg-3">{playable ? <Folder size={28} strokeWidth={1.5} className="opacity-60" /> : <Lock size={24} />}</span>}
        {!playable && <Lock size={16} className="absolute right-2 top-2 text-white/80" />}
      </span>
      <span className="mt-2 line-clamp-2 block text-[15px] font-medium leading-[1.3]">{titleOf(entry.name)}</span>
      <span className="block truncate text-[12px] leading-[1.5] text-m-fg-3">
        {[source, sizeText].filter(Boolean).join(' · ')}
        {!playable && ' · 无法播放'}
      </span>
    </button>
  )
}
