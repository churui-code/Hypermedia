import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import {
  ArrowLeft, Check, ChevronRight, Clapperboard, Film, Folder, FolderInput, FolderOpen, FolderPlus,
  LayoutGrid, List, Lock, MoreHorizontal, Pencil, Play, RefreshCw, Search, Trash2, X,
} from 'lucide-react'
import type { BrowseEntry, BrowseResponse, BrowseRoot, Movie, ProgressMap } from '@/types'
import { ApiError, deleteFsItem, fetchBrowse, moveFsItem } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ConfirmDialog } from '@/mobile/ConfirmDialog'
import {
  NewFolderDialog, RenameDialog, type FsTarget, type MkdirParent,
} from '@/components/FileManageDialogs'
import { PreviewVideo, previewStart, useInView } from '@/mobile/PreviewVideo'
import { progressPct, workProgress } from '@/mobile/contract'
import { FolderTile, VideoTile } from './ui'

export interface BrowseViewProps {
  root: number | null
  path: string
  roots: BrowseRoot[]
  folders: Array<{ root: number; entries: Array<{ name: string; rel: string }> }>
  movies: Movie[]
  progress: ProgressMap
  watchlist: string[]
  onNavigate: (root: number | null, path: string) => void
  onBack: () => void
  onDetail: (m: Movie) => void
  onPlay: (m: Movie) => void
  onToggleWatchlist: (m: Movie) => void
  onOpenShorts: () => void
  onConvertMp4?: (m: Movie) => void
  onLibraryChanged: () => void
  onToast: (msg: string) => void
}

const dirCache = new Map<string, BrowseResponse>()

function titleOf(name: string) {
  return name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[._]+/g, ' ').trim() || name
}

function parentDirOf(rel: string): string {
  const idx = rel.lastIndexOf('/')
  return idx > 0 ? rel.slice(0, idx) : ''
}

interface ContextMenuState {
  x: number
  y: number
  target: FsTarget
  movie?: Movie
}

interface MarqueeRect {
  left: number
  top: number
  width: number
  height: number
}

export function BrowseView({
  root, path, roots, folders, movies, progress, watchlist,
  onNavigate, onBack, onDetail, onPlay, onToggleWatchlist, onOpenShorts, onConvertMp4, onLibraryChanged, onToast,
}: BrowseViewProps) {
  const cacheKey = root === null ? '' : `${root}:${path}`
  const [data, setData] = useState<BrowseResponse | null>(() => (cacheKey ? dirCache.get(cacheKey) || null : null))
  const [error, setError] = useState('')
  const [view, setView] = useState<'grid' | 'list'>('grid')
  const [filter, setFilter] = useState('')
  const [refreshSeq, setRefreshSeq] = useState(0)

  // 多选状态（支持鼠标框选、⌘/Ctrl 点击、Shift 连选、右键操作）
  const [selectedRels, setSelectedRels] = useState<Set<string>>(() => new Set())
  const lastClickedRel = useRef<string | null>(null)

  // 鼠标框选矩形
  const containerRef = useRef<HTMLDivElement>(null)
  const [marquee, setMarquee] = useState<MarqueeRect | null>(null)
  const dragRef = useRef<{
    active: boolean
    dragging: boolean
    startX: number
    startY: number
    baseSelected: Set<string>
    additive: boolean
  }>({ active: false, dragging: false, startX: 0, startY: 0, baseSelected: new Set(), additive: false })

  // 右键菜单
  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null)

  // 剪贴板式移动态（跨目录持久，支持点击左侧边栏 / 面包屑 / 子目录自由切换）
  const [movingItems, setMovingItems] = useState<FsTarget[]>([])
  const [busyAction, setBusyAction] = useState(false)

  // 弹窗：重命名 / 新建文件夹 / 批量删除确认
  const [renameTarget, setRenameTarget] = useState<FsTarget | null>(null)
  const [mkdirParent, setMkdirParent] = useState<MkdirParent | null>(null)
  const [deleteTargets, setDeleteTargets] = useState<FsTarget[]>([])

  const byId = useMemo(() => new Map(movies.map((m) => [m.id, m])), [movies])
  const isMoving = movingItems.length > 0
  const hasSelection = selectedRels.size > 0

  useEffect(() => {
    setFilter('')
    setSelectedRels(new Set())
    setCtxMenu(null)
    lastClickedRel.current = null
  }, [root, path])

  useEffect(() => {
    if (root === null) { setData(null); setError(''); return }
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
  const canGoUp = root !== null && segments.length > 0
  const rootLabel = rootInfo ? (rootInfo.kind === 'shorts' ? '短视频' : '影库') : '影库'
  const pageTitle = root === null ? '影库' : segments.length > 0 ? segments[segments.length - 1] : rootLabel
  const otherRoot = rootInfo ? roots.find((r) => r.id !== rootInfo.id) || null : null

  const fq = filter.trim().toLowerCase()
  const filteredRoots = useMemo(
    () => (fq ? roots.filter((r) => r.name.toLowerCase().includes(fq)) : roots),
    [roots, fq],
  )
  const filteredEntries = useMemo(() => {
    const entries = data?.entries || []
    if (!fq) return entries
    return entries.filter((e) => titleOf(e.name).toLowerCase().includes(fq) || e.name.toLowerCase().includes(fq))
  }, [data, fq])

  const selectedItems = useMemo<FsTarget[]>(() => {
    if (root === null || !selectedRels.size) return []
    return filteredEntries
      .filter((e) => selectedRels.has(e.rel))
      .map((e) => ({ root, rel: e.rel, name: e.name, kind: e.kind }))
  }, [root, filteredEntries, selectedRels])

  const allSelected = filteredEntries.length > 0 && selectedRels.size === filteredEntries.length

  const clearSelection = useCallback(() => {
    setSelectedRels(new Set())
    lastClickedRel.current = null
  }, [])

  const refreshAfterFs = useCallback((msg?: string) => {
    dirCache.clear()
    setRefreshSeq((n) => n + 1)
    onLibraryChanged()
    if (msg) onToast(msg)
  }, [onLibraryChanged, onToast])

  // 关闭右键菜单（点击外部或滚动）
  useEffect(() => {
    if (!ctxMenu) return
    const close = () => setCtxMenu(null)
    window.addEventListener('pointerdown', close)
    window.addEventListener('scroll', close, true)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('scroll', close, true)
    }
  }, [ctxMenu])

  // 键盘快捷键：⌘A 全选、Esc 取消选择或取消移动、Delete/Backspace 删除已选
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (renameTarget || mkdirParent || deleteTargets.length > 0) return

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a' && root !== null && !isMoving && filteredEntries.length > 0) {
        e.preventDefault()
        setSelectedRels(new Set(filteredEntries.map((x) => x.rel)))
      } else if (e.key === 'Escape') {
        if (ctxMenu) setCtxMenu(null)
        else if (hasSelection) clearSelection()
        else if (isMoving) setMovingItems([])
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedItems.length > 0 && !isMoving) {
        e.preventDefault()
        setDeleteTargets(selectedItems)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [root, isMoving, filteredEntries, ctxMenu, hasSelection, clearSelection, selectedItems, renameTarget, mkdirParent, deleteTargets.length])

  // 框选：全局 pointermove / pointerup（只监听一次拖动生命周期）
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current
      if (!d.active) return
      const dx = e.clientX - d.startX
      const dy = e.clientY - d.startY
      if (!d.dragging) {
        if (Math.hypot(dx, dy) < 6) return
        d.dragging = true
      }
      const left = Math.min(d.startX, e.clientX)
      const top = Math.min(d.startY, e.clientY)
      const width = Math.abs(dx)
      const height = Math.abs(dy)
      const right = left + width
      const bottom = top + height
      setMarquee({ left, top, width, height })

      const nodes = containerRef.current?.querySelectorAll<HTMLElement>('[data-fs-rel]')
      if (!nodes) return
      const next = d.additive ? new Set(d.baseSelected) : new Set<string>()
      nodes.forEach((el) => {
        const r = el.getBoundingClientRect()
        const hit = !(r.right < left || r.left > right || r.bottom < top || r.top > bottom)
        const rel = el.dataset.fsRel
        if (!rel) return
        if (hit) next.add(rel)
      })
      setSelectedRels(next)
    }

    const onUp = () => {
      const d = dragRef.current
      if (!d.active) return
      const wasDragging = d.dragging
      d.active = false
      d.dragging = false
      setMarquee(null)
      // 单击空白处（未拖动且未按修饰键）→ 清空已选
      if (!wasDragging && !d.additive) {
        setSelectedRels(new Set())
        lastClickedRel.current = null
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [])

  const onCanvasPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || root === null || isMoving) return
    const targetEl = e.target as HTMLElement
    // 点击在按钮、输入框、链接、菜单上时不触发框选
    if (targetEl.closest('button, input, a, [role="button"], [role="menu"], [data-fs-rel]')) return
    setCtxMenu(null)
    dragRef.current = {
      active: true,
      dragging: false,
      startX: e.clientX,
      startY: e.clientY,
      baseSelected: new Set(selectedRels),
      additive: e.metaKey || e.ctrlKey || e.shiftKey,
    }
  }

  // 点击条目：支持 ⌘/Ctrl 多选、Shift 区间连选；处于多选态时单击即切换选中
  const handleItemClick = (
    e: ReactMouseEvent,
    entry: BrowseEntry,
    openDefault: () => void,
  ) => {
    if (isMoving) {
      if (entry.kind === 'dir' && root !== null && !isBlockedMoveFolder(root, entry.rel)) {
        onNavigate(root, entry.rel)
      }
      return
    }
    const meta = e.metaKey || e.ctrlKey
    if (e.shiftKey && lastClickedRel.current) {
      e.preventDefault()
      const list = filteredEntries.map((x) => x.rel)
      const a = list.indexOf(lastClickedRel.current)
      const b = list.indexOf(entry.rel)
      if (a >= 0 && b >= 0) {
        const [from, to] = a < b ? [a, b] : [b, a]
        setSelectedRels((prev) => {
          const next = new Set(prev)
          for (let i = from; i <= to; i++) next.add(list[i])
          return next
        })
        return
      }
    }
    if (meta || hasSelection) {
      e.preventDefault()
      lastClickedRel.current = entry.rel
      setSelectedRels((prev) => {
        const next = new Set(prev)
        if (next.has(entry.rel)) next.delete(entry.rel)
        else next.add(entry.rel)
        return next
      })
      return
    }
    openDefault()
  }

  const openContextMenu = (e: ReactMouseEvent, entry: BrowseEntry, movie?: Movie) => {
    if (root === null || isMoving) return
    e.preventDefault()
    e.stopPropagation()
    const target: FsTarget = { root, rel: entry.rel, name: entry.name, kind: entry.kind }
    // 右键的项不在当前多选集合里 → 单独选中它；已在多选集合里 → 保留批量选中
    if (!selectedRels.has(entry.rel)) {
      setSelectedRels(new Set([entry.rel]))
      lastClickedRel.current = entry.rel
    }
    const menuW = 188
    const menuH = 210
    const x = Math.min(e.clientX, window.innerWidth - menuW - 12)
    const y = Math.min(e.clientY, window.innerHeight - menuH - 12)
    setCtxMenu({ x: Math.max(12, x), y: Math.max(12, y), target, movie })
  }

  const startMove = (items: FsTarget[]) => {
    if (!items.length) return
    setCtxMenu(null)
    clearSelection()
    setMovingItems(items)
  }

  const isBlockedMoveFolder = (r: number, rel: string) =>
    movingItems.some((m) => m.kind === 'dir' && m.root === r && (rel === m.rel || rel.startsWith(`${m.rel}/`)))

  const canDropHere = useMemo(() => {
    if (!isMoving || root === null) return false
    if (movingItems.some((m) => m.kind === 'dir' && m.root === root && (path === m.rel || path.startsWith(`${m.rel}/`)))) {
      return false
    }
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
    clearSelection()
    if (okCount > 0) {
      refreshAfterFs(lastErr ? `已删除 ${okCount} 项，部分失败：${lastErr}` : `已删除 ${okCount} 项`)
    } else if (lastErr) {
      onToast(lastErr)
    }
  }

  const rootSub = (r: BrowseRoot) => {
    const count = movies.filter((m) => m.root === r.id && !m.parentId).length
    if (count > 0) return r.kind === 'shorts' ? `${count} 条短视频` : `${count} 部影片`
    const dirCount = folders.find((f) => f.root === r.id)?.entries.length ?? 0
    return dirCount > 0 ? `${dirCount} 个文件夹` : r.kind === 'shorts' ? '短视频' : '影库'
  }

  type Crumb = { label: string; onClick?: () => void }
  const crumbs: Crumb[] = []
  if (root !== null && rootInfo) {
    crumbs.push({ label: rootLabel, onClick: segments.length > 0 ? () => onNavigate(root, '') : undefined })
  }
  segments.forEach((seg, i) => {
    crumbs.push({
      label: seg,
      onClick: i < segments.length - 1 ? () => onNavigate(root, segments.slice(0, i + 1).join('/')) : undefined,
    })
  })
  if (crumbs.length === 0) crumbs.push({ label: '影库' })

  const itemCount = root === null ? filteredRoots.length : data ? filteredEntries.length : null
  const ctxBatchCount = ctxMenu && selectedRels.has(ctxMenu.target.rel) ? selectedItems.length : 1
  const ctxBatchTargets = ctxBatchCount > 1 ? selectedItems : (ctxMenu ? [ctxMenu.target] : [])
  const movingLabel = movingItems.length === 1
    ? `「${movingItems[0].kind === 'dir' ? movingItems[0].name : titleOf(movingItems[0].name)}」`
    : `${movingItems.length} 项`

  return (
    <div
      ref={containerRef}
      onPointerDown={onCanvasPointerDown}
      className={cn(
        'mx-auto min-h-screen max-w-[1440px] px-8 py-6',
        marquee && 'select-none',
        (hasSelection || isMoving) && 'pb-28',
      )}
    >
      {/* 固定顶栏：返回上一级 + 标题 + 新建文件夹 + 目录内过滤 + 视图切换 */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          {canGoUp && (
            <button
              type="button"
              onClick={onBack}
              aria-label="返回上一级"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[.06] text-m-fg transition-colors hover:bg-white/[.12]"
            >
              <ArrowLeft size={18} />
            </button>
          )}
          <h1 className="truncate text-[24px] font-semibold tracking-tight text-m-fg">{pageTitle}</h1>
        </div>

        <div className="flex items-center gap-2.5">
          {root !== null && (
            <button
              type="button"
              onClick={() => setMkdirParent({ root, path, label: pageTitle })}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-m-glass px-3.5 text-[13px] font-medium text-m-fg ring-1 ring-white/10 transition-colors hover:bg-white/15"
            >
              <FolderPlus size={15} />新建文件夹
            </button>
          )}
          {rootInfo?.kind === 'shorts' && !isMoving && (
            <button
              type="button"
              onClick={onOpenShorts}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-m-glass px-3.5 text-[13px] font-medium text-m-fg ring-1 ring-white/10 transition-colors hover:bg-white/15"
            >
              <Clapperboard size={15} />短视频剧场
            </button>
          )}

          <div className="flex h-9 w-[200px] items-center gap-2 rounded-full bg-m-glass px-3 ring-1 ring-white/10 focus-within:ring-white/30">
            <Search size={14} className="shrink-0 text-m-fg-3" />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="过滤当前目录…"
              className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-m-fg outline-none placeholder:text-m-fg-3"
            />
            {filter && (
              <button type="button" onClick={() => setFilter('')} aria-label="清除过滤" className="text-m-fg-3 hover:text-m-fg">
                <X size={13} />
              </button>
            )}
          </div>

          <div className="flex rounded-full bg-white/[.05] p-0.5 ring-1 ring-white/10">
            <button
              type="button"
              onClick={() => setView('grid')}
              aria-label="网格视图"
              className={cn('grid h-8 w-8 place-items-center rounded-full transition-colors', view === 'grid' ? 'bg-white/15 text-m-fg' : 'text-m-fg-3 hover:text-m-fg')}
            >
              <LayoutGrid size={15} />
            </button>
            <button
              type="button"
              onClick={() => setView('list')}
              aria-label="列表视图"
              className={cn('grid h-8 w-8 place-items-center rounded-full transition-colors', view === 'list' ? 'bg-white/15 text-m-fg' : 'text-m-fg-3 hover:text-m-fg')}
            >
              <List size={15} />
            </button>
          </div>
        </div>
      </div>

      {/* 常驻面包屑路径栏：高度固定，层级切换零跳动 */}
      <nav aria-label="目录路径" className="mt-4 flex h-10 items-center justify-between border-b border-m-line text-[13px] font-medium">
        <div className="no-scrollbar flex min-w-0 flex-1 items-center overflow-x-auto">
          {crumbs.map((c, i) => (
            <span key={`${i}:${c.label}`} className="flex shrink-0 items-center">
              {i > 0 && <ChevronRight size={14} className="mx-1 text-m-fg-3/70" />}
              {c.onClick ? (
                <button type="button" onClick={c.onClick} className="rounded px-1 py-1 text-m-fg-2 transition-colors hover:text-m-fg">
                  {c.label}
                </button>
              ) : (
                <span className="px-1 text-m-fg">{c.label}</span>
              )}
            </span>
          ))}
        </div>
        <div className="ml-4 flex shrink-0 items-center gap-3 text-[12px] font-normal text-m-fg-3">
          {root !== null && !isMoving && filteredEntries.length > 0 && (
            <span className="hidden lg:inline">拖拽空白框选 · 右键管理</span>
          )}
          {itemCount !== null && <span className="tabular-nums">{itemCount} 项</span>}
        </div>
      </nav>

      {/* 内容区 */}
      <div className="pt-6">
        {root === null ? (
          filteredRoots.length === 0 ? (
            <EmptyBox text={fq ? `没有匹配「${filter}」的目录` : '还没有配置影片目录'} />
          ) : view === 'grid' ? (
            <div className="grid grid-cols-3 gap-x-5 gap-y-7 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {filteredRoots.map((r) => (
                <FolderTile
                  key={r.id}
                  name={r.name}
                  sub={rootSub(r)}
                  badge={r.kind === 'shorts' ? <Clapperboard size={22} /> : undefined}
                  onOpen={() => onNavigate(r.id, '')}
                />
              ))}
            </div>
          ) : (
            <div className="divide-y divide-m-line rounded-2xl border border-m-line bg-white/[.02]">
              {filteredRoots.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onNavigate(r.id, '')}
                  className="flex w-full items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-white/[.04]"
                >
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/[.06] text-m-fg-2">
                    {r.kind === 'shorts' ? <Clapperboard size={18} /> : <Folder size={18} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-m-fg">{r.name}</span>
                    <span className="block text-[12px] text-m-fg-3">{rootSub(r)}</span>
                  </span>
                  <ChevronRight size={16} className="text-m-fg-3" />
                </button>
              ))}
            </div>
          )
        ) : error ? (
          <EmptyBox text={error} />
        ) : !data ? (
          <div className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="animate-pulse">
                <div className="aspect-[16/10] w-full rounded-[12px] bg-white/[.05]" />
                <div className="mt-2.5 h-4 w-3/4 rounded bg-white/[.05]" />
                <div className="mt-1.5 h-3 w-1/2 rounded bg-white/[.04]" />
              </div>
            ))}
          </div>
        ) : filteredEntries.length === 0 ? (
          <EmptyBox text={isMoving ? '这里是空的，可以直接移动到这里' : fq ? `当前目录下没有匹配「${filter}」的内容` : '这个文件夹是空的'} />
        ) : view === 'grid' ? (
          <div className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
            {filteredEntries.map((e) => {
              const selected = selectedRels.has(e.rel)
              const blocked = isMoving && e.kind === 'dir' && isBlockedMoveFolder(root, e.rel)
              const dimmed = isMoving && (e.kind === 'video' || blocked)

              if (e.kind === 'dir') {
                return (
                  <div
                    key={e.rel}
                    data-fs-rel={e.rel}
                    onContextMenu={(ev) => openContextMenu(ev, e)}
                    onDoubleClick={() => { if (!blocked) onNavigate(root, e.rel) }}
                    className={cn(
                      'group/tile relative min-w-0 rounded-2xl p-1.5 -m-1.5 transition-all',
                      selected && 'bg-white/[.08] ring-1 ring-white/40',
                      dimmed && 'opacity-35',
                    )}
                  >
                    <div onClick={(ev) => { ev.stopPropagation(); handleItemClick(ev, e, () => onNavigate(root, e.rel)) }}>
                      <FolderTile
                        name={e.name}
                        sub={blocked ? '移动中' : (e.count != null ? `${e.count} 项` : undefined)}
                        onOpen={() => {}}
                      />
                    </div>
                    {!isMoving && (
                      <>
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation()
                            openContextMenu(ev, e)
                          }}
                          aria-label={`管理 ${e.name}`}
                          className="absolute right-3 top-[22%] z-20 inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-m-fg opacity-0 ring-1 ring-white/15 backdrop-blur-md transition-opacity hover:bg-black/85 group-hover/tile:opacity-100"
                        >
                          <MoreHorizontal size={16} />
                        </button>
                        {(hasSelection || selected) && (
                          <SelectCornerBadge checked={selected} className="bottom-[54px] right-3" />
                        )}
                      </>
                    )}
                  </div>
                )
              }

              const movie = byId.get(e.movieId || '')
              if (!movie) return null
              return (
                <div
                  key={e.rel}
                  data-fs-rel={e.rel}
                  onContextMenu={(ev) => openContextMenu(ev, e, movie)}
                  onDoubleClick={() => { if (!isMoving) onDetail(movie) }}
                  className={cn(
                    'group/tile relative min-w-0 rounded-2xl p-1.5 -m-1.5 transition-all',
                    selected && 'bg-white/[.08] ring-1 ring-white/40',
                    dimmed && 'pointer-events-none opacity-35',
                  )}
                >
                  <div
                    onClickCapture={(ev) => {
                      if (isMoving || hasSelection || ev.metaKey || ev.ctrlKey || ev.shiftKey) {
                        ev.stopPropagation()
                        ev.preventDefault()
                        handleItemClick(ev, e, () => onDetail(movie))
                      }
                    }}
                  >
                    <VideoTile
                      movie={movie}
                      titleOverride={titleOf(e.name)}
                      subtitleOverride={[movie.durationText, movie.sizeText].filter(Boolean).join(' · ')}
                      progress={progress}
                      inWatchlist={watchlist.includes(movie.id)}
                      onDetail={onDetail}
                      onPlay={onPlay}
                      onToggleWatchlist={onToggleWatchlist}
                    />
                  </div>
                  {!isMoving && (
                    <>
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation()
                          openContextMenu(ev, e, movie)
                        }}
                        aria-label={`管理 ${e.name}`}
                        className="absolute right-3 top-3 z-20 inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-m-fg opacity-0 ring-1 ring-white/15 backdrop-blur-md transition-opacity hover:bg-black/85 group-hover/tile:opacity-100"
                      >
                        <MoreHorizontal size={16} />
                      </button>
                      {(hasSelection || selected) && (
                        <SelectCornerBadge checked={selected} className="bottom-[54px] right-3" />
                      )}
                    </>
                  )}
                </div>
              )
            })}
          </div>
        ) : (
          <div className="divide-y divide-m-line rounded-2xl border border-m-line bg-white/[.02]">
            {filteredEntries.map((e) => {
              const selected = selectedRels.has(e.rel)
              const blocked = isMoving && e.kind === 'dir' && isBlockedMoveFolder(root, e.rel)
              const movie = e.kind === 'video' ? byId.get(e.movieId || '') : undefined
              return e.kind === 'dir' ? (
                <div
                  key={e.rel}
                  data-fs-rel={e.rel}
                  onContextMenu={(ev) => openContextMenu(ev, e)}
                  onClick={(ev) => handleItemClick(ev, e, () => { if (!blocked) onNavigate(root, e.rel) })}
                  onDoubleClick={() => { if (!blocked) onNavigate(root, e.rel) }}
                  className={cn(
                    'group flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors',
                    selected ? 'bg-white/[.1]' : 'hover:bg-white/[.04]',
                    blocked && 'pointer-events-none opacity-35',
                  )}
                >
                  {hasSelection && <InlineCheck checked={selected} />}
                  <span className="grid h-12 w-20 shrink-0 place-items-center rounded-lg bg-white/[.05] text-m-fg-2">
                    <Folder size={20} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-m-fg">{e.name}</span>
                    <span className="block text-[12px] text-m-fg-3">{blocked ? '移动中' : (e.count != null ? `${e.count} 项` : '')}</span>
                  </span>
                  {!isMoving && (
                    <button
                      type="button"
                      onClick={(ev) => { ev.stopPropagation(); openContextMenu(ev, e) }}
                      aria-label={`管理 ${e.name}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full text-m-fg-3 opacity-0 hover:bg-white/10 hover:text-m-fg group-hover:opacity-100"
                    >
                      <MoreHorizontal size={16} />
                    </button>
                  )}
                  <ChevronRight size={16} className="shrink-0 text-m-fg-3" />
                </div>
              ) : (
                <VideoListRow
                  key={e.rel}
                  entry={e}
                  movie={movie}
                  progress={progress}
                  hasSelection={hasSelection}
                  selected={selected}
                  dimmed={isMoving}
                  onRowClick={(ev) => movie && handleItemClick(ev, e, () => (movie.playable ? onPlay(movie) : onDetail(movie)))}
                  onRowDoubleClick={() => { if (!isMoving && movie) (movie.playable ? onPlay(movie) : onDetail(movie)) }}
                  onContextMenu={(ev) => openContextMenu(ev, e, movie)}
                  onPlay={onPlay}
                />
              )
            })}
          </div>
        )}
      </div>

      {/* 鼠标框选半透明选框 */}
      {marquee && (
        <div
          aria-hidden
          className="pointer-events-none fixed z-40 rounded-md border border-white/50 bg-white/[.1]"
          style={{ left: marquee.left, top: marquee.top, width: marquee.width, height: marquee.height }}
        />
      )}

      {/* 右键上下文菜单 */}
      {ctxMenu && (
        <div
          role="menu"
          onPointerDown={(e) => e.stopPropagation()}
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          className="fixed z-50 w-[188px] rounded-xl border border-m-line bg-[#1d1f27]/95 p-1.5 text-m-fg shadow-[0_18px_48px_rgba(0,0,0,.65)] backdrop-blur-md"
        >
          {ctxBatchCount === 1 ? (
            <>
              <CtxItem
                icon={ctxMenu.target.kind === 'dir' ? <FolderOpen size={15} /> : <Play size={15} />}
                label={ctxMenu.target.kind === 'dir' ? '打开文件夹' : '立即播放'}
                onClick={() => {
                  const snap = ctxMenu
                  setCtxMenu(null)
                  clearSelection()
                  if (snap.target.kind === 'dir') onNavigate(snap.target.root, snap.target.rel)
                  else if (snap.movie) onPlay(snap.movie)
                }}
              />
              <CtxItem
                icon={<Pencil size={15} />}
                label="重命名"
                onClick={() => { const t = ctxMenu.target; setCtxMenu(null); setRenameTarget(t) }}
              />
              <CtxItem
                icon={<FolderInput size={15} />}
                label="移动到…"
                onClick={() => startMove([ctxMenu.target])}
              />
              {onConvertMp4 && ctxMenu.target.kind === 'video' && ctxMenu.movie && ctxMenu.movie.format.toLowerCase() !== 'mp4' && (
                <CtxItem
                  icon={<RefreshCw size={15} />}
                  label="转为标准 MP4"
                  onClick={() => {
                    const m = ctxMenu.movie
                    setCtxMenu(null)
                    clearSelection()
                    if (m) onConvertMp4(m)
                  }}
                />
              )}
              <div className="my-1 h-px bg-m-line" />
              <CtxItem
                icon={<Trash2 size={15} />}
                label="删除"
                danger
                onClick={() => { const t = ctxMenu.target; setCtxMenu(null); setDeleteTargets([t]) }}
              />
            </>
          ) : (
            <>
              <div className="px-2.5 py-1.5 text-[11px] font-medium text-m-fg-3">已选 {ctxBatchCount} 项</div>
              <CtxItem
                icon={<FolderInput size={15} />}
                label={`移动 ${ctxBatchCount} 项…`}
                onClick={() => startMove(ctxBatchTargets)}
              />
              <div className="my-1 h-px bg-m-line" />
              <CtxItem
                icon={<Trash2 size={15} />}
                label={`删除 ${ctxBatchCount} 项`}
                danger
                onClick={() => { setCtxMenu(null); setDeleteTargets(ctxBatchTargets) }}
              />
            </>
          )}
        </div>
      )}

      {/* 底部多选悬浮操作栏（无遮罩，居中于主舞台） */}
      {hasSelection && !isMoving && (
        <div className="pointer-events-none fixed bottom-6 left-[236px] right-0 z-40 flex justify-center px-6">
          <div className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-white/15 bg-[#191b22]/95 px-3 py-2 shadow-[0_18px_48px_rgba(0,0,0,.65)] backdrop-blur-md">
            <span className="px-2.5 text-[13px] font-semibold text-m-fg">已选 {selectedItems.length} 项</span>
            <button
              type="button"
              onClick={() => allSelected ? clearSelection() : setSelectedRels(new Set(filteredEntries.map((e) => e.rel)))}
              className="h-8 rounded-full px-3 text-[12px] font-medium text-m-fg-2 transition-colors hover:bg-white/10 hover:text-m-fg"
            >
              {allSelected ? '取消全选' : '全选'}
            </button>
            <span className="mx-1 h-4 w-px bg-m-line" />
            <FloatBarBtn icon={<FolderInput size={15} />} label="移动" onClick={() => startMove(selectedItems)} />
            <FloatBarBtn
              icon={<Pencil size={15} />}
              label="重命名"
              disabled={selectedItems.length !== 1}
              onClick={() => selectedItems.length === 1 && setRenameTarget(selectedItems[0])}
            />
            <FloatBarBtn
              icon={<Trash2 size={15} />}
              label="删除"
              danger
              onClick={() => setDeleteTargets(selectedItems)}
            />
            <button
              type="button"
              onClick={clearSelection}
              aria-label="退出多选"
              className="ml-1 inline-flex h-8 w-8 items-center justify-center rounded-full text-m-fg-3 transition-colors hover:bg-white/10 hover:text-m-fg"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      {/* 底部移动粘贴悬浮栏（无遮罩：用户自由点边栏、面包屑或文件夹浏览目标位置） */}
      {isMoving && (
        <div className="pointer-events-none fixed bottom-6 left-[236px] right-0 z-40 flex justify-center px-6">
          <div className="pointer-events-auto flex items-center gap-3 rounded-full border border-white/15 bg-[#191b22]/95 py-2 pl-5 pr-2.5 shadow-[0_18px_48px_rgba(0,0,0,.65)] backdrop-blur-md">
            <div className="text-[13px]">
              <span className="font-semibold text-m-fg">正在移动 {movingLabel}</span>
              <span className="ml-2 text-m-fg-3">
                {root === null ? '请先进入一个目录' : canDropHere ? `目标：${pageTitle}` : '已在当前目录'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={busyAction}
                onClick={() => setMovingItems([])}
                className="h-9 rounded-full bg-white/[.08] px-3.5 text-[13px] font-medium text-m-fg-2 transition-colors hover:bg-white/15 hover:text-m-fg"
              >
                取消
              </button>
              {otherRoot && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => onNavigate(otherRoot.id, '')}
                  className="h-9 rounded-full bg-white/[.08] px-3.5 text-[13px] font-medium text-m-fg-2 transition-colors hover:bg-white/15 hover:text-m-fg"
                >
                  切到{otherRoot.kind === 'shorts' ? '短视频' : '影库'}
                </button>
              )}
              <button
                type="button"
                disabled={root === null || busyAction}
                onClick={() => root !== null && setMkdirParent({ root, path, label: pageTitle })}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white/[.08] px-3.5 text-[13px] font-medium text-m-fg transition-colors hover:bg-white/15 disabled:opacity-35"
              >
                <FolderPlus size={14} />新建文件夹
              </button>
              <button
                type="button"
                disabled={!canDropHere || busyAction}
                onClick={executeMoveHere}
                className="h-9 rounded-full bg-m-btn px-5 text-[13px] font-semibold text-m-btn-fg transition-opacity hover:opacity-95 disabled:bg-m-surface-2 disabled:text-m-fg-3"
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
        onDone={(msg) => { clearSelection(); refreshAfterFs(msg) }}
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

function SelectCornerBadge({ checked, className }: { checked: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'pointer-events-none absolute z-20 inline-flex h-[22px] w-[22px] items-center justify-center rounded-full transition-all',
        checked
          ? 'bg-m-btn text-m-btn-fg shadow-[0_2px_8px_rgba(0,0,0,.5)]'
          : 'border-[1.5px] border-white/60 bg-black/50 backdrop-blur-sm',
        className,
      )}
    >
      {checked && <Check size={13} strokeWidth={3} />}
    </span>
  )
}

function InlineCheck({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors',
        checked ? 'bg-m-btn text-m-btn-fg' : 'border border-white/45 bg-black/30',
      )}
    >
      {checked && <Check size={12} strokeWidth={3} />}
    </span>
  )
}

function CtxItem({ icon, label, danger = false, onClick }: { icon: ReactNode; label: string; danger?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn(
        'flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] font-medium transition-colors',
        danger ? 'text-red-400 hover:bg-red-500/15 hover:text-red-300' : 'text-m-fg hover:bg-white/10',
      )}
    >
      <span className={danger ? '' : 'text-m-fg-2'}>{icon}</span>
      <span>{label}</span>
    </button>
  )
}

function FloatBarBtn({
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
        'inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-35',
        danger ? 'text-red-400 hover:bg-red-500/15 hover:text-red-300' : 'text-m-fg hover:bg-white/10',
      )}
    >
      {icon}
      <span>{label}</span>
    </button>
  )
}

function VideoListRow({
  entry, movie, progress, hasSelection, selected, dimmed, onRowClick, onRowDoubleClick, onContextMenu, onPlay,
}: {
  entry: BrowseEntry
  movie?: Movie
  progress: ProgressMap
  hasSelection: boolean
  selected: boolean
  dimmed: boolean
  onRowClick: (e: ReactMouseEvent) => void
  onRowDoubleClick: () => void
  onContextMenu: (e: ReactMouseEvent) => void
  onPlay: (m: Movie) => void
}) {
  const [ref, inView] = useInView<HTMLDivElement>(0.15)
  if (!movie) return null
  const playable = movie.playable
  const wp = workProgress(movie, progress)
  const pct = wp ? Math.round(progressPct(wp)) : 0
  return (
    <div
      ref={ref}
      data-fs-rel={entry.rel}
      onClick={onRowClick}
      onDoubleClick={onRowDoubleClick}
      onContextMenu={onContextMenu}
      className={cn(
        'group flex cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors',
        selected ? 'bg-white/[.1]' : 'hover:bg-white/[.04]',
        dimmed ? 'pointer-events-none opacity-35' : !playable && 'opacity-55',
      )}
    >
      {hasSelection && <InlineCheck checked={selected} />}
      <span className="relative h-12 w-20 shrink-0 overflow-hidden rounded-lg bg-m-surface ring-1 ring-white/[.07]">
        <span className="grid h-full w-full place-items-center text-m-fg-3/45">
          {playable ? <Film size={16} /> : <Lock size={15} />}
        </span>
        {inView && playable && movie.format.toLowerCase() !== 'mkv' && (
          <PreviewVideo movie={movie} mode="frame" at={wp ? wp.position : previewStart(movie) * (movie.duration || 1)} active noCover className="absolute inset-0 bg-transparent" />
        )}
        {pct > 0 && (
          <span className="absolute inset-x-0 bottom-0 h-[2.5px] bg-white/20">
            <span className="block h-full bg-m-accent" style={{ width: `${pct}%` }} />
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium text-m-fg">{titleOf(entry.name)}</span>
        <span className="mt-0.5 block truncate text-[12px] text-m-fg-3">
          {[movie.durationText, movie.sizeText, movie.format.toUpperCase(), pct > 0 ? `看到 ${pct}%` : ''].filter(Boolean).join(' · ')}
        </span>
      </span>
      {playable && !hasSelection && !dimmed && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onPlay(movie) }}
          aria-label={`播放 ${movie.title}`}
          className="inline-flex h-8 items-center gap-1 rounded-full bg-white/10 px-3 text-[12px] font-medium text-m-fg opacity-0 transition-all hover:bg-m-btn hover:text-m-btn-fg group-hover:opacity-100"
        >
          <Play size={12} fill="currentColor" />播放
        </button>
      )}
      {!dimmed && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onContextMenu(e) }}
          aria-label={`管理 ${entry.name}`}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-m-fg-3 opacity-0 hover:bg-white/10 hover:text-m-fg group-hover:opacity-100"
        >
          <MoreHorizontal size={16} />
        </button>
      )}
    </div>
  )
}

function EmptyBox({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-m-line py-24 text-center text-[14px] text-m-fg-2">
      {text}
    </div>
  )
}
