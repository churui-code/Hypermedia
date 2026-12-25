import { useLayoutEffect, useRef, useState } from 'react'
import { Bookmark, BookmarkCheck, ChevronDown, ChevronUp, Play, Plus, TriangleAlert, X } from 'lucide-react'
import type { Episode, Movie, ProgressItem, ProgressMap } from '@/types'
import { cn } from '@/lib/utils'
import { Cover } from '@/components/Cover'
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer'
import { episodeAsMovie, hasProgress, isPlayable, metaParts, progressPct, resumeText, seriesKey, seriesOf, workProgress, type MobileActions } from './contract'
import { HRow, IconButton, Meta, Pill, TextButton } from './ui'
import { PreviewVideo, previewStart, useInView } from './PreviewVideo'
import { ConvertMp4Button, useConvertJob } from '@/components/ConvertMp4Action'

export type DetailSheetProps = {
  movie: Movie | null
  inWatchlist: boolean
  progress: ProgressItem | undefined
  /** 全部进度（合集按集看进度） */
  progressMap: ProgressMap
  /** 这部片的标签 + 片库里所有标签（添加时联想） */
  tags: string[]
  allTags: string[]
  onTagsChange: (m: Movie, tags: string[]) => void
  onConvertMp4?: (m: Movie) => void
  onConverted?: () => void
  /** 片库。传入后「同系列」能翻看其他几部；不传只显示一行系列信息 */
  movies?: Movie[]
  /** 播放器盖在上面时为 true：此时点外面不算「点到浮层外」，否则播放器上的任何点击都会把详情关掉 */
  locked?: boolean
  /** 点同系列的其他影片 */
  onDetail?: (m: Movie) => void
  onClose: () => void
} & Pick<MobileActions, 'onPlay' | 'onToggleWatchlist' | 'onSearch'>

type Snapshot = Pick<DetailSheetProps, 'inWatchlist' | 'progress' | 'tags'> & { movie: Movie }
type BodyProps = Snapshot & Pick<DetailSheetProps, 'progressMap' | 'allTags' | 'onTagsChange' | 'onConvertMp4' | 'onConverted' | 'movies' | 'onDetail' | 'onClose' | 'onPlay' | 'onToggleWatchlist' | 'onSearch'>

/** 头图底部压暗，让片名区能压在画面上 */
const HERO_SHADE = 'linear-gradient(180deg,rgba(23,24,28,0) 34%,rgba(23,24,28,.72) 80%,#17181c 95%)'

/**
 * 详情：从底部升起的浮层（vaul Drawer）。内容自上而下：画面（真实影片的帧）/ 片名 / 元信息 / 播放·片单 /
 * 分集 / 简介（可展开）/ 标签（可手动增删）/ 来源·主演 / 同系列。状态与动作都由外壳持有，这里只做展示。
 */
export function DetailSheet({ movie, inWatchlist, progress, tags, locked = false, onClose, ...rest }: DetailSheetProps) {
  // 外壳关闭时会把 movie 置空；留最后一份内容，让退场动画有东西可播、按钮状态不闪
  const [last, setLast] = useState<Snapshot | null>(null)
  if (movie && (!last || last.movie !== movie || last.inWatchlist !== inWatchlist || last.progress !== progress || last.tags !== tags)) {
    setLast({ movie, inWatchlist, progress, tags })
  }
  const snap = movie ? { movie, inWatchlist, progress, tags } : last

  return (
    <Drawer open={!!movie} onOpenChange={(o) => !o && onClose()} shouldScaleBackground={false} repositionInputs={false}>
      <DrawerContent
        onFocusOutside={(e) => e.preventDefault()} onInteractOutside={(e) => { if (locked) e.preventDefault() }}
        className={cn(
          'mx-auto max-w-[560px] overflow-hidden rounded-t-[20px] border-m-line bg-m-surface p-0 text-m-fg shadow-none',
          '[&[data-vaul-drawer]]:h-[92dvh]',
          '[&>div:first-child]:hidden',
        )}>
        {snap && <SheetBody key={snap.movie.id} {...snap} {...rest} onClose={onClose} />}
      </DrawerContent>
    </Drawer>
  )
}

function SheetBody({ movie: m, inWatchlist, progress, progressMap, tags, allTags, onTagsChange, onConvertMp4, onConverted, movies, onDetail, onClose, onPlay, onToggleWatchlist, onSearch }: BodyProps) {
  const playable = isPlayable(m) || !!m.episodes?.some((e) => e.playable)
  const episodes = m.episodes || []
  const { job: convertJob } = useConvertJob(
    !episodes.length && m.format.toLowerCase() !== 'mp4' ? m.id : null,
    onConverted,
  )
  const wp: (ProgressItem & { episodeId?: string }) | undefined = progressMap ? workProgress(m, progressMap) : progress
  const resume = !!wp
  // 头图：真实影片的帧——有进度取进度那一帧，没有取预览起点
  const heroAt = wp ? wp.position : previewStart(m) * (m.duration || 0)
  const meta = metaParts(m, ['year', 'duration', 'resolution', 'format', 'size'])
  const actors = m.actors || []
  const seriesName = m.series?.name || seriesKey(m)
  const siblings = movies ? seriesOf(m, movies) : []

  return (
    <div className="no-scrollbar h-full overflow-y-auto overscroll-contain">
      <div className="relative h-[40%] bg-m-surface">
        {isPlayable(m) || episodes.length
          ? <PreviewVideo movie={episodes.length && m.episodes ? episodeAsMovie(m, (m.episodes.find((e) => e.id === wp?.episodeId) || m.episodes.find((e) => e.playable) || m.episodes[0])) : m}
              mode="frame" at={heroAt} active className="absolute inset-0 h-full w-full" objectPosition="50% 30%" />
          : <Cover movie={m} kind="tall" size="lg" eager sub={null} className="absolute inset-0 h-full w-full" imgClassName="object-[50%_32%]" />}
        <span aria-hidden className="pointer-events-none absolute inset-0" style={{ background: HERO_SHADE }} />
        <IconButton label="关闭" onClick={onClose} className="absolute right-4 top-3 bg-black/45 backdrop-blur-md"><X size={20} /></IconButton>
      </div>

      <div className="relative z-[2] -mt-10 px-4 pb-[calc(2rem+env(safe-area-inset-bottom))]">
        <DrawerTitle className="line-clamp-2 text-[26px] font-semibold leading-[1.25] tracking-normal text-m-fg">{m.title}</DrawerTitle>
        <DrawerDescription className="sr-only">{meta.join('，') || m.title}</DrawerDescription>
        {m.original && <p className="mt-1 text-[12px] leading-[1.4] tracking-[.01em] text-m-fg-3">{m.original}</p>}
        <div className="mt-2 flex flex-wrap gap-y-0.5 text-[12px] tracking-[.01em] text-m-fg-2"><Meta parts={meta} /></div>

        {/* 播放 / 片单 */}
        <div className="mt-[18px] flex gap-2">
          {playable ? (
            <Pill variant="solid" onClick={() => onPlay(m)} className="h-12 min-w-0 flex-1 text-[16px]">
              <Play size={22} fill="currentColor" aria-hidden />
              {resume ? (
                <span className="flex flex-col items-start leading-[1.2]">
                  <span>继续播放</span>
                  <span className="text-[12px] font-medium tracking-[.01em] opacity-70">
                    {episodes.length && wp?.episodeId ? `${m.episodes?.find((e) => e.id === wp.episodeId)?.label || ''} · ` : ''}{resumeText(wp.position)}
                  </span>
                </span>
              ) : episodes.length ? `播放 ${m.episodes?.find((e) => e.playable)?.label || '第一集'}` : '播放'}
            </Pill>
          ) : (
            <Pill variant="solid" disabled aria-disabled className="h-12 min-w-0 flex-1 text-[16px]">无法播放</Pill>
          )}
          <IconButton on={inWatchlist} label={inWatchlist ? '从片单移除' : '加入片单'} aria-pressed={inWatchlist} onClick={() => onToggleWatchlist(m)}>
            {inWatchlist ? <BookmarkCheck size={20} /> : <Bookmark size={20} />}
          </IconButton>
        </div>
        {!playable && (
          <p className="mt-3 flex items-start gap-2 text-[13px] leading-[1.5] tracking-[.01em] text-m-fg-2">
            <TriangleAlert size={16} className="mt-px shrink-0" aria-hidden />
            <span>{m.format.toUpperCase()} 格式浏览器无法直接播放；在服务端安装 ffmpeg 后可直接在线播，或转为标准 MP4。</span>
          </p>
        )}
        {onConvertMp4 && !episodes.length && m.format.toLowerCase() !== 'mp4' && (
          <div className="mt-3">
            <ConvertMp4Button
              format={m.format}
              job={convertJob}
              onClick={() => onConvertMp4(m)}
              className="h-10 w-full justify-center"
            />
          </div>
        )}

        {/* 分集：合集 / 多集，左边关键帧，右边文件名 + 来源 · 大小 + 进度 */}
        {episodes.length > 0 && (
          <section className="mt-4">
            <p className="text-[13px] font-semibold tracking-[.01em] text-m-fg-3">分集 · 共 {episodes.length} 集</p>
            <ul className="mt-1">
              {episodes.map((e) => (
                <EpisodeRow key={e.id} e={e} parent={m} progress={progressMap?.[e.id]} current={wp?.episodeId === e.id} onPlay={onPlay} />
              ))}
            </ul>
          </section>
        )}

        {m.desc && m.desc.trim() !== '来自本地硬盘的影片' && <DescBlock text={m.desc} />}

        {/* 标签：手动增删，首页牌堆的分类就是这些 */}
        <section className="mt-4">
          <p className="text-[13px] font-semibold tracking-[.01em] text-m-fg-3">标签</p>
          <TagEditor tags={tags} suggestions={allTags} onChange={(next) => onTagsChange(m, next)} />
        </section>

        {/* 来源、主演：点了去搜索 */}
        {(m.studio || actors.length > 0) && (
          <section className="mt-4">
            <p className="text-[13px] font-semibold tracking-[.01em] text-m-fg-3">
              {m.studio && actors.length > 0 ? '来源与主演' : m.studio ? '来源' : '主演'}
            </p>
            <div className="no-scrollbar -mx-4 mt-0.5 flex gap-1 overflow-x-auto px-4 pb-1">
              {m.studio && (
                <button type="button" onClick={() => { onClose(); onSearch(m.studio!) }}
                  className="relative flex h-11 shrink-0 items-center rounded-full px-3.5 text-[13px] font-medium tracking-[.01em] text-m-fg">
                  <span aria-hidden className="absolute inset-x-0 inset-y-1.5 rounded-full bg-m-glass shadow-[inset_0_0_0_1px_rgba(255,255,255,.12)]" />
                  <span className="relative">{m.studio}</span>
                </button>
              )}
              {actors.map((a) => (
                <button key={a} type="button" onClick={() => { onClose(); onSearch(a) }}
                  className="relative flex h-11 shrink-0 items-center rounded-full px-3.5 text-[13px] font-medium tracking-[.01em] text-m-fg">
                  <span aria-hidden className="absolute inset-x-0 inset-y-1.5 rounded-full bg-m-glass shadow-[inset_0_0_0_1px_rgba(255,255,255,.12)]" />
                  <span className="relative">{a}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* 同系列：有片库时横向小卡，否则只给一行信息 */}
        {siblings.length > 0 && seriesName ? (
          <section className="mb-1 mt-4">
            <p className="text-[13px] font-semibold tracking-[.01em] text-m-fg-3">同系列《{seriesName}》</p>
            <HRow className="pt-1.5">
              {siblings.map((x) => (
                <button key={x.id} type="button" onClick={() => onDetail?.(x)} className="w-[168px] shrink-0 text-left text-m-fg active:opacity-75">
                  <span className="relative block h-[95px] w-[168px] overflow-hidden rounded-[10px] bg-m-surface ring-1 ring-white/[.07]">
                    <PreviewVideo
                      movie={x.episodes?.length ? episodeAsMovie(x, x.episodes[0]) : x}
                      mode="frame"
                      at={previewStart(x) * (x.duration || 1)}
                      active
                      noCover
                      className="absolute inset-0 bg-transparent"
                    />
                  </span>
                  <span className="mt-2 block truncate text-[13px] font-medium leading-[1.4]">{x.title}</span>
                </button>
              ))}
            </HRow>
          </section>
        ) : m.series ? (
          <p className="mt-4 text-[13px] leading-[1.5] tracking-[.01em] text-m-fg-3">《{m.series.name}》系列 第 {m.series.index} 部，共 {m.series.total} 部</p>
        ) : null}
      </div>
    </div>
  )
}

/** 一集一行：左边关键帧（进入视野才取，底边带观看进度），右边第一行文件名、第二行来源 · 大小 · 进度；点一行播这一集 */
function EpisodeRow({ e, parent, progress, current, onPlay }: { e: Episode; parent: Movie; progress?: ProgressItem; current?: boolean; onPlay: (m: Movie) => void }) {
  const [ref, inView] = useInView<HTMLLIElement>(0.3)
  const ep = episodeAsMovie(parent, e)
  const dur = progress?.duration || e.duration || 0
  const done = !!progress && (progress.completed || (dur > 0 && progress.position >= dur * 0.98))
  const inProgress = hasProgress(progress, e.duration)
  const pct = done ? 100 : inProgress && progress ? Math.round(progressPct(progress)) : 0
  const status = !e.playable ? '无法播放' : current ? `上次看到 ${pct}%` : done ? '已看完' : inProgress ? `看到 ${pct}%` : null
  return (
    <li ref={ref}>
      <button type="button" disabled={!e.playable} onClick={() => onPlay(ep)}
        className={cn('flex w-full items-center gap-3 border-t border-m-line py-2.5 text-left text-m-fg', e.playable ? 'active:opacity-70' : 'cursor-default opacity-50')}>
        <span className={cn('relative h-[72px] w-[128px] shrink-0 overflow-hidden rounded-[8px]', current && 'ring-1 ring-m-fg/40')}>
          <PreviewVideo movie={ep} mode="frame" at={inProgress && progress ? progress.position : previewStart(parent) * (e.duration || 1)} active={inView} className="h-full w-full" />
          {pct > 0 && (
            <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] bg-white/20">
              <span className="block h-full bg-m-accent" style={{ width: `${pct}%` }} />
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-medium leading-[1.3]">{e.title || e.label}</span>
          <span className="mt-0.5 block truncate text-[12px] leading-[1.5] text-m-fg-3">
            {[parent.studio, e.sizeText, status].filter(Boolean).join(' · ')}
          </span>
        </span>
      </button>
    </li>
  )
}

/** 标签编辑：已有的可删；输入框回车添加，下面联想片库里已有的标签 */
function TagEditor({ tags, suggestions, onChange }: { tags: string[]; suggestions: string[]; onChange: (next: string[]) => void }) {
  const [value, setValue] = useState('')
  const q = value.trim()
  const matches = q ? suggestions.filter((t) => !tags.includes(t) && t.includes(q)).slice(0, 6) : []
  const add = (t: string) => {
    const v = t.trim().replace(/^#/, '')
    if (!v || tags.includes(v)) { setValue(''); return }
    onChange([...tags, v])
    setValue('')
  }
  return (
    <div className="mt-0.5">
      <div className="flex flex-wrap gap-1.5">
        {tags.map((t) => (
          <span key={t} className="inline-flex h-8 items-center gap-0.5 rounded-full bg-m-glass pl-3 pr-0.5 text-[13px] font-medium text-m-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,.12)]">
            {t}
            <button type="button" onClick={() => onChange(tags.filter((x) => x !== t))} aria-label={`删除标签 ${t}`}
              className="grid h-7 w-7 place-items-center rounded-full text-m-fg-2 active:bg-white/10"><X size={14} /></button>
          </span>
        ))}
        <label className="inline-flex h-8 items-center gap-1 rounded-full bg-m-glass pl-2.5 pr-1 text-[13px] text-m-fg-2 shadow-[inset_0_0_0_1px_rgba(255,255,255,.12)]">
          <Plus size={14} />
          <input value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(q) } }}
            placeholder="添加标签" aria-label="添加标签" maxLength={12}
            className="w-[88px] bg-transparent text-[13px] text-m-fg outline-none placeholder:text-m-fg-3" />
        </label>
      </div>
      {matches.length > 0 && (
        <div className="no-scrollbar -mx-4 mt-1 flex gap-1 overflow-x-auto px-4">
          {matches.map((t) => (
            <button key={t} type="button" onClick={() => add(t)}
              className="h-8 shrink-0 rounded-full px-3 text-[13px] text-m-fg-2 active:bg-m-glass">+ {t}</button>
          ))}
        </div>
      )}
    </div>
  )
}

/** 简介：超过三行可展开；「展开」只在真的被截断时出现 */
function DescBlock({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null)
  const [open, setOpen] = useState(false)
  const [clipped, setClipped] = useState(false)
  useLayoutEffect(() => {
    if (open) return
    const el = ref.current
    if (!el) return
    const measure = () => setClipped(el.scrollHeight > el.clientHeight + 1)
    measure()
    const raf = requestAnimationFrame(measure)
    return () => cancelAnimationFrame(raf)
  }, [text, open])
  return (
    <div className="mt-3.5">
      <p ref={ref} className={cn('text-[15px] leading-[1.65] text-m-fg-2', !open && 'line-clamp-3')}>{text}</p>
      {(clipped || open) && (
        <TextButton onClick={() => setOpen((v) => !v)} className="-ml-2">
          {open ? '收起' : '展开'}{open ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
        </TextButton>
      )}
    </div>
  )
}
