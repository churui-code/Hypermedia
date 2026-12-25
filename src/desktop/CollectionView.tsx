import { Bookmark, Tag } from 'lucide-react'
import type { Movie, ProgressMap } from '@/types'
import { VideoTile } from './ui'

export interface CollectionViewProps {
  mode: 'watchlist' | 'tag'
  title: string
  movies: Movie[]
  progress: ProgressMap
  watchlist: string[]
  onDetail: (m: Movie) => void
  onPlay: (m: Movie) => void
  onToggleWatchlist: (m: Movie) => void
}

export function CollectionView({
  mode, title, movies, progress, watchlist, onDetail, onPlay, onToggleWatchlist,
}: CollectionViewProps) {
  return (
    <div className="mx-auto max-w-[1440px] px-8 py-7">
      <div className="mb-6 flex items-baseline gap-3">
        <h1 className="flex items-center gap-2.5 text-[24px] font-semibold tracking-tight text-m-fg">
          {mode === 'watchlist' ? <Bookmark size={22} className="text-m-fg-2" /> : <Tag size={21} className="text-m-fg-2" />}
          {title}
        </h1>
        <span className="text-[13px] text-m-fg-3">{movies.length} 部影片</span>
      </div>

      {movies.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-m-line py-24 text-center">
          <p className="text-[15px] font-medium text-m-fg">
            {mode === 'watchlist' ? '片单还是空的' : `还没有打上「${title}」标签的影片`}
          </p>
          <p className="mt-1.5 text-[13px] text-m-fg-3">
            {mode === 'watchlist' ? '在影片卡片或详情里点收藏按钮，想看的片子会收在这里' : '可在影片详情中为影片添加或管理标签'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {movies.map((m) => (
            <VideoTile
              key={m.id}
              movie={m}
              progress={progress}
              inWatchlist={watchlist.includes(m.id)}
              onDetail={onDetail}
              onPlay={onPlay}
              onToggleWatchlist={onToggleWatchlist}
            />
          ))}
        </div>
      )}
    </div>
  )
}
