import type { Movie, MovieResponse, ProgressMap } from '@/types'
import type { TagMap } from '@/lib/local'

export interface LayoutProps {
  data: MovieResponse | null
  progress: ProgressMap
  error: string
  onReload: (forceRefresh?: boolean) => void
  onDetail: (m: Movie) => void
  onPlay: (m: Movie) => void
  onActor: (actor: string) => void
  /** 桌面端：内部带 window.confirm */
  onClearHistory: () => Promise<void>
  /** 移动端：外壳自己弹确认框，这里直接执行 */
  onClearProgress: () => Promise<void>
  onToast: (msg: string) => void
  onLogout: () => void
  watchlist: string[]
  onToggleWatchlist: (m: Movie) => void
  tags: TagMap
  onTagsChange: (m: Movie, next: string[]) => void
}
