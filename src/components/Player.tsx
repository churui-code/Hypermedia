import { X } from 'lucide-react'
import type { Movie, ProgressItem } from '@/types'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { VideoPlayer } from '@/components/video-player/VideoPlayer'

interface PlayerProps {
  movie: Movie | null
  savedProgress?: ProgressItem
  onClose: () => void
  onProgress: (id: string, position: number, duration: number, title: string, completed: boolean) => void
}

/** PC 端播放器：居中弹窗里放通用播放器（控制层和移动端同一套） */
export function Player({ movie, savedProgress, onClose, onProgress }: PlayerProps) {
  return (
    <Dialog open={!!movie} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[1100px] gap-0 overflow-hidden border-border bg-[#0e0d0b] p-0" onInteractOutside={(e) => e.preventDefault()}>
        <DialogTitle className="sr-only">{movie?.title}</DialogTitle>
        <DialogDescription className="sr-only">视频播放器</DialogDescription>
        <button type="button" onClick={onClose} aria-label="关闭播放器"
          className="absolute right-2 top-2 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full text-white/80 hover:bg-white/10">
          <X size={20} />
        </button>
        {movie && <VideoPlayer key={movie.id} movie={movie} savedProgress={savedProgress} variant="desktop" onClose={onClose} onProgress={onProgress} />}
      </DialogContent>
    </Dialog>
  )
}
