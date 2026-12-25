import { createPortal } from 'react-dom'
import type { Movie, ProgressItem } from '@/types'
import { VideoPlayer } from '@/components/video-player/VideoPlayer'

export interface MobilePlayerProps {
  movie: Movie | null
  savedProgress?: ProgressItem
  onThumbUpdated?: () => void
  onClose: () => void
  onProgress: (id: string, position: number, duration: number, title: string, completed: boolean) => void
}

/** 移动端播放器：通过 Portal 挂到 body 顶层，避免被隔离层叠上下文或 Drawer/Dialog 遮挡 */
export function MobilePlayer({ movie, ...rest }: MobilePlayerProps) {
  if (!movie) return null
  return createPortal(
    <VideoPlayer key={movie.id} movie={movie} variant="mobile" {...rest} />,
    document.body,
  )
}
