import { useCallback, useEffect, useState } from 'react'
import { AlertCircle } from 'lucide-react'
import type { LayoutProps } from '@/layout'
import type { Page } from '@/types'
import { DesktopTopNav, type NavItem, DESKTOP_NAV } from '@/components/DesktopTopNav'
import { HomePage } from '@/pages/HomePage'
import { LibraryPage } from '@/pages/LibraryPage'
import { SearchPage } from '@/pages/SearchPage'
import { SettingsPage } from '@/pages/SettingsPage'
import { Settings } from 'lucide-react'

/** PC 版：Netflix 网页结构 —— 顶部导航 + 全宽 Billboard + 横向片单行 + hover 卡片 */
export function DesktopLayout({ data, progress, error, onReload, onDetail, onPlay, onActor, onClearHistory, onLogout }: LayoutProps) {
  const [page, setPage] = useState<Page>('home')
  const [category, setCategory] = useState('全部')
  const [query, setQuery] = useState('')
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 30)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT') {
        e.preventDefault()
        setPage('search')
        setTimeout(() => document.querySelector<HTMLInputElement>('[data-search-input]')?.focus(), 30)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // 卡片或详情里的演员标签点击 → 搜索该演员
  useEffect(() => {
    const onActor = (e: Event) => {
      setQuery((e as CustomEvent<string>).detail)
      setPage('search')
      window.scrollTo({ top: 0 })
    }
    window.addEventListener('filmbox:actor', onActor)
    return () => window.removeEventListener('filmbox:actor', onActor)
  }, [])

  const handleSelect = useCallback((item: NavItem) => {
    setPage(item.page)
    if (item.page === 'library') setCategory(item.category || '全部')
    window.scrollTo({ top: 0 })
  }, [])

  const handleSearch = useCallback((q: string) => {
    setQuery(q)
    setPage('search')
    window.scrollTo({ top: 0 })
  }, [])

  const movies = data?.movies || []
  const activeKey = page === 'home' ? 'home'
    : page === 'library' ? category
    : page
  const watched = Object.values(progress).filter((p) => p.position > 5).length

  return (
    <div className="min-h-screen bg-background">
      <DesktopTopNav activeKey={activeKey} onSelect={handleSelect} onSearch={handleSearch}
        onOpenSettings={() => handleSelect({ key: 'settings', label: '设置', icon: Settings, page: 'settings' })}
        onOpenLibrary={() => handleSelect(DESKTOP_NAV[1])}
        onLogout={onLogout}
        scrolled={scrolled} source={data?.source || 'demo'} total={movies.length} watched={watched} />

      <main className="pt-[68px]">
        {error && (
          <div className="mx-8 mt-4 flex items-center gap-3 rounded border border-primary/50 bg-primary/10 p-4 text-sm text-white">
            <AlertCircle className="h-4 w-4 shrink-0 text-primary" />{error}
          </div>
        )}
        {page === 'home' && (
          <HomePage movies={movies} progress={progress}
            source={data?.source || 'demo'} movieDirs={data?.movieDirs || []}
            onDetail={onDetail} onPlay={onPlay} onActor={onActor}
            onCategory={(c) => { setPage('library'); setCategory(c); window.scrollTo({ top: 0 }) }} />
        )}
        {page === 'library' && (
          <LibraryPage key={category} category={category} movies={movies}
            actors={data?.actors || []} progress={progress}
            onDetail={onDetail} onPlay={onPlay} onActor={onActor} />
        )}
        {page === 'search' && (
          <SearchPage movies={movies} progress={progress}
            query={query} onQueryChange={setQuery}
            onDetail={onDetail} onPlay={onPlay} onActor={onActor} />
        )}
        {page === 'settings' && (
          <SettingsPage source={data?.source || 'demo'} movieDirs={data?.movieDirs || []} lanUrls={data?.lanUrls || []}
            total={movies.length} actors={data?.actors || []} progress={progress}
            onClearHistory={onClearHistory} onRefresh={onReload} />
        )}
      </main>
    </div>
  )
}
