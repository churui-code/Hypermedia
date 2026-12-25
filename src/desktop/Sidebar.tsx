import type { RefObject } from 'react'
import { Bookmark, Clapperboard, Folder, FolderOpen, Home, LogOut, Search, Settings, Tag, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Brand } from '@/mobile/ui'

export type DesktopNavKey = 'home' | 'browse' | 'shorts' | 'watchlist' | 'search' | 'tag' | 'settings' | 'watch'

export interface SourceFolderItem {
  name: string
  rel: string
  count?: number
}

export interface SidebarProps {
  active: DesktopNavKey
  activeBrowseRootKind: 'library' | 'shorts' | null
  activeSourceRel: string | null
  activeTag: string | null
  /** 通用影库下的一级片源文件夹（影库/片源名称） */
  sourceFolders: SourceFolderItem[]
  allTags: string[]
  watchlistCount: number
  source: 'disk' | 'demo'
  searchQuery: string
  searchInputRef: RefObject<HTMLInputElement | null>
  onSearchChange: (q: string) => void
  onSearchFocus: () => void
  onNav: (key: DesktopNavKey) => void
  onOpenSource: (rel: string) => void
  onOpenTag: (tag: string) => void
  onLogout: () => void
}

export function Sidebar({
  active, activeBrowseRootKind, activeSourceRel, activeTag, sourceFolders, allTags, watchlistCount, source,
  searchQuery, searchInputRef, onSearchChange, onSearchFocus, onNav, onOpenSource, onOpenTag, onLogout,
}: SidebarProps) {
  return (
    <aside className="fixed inset-y-0 left-0 z-30 flex w-[236px] flex-col border-r border-m-line bg-[#111217]/95 backdrop-blur-md">
      {/* 品牌字标 */}
      <div className="flex h-16 items-center justify-between px-5">
        <button type="button" onClick={() => onNav('home')} className="outline-none" aria-label="回到首页">
          <Brand />
        </button>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[.05] px-2 py-0.5 text-[11px] text-m-fg-3">
          <span className={cn('h-1.5 w-1.5 rounded-full', source === 'disk' ? 'bg-emerald-400' : 'bg-m-accent')} />
          {source === 'disk' ? '硬盘' : '演示'}
        </span>
      </div>

      {/* 全局快搜输入框（/ 或 ⌘K 聚焦） */}
      <div className="px-3.5 pb-3">
        <div className="flex h-9 items-center gap-2 rounded-xl bg-m-glass px-3 shadow-[inset_0_0_0_1px_rgba(255,255,255,.1)] transition-shadow focus-within:shadow-[inset_0_0_0_1px_rgba(242,243,245,.32)]">
          <Search size={15} className="shrink-0 text-m-fg-3" />
          <input
            ref={searchInputRef}
            value={searchQuery}
            onFocus={onSearchFocus}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="搜索影库…"
            aria-label="搜索影库"
            className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-m-fg outline-none placeholder:text-m-fg-3"
          />
          {searchQuery ? (
            <button type="button" onClick={() => onSearchChange('')} aria-label="清除搜索"
              className="text-m-fg-3 hover:text-m-fg">
              <X size={14} />
            </button>
          ) : (
            <kbd className="rounded bg-white/[.06] px-1.5 py-0.5 font-sans text-[10px] text-m-fg-3">/</kbd>
          )}
        </div>
      </div>

      {/* 可滚动导航区 */}
      <nav className="no-scrollbar flex-1 space-y-5 overflow-y-auto px-3 pb-4">
        <div className="space-y-0.5">
          <NavRow active={active === 'home'} icon={<Home size={17} />} label="首页" onClick={() => onNav('home')} />
          <NavRow
            active={active === 'browse' && activeBrowseRootKind === 'library' && !activeSourceRel}
            icon={<FolderOpen size={17} />}
            label="影库"
            onClick={() => onNav('browse')}
          />
          <NavRow
            active={active === 'shorts' || (active === 'browse' && activeBrowseRootKind === 'shorts')}
            icon={<Clapperboard size={17} />}
            label="短视频"
            onClick={() => onNav('shorts')}
          />
          <NavRow
            active={active === 'watchlist'}
            icon={<Bookmark size={17} />}
            label="我的片单"
            count={watchlistCount > 0 ? watchlistCount : undefined}
            onClick={() => onNav('watchlist')}
          />
        </div>

        {/* 通用影库下的一级片源文件夹直达 */}
        {sourceFolders.length > 0 && (
          <div>
            <div className="mb-1.5 px-2.5 text-[11px] font-semibold tracking-wider text-m-fg-3">片源目录</div>
            <div className="space-y-0.5">
              {sourceFolders.map((f) => (
                <NavRow
                  key={f.rel}
                  active={active === 'browse' && activeBrowseRootKind === 'library' && activeSourceRel === f.rel}
                  icon={<Folder size={16} />}
                  label={f.name}
                  count={f.count}
                  onClick={() => onOpenSource(f.rel)}
                />
              ))}
            </div>
          </div>
        )}

        {/* 手动标签（仅在用户打过标签后出现） */}
        {allTags.length > 0 && (
          <div>
            <div className="mb-1.5 px-2.5 text-[11px] font-semibold tracking-wider text-m-fg-3">我的标签</div>
            <div className="space-y-0.5">
              {allTags.map((t) => (
                <NavRow
                  key={t}
                  active={active === 'tag' && activeTag === t}
                  icon={<Tag size={15} />}
                  label={t}
                  onClick={() => onOpenTag(t)}
                />
              ))}
            </div>
          </div>
        )}
      </nav>

      {/* 底部工具 */}
      <div className="space-y-0.5 border-t border-m-line p-3">
        <NavRow active={active === 'settings'} icon={<Settings size={17} />} label="设置" onClick={() => onNav('settings')} />
        <button
          type="button"
          onClick={onLogout}
          className="flex h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-[13px] font-medium text-m-fg-3 transition-colors hover:bg-white/[.05] hover:text-m-fg"
        >
          <LogOut size={16} />
          <span>退出访问</span>
        </button>
      </div>
    </aside>
  )
}

function NavRow({
  active, icon, label, count, onClick,
}: {
  active: boolean
  icon: React.ReactNode
  label: string
  count?: number
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-[13.5px] transition-colors',
        active
          ? 'bg-white/[.1] font-semibold text-m-fg'
          : 'font-medium text-m-fg-2 hover:bg-white/[.05] hover:text-m-fg',
      )}
    >
      <span className={cn('shrink-0', active ? 'text-m-fg' : 'text-m-fg-3')}>{icon}</span>
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
      {count !== undefined && (
        <span className="shrink-0 text-[11px] tabular-nums text-m-fg-3">{count}</span>
      )}
    </button>
  )
}
