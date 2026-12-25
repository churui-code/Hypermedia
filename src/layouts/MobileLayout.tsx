import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { TriangleAlert } from 'lucide-react'
import type { LayoutProps } from '@/layout'
import type { Movie } from '@/types'
import { lanHost } from '@/lib/lan'
import { loadSearchHistory, saveSearchHistory, loadClipsAutonext, saveClipsAutonext, loadCardPreview, saveCardPreview } from '@/lib/local'
import {
  type Tab, type PickCat,
  isClip, isPlayable, pickPool, pickCatsFor, shuffle, episodeToPlay, episodeAsMovie, allTags,
} from '@/mobile/contract'
import { HomeScreen } from '@/mobile/HomeScreen'
import { PickOverlay } from '@/mobile/PickOverlay'
import { DetailSheet } from '@/mobile/DetailSheet'
import { SearchScreen, type SearchScope } from '@/mobile/SearchScreen'
import { MineScreen } from '@/mobile/MineScreen'
import { BrowseScreen } from '@/mobile/BrowseScreen'
import { ConfirmDialog } from '@/mobile/ConfirmDialog'
import { ConvertMp4Dialog } from '@/components/ConvertMp4Action'

// 短视频流（Swiper）和播放器（Vidstack）体积大，按需加载
const ClipsFeed = lazy(() => import('@/mobile/ClipsFeed').then((m) => ({ default: m.ClipsFeed })))
const MobilePlayer = lazy(() => import('@/mobile/Player').then((m) => ({ default: m.MobilePlayer })))

type ProgressHandler = (id: string, position: number, duration: number, title: string, completed: boolean) => void
interface MobileLayoutProps extends LayoutProps { onProgress: ProgressHandler }

type Confirm = { title: string; text: string; okLabel: string; onOk: () => void }
type BrowseLoc = { root: number | null; path: string }

/** 计算片库当前目录的上一级；返回 null 表示已经在当前入口目录最顶层（返回即退出片库） */
function parentBrowse(loc: BrowseLoc): BrowseLoc | null {
  if (loc.path) {
    const idx = loc.path.lastIndexOf('/')
    return { root: loc.root, path: idx > 0 ? loc.path.slice(0, idx) : '' }
  }
  return null
}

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
  watchlist, onToggleWatchlist, tags, onTagsChange, onProgress,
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
  // 影库根目录列表（ref 供 popstate 实时读取）
  const roots = useMemo(() => data?.roots || [], [data])
  const rootsRef = useRef(roots)
  rootsRef.current = roots
  // 片库当前位置：root === null 表示「片库」顶层（列出所有根目录文件夹）；
  // 浏览器历史栈只为子目录维护至多 1 条哨兵记录，确保返回永远按目录层级逐级向上，不回放乱序跳转历史
  const [browseAt, setBrowseAt] = useState<BrowseLoc>({ root: null, path: '' })
  const browseRef = useRef<BrowseLoc>(browseAt)
  browseRef.current = browseAt
  const browseSubRef = useRef(false)
  const skipPopUpRef = useRef(false)
  // 在片库里点开搜索后、选中某个文件夹：先退掉 search 层，popstate 回到 browse 后再跳进目标文件夹
  const pendingBrowseRef = useRef<BrowseLoc | null>(null)
  const applyStack = (next: Layer[], mode: 'push' | 'replace' = 'push') => {
    layersRef.current = next
    setLayers(next)
    const state = { yingshi: next, browse: browseRef.current, browseSub: browseSubRef.current }
    if (mode === 'push') history.pushState(state, '')
    else history.replaceState(state, '')
  }
  const has = (k: Layer) => layers.includes(k)
  const closeTop = () => { if (layersRef.current.length) history.back() }
  const closeAll = () => {
    const n = layersRef.current.length + (browseSubRef.current ? 1 : 0)
    if (n) { skipPopUpRef.current = true; history.go(-n) }
  }
  useEffect(() => {
    history.replaceState({ yingshi: [], browse: { root: null, path: '' }, browseSub: false }, '')
    const onPop = () => {
      const prevLayers = layersRef.current
      const prevBrowse = browseRef.current
      const prevSub = browseSubRef.current
      const st = history.state?.yingshi
      const nextLayers: Layer[] = Array.isArray(st) ? st : []
      const nextSub = Boolean(history.state?.browseSub)
      const b = history.state?.browse
      const nextBrowse: BrowseLoc = (b && (typeof b.root === 'number' || b.root === null) && typeof b.path === 'string')
        ? { root: b.root, path: b.path }
        : { root: null, path: '' }

      // 系统返回键在片库子目录里按下：按目录树只退回上一级，而非直接跳回顶层
      const poppedBrowseSub = prevSub && !nextSub
        && prevLayers.length === nextLayers.length
        && nextLayers[nextLayers.length - 1] === 'browse'
      if (poppedBrowseSub) {
        if (skipPopUpRef.current) {
          skipPopUpRef.current = false
        } else {
          const parent = parentBrowse(prevBrowse)
          if (parent && parentBrowse(parent) !== null) {
            browseRef.current = parent
            setBrowseAt(parent)
            browseSubRef.current = true
            history.pushState({ yingshi: nextLayers, browse: parent, browseSub: true }, '')
            return
          }
        }
      } else {
        skipPopUpRef.current = false
      }

      layersRef.current = nextLayers
      setLayers(nextLayers)
      browseSubRef.current = nextSub
      browseRef.current = nextBrowse
      setBrowseAt(nextBrowse)

      // 搜索层刚被退掉、且带有待跳转的文件夹目标：立刻切到目标目录
      const pending = pendingBrowseRef.current
      if (pending && nextLayers[nextLayers.length - 1] === 'browse') {
        pendingBrowseRef.current = null
        const willSub = parentBrowse(pending) !== null
        if (!nextSub && willSub) {
          browseRef.current = pending
          setBrowseAt(pending)
          browseSubRef.current = true
          history.pushState({ yingshi: nextLayers, browse: pending, browseSub: true }, '')
        } else if (nextSub && willSub) {
          browseRef.current = pending
          setBrowseAt(pending)
          history.replaceState({ yingshi: nextLayers, browse: pending, browseSub: true }, '')
        } else if (nextSub && !willSub) {
          skipPopUpRef.current = true
          history.back()
        } else {
          browseRef.current = pending
          setBrowseAt(pending)
          history.replaceState({ yingshi: nextLayers, browse: pending, browseSub: false }, '')
        }
      }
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
  const [convertTarget, setConvertTarget] = useState<Movie | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [clipsAutonext, setClipsAutonext] = useState(() => loadClipsAutonext())
  const [cardPreview, setCardPreview] = useState(() => loadCardPreview())

  // 搜索：实时输入词 + 可选目录范围（从片库子目录进入时带入）+ 搜索历史
  const [searchQuery, setSearchQuery] = useState('')
  const [searchScope, setSearchScope] = useState<SearchScope | null>(null)
  const [searchHistory, setSearchHistory] = useState<string[]>(() => loadSearchHistory())

  const saveHistoryWord = useCallback((q: string) => {
    const v = q.trim()
    if (!v) return
    setSearchHistory((prev) => {
      const next = [v, ...prev.filter((x) => x !== v)].slice(0, 8)
      saveSearchHistory(next)
      return next
    })
  }, [])

  const pickCats = useMemo(() => pickCatsFor(movies, tags), [movies, tags])
  const everyTag = useMemo(() => allTags(tags), [tags])
  // 当前标签被删掉或全部清空时回到「全部」
  useEffect(() => { if (pickCat !== '全部' && !pickCats.includes(pickCat)) setPickCat('全部') }, [pickCats, pickCat])
  // 首页牌堆：换分类或换一批时重新洗牌；短视频、MKV、分集条目不进牌堆
  const deckCards = useMemo(() => shuffle(pickPool(movies, pickCat, progress, tags)), [movies, pickCat, progress, tags, deckGen])
  const pickOpen = has('pick')
  // 全屏抽卡关掉后换一批牌
  const wasPickOpen = useRef(false)
  useEffect(() => { if (wasPickOpen.current && !pickOpen) setDeckGen((g) => g + 1); wasPickOpen.current = pickOpen }, [pickOpen])

  const go = useCallback((t: Tab) => {
    if (t === 'home') { closeAll(); return }
    if (t === 'search') setSearchScope(null)
    applyStack([...layersRef.current, t])
  }, [])

  const openSearch = useCallback((q: string) => {
    const v = q.trim()
    if (!v) return
    setSearchQuery(v)
    setSearchScope(null)
    saveHistoryWord(v)
    // 如果已经在搜索层上打开了详情：退掉上层浮层即可停在搜索并展示新关键词，不重复压栈
    const base = layersRef.current.filter((k) => k !== 'detail' && k !== 'pick')
    if (base[base.length - 1] === 'search') {
      const drop = layersRef.current.length - base.length
      if (drop > 0) history.go(-drop)
      return
    }
    applyStack([...base, 'search'], base.length === layersRef.current.length ? 'push' : 'replace')
  }, [saveHistoryWord])

  // 从片库顶栏打开搜索（带入当前目录范围）
  const openBrowseSearch = useCallback((scope: SearchScope | null) => {
    setSearchQuery('')
    setSearchScope(scope)
    applyStack([...layersRef.current, 'search'])
  }, [])

  // 在搜索视图里点击文件夹：直接跳进对应入口目录
  const openFolderFromSearch = useCallback((root: number, path: string) => {
    const target: BrowseLoc = { root, path }
    if (layersRef.current.includes('browse')) {
      pendingBrowseRef.current = target
      history.back()
      return
    }
    const rootLoc: BrowseLoc = { root, path: '' }
    const nextLayers: Layer[] = [...layersRef.current.filter((k) => k !== 'search'), 'browse']
    const willSub = parentBrowse(target) !== null
    layersRef.current = nextLayers
    setLayers(nextLayers)
    if (willSub) {
      history.replaceState({ yingshi: nextLayers, browse: rootLoc, browseSub: false }, '')
      browseRef.current = target
      setBrowseAt(target)
      browseSubRef.current = true
      history.pushState({ yingshi: nextLayers, browse: target, browseSub: true }, '')
    } else {
      browseRef.current = rootLoc
      setBrowseAt(rootLoc)
      browseSubRef.current = false
      history.replaceState({ yingshi: nextLayers, browse: rootLoc, browseSub: false }, '')
    }
  }, [])

  const actions = useMemo(() => ({
    // 分集条目点开详情时进它所属的作品
    onDetail: (m: Movie) => { const target = (m.parentId && allMovies.find((x) => x.id === m.parentId)) || m; setDetail(target); if (!layersRef.current.includes('detail')) applyStack([...layersRef.current, 'detail']) },
    onPlay: (m: Movie) => {
      if (layersRef.current.includes('player')) return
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
  // 打开影库或短视频文件夹：直接落到对应入口根目录（去掉多余的只读根目录列表层）
  const openBrowseRoot = useCallback((kind: 'library' | 'shorts' = 'library') => {
    const rs = rootsRef.current
    const match = rs.find((r) => r.kind === kind) || rs[0]
    const initial: BrowseLoc = { root: match ? match.id : null, path: '' }
    browseRef.current = initial
    setBrowseAt(initial)
    browseSubRef.current = false
    if (!layersRef.current.includes('browse')) applyStack([...layersRef.current, 'browse'])
    else applyStack(layersRef.current, 'replace')
  }, [])

  const openBrowse = useCallback(() => openBrowseRoot('library'), [openBrowseRoot])

  // 在片库内进入文件夹或点面包屑跳转：子目录始终复用同一条哨兵历史，绝不堆积冗余返回步骤
  const navigateBrowse = useCallback((root: number | null, path: string) => {
    const next: BrowseLoc = { root, path }
    const wasSub = browseSubRef.current
    const willSub = parentBrowse(next) !== null
    if (!wasSub && willSub) {
      browseRef.current = next
      setBrowseAt(next)
      browseSubRef.current = true
      history.pushState({ yingshi: layersRef.current, browse: next, browseSub: true }, '')
    } else if (wasSub && willSub) {
      browseRef.current = next
      setBrowseAt(next)
      history.replaceState({ yingshi: layersRef.current, browse: next, browseSub: true }, '')
    } else if (wasSub && !willSub) {
      // 跨入口切到另一个入口顶层时通过 pendingBrowseRef 在弹掉哨兵后同步落点与 history.state
      pendingBrowseRef.current = next
      skipPopUpRef.current = true
      history.back()
    } else {
      browseRef.current = next
      setBrowseAt(next)
      history.replaceState({ yingshi: layersRef.current, browse: next, browseSub: false }, '')
    }
  }, [])

  // 片库左上角返回：有上一级退回上一级，到达当前入口顶层直接退回上一层（首页或短视频）
  const browseBack = useCallback(() => {
    const parent = parentBrowse(browseRef.current)
    if (!parent) {
      closeTop()
      return
    }
    if (parentBrowse(parent) !== null) {
      browseRef.current = parent
      setBrowseAt(parent)
      history.replaceState({ yingshi: layersRef.current, browse: parent, browseSub: true }, '')
    } else {
      skipPopUpRef.current = true
      history.back()
    }
  }, [])

  // 详情里的演员标签、桌面端的演员事件：都带着词进搜索
  useEffect(() => {
    const onActor = (e: Event) => actions.onSearch((e as CustomEvent<string>).detail)
    window.addEventListener('filmbox:actor', onActor)
    return () => window.removeEventListener('filmbox:actor', onActor)
  }, [actions])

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

      {/* 短视频、片库、搜索都是盖在首页上的全屏层，返回时首页保持原位；被其他层遮挡时关闭牌堆视频预览省连接 */}
      {(tab === 'home' || tab === 'clips' || tab === 'browse' || tab === 'search') && (
        <HomeScreen movies={movies} progress={progress} pickCat={pickCat} pickCats={pickCats} deckCards={deckCards}
          onPickCat={setPickCat} onOpenBrowse={openBrowse}
          preview={cardPreview && tab === 'home' && !detailOpen && !pickOpen && !playerOpen}
          loading={!data && !error} {...actions} />
      )}
      {tab === 'clips' && (
        <Suspense fallback={<div className="fixed inset-0 z-50 bg-m-page" />}>
          <ClipsFeed
            movies={clips}
            autoNext={clipsAutonext}
            onBack={closeTop}
            onManageFiles={roots.some((r) => r.kind === 'shorts') ? () => openBrowseRoot('shorts') : undefined}
          />
        </Suspense>
      )}
      {has('browse') && (
        <div className="fixed inset-0 z-30 overflow-y-auto bg-m-page">
          <BrowseScreen root={browseAt.root} path={browseAt.path}
            roots={roots} folders={data?.folders || []} movies={allMovies} progress={progress}
            onBack={browseBack} onNavigate={navigateBrowse} onDetail={actions.onDetail}
            onOpenClips={() => applyStack([...layersRef.current, 'clips'])}
            onOpenSearch={openBrowseSearch}
            onLibraryChanged={onReload}
            onToast={onToast} />
        </div>
      )}
      {tab === 'search' && (
        <div className="fixed inset-0 z-40 overflow-y-auto bg-m-page">
          <SearchScreen movies={allMovies} roots={roots} folders={data?.folders || []} progress={progress}
            tags={tags} allTags={everyTag} value={searchQuery} history={searchHistory} scope={searchScope}
            onChange={setSearchQuery}
            onSaveHistory={saveHistoryWord}
            onClear={() => setSearchQuery('')}
            onDeleteHistory={(q) => setSearchHistory((prev) => { const next = prev.filter((x) => x !== q); saveSearchHistory(next); return next })}
            onClearHistory={() => { setSearchHistory([]); saveSearchHistory([]) }}
            onOpenFolder={openFolderFromSearch}
            onDetail={actions.onDetail} onBack={closeTop} />
        </div>
      )}
      {tab === 'mine' && (
        <MineScreen data={data} movies={movies} progress={progress} watchlist={watchlist}
          onRescan={() => { onReload(true); onToast('正在增量重新扫描影片库') }}
          onDirsSaved={(msg) => { onReload(true); onToast(msg) }}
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
              setTimeout(() => {
                const st = history.state
                const n = (Array.isArray(st?.yingshi) ? st.yingshi.length : 0) + (st?.browseSub ? 1 : 0)
                if (n) { skipPopUpRef.current = true; history.go(-n) }
              }, 150)
            },
          })}
          onBack={closeTop} autoNext={clipsAutonext} onAutoNextChange={(on) => { setClipsAutonext(on); saveClipsAutonext(on) }}
          cardPreview={cardPreview} onCardPreviewChange={(on) => { setCardPreview(on); saveCardPreview(on) }}
          onPlay={actions.onPlay} onDetail={actions.onDetail} onToast={onToast} />
      )}

      {/* 浮层：详情（底部升起）/ 全屏抽卡 / 播放器 / 确认框，都对应一层历史 */}
      <DetailSheet movie={detailMovie} progress={detailMovie ? progress[detailMovie.id] : undefined} progressMap={progress} movies={movies}
        tags={detailMovie ? tags[detailMovie.id] || [] : []} allTags={everyTag} onTagsChange={onTagsChange}
        onConvertMp4={setConvertTarget}
        onConverted={() => { onReload(true); onToast('已转为标准 MP4 并刷新片库') }}
        locked={playerOpen}
        inWatchlist={detailMovie ? watchlist.includes(detailMovie.id) : false}
        onClose={closeTop} {...actions} />
      <ConvertMp4Dialog
        movie={convertTarget}
        ffmpegAvailable={!!data?.capabilities?.ffmpeg}
        onClose={() => setConvertTarget(null)}
        onStarted={(job) => onToast(`已开始转换「${job.title}」为标准 MP4`)}
      />
      <PickOverlay open={pickOpen} movies={movies} progress={progress} cat={pickCat} tags={tags} locked={playerOpen} preview={cardPreview && !detailOpen && !playerOpen}
        onClose={closeTop} onDetail={actions.onDetail} onPlay={actions.onPlay} />
      <Suspense fallback={playerOpen ? createPortal(<div className="pointer-events-auto fixed inset-0 z-[70] bg-black" />, document.body) : null}>
        <MobilePlayer movie={playerOpen ? player : null} savedProgress={playerOpen && player ? progress[player.id] : undefined}
          onThumbUpdated={() => onReload(false)}
          onClose={closeTop} onProgress={onProgress} />
      </Suspense>
      <ConfirmDialog open={confirmOpen} onOpenChange={(o) => !o && closeTop()}
        title={confirm?.title || ''} text={confirm?.text || ''} okLabel={confirm?.okLabel || '确定'}
        onOk={() => { confirm?.onOk() }} />
    </div>
  )
}
