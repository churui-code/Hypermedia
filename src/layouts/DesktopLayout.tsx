import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import type { LayoutProps } from '@/layout'
import type { Movie } from '@/types'
import { lanHost } from '@/lib/lan'
import {
  loadCardPreview, loadClipsAutonext, loadSearchHistory,
  saveCardPreview, saveClipsAutonext, saveSearchHistory,
} from '@/lib/local'
import {
  allTags, episodeAsMovie, episodeToPlay, isClip, isHidden, isPlayable,
} from '@/mobile/contract'
import { ConfirmDialog } from '@/mobile/ConfirmDialog'
import { DetailSheet } from '@/components/DetailSheet'
import { ConvertMp4Dialog } from '@/components/ConvertMp4Action'
import { Sidebar, type DesktopNavKey } from '@/desktop/Sidebar'
import { HomeView } from '@/desktop/HomeView'
import { BrowseView } from '@/desktop/BrowseView'
import { SearchView } from '@/desktop/SearchView'
import { ShortsView } from '@/desktop/ShortsView'
import { CollectionView } from '@/desktop/CollectionView'
import { SettingsView } from '@/desktop/SettingsView'
import { WatchView } from '@/desktop/WatchView'

type ProgressHandler = (id: string, position: number, duration: number, title: string, completed: boolean) => void
interface DesktopLayoutProps extends LayoutProps {
  onProgress: ProgressHandler
}

type Confirm = { title: string; text: string; okLabel: string; onOk: () => void }
type BrowseLoc = { root: number | null; path: string }

function parentBrowse(loc: BrowseLoc): BrowseLoc | null {
  if (loc.path) {
    const idx = loc.path.lastIndexOf('/')
    return { root: loc.root, path: idx > 0 ? loc.path.slice(0, idx) : '' }
  }
  return null
}

/** PC 端全新外壳：左侧边栏 + 宽屏主舞台（与移动端方向 C 视觉体系完全统一） */
export function DesktopLayout({
  data, progress, error, onReload, onClearProgress, onToast, onLogout,
  watchlist, onToggleWatchlist, tags, onTagsChange, onProgress,
}: DesktopLayoutProps) {
  const allMovies = useMemo(() => data?.movies || [], [data])
  const movies = useMemo(() => allMovies.filter((m) => !isClip(m)), [allMovies])
  const clips = useMemo(() => {
    const shorts = allMovies.filter(isClip)
    return shorts.length > 0 ? shorts : movies.slice(0, 6)
  }, [allMovies, movies])
  const roots = useMemo(() => data?.roots || [], [data])
  const folders = useMemo(() => data?.folders || [], [data])

  const [nav, setNav] = useState<DesktopNavKey>('home')
  const [browseAt, setBrowseAt] = useState<BrowseLoc>({ root: null, path: '' })
  const [activeTag, setActiveTag] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchHistory, setSearchHistory] = useState<string[]>(() => loadSearchHistory())
  const [cardPreview, setCardPreview] = useState(() => loadCardPreview())
  const [clipsAutonext, setClipsAutonext] = useState(() => loadClipsAutonext())
  const [detail, setDetail] = useState<Movie | null>(null)
  const [watching, setWatching] = useState<Movie | null>(null)
  const [convertTarget, setConvertTarget] = useState<Movie | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const prevNavRef = useRef<DesktopNavKey>('home')
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  const everyTag = useMemo(() => allTags(tags), [tags])
  const libraryRoot = useMemo(() => roots.find((r) => r.kind === 'library') || roots[0] || null, [roots])
  const shortsRoot = useMemo(() => roots.find((r) => r.kind === 'shorts') || null, [roots])
  const sourceFolders = useMemo(() => {
    if (!libraryRoot) return []
    const entry = folders.find((f) => f.root === libraryRoot.id)
    return (entry?.entries || []).map((e) => ({
      name: e.name,
      rel: e.rel,
      count: (e as { count?: number }).count,
    }))
  }, [libraryRoot, folders])

  // 全局快捷键：/ 或 ⌘K 聚焦搜索框
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setNav('search')
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
      } else if (e.key === '/' && nav !== 'watch') {
        e.preventDefault()
        setNav('search')
        searchInputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [nav])

  const saveHistoryWord = useCallback((q: string) => {
    const v = q.trim()
    if (!v) return
    setSearchHistory((prev) => {
      const next = [v, ...prev.filter((x) => x !== v)].slice(0, 8)
      saveSearchHistory(next)
      return next
    })
  }, [])

  const openDetail = useCallback((m: Movie) => {
    const target = (m.parentId && allMovies.find((x) => x.id === m.parentId)) || m
    setDetail(target)
  }, [allMovies])

  const openPlay = useCallback((m: Movie) => {
    const target = m.episodes?.length
      ? (() => { const e = episodeToPlay(m, progress); return e ? episodeAsMovie(m, e) : null })()
      : m
    if (!target) { onToast('这一部没有能播放的集'); return }
    if (!isPlayable(target)) { onToast(`${target.format.toUpperCase()} 格式需要先转成 MP4 才能播放`); return }
    setDetail(null)
    setWatching(target)
    setNav((cur) => {
      if (cur !== 'watch') prevNavRef.current = cur
      return 'watch'
    })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [progress, onToast])

  const watchingParent = useMemo(() => {
    if (!watching) return null
    return (watching.parentId && allMovies.find((x) => x.id === watching.parentId)) || watching
  }, [watching, allMovies])

  const openSearchKeyword = useCallback((q: string) => {
    const v = q.trim()
    if (!v) return
    setSearchQuery(v)
    saveHistoryWord(v)
    setNav('search')
    window.scrollTo({ top: 0 })
  }, [saveHistoryWord])

  const handleNav = useCallback((key: DesktopNavKey) => {
    setNav(key)
    if (key !== 'search') setSearchQuery('')
    if (key === 'browse') {
      setBrowseAt({ root: libraryRoot ? libraryRoot.id : null, path: '' })
    }
    if (key !== 'tag') setActiveTag(null)
    window.scrollTo({ top: 0 })
  }, [libraryRoot])

  const handleOpenSource = useCallback((rel: string) => {
    if (!libraryRoot) return
    setSearchQuery('')
    setBrowseAt({ root: libraryRoot.id, path: rel })
    setNav('browse')
    window.scrollTo({ top: 0 })
  }, [libraryRoot])

  const handleOpenFolder = useCallback((root: number, path: string) => {
    setSearchQuery('')
    setBrowseAt({ root, path })
    setNav('browse')
    window.scrollTo({ top: 0 })
  }, [])

  const handleBrowseBack = useCallback(() => {
    const parent = parentBrowse(browseAt)
    if (parent) setBrowseAt(parent)
  }, [browseAt])

  const handleOpenTag = useCallback((tag: string) => {
    setSearchQuery('')
    setActiveTag(tag)
    setNav('tag')
    window.scrollTo({ top: 0 })
  }, [])

  const watchlistMovies = useMemo(
    () => allMovies.filter((m) => !isHidden(m) && watchlist.includes(m.id)),
    [allMovies, watchlist],
  )
  const tagMovies = useMemo(
    () => (activeTag ? allMovies.filter((m) => !isHidden(m) && (tags[m.id] || []).includes(activeTag)) : []),
    [allMovies, activeTag, tags],
  )

  const handleCopyLan = useCallback(() => {
    const host = lanHost(data?.lanUrls, typeof window !== 'undefined' ? window.location : undefined)
    const url = host ? `http://${host}` : ''
    if (!url) return
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => onToast('局域网地址已复制'), () => onToast(url))
    else onToast(url)
  }, [data?.lanUrls, onToast])

  const askClearProgress = () => setConfirm({
    title: '清除播放记录？',
    text: '所有影片的续播进度会归零，「继续观看」也会清空。',
    okLabel: '清除记录',
    onOk: () => { onClearProgress() },
  })

  const askLogout = () => setConfirm({
    title: '退出访问？',
    text: '退出后下次打开需要重新输入访问口令。',
    okLabel: '退出访问',
    onOk: onLogout,
  })

  return (
    <div className="relative isolate min-h-screen text-m-fg">
      {/* 与移动端一致的深炭蓝整页背景 */}
      <div aria-hidden className="fixed inset-0 -z-10 bg-m-page" />

      <Sidebar
        active={nav}
        activeBrowseRootKind={nav === 'browse' ? (roots.find((r) => r.id === browseAt.root)?.kind ?? null) : null}
        activeSourceRel={nav === 'browse' && browseAt.root === libraryRoot?.id && browseAt.path ? browseAt.path.split('/')[0] : null}
        activeTag={nav === 'tag' ? activeTag : null}
        sourceFolders={sourceFolders}
        allTags={everyTag}
        watchlistCount={watchlistMovies.length}
        source={data?.source || 'demo'}
        searchQuery={searchQuery}
        searchInputRef={searchInputRef}
        onSearchFocus={() => setNav('search')}
        onSearchChange={(q) => {
          setSearchQuery(q)
          if (nav !== 'search') setNav('search')
        }}
        onNav={handleNav}
        onOpenSource={handleOpenSource}
        onOpenTag={handleOpenTag}
        onLogout={askLogout}
      />

      <main className="min-h-screen pl-[236px]">
        {error && (
          <div role="alert" className="mx-8 mt-6 flex items-center gap-2.5 rounded-xl border border-m-accent/40 bg-m-accent/10 px-4 py-3 text-[13px] text-m-fg">
            <TriangleAlert size={16} className="shrink-0 text-m-accent" />
            <span>{error}</span>
          </div>
        )}

        {nav === 'home' && (
          <HomeView
            movies={movies}
            sourceFolders={sourceFolders}
            progress={progress}
            watchlist={watchlist}
            tags={tags}
            preview={cardPreview && !detail && nav === 'home'}
            loading={!data && !error}
            onPlay={openPlay}
            onDetail={openDetail}
            onToggleWatchlist={onToggleWatchlist}
            onOpenSource={handleOpenSource}
            onOpenBrowse={() => handleNav('browse')}
          />
        )}

        {nav === 'browse' && (
          <BrowseView
            root={browseAt.root}
            path={browseAt.path}
            roots={roots}
            folders={folders}
            movies={allMovies}
            progress={progress}
            watchlist={watchlist}
            onNavigate={(r, p) => setBrowseAt({ root: r, path: p })}
            onBack={handleBrowseBack}
            onDetail={openDetail}
            onPlay={openPlay}
            onToggleWatchlist={onToggleWatchlist}
            onOpenShorts={() => handleNav('shorts')}
            onConvertMp4={setConvertTarget}
            onLibraryChanged={onReload}
            onToast={onToast}
          />
        )}

        {nav === 'search' && (
          <SearchView
            query={searchQuery}
            movies={allMovies}
            roots={roots}
            folders={folders}
            progress={progress}
            tags={tags}
            allTags={everyTag}
            history={searchHistory}
            onQueryChange={setSearchQuery}
            onSaveHistory={saveHistoryWord}
            onDeleteHistory={(q) => setSearchHistory((prev) => { const next = prev.filter((x) => x !== q); saveSearchHistory(next); return next })}
            onClearHistory={() => { setSearchHistory([]); saveSearchHistory([]) }}
            onOpenFolder={handleOpenFolder}
            onDetail={openDetail}
            onPlay={openPlay}
          />
        )}

        {nav === 'shorts' && (
          <ShortsView
            movies={clips}
            autoNext={clipsAutonext}
            onAutoNextChange={(on) => { setClipsAutonext(on); saveClipsAutonext(on) }}
            onManageFiles={shortsRoot ? () => handleOpenFolder(shortsRoot.id, '') : undefined}
          />
        )}

        {nav === 'watchlist' && (
          <CollectionView
            mode="watchlist"
            title="我的片单"
            movies={watchlistMovies}
            progress={progress}
            watchlist={watchlist}
            onDetail={openDetail}
            onPlay={openPlay}
            onToggleWatchlist={onToggleWatchlist}
          />
        )}

        {nav === 'tag' && activeTag && (
          <CollectionView
            mode="tag"
            title={activeTag}
            movies={tagMovies}
            progress={progress}
            watchlist={watchlist}
            onDetail={openDetail}
            onPlay={openPlay}
            onToggleWatchlist={onToggleWatchlist}
          />
        )}

        {nav === 'watch' && watching && watchingParent && (
          <WatchView
            movie={watching}
            parentMovie={watchingParent}
            movies={movies}
            progress={progress}
            watchlist={watchlist}
            tags={tags}
            allTags={everyTag}
            onBack={() => { setNav(prevNavRef.current === 'watch' ? 'home' : prevNavRef.current); window.scrollTo({ top: 0 }) }}
            onSelectMovie={openPlay}
            onOpenFolder={handleOpenFolder}
            onOpenDetail={openDetail}
            onOpenActor={openSearchKeyword}
            onToggleWatchlist={onToggleWatchlist}
            onTagsChange={onTagsChange}
            onConvertMp4={setConvertTarget}
            onConverted={() => { onReload(true); onToast('已转为标准 MP4 并刷新片库') }}
            onThumbUpdated={() => onReload(false)}
            onProgress={onProgress}
          />
        )}

        {nav === 'settings' && (
          <SettingsView
            data={data}
            movies={movies}
            progress={progress}
            watchlistCount={watchlistMovies.length}
            autoNext={clipsAutonext}
            cardPreview={cardPreview}
            onAutoNextChange={(on) => { setClipsAutonext(on); saveClipsAutonext(on) }}
            onCardPreviewChange={(on) => { setCardPreview(on); saveCardPreview(on) }}
            onRescan={() => { onReload(true); onToast('正在增量重新扫描影片库') }}
            onDirsSaved={(msg) => { onReload(true); onToast(msg) }}
            onCopyLan={handleCopyLan}
            onClearProgress={askClearProgress}
            onLogout={askLogout}
            onToast={onToast}
          />
        )}
      </main>

      {/* 详情弹窗 / 统一确认框 */}
      <DetailSheet
        movie={detail}
        movies={movies}
        progressMap={progress}
        inWatchlist={detail ? watchlist.includes(detail.id) : false}
        tags={detail ? tags[detail.id] || [] : []}
        allTags={everyTag}
        locked={false}
        onClose={() => setDetail(null)}
        onPlay={openPlay}
        onActor={openSearchKeyword}
        onDetail={openDetail}
        onToggleWatchlist={onToggleWatchlist}
        onTagsChange={onTagsChange}
        onConvertMp4={setConvertTarget}
        onConverted={() => { onReload(true); onToast('已转为标准 MP4 并刷新片库') }}
      />
      <ConvertMp4Dialog
        movie={convertTarget}
        ffmpegAvailable={!!data?.capabilities?.ffmpeg}
        onClose={() => setConvertTarget(null)}
        onStarted={(job) => onToast(`已开始转换「${job.title}」为标准 MP4`)}
      />
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm?.title || ''}
        text={confirm?.text || ''}
        okLabel={confirm?.okLabel || '确定'}
        onOk={() => { confirm?.onOk(); setConfirm(null) }}
      />
    </div>
  )
}
