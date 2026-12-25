import { useEffect, useState } from 'react'
import { Search, X, Bell, ChevronDown, Play, LogOut } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Page } from '@/types'

export interface NavItem {
  key: string
  label: string
  icon: LucideIcon
  page: Page
  category?: string
}

export const DESKTOP_NAV: NavItem[] = [
  { key: 'home', label: '首页', icon: Play, page: 'home' },
  { key: '电视剧', label: '剧集', icon: Play, page: 'library', category: '电视剧' },
  { key: '电影', label: '电影', icon: Play, page: 'library', category: '电影' },
  { key: '动画', label: '动画', icon: Play, page: 'library', category: '动画' },
  { key: '纪录片', label: '纪录片', icon: Play, page: 'library', category: '纪录片' },
  { key: '短视频', label: '短视频', icon: Play, page: 'library', category: '短视频' },
]

interface DesktopTopNavProps {
  activeKey: string
  onSelect: (item: NavItem) => void
  onSearch: (q: string) => void
  onOpenSettings: () => void
  onOpenLibrary: () => void
  onLogout: () => void
  scrolled: boolean
  source: 'disk' | 'demo'
  total: number
  watched: number
}

export function DesktopTopNav({ activeKey, onSelect, onSearch, onOpenSettings, onOpenLibrary, onLogout, scrolled, source, total, watched }: DesktopTopNavProps) {
  const [searchOpen, setSearchOpen] = useState(false)
  const [q, setQ] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => { if (!searchOpen) setQ('') }, [searchOpen])
  useEffect(() => {
    if (!menuOpen) return
    const close = () => setMenuOpen(false)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [menuOpen])

  return (
    <header className={cn(
      'fixed inset-x-0 top-0 z-40 flex h-[68px] items-center gap-6 px-8 transition-colors lg:px-12',
      scrolled || searchOpen ? 'bg-[#141414]' : 'bg-gradient-to-b from-black/80 to-transparent'
    )}>
      <button type="button" onClick={() => onSelect(DESKTOP_NAV[0])} className="shrink-0 text-primary" aria-label="首页">
        <span className="font-serif text-[28px] font-black leading-none tracking-tighter">映室</span>
      </button>

      <nav className="flex flex-1 items-center gap-5">
        {DESKTOP_NAV.map((item) => (
          <button key={item.key} type="button" onClick={() => onSelect(item)}
            className={cn(
              'text-[13px] transition-colors',
              activeKey === item.key ? 'font-semibold text-white' : 'text-white/70 hover:text-white'
            )}>
            {item.label}
          </button>
        ))}
      </nav>

      <div className="flex items-center gap-4">
        <div className={cn('flex items-center transition-all', searchOpen ? 'w-56' : 'w-8')}>
          {searchOpen ? (
            <div className="flex h-8 w-full items-center gap-2 border border-white bg-black/85 px-2.5">
              <Search className="h-4 w-4 shrink-0 text-white" />
              <input
                autoFocus
                value={q}
                onChange={(e) => { setQ(e.target.value); onSearch(e.target.value) }}
                onKeyDown={(e) => e.key === 'Escape' && setSearchOpen(false)}
                placeholder="片名、演员、类型"
                className="w-full min-w-0 bg-transparent text-xs text-white outline-none placeholder:text-white/50"
              />
              <button type="button" onClick={() => setSearchOpen(false)} aria-label="关闭搜索">
                <X className="h-4 w-4 text-white" />
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setSearchOpen(true)} aria-label="搜索" className="text-white hover:text-white/80">
              <Search className="h-5 w-5" />
            </button>
          )}
        </div>

        <button type="button" onClick={onOpenLibrary} aria-label="通知" className="relative text-white hover:text-white/80">
          <Bell className="h-5 w-5" />
          {watched > 0 && <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-primary" />}
        </button>

        <div className="relative" onClick={(e) => e.stopPropagation()}>
          <button type="button" onClick={() => setMenuOpen((v) => !v)} className="flex items-center gap-1.5" aria-label="账户菜单">
            <span className="grid h-8 w-8 place-items-center rounded bg-primary text-white">
              <span className="font-serif text-base font-black">映</span>
            </span>
            <ChevronDown className={cn('h-3.5 w-3.5 text-white transition-transform', menuOpen && 'rotate-180')} />
          </button>
          {menuOpen && (
            <div className="absolute right-0 top-11 w-56 border border-white/20 bg-[#141414]/98 p-2 text-xs shadow-2xl">
              <div className="border-b border-white/15 px-2 py-2 text-white/60">
                {source === 'disk' ? '硬盘影库' : '演示数据'} · {total} 部影片
              </div>
              <button type="button" onClick={() => { setMenuOpen(false); onOpenLibrary() }}
                className="mt-1 block w-full px-2 py-2 text-left text-white/85 hover:bg-white/10">全部影片</button>
              <button type="button" onClick={() => { setMenuOpen(false); onOpenSettings() }}
                className="block w-full px-2 py-2 text-left text-white/85 hover:bg-white/10">设置与局域网</button>
              <button type="button" onClick={() => { setMenuOpen(false); onLogout() }}
                className="flex w-full items-center gap-2 border-t border-white/15 px-2 py-2 text-left text-white/70 hover:bg-white/10">
                <LogOut className="h-3.5 w-3.5" />退出访问
              </button>
              <div className="px-2 py-1.5 text-[10px] text-white/40">映室 · 家庭影库</div>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
