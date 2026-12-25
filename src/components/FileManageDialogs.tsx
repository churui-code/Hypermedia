import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Check, CircleAlert, Clapperboard, Folder, FolderPlus, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  ApiError, createFolder, deleteFsItem, fetchDirTree, moveFsItem, renameFsItem, type DirTreeRoot,
} from '@/lib/api'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { ConfirmDialog } from '@/mobile/ConfirmDialog'

export interface FsTarget {
  root: number
  rel: string
  name: string
  kind: 'dir' | 'video'
}

export interface MkdirParent {
  root: number
  path: string
  label: string
}

function splitExt(name: string, kind: 'dir' | 'video'): { stem: string; ext: string } {
  if (kind === 'dir') return { stem: name, ext: '' }
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return { stem: name, ext: '' }
  return { stem: name.slice(0, dot), ext: name.slice(dot) }
}

function parentDirOf(rel: string): string {
  const idx = rel.lastIndexOf('/')
  return idx > 0 ? rel.slice(0, idx) : ''
}

/* =====================================================================
   重命名弹窗：文件自动保护扩展名不误改，文件夹编辑完整名称
   ===================================================================== */
export function RenameDialog({
  target,
  onClose,
  onDone,
}: {
  target: FsTarget | null
  onClose: () => void
  onDone: (msg: string) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const { stem, ext } = useMemo(() => (target ? splitExt(target.name, target.kind) : { stem: '', ext: '' }), [target])
  const [val, setVal] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!target) return
    setVal(stem)
    setError('')
    setBusy(false)
    setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select() }, 30)
  }, [target, stem])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!target || busy) return
    const next = val.trim()
    if (!next) { setError('名称不能为空'); return }
    if (next === stem) { onClose(); return }
    setBusy(true)
    setError('')
    try {
      await renameFsItem(target.root, target.rel, ext ? `${next}${ext}` : next)
      onClose()
      onDone(`已重命名为「${next}」`)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '重命名失败，请稍后重试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-[420px] gap-0 rounded-2xl border border-m-line bg-m-surface-2 p-5 text-m-fg shadow-[0_24px_64px_rgba(0,0,0,.6)] [&>button]:hidden">
        <div className="flex items-center justify-between gap-2">
          <DialogTitle className="text-[17px] font-semibold text-m-fg">
            重命名{target?.kind === 'dir' ? '文件夹' : '文件'}
          </DialogTitle>
          <button type="button" onClick={onClose} aria-label="关闭"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-m-fg-3 hover:bg-white/10 hover:text-m-fg">
            <X size={16} />
          </button>
        </div>
        <DialogDescription className="mt-1 text-[12px] text-m-fg-3">
          {target?.kind === 'dir' ? '文件夹内影片的播放进度会自动保留' : '修改文件名后会自动保留播放进度与原格式后缀'}
        </DialogDescription>

        <form onSubmit={submit} className="mt-4">
          <div className={cn(
            'flex h-11 items-center gap-1 rounded-xl bg-m-glass px-3.5 shadow-[inset_0_0_0_1px_rgba(255,255,255,.12)] focus-within:shadow-[inset_0_0_0_1px_rgba(242,243,245,.38)]',
            error && 'shadow-[inset_0_0_0_1px_rgba(229,9,20,.65)]',
          )}>
            <input
              ref={inputRef}
              value={val}
              onChange={(e) => { setVal(e.target.value); if (error) setError('') }}
              placeholder={target?.kind === 'dir' ? '输入文件夹名称' : '输入新片名'}
              className="h-full min-w-0 flex-1 bg-transparent text-[14px] text-m-fg outline-none placeholder:text-m-fg-3"
            />
            {ext && <span className="shrink-0 font-mono text-[12px] text-m-fg-3">{ext}</span>}
          </div>

          {error && (
            <p className="mt-2 flex items-center gap-1.5 text-[12px] text-red-300">
              <CircleAlert size={13} className="shrink-0 text-m-accent" />
              <span>{error}</span>
            </p>
          )}

          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={onClose} disabled={busy}
              className="h-10 rounded-full bg-m-glass px-5 text-[14px] font-medium text-m-fg-2 ring-1 ring-white/10 hover:bg-white/[.12] hover:text-m-fg">
              取消
            </button>
            <button type="submit" disabled={busy || !val.trim()}
              className="h-10 rounded-full bg-m-btn px-5 text-[14px] font-semibold text-m-btn-fg transition-opacity hover:opacity-95 disabled:opacity-50">
              {busy ? '保存中…' : '保存'}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* =====================================================================
   新建文件夹弹窗
   ===================================================================== */
export function NewFolderDialog({
  parent,
  onClose,
  onDone,
}: {
  parent: MkdirParent | null
  onClose: () => void
  onDone: (msg: string) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!parent) return
    setName('')
    setError('')
    setBusy(false)
    setTimeout(() => inputRef.current?.focus(), 30)
  }, [parent])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!parent || busy) return
    const v = name.trim()
    if (!v) { setError('请输入文件夹名称'); return }
    setBusy(true)
    setError('')
    try {
      await createFolder(parent.root, parent.path, v)
      onClose()
      onDone(`已新建文件夹「${v}」`)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '新建失败，请稍后重试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={!!parent} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-[420px] gap-0 rounded-2xl border border-m-line bg-m-surface-2 p-5 text-m-fg shadow-[0_24px_64px_rgba(0,0,0,.6)] [&>button]:hidden">
        <div className="flex items-center justify-between gap-2">
          <DialogTitle className="text-[17px] font-semibold text-m-fg">新建文件夹</DialogTitle>
          <button type="button" onClick={onClose} aria-label="关闭"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-m-fg-3 hover:bg-white/10 hover:text-m-fg">
            <X size={16} />
          </button>
        </div>
        <DialogDescription className="mt-1 text-[12px] text-m-fg-3">
          将创建在「{parent?.label}」下
        </DialogDescription>

        <form onSubmit={submit} className="mt-4">
          <div className={cn(
            'flex h-11 items-center rounded-xl bg-m-glass px-3.5 shadow-[inset_0_0_0_1px_rgba(255,255,255,.12)] focus-within:shadow-[inset_0_0_0_1px_rgba(242,243,245,.38)]',
            error && 'shadow-[inset_0_0_0_1px_rgba(229,9,20,.65)]',
          )}>
            <input
              ref={inputRef}
              value={name}
              onChange={(e) => { setName(e.target.value); if (error) setError('') }}
              placeholder="输入新文件夹名称"
              className="h-full w-full bg-transparent text-[14px] text-m-fg outline-none placeholder:text-m-fg-3"
            />
          </div>

          {error && (
            <p className="mt-2 flex items-center gap-1.5 text-[12px] text-red-300">
              <CircleAlert size={13} className="shrink-0 text-m-accent" />
              <span>{error}</span>
            </p>
          )}

          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={onClose} disabled={busy}
              className="h-10 rounded-full bg-m-glass px-5 text-[14px] font-medium text-m-fg-2 ring-1 ring-white/10 hover:bg-white/[.12] hover:text-m-fg">
              取消
            </button>
            <button type="submit" disabled={busy || !name.trim()}
              className="h-10 rounded-full bg-m-btn px-5 text-[14px] font-semibold text-m-btn-fg transition-opacity hover:opacity-95 disabled:opacity-50">
              {busy ? '创建中…' : '创建'}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* =====================================================================
   移动目标选择弹窗：展示所有根目录与子目录树，支持跨目录移动 & 就地新建文件夹
   ===================================================================== */
export function MoveDialog({
  target,
  onClose,
  onDone,
}: {
  target: FsTarget | null
  onClose: () => void
  onDone: (msg: string) => void
}) {
  const [tree, setTree] = useState<DirTreeRoot[]>([])
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState<{ root: number; dir: string; label: string } | null>(null)
  const [creating, setCreating] = useState(false)
  const [newDirName, setNewDirName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const loadTree = async () => {
    setLoading(true)
    try {
      setTree(await fetchDirTree())
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '读取目录列表失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!target) return
    setSelected(null)
    setCreating(false)
    setNewDirName('')
    setError('')
    setBusy(false)
    loadTree()
  }, [target])

  const srcParent = target ? parentDirOf(target.rel) : ''

  const isDisabledDir = (rootId: number, dirRel: string) => {
    if (!target) return true
    // 禁止移动到当前所在位置
    if (rootId === target.root && dirRel === srcParent) return true
    // 禁止把文件夹移动到自身或其子目录下
    if (target.kind === 'dir' && rootId === target.root) {
      if (dirRel === target.rel || dirRel.startsWith(`${target.rel}/`)) return true
    }
    return false
  }

  const handleQuickMkdir = async (e: FormEvent) => {
    e.preventDefault()
    if (!selected || !newDirName.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      const res = await createFolder(selected.root, selected.dir, newDirName.trim())
      const createdName = newDirName.trim()
      setNewDirName('')
      setCreating(false)
      await loadTree()
      setSelected({ root: selected.root, dir: res.rel, label: `${selected.label} / ${createdName}` })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '新建文件夹失败')
    } finally {
      setBusy(false)
    }
  }

  const handleMove = async () => {
    if (!target || !selected || busy) return
    setBusy(true)
    setError('')
    try {
      await moveFsItem(target.root, target.rel, selected.root, selected.dir)
      onClose()
      onDone(`已移动到「${selected.label}」`)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '移动失败，请稍后重试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="flex max-h-[82vh] max-w-[460px] flex-col gap-0 overflow-hidden rounded-2xl border border-m-line bg-m-surface-2 p-0 text-m-fg shadow-[0_24px_64px_rgba(0,0,0,.6)] [&>button]:hidden">
        <div className="flex items-center justify-between gap-2 border-b border-m-line px-5 py-4">
          <div className="min-w-0">
            <DialogTitle className="truncate text-[16px] font-semibold text-m-fg">
              移动「{target ? splitExt(target.name, target.kind).stem : ''}」
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-[12px] text-m-fg-3">
              选择目标文件夹（支持跨影库目录移动）
            </DialogDescription>
          </div>
          <button type="button" onClick={onClose} aria-label="关闭"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-m-fg-3 hover:bg-white/10 hover:text-m-fg">
            <X size={16} />
          </button>
        </div>

        <div className="no-scrollbar flex-1 overflow-y-auto px-3 py-3">
          {loading && tree.length === 0 ? (
            <div className="space-y-2 px-2 py-4">
              {Array.from({ length: 5 }, (_, i) => (
                <div key={i} className="h-9 animate-pulse rounded-xl bg-white/[.05]" />
              ))}
            </div>
          ) : (
            <div className="space-y-3">
              {tree.map((r) => {
                const rootDisabled = isDisabledDir(r.id, '')
                const rootSelected = selected?.root === r.id && selected.dir === ''
                const rootIsCurrent = target?.root === r.id && srcParent === ''
                return (
                  <div key={r.id}>
                    <button
                      type="button"
                      disabled={rootDisabled}
                      onClick={() => { setSelected({ root: r.id, dir: '', label: r.name }); setError('') }}
                      className={cn(
                        'flex h-10 w-full items-center gap-2.5 rounded-xl px-3 text-left text-[14px] transition-colors',
                        rootSelected ? 'bg-white/[.14] font-semibold text-m-fg' : 'text-m-fg hover:bg-white/[.06]',
                        rootDisabled && 'cursor-not-allowed opacity-45 hover:bg-transparent',
                      )}
                    >
                      {r.kind === 'shorts' ? <Clapperboard size={16} className="shrink-0 text-m-fg-2" /> : <Folder size={16} className="shrink-0 text-m-fg-2" />}
                      <span className="min-w-0 flex-1 truncate font-medium">{r.name}</span>
                      {rootIsCurrent && <span className="text-[11px] text-m-fg-3">当前位置</span>}
                      {rootSelected && <Check size={16} className="shrink-0 text-m-fg" />}
                    </button>

                    {r.dirs.length > 0 && (
                      <div className="mt-0.5 space-y-0.5">
                        {r.dirs.map((d) => {
                          const disabled = isDisabledDir(r.id, d.rel)
                          const isSel = selected?.root === r.id && selected.dir === d.rel
                          const isCurrent = target?.root === r.id && srcParent === d.rel
                          const isSelf = target?.kind === 'dir' && target.root === r.id && d.rel === target.rel
                          return (
                            <button
                              key={d.rel}
                              type="button"
                              disabled={disabled}
                              onClick={() => { setSelected({ root: r.id, dir: d.rel, label: `${r.name} / ${d.rel}` }); setError('') }}
                              style={{ paddingLeft: `${12 + Math.min(d.depth, 4) * 18}px` }}
                              className={cn(
                                'flex h-9 w-full items-center gap-2 rounded-xl pr-3 text-left text-[13.5px] transition-colors',
                                isSel ? 'bg-white/[.14] font-semibold text-m-fg' : 'text-m-fg-2 hover:bg-white/[.06] hover:text-m-fg',
                                disabled && 'cursor-not-allowed opacity-40 hover:bg-transparent',
                              )}
                            >
                              <Folder size={15} className="shrink-0 text-m-fg-3" />
                              <span className="min-w-0 flex-1 truncate">{d.name}</span>
                              {isCurrent && <span className="text-[11px] text-m-fg-3">当前位置</span>}
                              {isSelf && <span className="text-[11px] text-m-fg-3">自身</span>}
                              {isSel && <Check size={15} className="shrink-0 text-m-fg" />}
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* 就地新建子文件夹 + 底部确认 */}
        <div className="border-t border-m-line px-5 py-3.5">
          {creating && selected && (
            <form onSubmit={handleQuickMkdir} className="mb-3 flex items-center gap-2">
              <input
                autoFocus
                value={newDirName}
                onChange={(e) => setNewDirName(e.target.value)}
                placeholder={`在「${selected.label}」下新建文件夹…`}
                className="h-9 min-w-0 flex-1 rounded-lg bg-m-glass px-3 text-[13px] text-m-fg outline-none ring-1 ring-white/15 focus:ring-white/35 placeholder:text-m-fg-3"
              />
              <button type="submit" disabled={busy || !newDirName.trim()}
                className="h-9 shrink-0 rounded-lg bg-white/15 px-3 text-[12px] font-medium text-m-fg hover:bg-white/20 disabled:opacity-40">
                创建
              </button>
              <button type="button" onClick={() => { setCreating(false); setNewDirName('') }}
                className="h-9 shrink-0 rounded-lg px-2 text-[12px] text-m-fg-3 hover:text-m-fg">
                取消
              </button>
            </form>
          )}

          {error && (
            <p className="mb-2.5 flex items-center gap-1.5 text-[12px] text-red-300">
              <CircleAlert size={13} className="shrink-0 text-m-accent" />
              <span>{error}</span>
            </p>
          )}

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={!selected || creating || busy}
              onClick={() => setCreating(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium text-m-fg-2 transition-colors hover:bg-white/[.07] hover:text-m-fg disabled:opacity-35"
            >
              <FolderPlus size={15} />新建文件夹
            </button>

            <div className="flex items-center gap-2">
              <button type="button" onClick={onClose} disabled={busy}
                className="h-10 rounded-full bg-m-glass px-4 text-[13.5px] font-medium text-m-fg-2 ring-1 ring-white/10 hover:bg-white/[.12] hover:text-m-fg">
                取消
              </button>
              <button type="button" onClick={handleMove} disabled={!selected || busy}
                className="h-10 rounded-full bg-m-btn px-5 text-[13.5px] font-semibold text-m-btn-fg transition-opacity hover:opacity-95 disabled:opacity-45">
                {busy ? '移动中…' : '移动到这里'}
              </button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/* =====================================================================
   删除确认弹窗（永久删除磁盘文件/文件夹）
   ===================================================================== */
export function DeleteFsDialog({
  target,
  onClose,
  onDone,
  onError,
}: {
  target: FsTarget | null
  onClose: () => void
  onDone: (msg: string) => void
  onError: (msg: string) => void
}) {
  const title = target
    ? `删除${target.kind === 'dir' ? '文件夹' : '文件'}「${splitExt(target.name, target.kind).stem}」？`
    : ''
  const text = target?.kind === 'dir'
    ? '该文件夹及其中的所有子文件夹和影片都会从硬盘永久删除，无法恢复。'
    : '该视频文件会从硬盘永久删除，无法恢复。'

  return (
    <ConfirmDialog
      open={!!target}
      onOpenChange={(o) => !o && onClose()}
      title={title}
      text={text}
      okLabel="永久删除"
      onOk={() => {
        if (!target) return
        const snap = target
        onClose()
        deleteFsItem(snap.root, snap.rel)
          .then(() => onDone(`已删除「${splitExt(snap.name, snap.kind).stem}」`))
          .catch((err) => onError(err instanceof ApiError ? err.message : '删除失败，请稍后重试'))
      }}
    />
  )
}
