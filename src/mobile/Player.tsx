import type { Movie, ProgressItem } from '@/types'
import { VideoPlayer } from '@/components/video-player/VideoPlayer'

export interface MobilePlayerProps {
  movie: Movie | null
  savedProgress?: ProgressItem
  onClose: () => void
  onProgress: (id: string, position: number, duration: number, title: string, completed: boolean) => void
}

/** 移动端播放器：全屏沉浸，PC / 移动端共用的同一个播放器组件 */
export function MobilePlayer({ movie, ...rest }: MobilePlayerProps) {
  if (!movie) return null
  return <VideoPlayer key={movie.id} movie={movie} variant="mobile" {...rest} />
}
