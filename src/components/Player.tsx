import { createPortal } from 'react-dom'
import type { Movie, ProgressItem } from '@/types'
import { VideoPlayer } from '@/components/video-player/VideoPlayer'

interface PlayerProps {
  movie: Movie | null
  savedProgress?: ProgressItem
  onClose: () => void
  onProgress: (id: string, position: number, duration: number, title: string, completed: boolean) => void
}

/** 桌面端播放器：全窗沉浸影院层（Portal 到 body 顶层，支持键鼠快捷键与自动隐藏控制栏） */
export function Player({ movie, savedProgress, onClose, onProgress }: PlayerProps) {
  if (!movie) return null
  return createPortal(
    <VideoPlayer key={movie.id} movie={movie} savedProgress={savedProgress} variant="desktop" onClose={onClose} onProgress={onProgress} />,
    document.body,
  )
}
