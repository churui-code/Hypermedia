import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Check, ChevronRight, CircleAlert, Clapperboard, Film, FolderOpen, LogOut, RefreshCw, Sparkles, Trash2, Wifi } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import { ApiError, clearMediaCache, fetchCacheStatus, updateLibraryDirs, warmMediaCache } from '@/lib/api'
import { lanHost } from '@/lib/lan'
import { cn } from '@/lib/utils'
import type { CacheStatus, Movie, MovieResponse, ProgressItem, ProgressMap } from '@/types'
import { episodeAsMovie, continueList, progressPct, remainText, workProgress } from '@/mobile/contract'
import { HRow, PAGE_BOTTOM, PageTop, Pill } from '@/mobile/ui'
import { PreviewVideo, previewStart, useInView } from '@/mobile/PreviewVideo'

/* =====================================================================
   我的（方向 C）：继续观看 / 我的片单 / 影片库信息 / 局域网地址 / 两个朴素的操作行
   两个破坏性操作由外壳先弹确认框再执行，这里只负责调用。
   ===================================================================== */

export interface MineScreenProps {
  data: MovieResponse | null
  movies: Movie[]
  progress: ProgressMap
  watchlist: string[]
  onRescan: () => void
  onDirsSaved: (msg: string) => void
  onCopyLan: () => void
  onClearProgress: () => void
  onLogout: () => void
  onBack: () => void
  /** 短视频自动连播开关 */
  autoNext: boolean
  onAutoNextChange: (on: boolean) => void
  /** 首页卡片视频预览开关 */
  cardPreview: boolean
  onCardPreviewChange: (on: boolean) => void
  /** 点继续观看直接播 */
  onPlay: (m: Movie) => void
  /** 点片单卡看详情 */
  onDetail: (m: Movie) => void
  onToast?: (msg: string) => void
}

export function MineScreen({ data, movies, progress, watchlist, onRescan, onDirsSaved, onCopyLan, onClearProgress, onLogout, onBack, autoNext, onAutoNextChange, cardPreview, onCardPreviewChange, onPlay, onDetail, onToast }: MineScreenProps) {
  const serverLib = data?.libraryDir ?? data?.libraryDirs?.[0] ?? data?.movieDirs?.[0] ?? ''
  const serverShorts = data?.shortsDir ?? data?.shortsDirs?.[0] ?? ''
  const [libPath, setLibPath] = useState(serverLib)
  const [shortsPath, setShortsPath] = useState(serverShorts)
  const [dirErr, setDirErr] = useState('')
  const [savingDirs, setSavingDirs] = useState(false)
  const [cacheStatus, setCacheStatus] = useState<CacheStatus | null>(null)
  const [cacheBusy, setCacheBusy] = useState(false)

  const refreshCacheStatus = useCallback(() => {
    fetchCacheStatus().then(setCacheStatus).catch(() => {})
  }, [])

  useEffect(() => { setLibPath(serverLib) }, [serverLib])
  useEffect(() => { setShortsPath(serverShorts) }, [serverShorts])
  useEffect(() => { refreshCacheStatus() }, [refreshCacheStatus, data?.total])
  useEffect(() => {
    if (!cacheStatus?.warming) return
    const t = window.setInterval(refreshCacheStatus, 3000)
    return () => window.clearInterval(t)
  }, [cacheStatus?.warming, refreshCacheStatus])

  const handleWarmCache = async () => {
    if (cacheBusy) return
    setCacheBusy(true)
    try {
      const res = await warmMediaCache(true)
      setCacheStatus(res.status)
      onToast?.(res.queued > 0 ? `已加入 ${res.queued} 项缓存任务（播放时自动避让）` : '全部影片缓存已就绪')
    } catch {
      onToast?.('触发缓存预热失败')
    } finally {
      setCacheBusy(false)
    }
  }

  const handleClearCache = async () => {
    if (cacheBusy) return
    setCacheBusy(true)
    try {
      const res = await clearMediaCache()
      setCacheStatus(res.status)
      onToast?.('已清理本机封面与预览短片缓存')
    } catch {
      onToast?.('清理缓存失败')
    } finally {
      setCacheBusy(false)
    }
  }

  if (!data) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center pb-28">
        <p className="text-[15px] text-m-fg-2">正在读取影片库…</p>
      </div>
    )
  }

  const cont = continueList(movies, progress)
  const list = movies.filter((m) => watchlist.includes(m.id))
  const host = lanHost(data.lanUrls, typeof location !== 'undefined' ? location : undefined)
  const dirtyDirs = libPath.trim() !== serverLib || shortsPath.trim() !== serverShorts

  const submitDirs = async (e: FormEvent) => {
    e.preventDefault()
    if (savingDirs) return
    setSavingDirs(true)
    setDirErr('')
    try {
      await updateLibraryDirs(libPath.trim(), shortsPath.trim())
      onDirsSaved('目录配置已保存并重新扫描')
    } catch (err) {
      setDirErr(err instanceof ApiError ? err.message : '保存目录失败，请确认路径存在')
    } finally {
      setSavingDirs(false)
    }
  }
  const actorCount = data.actors?.length ?? 0
  const stats: Array<[string, string]> = [
    ['来源', data.source === 'disk' ? '硬盘影库' : '演示数据'],
    ['影片', `${movies.length} 部`],
    actorCount > 0 ? ['演员', `${actorCount} 位`] : ['我的片单', `${list.length} 部`],
    ['看到一半', `${cont.length} 部`],
  ]

  return (
    <div className={cn('mx-auto max-w-[680px]', PAGE_BOTTOM)}>
      <PageTop title="我的" onBack={onBack} />

      <Group title="继续观看">
        {cont.length > 0 ? (
          cont.map((m) => <ContinueRow key={m.id} m={m} p={workProgress(m, progress)} onPlay={onPlay} />)
        ) : (
          <Text>没有看到一半的影片</Text>
        )}
      </Group>

      <Group title="我的片单">
        {list.length > 0 ? (
          <HRow className="pb-0.5 pt-1.5">
            {list.map((m) => (
              <WatchlistTile key={m.id} m={m} p={workProgress(m, progress)} onDetail={onDetail} />
            ))}
          </HRow>
        ) : (
          <Text>在影片详情里点片单按钮，想看的片子会收在这里</Text>
        )}
      </Group>

      <Group title="影片库">
        <div className="grid grid-cols-2 gap-x-3 gap-y-3.5 pb-4 pt-1.5">
          {stats.map(([label, value]) => (
            <div key={label}>
              <div className="text-[12px] tracking-[.01em] text-m-fg-3">{label}</div>
              <div className="mt-0.5 text-[20px] font-semibold leading-[1.2] text-m-fg">{value}</div>
            </div>
          ))}
        </div>
        <Pill onClick={onRescan} className="w-full"><RefreshCw size={20} />重新扫描</Pill>

        <form onSubmit={submitDirs} className="mt-4 space-y-3 border-t border-m-line pt-4">
          <div>
            <label htmlFor="m-lib-dir" className="mb-1.5 flex items-center gap-1.5 text-[12px] font-medium text-m-fg-2">
              <FolderOpen size={14} className="text-m-fg-3" />通用影库路径
            </label>
            <input
              id="m-lib-dir"
              value={libPath}
              onChange={(e) => { setLibPath(e.target.value); if (dirErr) setDirErr('') }}
              placeholder="影库 / 片源名称 / 片名 / 影片"
              className="h-10 w-full rounded-lg bg-m-glass px-3 font-mono text-[12px] text-m-fg outline-none placeholder:font-sans placeholder:text-m-fg-3"
            />
          </div>

          <div>
            <label htmlFor="m-shorts-dir" className="mb-1.5 flex items-center gap-1.5 text-[12px] font-medium text-m-fg-2">
              <Clapperboard size={14} className="text-m-fg-3" />短视频路径
            </label>
            <input
              id="m-shorts-dir"
              value={shortsPath}
              onChange={(e) => { setShortsPath(e.target.value); if (dirErr) setDirErr('') }}
              placeholder="短视频 / 片源名称 / 作者 / 影片"
              className="h-10 w-full rounded-lg bg-m-glass px-3 font-mono text-[12px] text-m-fg outline-none placeholder:font-sans placeholder:text-m-fg-3"
            />
          </div>

          {dirErr && (
            <p className="flex items-center gap-1.5 rounded-xl bg-m-accent/15 px-3 py-2 text-[12px] text-red-200">
              <CircleAlert size={14} className="shrink-0 text-m-accent" />
              <span>{dirErr}</span>
            </p>
          )}

          {dirtyDirs && (
            <Pill variant="solid" type="submit" disabled={savingDirs} className="h-10 w-full text-[14px]">
              <Check size={16} />{savingDirs ? '保存中…' : '保存路径'}
            </Pill>
          )}
        </form>
      </Group>

      <Group title="索引与媒体缓存">
        <div className="grid grid-cols-2 gap-x-3 gap-y-3 pb-3 pt-1">
          <div>
            <div className="text-[12px] text-m-fg-3">索引引擎</div>
            <div className="mt-0.5 text-[16px] font-semibold uppercase text-m-fg">
              {cacheStatus?.engine || data.capabilities?.engine || '—'}
            </div>
          </div>
          <div>
            <div className="text-[12px] text-m-fg-3">FFmpeg 加速</div>
            <div className="mt-0.5 text-[16px] font-semibold text-m-fg">
              {cacheStatus ? (cacheStatus.ffmpeg ? '已就绪' : '未安装') : '…'}
            </div>
          </div>
          <div>
            <div className="text-[12px] text-m-fg-3">封面 / 短片</div>
            <div className="mt-0.5 text-[16px] font-semibold tabular-nums text-m-fg">
              {cacheStatus ? `${cacheStatus.thumbCount} / ${cacheStatus.previewCount}` : '—'}
            </div>
          </div>
          <div>
            <div className="text-[12px] text-m-fg-3">缓存占用</div>
            <div className="mt-0.5 text-[16px] font-semibold tabular-nums text-m-fg">
              {cacheStatus?.cacheSizeText || '—'}
            </div>
          </div>
        </div>
        <p className="text-[12px] leading-[1.5] text-m-fg-3">
          {cacheStatus?.ffmpeg
            ? '封面与 720p 动态短片缓存在服务端本机目录，播放 4K 正片时后台自动避让。'
            : '服务端未安装 ffmpeg，卡片已自动回退前端抽帧；在电脑安装 ffmpeg 后重启服务可开启服务端极速缓存。'}
        </p>
        {(cacheStatus?.ffmpeg || (cacheStatus && cacheStatus.cacheBytes > 0)) && (
          <div className="mt-3 flex items-center gap-2">
            {cacheStatus?.ffmpeg && (
              <Pill variant="solid" onClick={handleWarmCache} disabled={cacheBusy} className="h-10 flex-1 text-[13px]">
                <Sparkles size={15} />{cacheStatus.warming ? `预热中 (${cacheStatus.queueLength})` : '预热封面与预览'}
              </Pill>
            )}
            {cacheStatus && cacheStatus.cacheBytes > 0 && (
              <Pill onClick={handleClearCache} disabled={cacheBusy} className="h-10 px-3.5 text-[13px]">
                <Trash2 size={15} />清理
              </Pill>
            )}
          </div>
        )}
      </Group>

      <Group title="局域网地址">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="truncate text-[17px] font-semibold leading-[1.3] tracking-[.01em] text-m-fg tabular-nums">{host || '正在获取地址…'}</div>
            <div className="mt-1 text-[12px] leading-[1.45] tracking-[.01em] text-m-fg-2">同一 Wi-Fi 下其他设备可打开访问</div>
          </div>
          <Pill onClick={onCopyLan} className="h-10 px-3.5 text-[14px]"><Wifi size={16} />复制</Pill>
        </div>
      </Group>

      <Group title="设置">
        <div className="flex min-h-[56px] items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-medium leading-[1.35] text-m-fg">短视频自动连播</div>
            <div className="mt-0.5 text-[12px] leading-[1.5] tracking-[.01em] text-m-fg-3">开启后播完自动滑到下一条，关闭时每条循环播放</div>
          </div>
          <Switch checked={autoNext} onCheckedChange={onAutoNextChange} aria-label="短视频自动连播" />
        </div>
        <div className="flex min-h-[56px] items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-medium leading-[1.35] text-m-fg">牌堆卡片视频预览</div>
            <div className="mt-0.5 text-[12px] leading-[1.5] tracking-[.01em] text-m-fg-3">首页牌堆最上面那张用影片片段当画面，关掉省流量</div>
          </div>
          <Switch checked={cardPreview} onCheckedChange={onCardPreviewChange} aria-label="牌堆卡片视频预览" />
        </div>
      </Group>

      <Group>
        <ActionRow icon={<Trash2 size={20} />} label="清除播放记录" onClick={onClearProgress} />
        <ActionRow icon={<LogOut size={20} />} label="退出访问" onClick={onLogout} />
      </Group>
    </div>
  )
}

/** 分组卡片：16px 外边距，深色面，组标题 13px/600 */
function Group({ title, children }: { title?: string; children: ReactNode }) {
  // 面用半透明白：压在页面顶部的渐变上也比背景亮一档，不透明的 m-surface 在那里会显得凹进去
  return (
    <section className="mx-4 mt-4 rounded-xl bg-white/[.04] px-4 pb-4 pt-4">
      {title && <h2 className="pb-1.5 text-[13px] font-semibold tracking-[.01em] text-m-fg-3">{title}</h2>}
      {children}
    </section>
  )
}

function Text({ children }: { children: ReactNode }) {
  return <p className="pt-1 text-[15px] leading-[1.55] text-m-fg-2">{children}</p>
}

/** 我的片单横滑卡片（16:10 真实视频关键帧 + 集数/时长角标 + 观看进度条） */
function WatchlistTile({ m, p, onDetail }: { m: Movie; p?: ProgressItem & { episodeId?: string }; onDetail: (m: Movie) => void }) {
  const [ref, inView] = useInView<HTMLButtonElement>(0.2)
  const episodes = m.episodes || []
  const ep = p?.episodeId && episodes.length ? episodes.find((e) => e.id === p.episodeId) : (episodes.find((e) => e.playable) || episodes[0])
  const previewTarget = ep ? episodeAsMovie(m, ep) : m
  const canFrame = inView && (!!previewTarget.thumbUrl || (previewTarget.playable && !previewTarget.transcode && previewTarget.format.toLowerCase() !== 'mkv'))
  const pct = p ? Math.round(progressPct(p)) : 0
  const badge = episodes.length ? `共 ${episodes.length} 集` : (m.durationText || null)
  const studio = m.studio && m.studio !== '其他' ? m.studio : null
  const sub = [studio, m.sizeText].filter(Boolean).join(' · ')

  return (
    <button
      ref={ref}
      type="button"
      onClick={() => onDetail(m)}
      className="w-[152px] shrink-0 text-left text-m-fg transition-opacity active:opacity-75"
    >
      <span className="relative block aspect-[16/10] w-full overflow-hidden rounded-xl bg-m-surface ring-1 ring-white/[.07]">
        <span className="grid h-full w-full place-items-center text-m-fg-3/40">
          <Film size={20} />
        </span>
        {canFrame && (
          <PreviewVideo
            movie={previewTarget}
            mode="frame"
            at={p ? p.position : previewStart(previewTarget) * (previewTarget.duration || 1)}
            active
            noCover
            className="absolute inset-0 bg-transparent"
          />
        )}
        {badge && (
          <span className="absolute bottom-1.5 right-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-white/90 backdrop-blur-sm">
            {badge}
          </span>
        )}
        {pct > 0 && (
          <span aria-hidden className="absolute inset-x-0 bottom-0 h-[2.5px] bg-white/20">
            <span className="block h-full bg-m-accent" style={{ width: `${pct}%` }} />
          </span>
        )}
      </span>
      <span className="mt-2 line-clamp-2 block text-[13.5px] font-medium leading-[1.35] text-m-fg">{m.title}</span>
      {sub && <span className="mt-0.5 block truncate text-[11px] text-m-fg-3">{sub}</span>}
    </button>
  )
}

/** 继续观看一行：120×68 缩略图（进视野取当前进度帧）+ 片名 + 「分集 · 剩 x，看到 y%」+ 3px 红色进度条 */
function ContinueRow({ m, p, onPlay }: { m: Movie; p?: ProgressItem & { episodeId?: string }; onPlay: (m: Movie) => void }) {
  const [ref, inView] = useInView<HTMLButtonElement>(0.3)
  const rest = Math.max(0, (p?.duration || m.duration) - (p?.position || 0))
  const pct = p ? Math.round(progressPct(p)) : 0
  const ep = p?.episodeId && m.episodes ? m.episodes.find((e) => e.id === p.episodeId) : undefined
  const previewMovie = ep ? episodeAsMovie(m, ep) : m
  const frame = !!p && inView && (!!previewMovie.thumbUrl || (previewMovie.playable && !previewMovie.transcode && previewMovie.format.toLowerCase() !== 'mkv'))
  return (
    <button ref={ref} type="button" onClick={() => onPlay(m)} className="flex min-h-[56px] w-full items-center gap-3 py-2 text-left text-m-fg active:opacity-75">
      <span className="relative h-[68px] w-[120px] shrink-0 overflow-hidden rounded-lg bg-m-surface ring-1 ring-white/[.06]">
        <span className="grid h-full w-full place-items-center text-m-fg-3/40"><Film size={18} /></span>
        {frame && <PreviewVideo movie={previewMovie} mode="frame" at={p?.position || 0} active noCover className="absolute inset-0 bg-transparent" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-medium leading-[1.35]">{m.title}</div>
        <div className="mt-0.5 truncate text-[12px] tracking-[.01em] text-m-fg-3">
          {ep ? `${ep.label} · ` : ''}剩 {remainText(rest).replace(/^剩余 /, '')}，看到 {pct}%
        </div>
        <div className="mt-2 h-[3px] overflow-hidden rounded-[2px] bg-white/[.14]">
          <div className="h-full rounded-[2px] bg-m-accent" style={{ width: `${pct}%` }} />
        </div>
      </div>
    </button>
  )
}

/** 朴素的操作行：左侧图标 + 文字，右侧箭头；不做醒目按钮 */
function ActionRow({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex h-14 w-full items-center gap-2.5 text-[15px] font-medium text-m-fg">
      <span className="shrink-0 text-m-fg-3">{icon}</span>
      {label}
      <ChevronRight size={16} className="ml-auto shrink-0 text-m-fg-3" />
    </button>
  )
}
