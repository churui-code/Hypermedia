import { ChevronRight, LogOut, RefreshCw, Trash2, Wifi } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import { lanHost } from '@/lib/lan'
import type { ReactNode } from 'react'
import type { Movie, MovieResponse, ProgressItem, ProgressMap } from '@/types'
import { Cover } from '@/components/Cover'
import { continueList, progressPct, remainText } from '@/mobile/contract'
import { HRow, PAGE_BOTTOM, PageTop, Pill } from '@/mobile/ui'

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
}

export function MineScreen({ data, movies, progress, watchlist, onRescan, onCopyLan, onClearProgress, onLogout, onBack, autoNext, onAutoNextChange, cardPreview, onCardPreviewChange, onPlay, onDetail }: MineScreenProps) {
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
  const stats: Array<[string, string]> = [
    ['来源', data.source === 'disk' ? '硬盘影库' : '演示数据'],
    ['影片', `${movies.length} 部`],
    ['演员', `${data.actors?.length ?? 0} 位`],
    ['看到一半', `${cont.length} 部`],
  ]

  return (
    <div className={PAGE_BOTTOM}>
      <PageTop title="我的" onBack={onBack} />

      <Group title="继续观看">
        {cont.length > 0 ? (
          cont.map((m) => <ContinueRow key={m.id} m={m} p={progress[m.id]} onPlay={onPlay} />)
        ) : (
          <Text>没有看到一半的影片</Text>
        )}
      </Group>

      <Group title="我的片单">
        {list.length > 0 ? (
          <div className="px-4">
            <HRow className="pb-0 pt-1.5">
              {list.map((m) => (
                <button key={m.id} type="button" onClick={() => onDetail(m)} className="w-[104px] shrink-0 text-left text-m-fg active:opacity-75">
                  <Cover movie={m} kind="poster" size="sm" className="aspect-[2/3] w-full rounded-lg" />
                  <span className="mt-2 line-clamp-2 text-[13px] font-medium leading-[1.4]">{m.title}</span>
                </button>
              ))}
            </HRow>
          </div>
        ) : (
          <Text>在详情或短视频里点片单按钮，想看的片子会收在这里</Text>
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
      </Group>

      <Group title="局域网地址">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[17px] font-semibold leading-[1.3] tracking-[.01em] text-m-fg tabular-nums">{host || '正在获取地址…'}</div>
            <div className="mt-1 text-[13px] leading-[1.5] tracking-[.01em] text-m-fg-2">同一 Wi-Fi 下，其他设备打开这个地址</div>
          </div>
          <Pill onClick={onCopyLan}><Wifi size={20} />复制</Pill>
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

/** 继续观看一行：120×68 缩略图 + 片名 + 「剩 x，看到 y%」+ 3px 红色进度条 */
function ContinueRow({ m, p, onPlay }: { m: Movie; p?: ProgressItem; onPlay: (m: Movie) => void }) {
  const rest = Math.max(0, (p?.duration || m.duration) - (p?.position || 0))
  const pct = p ? Math.round(progressPct(p)) : 0
  return (
    <button type="button" onClick={() => onPlay(m)} className="flex min-h-[56px] w-full items-center gap-3 py-2 text-left text-m-fg active:opacity-75">
      <Cover movie={m} kind="still" size="md" className="h-[68px] w-[120px] shrink-0 rounded-lg" sub={null} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-medium leading-[1.35]">{m.title}</div>
        <div className="mt-0.5 text-[12px] tracking-[.01em] text-m-fg-3">剩 {remainText(rest).replace(/^剩余 /, '')}，看到 {pct}%</div>
        <div className="mt-2 h-[3px] overflow-hidden rounded-[2px] bg-white/14">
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
