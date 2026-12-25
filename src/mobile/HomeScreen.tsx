import { Clapperboard, FolderOpen, Search, User, Maximize } from 'lucide-react'
import type { Movie, ProgressMap } from '@/types'
import { Cover } from '@/components/Cover'
import { continueList, progressPct, remainText, workProgress, type MobileActions, type PickCat } from '@/mobile/contract'
import { Brand, HRow, IconButton, PAGE_BOTTOM, PickChips, Pill, SectionHead, TopEntry } from '@/mobile/ui'
import { Deck } from '@/mobile/Deck'
import { PreviewVideo, useInView } from '@/mobile/PreviewVideo'

export interface HomeRoot { id: number; name: string; kind: 'library' | 'shorts' }

export interface HomeScreenProps extends MobileActions {
  movies: Movie[]
  progress: ProgressMap
  pickCat: PickCat
  pickCats: PickCat[]
  deckCards: Movie[]
  onPickCat: (c: PickCat) => void
  /** 影库根目录（「片库」入口默认进第一个常规根目录） */
  roots: HomeRoot[]
  onBrowse: (root: number, path: string) => void
  /** 卡片用真实影片片段当画面 */
  preview: boolean
}

/* =====================================================================
   首页：字标 + 搜索/片库/短视频/我的 入口 → 抽卡牌堆 → 继续观看
   片库按目录逐级浏览（没封面，不铺海报）；页面只做展示，状态与动作由 MobileLayout 持有。
   ===================================================================== */

const CW_SHADE = 'linear-gradient(180deg, rgba(14,15,18,0), rgba(14,15,18,.6) 44%, rgba(14,15,18,.93))'

export function HomeScreen({ movies, progress, pickCat, pickCats, deckCards, onPickCat, roots, onBrowse, preview, onDetail, onPlay, onOpenPick, onTab }: HomeScreenProps) {
  const cont = continueList(movies, progress)

  return (
    <div className={PAGE_BOTTOM}>
      <header className="flex h-14 items-center justify-between pl-4 pr-1.5">
        <Brand />
        <div className="flex items-center">
          <TopEntry label="搜索" onClick={() => onTab('search')}><Search size={20} /></TopEntry>
          <TopEntry label="片库" onClick={() => onBrowse(defaultRoot(roots), '')}><FolderOpen size={20} /></TopEntry>
          <TopEntry label="短视频" onClick={() => onTab('clips')}><Clapperboard size={20} /></TopEntry>
          <TopEntry label="我的" onClick={() => onTab('mine')}><User size={20} /></TopEntry>
        </div>
      </header>

      <section className="px-4 pt-1">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[24px] font-semibold leading-[1.25] text-m-fg">今晚看什么？</h2>
            <p className="mt-1 text-[13px] leading-[1.5] tracking-[.01em] text-m-fg-2">从片库里随机抽，不合眼缘就划走</p>
          </div>
          <IconButton label="全屏抽卡" onClick={() => onOpenPick(pickCat)}><Maximize size={22} /></IconButton>
        </div>
      </section>

      <div className="px-4">
        <PickChips items={pickCats} value={pickCat} onChange={onPickCat} className="mt-2" />
      </div>

      <Deck cards={deckCards} progress={progress} size="md" onPlay={onPlay} onDetail={onDetail} preview={preview} />

      <section className="mt-6">
        <SectionHead title="继续观看" />
        {cont.length > 0 ? (
          <div className="px-4">
            <HRow>
              {cont.map((m) => <ContinueCard key={m.id} m={m} progress={progress} onOpen={onDetail} />)}
            </HRow>
          </div>
        ) : (
          <div className="mx-4 mt-2 flex items-center justify-between gap-3 rounded-[14px] bg-m-surface p-[14px]">
            <p className="min-w-0 text-[15px] leading-[1.5] text-m-fg-2">没有看到一半的片子，先挑一部吧</p>
            <Pill onClick={() => onOpenPick()}>去挑一部</Pill>
          </div>
        )}
      </section>
    </div>
  )
}

function defaultRoot(roots: HomeRoot[]): number {
  return (roots.find((r) => r.kind === 'library') || roots[0] || { id: 0 }).id
}

/** 继续观看卡（16:9）：画面 + 底部渐变 + 片名 + 剩余时间 + 底边进度条；无图时交给 Cover 居中排版 */
function ContinueCard({ m, progress, onOpen }: { m: Movie; progress: ProgressMap; onOpen: (m: Movie) => void }) {
  const p = workProgress(m, progress)
  const left = remainText((p?.duration || m.duration) - (p?.position || 0))
  const [ref, inView] = useInView<HTMLButtonElement>(0.6)
  // 可见时才去取「当前进度那一帧」当封面，不播放
  const frame = !!p && inView && m.playable && m.format.toLowerCase() !== 'mkv'
  return (
    <button ref={ref} type="button" onClick={() => onOpen(m)} aria-label={`继续观看${m.title}`}
      className="relative h-[117px] w-[208px] shrink-0 overflow-hidden rounded-[10px] bg-m-surface text-left text-m-fg">
      {frame
        ? <PreviewVideo movie={p?.episodeId && m.episodes ? { ...m, id: p.episodeId, playable: m.episodes.find((e) => e.id === p.episodeId)?.playable ?? m.playable, format: m.episodes.find((e) => e.id === p.episodeId)?.format ?? m.format } : m}
            mode="frame" at={p?.position || 0} active className="absolute inset-0" />
        : <Cover movie={m} kind="still" size="md" className="absolute inset-0" sub={left} />}
      {(m.still || frame) && (
        <>
          <span aria-hidden className="absolute inset-x-0 bottom-0 h-[78%]" style={{ background: CW_SHADE }} />
          <span className="absolute bottom-3 left-3 right-3 block">
            <span className="block text-[13px] font-medium leading-[1.35]">{m.title}</span>
            <span className="mt-px block text-[12px] leading-[1.35] tracking-[.01em] text-m-on-img">{left}</span>
          </span>
        </>
      )}
      <span aria-hidden className="absolute bottom-0 left-0 h-[3px] bg-m-accent" style={{ width: `${p ? progressPct(p) : 0}%` }} />
    </button>
  )
}
