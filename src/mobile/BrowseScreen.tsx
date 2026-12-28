import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Check, ChevronRight, Clapperboard, Film, FolderInput, FolderPlus, Lock, Pencil, Search, Trash2,
} from 'lucide-react'
import type { BrowseEntry, BrowseResponse, BrowseRoot, Movie, ProgressItem, ProgressMap } from '@/types'
import type { SearchScope } from './SearchScreen'
import { ApiError, deleteFsItem, fetchBrowse, moveFsItem } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ConfirmDialog } from '@/mobile/ConfirmDialog'
import {
  NewFolderDialog, RenameDialog, type FsTarget, type MkdirParent,
} from '@/components/FileManageDialogs'
import { progressPct, workProgress } from './contract'
import { PAGE_BOTTOM, PageTop } from './ui'
import { PreviewVideo, previewStart, useInView } from './PreviewVideo'

export interface BrowseScreenProps {
  /** 当前所在根目录；null 表示「片库」最顶层（平铺各根目录文件夹） */
  root: number | null
  /** 根内相对路径，可为空 */
  path: string
  /** 进某个文件夹或点面包屑跳转 */
  onNavigate: (root: number | null, path: string) => void
  roots: BrowseRoot[]
  /** 服务端下发的各根目录一级文件夹，用来算顶层文件夹项数 */
  folders?: Array<{ root: number; entries: Array<{ name: string; rel: string }> }>
  movies: Movie[]
  progress: ProgressMap
  /** 按目录层级退回上一级；无上一级时回到首页 */
  onBack: () => void
  onDetail: (m: Movie) => void
  onOpenClips: () => void
  onOpenSearch: (scope: SearchScope | null) => void
  onLibraryChanged: () => void
  onToast: (msg: string) => void
}

/** 内存缓存已访问过的目录，返回上一级时秒开不闪骨架屏，同时后台静默刷新 */
const dirCache = new Map<string, BrowseResponse>()

/** 把文件名去掉扩展名、把 . _ 换成空格，当标题显示 */
function titleOf(name: string) {
  return name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[._]+/g, ' ').trim() || name
}

function parentDirOf(rel: string): string {
  const idx = rel.lastIndexOf('/')
  return idx > 0 ? rel.slice(0, idx) : ''
}

/**
 * 片库目录（手机原生文件管理器风格）：
 * - 平时正常浏览，长按任意文件夹/视频（或点「选择」）无遮罩进入多选态并默认选中目标；
 * - 卡片右下角呈现圆形勾选标识，屏幕底部浮现横向图标+文字操作栏（移动 / 重命名 / 删除）；
 * - 点击「移动」后不弹遮罩窗，直接以正常目录交互自由切换任意文件夹，底栏点击「移动到这里」即完成。
 */
export function BrowseScreen({
  root, path, roots, folders = [], movies, progress,
  onBack, onNavigate, onDetail, onOpenClips, onOpenSearch, onLibraryChanged, onToast,
}: BrowseScreenProps) {
  const cacheKey = root === null ? '' : `${root}:${path}`
  const [data, setData] = useState<BrowseResponse | null>(() => (cacheKey ? dirCache.get(cacheKey) || null : null))
  const [error, setError] = useState('')
  const [refreshSeq, setRefreshSeq] = useState(0)

  // 多选态（仅在当前目录内有效）
  const [selecting, setSelecting] = useState(false)
  const [selectedRels, setSelectedRels] = useState<Set<string>>(() => new Set())

  // 移动态（跨目录持久，直到用户点「移动到这里」或「取消」）
  const [movingItems, setMovingItems] = useState<FsTarget[]>([])
  const [busyAction, setBusyAction] = useState(false)

  // 轻量弹窗：重命名 / 新建文件夹 / 删除确认
  const [renameTarget, setRenameTarget] = useState<FsTarget | null>(null)
  const [mkdirParent, setMkdirParent] = useState<MkdirParent | null>(null)
  const [deleteTargets, setDeleteTargets] = useState<FsTarget[]>([])

  const byId = useMemo(() => new Map(movies.map((m) => [m.id, m])), [movies])
  const [pageRef, pageVisible] = useInView<HTMLDivElement>(0)
  const crumbRef = useRef<HTMLDivElement>(null)

  const isMoving = movingItems.length > 0

  useEffect(() => {
    // 切换目录时退出多选态（移动态保持，方便用户跨目录挑选目标），滚动回顶
    setSelecting(false)
    setSelectedRels(new Set())
    pageRef.current?.parentElement?.scrollTo({ top: 0 })
    const el = crumbRef.current
    if (el) el.scrollTo({ left: el.scrollWidth, behavior: 'smooth' })
  }, [root, path, pageRef])

  useEffect(() => {
    if (root === null) {
      setData(null)
      setError('')
      return
    }
    let alive = true
    const cached = dirCache.get(cacheKey) || null
    setData(cached)
    setError('')
    fetchBrowse(root, path).then((d) => {
      dirCache.set(cacheKey, d)
      if (alive) setData(d)
    }).catch((e) => {
      if (!alive) return
      if (!cached) setError(e instanceof ApiError ? e.message : '读取目录失败')
    })
    return () => { alive = false }
  }, [root, path, cacheKey, refreshSeq])

  const rootInfo = root === null ? null : roots.find((r) => r.id === root) || null
  const segments = root === null || !path ? [] : path.split('/')
  const rootLabel = rootInfo ? (rootInfo.kind === 'shorts' ? '短视频' : '影库') : '影库'
  const pageTitle = root === null
    ? '影库'
    : segments.length > 0
      ? segments[segments.length - 1]
      : rootLabel
  const otherRoot = rootInfo ? roots.find((r) => r.id !== rootInfo.id) || null : null

  const entries = data?.entries || []
  const itemCount = root === null ? roots.length : data?.entries.length

  const selectedItems = useMemo<FsTarget[]>(() => {
    if (root === null || !selectedRels.size) return []
    return entries
      .filter((e) => selectedRels.has(e.rel))
      .map((e) => ({ root, rel: e.rel, name: e.name, kind: e.kind }))
  }, [root, entries, selectedRels])

  const allSelected = entries.length > 0 && selectedRels.size === entries.length

  const exitSelect = () => {
    setSelecting(false)
    setSelectedRels(new Set())
  }

  const enterSelectWith = (rel?: string) => {
    if (root === null || isMoving) return
    setSelecting(true)
    setSelectedRels(rel ? new Set([rel]) : new Set())
  }

  const toggleSelect = (rel: string) => {
    setSelectedRels((prev) => {
      const next = new Set(prev)
      if (next.has(rel)) next.delete(rel)
      else next.add(rel)
      return next
    })
  }

  const toggleSelectAll = () => {
    if (allSelected) setSelectedRels(new Set())
    else setSelectedRels(new Set(entries.map((e) => e.rel)))
  }

  const refreshAfterFs = (msg?: string) => {
    dirCache.clear()
    setRefreshSeq((n) => n + 1)
    onLibraryChanged()
    if (msg) onToast(msg)
  }

  // 进入移动选目录态：不弹遮罩弹窗，直接带着待移动清单正常浏览目录
  const startMove = () => {
    if (!selectedItems.length) return
    setMovingItems(selectedItems)
    exitSelect()
  }

  // 检查当前目录某个文件夹是不是正在被移动的文件夹自身或其子目录（禁止点进）
  const isBlockedMoveFolder = (r: number, rel: string) =>
    movingItems.some((m) => m.kind === 'dir' && m.root === r && (rel === m.rel || rel.startsWith(`${m.rel}/`)))

  // 当前所在目录是否允许「移动到这里」
  const canDropHere = useMemo(() => {
    if (!isMoving || root === null) return false
    // 如果处于被移动文件夹自身或其子目录下，不可移动
    if (movingItems.some((m) => m.kind === 'dir' && m.root === root && (path === m.rel || path.startsWith(`${m.rel}/`)))) {
      return false
    }
    // 至少有一项原本不在当前目录
    return movingItems.some((m) => !(m.root === root && parentDirOf(m.rel) === path))
  }, [isMoving, root, path, movingItems])

  const executeMoveHere = async () => {
    if (!canDropHere || root === null || busyAction) return
    setBusyAction(true)
    let okCount = 0
    let lastErr = ''
    for (const item of movingItems) {
      if (item.root === root && parentDirOf(item.rel) === path) continue
      try {
        await moveFsItem(item.root, item.rel, root, path)
        okCount++
      } catch (err) {
        lastErr = err instanceof ApiError ? err.message : '移动失败'
      }
    }
    setBusyAction(false)
    setMovingItems([])
    if (okCount > 0) {
      refreshAfterFs(lastErr ? `已移动 ${okCount} 项，部分失败：${lastErr}` : `已移动 ${okCount} 项到「${pageTitle}」`)
    } else if (lastErr) {
      onToast(lastErr)
    }
  }

  const executeDelete = async () => {
    if (!deleteTargets.length || busyAction) return
    const list = deleteTargets
    setDeleteTargets([])
    setBusyAction(true)
    let okCount = 0
    let lastErr = ''
    for (const item of list) {
      try {
        await deleteFsItem(item.root, item.rel)
        okCount++
      } catch (err) {
        lastErr = err instanceof ApiError ? err.message : '删除失败'
      }
    }
    setBusyAction(false)
    exitSelect()
    if (okCount > 0) {
      refreshAfterFs(lastErr ? `已删除 ${okCount} 项，部分失败：${lastErr}` : `已删除 ${okCount} 项`)
    } else if (lastErr) {
      onToast(lastErr)
    }
  }

  const rootSubtitle = (r: BrowseRoot) => {
    const dirCount = folders.find((f) => f.root === r.id)?.entries.length ?? 0
    const workCount = movies.filter((m) => m.root === r.id && !m.parentId).length
    if (workCount > 0) return r.kind === 'shorts' ? `${workCount} 条短视频` : `${workCount} 部影片`
    if (dirCount > 0) return `${dirCount} 个文件夹`
    return r.kind === 'shorts' ? '短视频' : '影库'
  }

  // 面包屑节点：直接从当前入口（影库 / 短视频）起步，不再多套一层只读根目录
  type CrumbItem = { label: string; onClick?: () => void }
  const crumbs: CrumbItem[] = []
  if (root !== null && rootInfo) {
    crumbs.push({
      label: rootLabel,
      onClick: segments.length > 0 ? () => onNavigate(root, '') : undefined,
    })
  }
  segments.forEach((seg, i) => {
    crumbs.push({
      label: seg,
      onClick: i < segments.length - 1
        ? () => onNavigate(root, segments.slice(0, i + 1).join('/'))
        : undefined,
    })
  })
  if (crumbs.length === 0) crumbs.push({ label: '影库' })

  const openSearch = () => {
    onOpenSearch(root === null ? null : { root, path, label: pageTitle })
  }

  const hasBottomBar = selecting || isMoving
  const movingLabel = movingItems.length === 1
    ? `「${movingItems[0].kind === 'dir' ? movingItems[0].name : titleOf(movingItems[0].name)}」`
    : `${movingItems.length} 项`

  return (
    <div
      ref={pageRef}
      className={cn(
        'mx-auto max-w-[820px]',
        hasBottomBar ? 'pb-[calc(7.5rem+env(safe-area-inset-bottom,0px))]' : PAGE_BOTTOM,
      )}
    >
      {/* 顶栏：多选态显示「取消 / 已选 N 项 / 全选」，其余保持标准返回+标题 */}
      {selecting ? (
        <div className="flex h-14 items-center justify-between px-4">
          <button type="button" onClick={exitSelect}
            className="inline-flex h-11 items-center text-[15px] font-medium text-m-fg-2 active:opacity-60">
            取消
          </button>
          <span className="text-[16px] font-semibold text-m-fg">
            {selectedRels.size > 0 ? `已选 ${selectedRels.size} 项` : '选择项目'}
          </span>
          <button type="button" onClick={toggleSelectAll} disabled={entries.length === 0}
            className="inline-flex h-11 items-center text-[15px] font-medium text-m-fg active:opacity-60 disabled:opacity-40">
            {allSelected ? '取消全选' : '全选'}
          </button>
        </div>
      ) : (
        <PageTop onBack={onBack} title={pageTitle} className="pr-2">
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            {isMoving ? (
              <button type="button" onClick={() => setMovingItems([])}
                className="inline-flex h-11 items-center px-2 text-[14px] font-medium text-m-fg-2 active:opacity-60">
                取消移动
              </button>
            ) : (
              <>
                {root !== null && (
                  <button type="button" onClick={() => setMkdirParent({ root, path, label: pageTitle })} aria-label="新建文件夹"
                    className="inline-flex h-11 w-11 items-center justify-center text-m-fg active:opacity-60">
                    <FolderPlus size={20} />
                  </button>
                )}
                {root !== null && entries.length > 0 && (
                  <button type="button" onClick={() => enterSelectWith()}
                    className="mr-0.5 inline-flex h-8 items-center rounded-full bg-m-glass px-3 text-[12px] font-medium text-m-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,.12)] active:opacity-70">
                    选择
                  </button>
                )}
                {rootInfo?.kind === 'shorts' && (
                  <button type="button" onClick={onOpenClips}
                    className="mr-0.5 inline-flex h-8 items-center gap-1.5 rounded-full bg-m-glass px-3 text-[12px] font-medium text-m-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,.12)] active:opacity-70">
                    <Clapperboard size={14} />刷短视频
                  </button>
                )}
                <button type="button" onClick={openSearch} aria-label="搜索片库"
                  className="inline-flex h-11 w-11 items-center justify-center text-m-fg active:opacity-60">
                  <Search size={20} />
                </button>
              </>
            )}
          </div>
        </PageTop>
      )}

      {/* 常驻路径条：顶层直接切换 影库 / 短视频 页签，进入子目录后显示面包屑，固定 h-10 不跳动 */}
      <nav aria-label="目录路径" className="flex h-10 items-center border-b border-m-line px-4 text-[13px] font-medium">
        {!path && roots.length > 1 && !selecting && !isMoving ? (
          <div role="tablist" className="flex h-full min-w-0 flex-1 items-center gap-5">
            {roots.map((r) => {
              const active = r.id === root
              const label = r.kind === 'shorts' ? '短视频' : '影库'
              return (
                <button
                  key={r.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => { if (!active) onNavigate(r.id, '') }}
                  className={cn(
                    'relative inline-flex h-full items-center text-[13.5px] transition-colors',
                    active ? 'font-semibold text-m-fg' : 'text-m-fg-3 active:text-m-fg-2',
                  )}
                >
                  {label}
                  {active && <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-m-accent" />}
                </button>
              )
            })}
          </div>
        ) : (
          <div ref={crumbRef} className="no-scrollbar flex min-w-0 flex-1 items-center overflow-x-auto">
            {crumbs.map((c, i) => (
              <span key={`${i}:${c.label}`} className="flex shrink-0 items-center">
                {i > 0 && <ChevronRight size={14} className="mx-0.5 text-m-fg-3/70" aria-hidden />}
                {c.onClick && !selecting ? (
                  <Crumb onClick={c.onClick}>{c.label}</Crumb>
                ) : (
                  <span className={cn('px-1', i === crumbs.length - 1 ? 'text-m-fg' : 'text-m-fg-3')}>{c.label}</span>
                )}
              </span>
            ))}
          </div>
        )}
        {itemCount != null && (
          <span className="ml-2 shrink-0 text-[12px] font-normal tabular-nums text-m-fg-3">{itemCount} 项</span>
        )}
      </nav>

      {/* 顶层「片库」：将各根目录作为统一文件夹展示 */}
      {root === null ? (
        roots.length === 0 ? (
          <p className="px-4 pt-10 text-center text-[14px] text-m-fg-2">还没有配置影片目录</p>
        ) : (
          <div className="grid grid-cols-3 gap-x-3 gap-y-5 px-4 pt-4 sm:grid-cols-4 md:grid-cols-5">
            {roots.map((r) => (
              <FolderCard
                key={r.id}
                name={r.name}
                sub={rootSubtitle(r)}
                badge={r.kind === 'shorts' ? <Clapperboard size={18} /> : undefined}
                onOpen={() => onNavigate(r.id, '')}
              />
            ))}
          </div>
        )
      ) : (
        <>
          {error && <p className="px-4 pt-6 text-[14px] text-m-fg-2">{error}</p>}

          {!data && !error && (
            <div aria-label="正在读取" className="grid grid-cols-3 gap-x-3 gap-y-5 px-4 pt-4 sm:grid-cols-4 md:grid-cols-5">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="animate-pulse">
                  <div className="aspect-[4/3] w-full rounded-[12px] bg-white/[.06]" />
                  <div className="mt-2 h-3.5 w-3/4 rounded bg-white/[.06]" />
                  <div className="mt-1.5 h-3 w-1/2 rounded bg-white/[.04]" />
                </div>
              ))}
            </div>
          )}

          {data && data.entries.length === 0 && (
            <div className="flex flex-col items-center px-4 pt-16 text-center text-[14px] text-m-fg-2">
              <p>{isMoving ? '这里是空的，可以直接移动到这里' : '这个文件夹是空的'}</p>
              {!isMoving && rootInfo?.kind === 'shorts' && (
                <button type="button" onClick={onOpenClips}
                  className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-full bg-m-glass px-4 text-[13px] font-medium text-m-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,.12)] active:opacity-70">
                  <Clapperboard size={15} />去刷短视频
                </button>
              )}
            </div>
          )}

          {data && data.entries.length > 0 && (
            <div className="grid grid-cols-3 gap-x-3 gap-y-5 px-4 pt-4 sm:grid-cols-4 md:grid-cols-5">
              {data.entries.map((e) => {
                const isSelected = selectedRels.has(e.rel)
                const isBeingMoved = isMoving && movingItems.some((m) => m.root === root && m.rel === e.rel)

                if (e.kind === 'dir') {
                  const blocked = isMoving && isBlockedMoveFolder(root, e.rel)
                  return (
                    <FolderCard
                      key={e.rel}
                      name={e.name}
                      sub={blocked ? '移动中' : (e.count != null ? `${e.count} 项` : undefined)}
                      selecting={selecting}
                      selected={isSelected}
                      disabled={blocked}
                      onOpen={() => {
                        if (selecting) toggleSelect(e.rel)
                        else if (!blocked) onNavigate(root, e.rel)
                      }}
                      onLongPress={!selecting && !isMoving ? () => enterSelectWith(e.rel) : undefined}
                    />
                  )
                }

                const movie = byId.get(e.movieId || '')
                return (
                  <VideoCard
                    key={e.rel}
                    entry={e}
                    movie={movie}
                    prog={movie ? workProgress(movie, progress) : undefined}
                    pageVisible={pageVisible}
                    selecting={selecting}
                    selected={isSelected}
                    dimmed={isMoving || isBeingMoved}
                    onOpen={(m) => {
                      if (selecting) toggleSelect(e.rel)
                      else if (!isMoving) onDetail(m)
                    }}
                    onLongPress={!selecting && !isMoving ? () => enterSelectWith(e.rel) : undefined}
                  />
                )
              })}
            </div>
          )}
        </>
      )}

      {/* 底部多选操作栏（无遮罩，横向图标 + 文字） */}
      {selecting && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-m-line bg-[#16171d]/95 backdrop-blur-md">
          <div className="mx-auto grid max-w-[560px] grid-cols-3 px-2 pt-1.5 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))]">
            <BottomAction
              icon={<FolderInput size={20} />}
              label="移动"
              disabled={selectedItems.length === 0 || busyAction}
              onClick={startMove}
            />
            <BottomAction
              icon={<Pencil size={20} />}
              label="重命名"
              disabled={selectedItems.length !== 1 || busyAction}
              onClick={() => selectedItems.length === 1 && setRenameTarget(selectedItems[0])}
            />
            <BottomAction
              icon={<Trash2 size={20} />}
              label="删除"
              danger
              disabled={selectedItems.length === 0 || busyAction}
              onClick={() => setDeleteTargets(selectedItems)}
            />
          </div>
        </div>
      )}

      {/* 底部移动粘贴栏（无遮罩：用户正常点目录浏览，随时新建文件夹或一键「移动到这里」） */}
      {isMoving && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-m-line bg-[#16171d]/95 backdrop-blur-md">
          <div className="mx-auto max-w-[560px] px-4 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
            <div className="mb-2.5 flex items-center justify-between gap-2 text-[12px] text-m-fg-2">
              <span className="truncate">正在移动 {movingLabel}</span>
              <span className="shrink-0 text-m-fg-3">
                {root === null ? '请先进入一个目录' : canDropHere ? `目标：${pageTitle}` : '已在当前目录'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busyAction}
                onClick={() => setMovingItems([])}
                className="inline-flex h-10 shrink-0 items-center justify-center rounded-full bg-m-glass px-4 text-[13.5px] font-medium text-m-fg-2 shadow-[inset_0_0_0_1px_rgba(255,255,255,.12)] active:opacity-70"
              >
                取消
              </button>
              {otherRoot && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => onNavigate(otherRoot.id, '')}
                  className="inline-flex h-10 shrink-0 items-center justify-center rounded-full bg-m-glass px-3 text-[12.5px] font-medium text-m-fg-2 shadow-[inset_0_0_0_1px_rgba(255,255,255,.12)] active:opacity-70"
                >
                  切到{otherRoot.kind === 'shorts' ? '短视频' : '影库'}
                </button>
              )}
              <button
                type="button"
                disabled={root === null || busyAction}
                onClick={() => root !== null && setMkdirParent({ root, path, label: pageTitle })}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-1 rounded-full bg-m-glass px-3 text-[13px] font-medium text-m-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,.12)] active:opacity-70 disabled:opacity-35"
              >
                <FolderPlus size={15} />新建
              </button>
              <button
                type="button"
                disabled={!canDropHere || busyAction}
                onClick={executeMoveHere}
                className="inline-flex h-10 min-w-0 flex-1 items-center justify-center rounded-full bg-m-btn px-4 text-[14px] font-semibold text-m-btn-fg active:scale-[.98] disabled:bg-m-surface-2 disabled:text-m-fg-3"
              >
                {busyAction ? '移动中…' : '移动到这里'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 重命名 / 新建文件夹 / 删除确认弹窗 */}
      <RenameDialog
        target={renameTarget}
        onClose={() => setRenameTarget(null)}
        onDone={(msg) => { exitSelect(); refreshAfterFs(msg) }}
      />
      <NewFolderDialog
        parent={mkdirParent}
        onClose={() => setMkdirParent(null)}
        onDone={(msg) => refreshAfterFs(msg)}
      />
      <ConfirmDialog
        open={deleteTargets.length > 0}
        onOpenChange={(o) => !o && setDeleteTargets([])}
        title={
          deleteTargets.length === 1
            ? `删除${deleteTargets[0].kind === 'dir' ? '文件夹' : '文件'}「${deleteTargets[0].kind === 'dir' ? deleteTargets[0].name : titleOf(deleteTargets[0].name)}」？`
            : `删除已选的 ${deleteTargets.length} 项？`
        }
        text={
          deleteTargets.some((t) => t.kind === 'dir')
            ? '所选文件夹及其中的全部子文件夹和影片都会从硬盘永久删除，无法恢复。'
            : '所选视频文件会从硬盘永久删除，无法恢复。'
        }
        okLabel="永久删除"
        onOk={executeDelete}
      />
    </div>
  )
}

/** 底部横向操作项（图标 + 文字） */
function BottomAction({
  icon, label, danger = false, disabled = false, onClick,
}: {
  icon: ReactNode
  label: string
  danger?: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex flex-col items-center justify-center gap-1 rounded-xl py-1.5 transition-opacity active:opacity-60 disabled:opacity-30',
        danger ? 'text-red-400' : 'text-m-fg',
      )}
    >
      {icon}
      <span className="text-[11px] font-medium leading-none">{label}</span>
    </button>
  )
}

/** 卡片右下角多选勾选圆标 */
function CheckBadge({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'pointer-events-none absolute bottom-1.5 right-1.5 z-10 inline-flex h-[22px] w-[22px] items-center justify-center rounded-full transition-all duration-150',
        checked
          ? 'bg-m-btn text-m-btn-fg shadow-[0_2px_8px_rgba(0,0,0,.45)]'
          : 'border-[1.5px] border-white/60 bg-black/45 backdrop-blur-sm',
      )}
    >
      {checked && <Check size={13} strokeWidth={3} />}
    </span>
  )
}

/** 轻量长按手势钩子：按住 450ms 进入多选态并默认选中当前项 */
function useLongPress(onLongPress?: () => void) {
  const timer = useRef<number | undefined>(undefined)
  const triggered = useRef(false)
  const start = useRef({ x: 0, y: 0 })
  const clear = () => { window.clearTimeout(timer.current); timer.current = undefined }
  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (!onLongPress) return
      triggered.current = false
      start.current = { x: e.clientX, y: e.clientY }
      clear()
      timer.current = window.setTimeout(() => { triggered.current = true; onLongPress() }, 450)
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!timer.current) return
      if (Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 10) clear()
    },
    onPointerUp: clear,
    onPointerCancel: clear,
    wasLongPress: () => {
      if (!triggered.current) return false
      triggered.current = false
      return true
    },
  }
}

/** 面包屑里可点击的上级目录 */
function Crumb({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick}
      className="inline-flex h-10 shrink-0 items-center px-1 text-m-fg-2 transition-colors active:opacity-60">
      {children}
    </button>
  )
}

/** 文件夹卡片：深炭蓝微立体文件夹图形（aspect-[4/3]），多选态右下角显示勾选图标 */
function FolderCard({
  name, sub, badge, selecting = false, selected = false, disabled = false, onOpen, onLongPress,
}: {
  name: string
  sub?: string
  badge?: ReactNode
  selecting?: boolean
  selected?: boolean
  disabled?: boolean
  onOpen: () => void
  onLongPress?: () => void
}) {
  const lp = useLongPress(onLongPress)
  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={lp.onPointerDown}
      onPointerMove={lp.onPointerMove}
      onPointerUp={lp.onPointerUp}
      onPointerCancel={lp.onPointerCancel}
      onContextMenu={(e) => { if (onLongPress) { e.preventDefault(); onLongPress() } }}
      onClick={() => { if (!lp.wasLongPress()) onOpen() }}
      className={cn(
        'group block w-full min-w-0 select-none text-left text-m-fg transition-opacity',
        disabled ? 'cursor-default opacity-35' : 'active:opacity-75',
      )}
    >
      <div className="relative aspect-[4/3] w-full pt-[9%]">
        {/* 文件夹背板与左上折耳 */}
        <span aria-hidden className="absolute left-0 top-0 h-[28%] w-[44%] rounded-tl-[8px] rounded-tr-[6px] bg-[#242733] shadow-[inset_0_1px_0_rgba(255,255,255,.08)]" />
        <span aria-hidden className="absolute inset-x-0 bottom-0 top-[9%] rounded-[10px] rounded-tl-[4px] bg-[#242733]" />
        {/* 文件夹前盖：柔和深色渐变 + 顶部 1px 内高光 */}
        <span aria-hidden
          className={cn(
            'absolute inset-x-0 bottom-0 top-[18%] flex items-center justify-center rounded-[10px] shadow-[inset_0_1px_0_rgba(255,255,255,.13),0_4px_12px_rgba(0,0,0,.28)] transition-all',
            selected && 'ring-2 ring-m-fg/75 brightness-110',
          )}
          style={{ background: 'linear-gradient(180deg, #323645 0%, #222530 100%)' }}>
          {badge && <span className="text-white/30">{badge}</span>}
        </span>
        {selecting && <CheckBadge checked={selected} />}
      </div>
      <span className="mt-2 line-clamp-2 block text-[13px] font-medium leading-[1.35] text-m-fg">{name}</span>
      {sub && <span className="mt-0.5 block truncate text-[11px] leading-[1.4] text-m-fg-3">{sub}</span>}
    </button>
  )
}

/** 视频卡片：与文件夹同比例（aspect-[4/3]），多选态右下角显示勾选图标 */
function VideoCard({
  entry, movie, prog, pageVisible, selecting = false, selected = false, dimmed = false, onOpen, onLongPress,
}: {
  entry: BrowseEntry
  movie: Movie | undefined
  prog?: ProgressItem
  pageVisible: boolean
  selecting?: boolean
  selected?: boolean
  dimmed?: boolean
  onOpen: (m: Movie) => void
  onLongPress?: () => void
}) {
  const [ref, inView] = useInView<HTMLButtonElement>(0.2)
  const lp = useLongPress(onLongPress)
  const playable = !movie || movie.playable
  const frame = pageVisible && inView && playable && movie
  const pct = prog ? Math.round(progressPct(prog)) : 0
  const meta = [movie?.durationText, movie?.sizeText].filter(Boolean).join(' · ')
  return (
    <button
      ref={ref}
      type="button"
      disabled={!movie || dimmed}
      onPointerDown={lp.onPointerDown}
      onPointerMove={lp.onPointerMove}
      onPointerUp={lp.onPointerUp}
      onPointerCancel={lp.onPointerCancel}
      onContextMenu={(e) => { if (onLongPress) { e.preventDefault(); onLongPress() } }}
      onClick={() => { if (!lp.wasLongPress() && movie) onOpen(movie) }}
      className={cn(
        'block w-full min-w-0 select-none text-left text-m-fg transition-opacity',
        dimmed ? 'cursor-default opacity-40' : playable ? 'active:opacity-75' : 'opacity-50',
      )}
    >
      <span className={cn(
        'relative block aspect-[4/3] w-full overflow-hidden rounded-[10px] bg-m-surface shadow-[inset_0_0_0_1px_rgba(255,255,255,.07)] transition-all',
        selected && 'ring-2 ring-m-fg/80',
      )}>
        <span aria-hidden className="grid h-full w-full place-items-center text-m-fg-3/45">
          {playable ? <Film size={20} /> : <Lock size={18} className="text-m-fg-2" />}
        </span>
        {frame && (
          <PreviewVideo movie={movie} mode="frame" at={previewStart(movie) * (movie.duration || 1)} active noCover className="absolute inset-0 bg-transparent" />
        )}
        {pct > 0 && (
          <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] bg-white/20">
            <span className="block h-full bg-m-accent" style={{ width: `${pct}%` }} />
          </span>
        )}
        {selecting && <CheckBadge checked={selected} />}
      </span>
      <span className="mt-2 line-clamp-2 block text-[13px] font-medium leading-[1.35] text-m-fg">{titleOf(entry.name)}</span>
      {meta && <span className="mt-0.5 block truncate text-[11px] leading-[1.4] text-m-fg-3">{meta}</span>}
    </button>
  )
}
