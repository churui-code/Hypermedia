import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import type { LayoutProps } from '@/layout'
import type { Movie } from '@/types'
import { lanHost } from '@/lib/lan'
import { loadSearchHistory, saveSearchHistory, loadClipsAutonext, saveClipsAutonext, loadCardPreview, saveCardPreview, loadTags, saveTags, type TagMap } from '@/lib/local'
import {
  type Tab, type PickCat, type SearchCat,
  isClip, isPlayable, pickPool, pickCatsFor, shuffle, episodeToPlay, episodeAsMovie, allTags,
} from '@/mobile/contract'
import { HomeScreen } from '@/mobile/HomeScreen'
import { PickOverlay } from '@/mobile/PickOverlay'
import { DetailSheet } from '@/mobile/DetailSheet'
import { SearchScreen } from '@/mobile/SearchScreen'
import { MineScreen } from '@/mobile/MineScreen'
import { BrowseScreen } from '@/mobile/BrowseScreen'
import { ConfirmDialog } from '@/mobile/ConfirmDialog'

// 短视频流（Swiper）和播放器（Vidstack）体积大，按需加载
const ClipsFeed = lazy(() => import('@/mobile/ClipsFeed').then((m) => ({ default: m.ClipsFeed })))
const MobilePlayer = lazy(() => import('@/mobile/Player').then((m) => ({ default: m.MobilePlayer })))

type ProgressHandler = (id: string, position: number, duration: number, title: string, completed: boolean) => void
interface MobileLayoutProps extends LayoutProps { onProgress: ProgressHandler }

type Confirm = { title: string; text: string; okLabel: string; onOk: () => void }

/** 浏览器历史里的每一层：二级页、浮层都算一层；系统返回键 = 关掉最上面一层 */
type Layer = Tab | 'detail' | 'pick' | 'player' | 'confirm'
const TABS: ReadonlyArray<Tab> = ['search', 'mine', 'clips', 'browse']

/**
 * 移动版外壳（方向 C · 抽卡决策）：首页是根，右上角进 搜索 / 短视频 / 我的；
 * 没有底栏——短视频是全屏模式，底栏会挡画面。
 * 详情 / 全屏抽卡 / 播放器 / 确认框 作为浮层叠在上面。
 * 每打开一层就压一条浏览器历史，手机上的系统返回键因此是逐层关闭，退到首页再返回才离开网站。
 */
export function MobileLayout({
  data, progress, error, onReload, onClearProgress, onLogout, onToast,
  watchlist, onToggleWatchlist, onProgress,
}: MobileLayoutProps) {
  const allMovies = useMemo(() => data?.movies || [], [data])
  // 短视频只在「短视频」页签展示，不进首页牌堆 / 片单 / 搜索结果以外的任何地方
  const movies = useMemo(() => allMovies.filter((m) => !isClip(m)), [allMovies])
  const clips = useMemo(() => {
    const shorts = allMovies.filter(isClip)
    // 有短视频就用短视频；一条都没有（演示片库）才拿长片凑数，保证短视频页不是空的
    return shorts.length > 0 ? shorts : movies.slice(0, 6)
  }, [allMovies, movies])

  // 历史栈：当前打开的层（从底到顶）。用 ref 同步读写，history 和 state 一起更新
  const [layers, setLayers] = useState<Layer[]>([])
  const layersRef = useRef<Layer[]>([])
  // 片库当前所在的根目录 / 文件夹；每一级目录也压一条历史，系统返回键 = 回上一级
  const [browseAt, setBrowseAt] = useState({ root: 0, path: '' })
  const browseRef = useRef(browseAt)
  browseRef.current = browseAt
  const applyStack = (next: Layer[], mode: 'push' | 'replace' = 'push') => {
    layersRef.current = next
    setLayers(next)
    const state = { yingshi: next, browse: browseRef.current }
    if (mode === 'push') history.pushState(state, '')
    else history.replaceState(state, '')
  }
  const has = (k: Layer) => layers.includes(k)
  const closeTop = () => { if (layersRef.current.length) history.back() }
  const closeAll = () => { const n = layersRef.current.length; if (n) history.go(-n) }
  useEffect(() => {
    history.replaceState({ yingshi: [], browse: { root: 0, path: '' } }, '')
    const onPop = () => {
      const st = history.state?.yingshi
      layersRef.current = Array.isArray(st) ? st : []
      setLayers(layersRef.current)
      const b = history.state?.browse
      if (b && typeof b.root === 'number' && typeof b.path === 'string') { browseRef.current = b; setBrowseAt(b) }
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  // 当前一级视图：栈里最上面的一个 Tab 层，没有就是首页
  const tab: Tab = [...layers].reverse().find((k): k is Tab => TABS.includes(k as Tab)) ?? 'home'
  useEffect(() => { if (tab !== 'clips') window.scrollTo({ top: 0 }) }, [tab])

  const [pickCat, setPickCat] = useState<PickCat>('全部')
  const [deckGen, setDeckGen] = useState(0)
  const [detail, setDetail] = useState<Movie | null>(null)
  const [player, setPlayer] = useState<Movie | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [clipsAutonext, setClipsAutonext] = useState(() => loadClipsAutonext())
  const [cardPreview, setCardPreview] = useState(() => loadCardPreview())
  // 用户手动打的标签（影片 id → 标签），首页牌堆的分类
  const [tags, setTags] = useState<TagMap>(() => loadTags())
  // 目录浏览落点：从首页进哪个根目录的哪个文件夹
  const roots = useMemo(() => data?.roots || [], [data])

  // 搜索：输入中 / 已提交 两套状态
  const [searchTyping, setSearchTyping] = useState('')
  const [searchQ, setSearchQ] = useState<string | null>(null)
  const [searchCat, setSearchCat] = useState<SearchCat>('全部')
  const [searchHistory, setSearchHistory] = useState<string[]>(() => loadSearchHistory())

  const pickCats = useMemo(() => pickCatsFor(movies, tags), [movies, tags])
  const everyTag = useMemo(() => allTags(tags), [tags])
  // 当前分类被删掉（标签没了）就回到「全部」
  useEffect(() => { if (!pickCats.includes(pickCat)) setPickCat('全部') }, [pickCats, pickCat])
  // 首页牌堆：换分类或换一批时重新洗牌；短视频、MKV、分集条目不进牌堆
  const deckCards = useMemo(() => shuffle(pickPool(movies, pickCat, progress, tags)), [movies, pickCat, progress, tags, deckGen])
  const pickOpen = has('pick')
  // 全屏抽卡关掉后换一批牌
  const wasPickOpen = useRef(false)
  useEffect(() => { if (wasPickOpen.current && !pickOpen) setDeckGen((g) => g + 1); wasPickOpen.current = pickOpen }, [pickOpen])

  const go = useCallback((t: Tab) => {
    if (t === 'home') { closeAll(); return }
    applyStack([...layersRef.current, t])
  }, [])

  const openSearch = useCallback((q: string) => {
    const v = q.trim()
    if (!v) return
    setSearchTyping(v); setSearchQ(v); setSearchCat('全部')
    setSearchHistory((prev) => { const next = [v, ...prev.filter((x) => x !== v)].slice(0, 8); saveSearchHistory(next); return next })
    // 从详情 / 抽卡里点演员进搜索：这两层被搜索替换掉
    const base = layersRef.current.filter((k) => k !== 'detail' && k !== 'pick')
    applyStack([...base, 'search'], base.length === layersRef.current.length ? 'push' : 'replace')
  }, [])

  const actions = useMemo(() => ({
    // 分集条目点开详情时进它所属的作品
    onDetail: (m: Movie) => { const target = (m.parentId && allMovies.find((x) => x.id === m.parentId)) || m; setDetail(target); if (!layersRef.current.includes('detail')) applyStack([...layersRef.current, 'detail']) },
    onPlay: (m: Movie) => {
      // 合集：接着没看完的那集，否则第一集
      const target = m.episodes?.length ? (() => { const e = episodeToPlay(m, progress); return e ? episodeAsMovie(m, e) : null })() : m
      if (!target) { onToast('这一部没有能播放的集'); return }
      if (!isPlayable(target)) { onToast(`${target.format.toUpperCase()} 格式需要先转成 MP4 才能播放`); return }
      setPlayer(target); applyStack([...layersRef.current, 'player'])
    },
    onToggleWatchlist, onToast,
    onTab: go,
    onSearch: openSearch,
    onOpenPick: () => { if (!layersRef.current.includes('pick')) applyStack([...layersRef.current, 'pick']) },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [go, openSearch, onToggleWatchlist, onToast, allMovies, progress])
  const setMovieTags = useCallback((m: Movie, next: string[]) => {
    setTags((prev) => {
      const copy = { ...prev }
      if (next.length) copy[m.id] = next; else delete copy[m.id]
      saveTags(copy)
      return copy
    })
  }, [])
  // 进片库、或在片库里进某个文件夹 / 切根目录：都压一条历史，返回键逐级退
  const openBrowse = useCallback((root: number, path: string) => {
    const at = { root, path }
    browseRef.current = at
    setBrowseAt(at)
    if (!layersRef.current.includes('browse')) applyStack([...layersRef.current, 'browse'])
    else applyStack(layersRef.current)
  }, [])

  // 详情里的演员标签、桌面端的演员事件：都带着词进搜索
  useEffect(() => {
    const onActor = (e: Event) => actions.onSearch((e as CustomEvent<string>).detail)
    window.addEventListener('filmbox:actor', onActor)
    return () => window.removeEventListener('filmbox:actor', onActor)
  }, [actions])

  const commitSearch = useCallback((q: string) => {
    const v = q.trim()
    if (!v) return
    setSearchTyping(v); setSearchQ(v); setSearchCat('全部')
    setSearchHistory((prev) => { const next = [v, ...prev.filter((x) => x !== v)].slice(0, 8); saveSearchHistory(next); return next })
  }, [])

  const clearProgress = useCallback(async () => {
    await onClearProgress()
    setDeckGen((g) => g + 1)
  }, [onClearProgress])
  const askConfirm = (o: Confirm) => { setConfirm(o); if (!layersRef.current.includes('confirm')) applyStack([...layersRef.current, 'confirm']) }

  const detailOpen = has('detail')
  const detailMovie = detailOpen ? detail : null
  const playerOpen = has('player')
  const confirmOpen = has('confirm')

  return (
    <div className="relative isolate min-h-dvh text-m-fg">
      {/* 整页背景渐变钉在屏幕上，页面滚动时顶部那层浅色不动 */}
      <div aria-hidden className="fixed inset-0 -z-10 bg-m-page" />
      {error && (
        <div role="alert" className="mx-4 mt-3 flex items-start gap-2 rounded-xl bg-m-surface p-3 text-[13px] leading-[1.5] text-m-fg-2">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-m-fg-2" /><span>{error}</span>
        </div>
      )}

      {/* 短视频是盖在首页上的全屏模式，返回时首页保持在原位 */}
      {(tab === 'home' || tab === 'clips' || tab === 'browse') && (
        <HomeScreen movies={movies} progress={progress} pickCat={pickCat} pickCats={pickCats} deckCards={deckCards}
          onPickCat={setPickCat} roots={roots} onBrowse={openBrowse} preview={cardPreview} {...actions} />
      )}
      {tab === 'clips' && (
        <Suspense fallback={<div className="fixed inset-0 z-50 bg-m-page" />}>
          <ClipsFeed movies={clips} autoNext={clipsAutonext} onBack={closeTop} />
        </Suspense>
      )}
      {tab === 'browse' && (
        <div className="fixed inset-0 z-30 overflow-y-auto bg-m-page">
          <BrowseScreen key={`${browseAt.root}:${browseAt.path}`} root={browseAt.root} path={browseAt.path}
            roots={data?.roots || []} movies={allMovies} progress={progress}
            onBack={closeTop} onNavigate={openBrowse} onDetail={actions.onDetail}
            onOpenClips={() => applyStack([...layersRef.current.filter((k) => k !== 'browse'), 'clips'], 'replace')} />
        </div>
      )}
      {tab === 'search' && (
        <SearchScreen movies={movies} value={searchTyping} committed={searchQ} cat={searchCat} history={searchHistory}
          onChange={(q) => { setSearchTyping(q); if (!q.trim()) setSearchQ(null) }}
          onSubmit={commitSearch}
          onClear={() => { setSearchTyping(''); setSearchQ(null); setSearchCat('全部') }}
          onCat={setSearchCat}
          onDeleteHistory={(q) => setSearchHistory((prev) => { const next = prev.filter((x) => x !== q); saveSearchHistory(next); return next })}
          onClearHistory={() => { setSearchHistory([]); saveSearchHistory([]) }}
          onDetail={actions.onDetail} onBack={closeTop} />
      )}
      {tab === 'mine' && (
        <MineScreen data={data} movies={movies} progress={progress} watchlist={watchlist}
          onRescan={() => { onReload(); onToast('正在重新扫描影片库') }}
          onCopyLan={() => {
            const host = lanHost(data?.lanUrls, typeof location !== 'undefined' ? location : undefined)
            const url = host ? `http://${host}` : ''
            if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => onToast('地址已复制'), () => onToast(url))
            else onToast(url)
          }}
          onClearProgress={() => askConfirm({ title: '清除播放记录？', text: '所有影片的进度会归零，继续观看也会清空。', okLabel: '清除记录', onOk: clearProgress })}
          onLogout={() => askConfirm({
            title: '退出访问？', text: '退出后要重新输入口令才能回到映室。', okLabel: '退出访问',
            // 退出前把这些历史层一起清掉，下次登录时返回键才是干净的（等确认框自己那层先退掉）
            onOk: () => {
              onLogout()
              setTimeout(() => { const st = history.state?.yingshi; if (Array.isArray(st) && st.length) history.go(-st.length) }, 150)
            },
          })}
          onBack={closeTop} autoNext={clipsAutonext} onAutoNextChange={(on) => { setClipsAutonext(on); saveClipsAutonext(on) }}
          cardPreview={cardPreview} onCardPreviewChange={(on) => { setCardPreview(on); saveCardPreview(on) }}
          onPlay={actions.onPlay} onDetail={actions.onDetail} />
      )}

      {/* 浮层：详情（底部升起）/ 全屏抽卡 / 播放器 / 确认框，都对应一层历史 */}
      <DetailSheet movie={detailMovie} progress={detailMovie ? progress[detailMovie.id] : undefined} progressMap={progress} movies={movies}
        tags={detailMovie ? tags[detailMovie.id] || [] : []} allTags={everyTag} onTagsChange={setMovieTags}
        locked={playerOpen}
        inWatchlist={detailMovie ? watchlist.includes(detailMovie.id) : false}
        onClose={closeTop} {...actions} />
      <PickOverlay open={pickOpen} movies={movies} progress={progress} cat={pickCat} tags={tags} locked={playerOpen}
        onClose={closeTop} onDetail={actions.onDetail} onPlay={actions.onPlay} />
      <Suspense fallback={null}><MobilePlayer movie={playerOpen ? player : null} savedProgress={playerOpen && player ? progress[player.id] : undefined}
        onClose={closeTop} onProgress={onProgress} /></Suspense>
      <ConfirmDialog open={confirmOpen} onOpenChange={(o) => !o && closeTop()}
        title={confirm?.title || ''} text={confirm?.text || ''} okLabel={confirm?.okLabel || '确定'}
        onOk={() => { confirm?.onOk() }} />
    </div>
  )
}
