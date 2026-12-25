import { Play, X } from 'lucide-react'
import type { Movie } from '@/types'
import { episodeLabel } from '@/lib/utils'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Art } from './Art'

interface DetailSheetProps {
  movie: Movie | null
  onClose: () => void
  onPlay: (m: Movie) => void
  onActor: (actor: string) => void
}

export function DetailSheet({ movie, onClose, onPlay, onActor }: DetailSheetProps) {
  const ep = movie ? episodeLabel(movie) : ''
  return (
    <Dialog open={!!movie} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[720px] gap-0 overflow-hidden border-white/15 bg-[#181818] p-0 text-white">
        {movie && (
          <>
            <DialogTitle className="sr-only">{movie.title}</DialogTitle>
            <DialogDescription className="sr-only">{movie.desc}</DialogDescription>
            <div className="relative aspect-video w-full overflow-hidden">
              <Art movie={movie} backdrop />
              <div className="absolute inset-0 bg-gradient-to-t from-[#181818] via-[#181818]/20 to-transparent" />
              <button type="button" onClick={onClose} aria-label="关闭"
                className="absolute right-4 top-4 z-10 grid h-8 w-8 place-items-center rounded-full bg-[#181818]/80 text-white hover:bg-black">
                <X className="h-5 w-5" />
              </button>
              <div className="absolute bottom-4 left-6 right-6">
                <div className="mb-2 flex items-center gap-2">
                  <span className="bg-primary px-2 py-0.5 text-[10px] font-black uppercase tracking-widest text-white">映室</span>
                  {ep && <span className="rounded bg-black/60 px-1.5 py-0.5 text-[11px] font-semibold text-white">{ep}</span>}
                </div>
                <h2 className="font-serif text-3xl font-black tracking-wide text-white drop-shadow-lg sm:text-4xl">{movie.title}</h2>
              </div>
            </div>

            <div className="px-6 pb-7 pt-2">
              <div className="flex flex-wrap items-center gap-3">
                <Button className="rounded px-6 font-semibold" onClick={() => onPlay(movie)}>
                  <Play className="h-4 w-4 fill-current" />播放
                </Button>
                <span className="text-xs text-white/60">{movie.year || '—'}</span>
                <span className="rounded border border-white/40 px-1.5 py-0.5 text-[10px] text-white/70">{movie.resolution || 'HD'}</span>
                <span className="text-xs text-white/60">{movie.durationText}</span>
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-[1.6fr_1fr]">
                <div>
                  <p className="text-sm leading-7 text-white/90">{movie.desc || '暂无介绍'}</p>
                  {movie.original && <p className="mt-2 text-xs text-white/45">{movie.original}</p>}
                </div>
                <div className="space-y-2 text-xs">
                  <div><span className="text-white/45">分类：</span><span className="text-white/85">{movie.category}</span></div>
                  <div><span className="text-white/45">类型：</span><span className="text-white/85">{(movie.genres || []).join('、') || '—'}</span></div>
                  {(movie.actors || []).length > 0 && (
                    <div>
                      <span className="text-white/45">演员：</span>
                      <span className="text-white/85">
                        {(movie.actors || []).map((a, i) => (
                          <span key={a}>
                            {i > 0 && '、'}
                            <button type="button" onClick={() => onActor(a)} className="hover:text-primary hover:underline">{a}</button>
                          </span>
                        ))}
                      </span>
                    </div>
                  )}
                  <div><span className="text-white/45">大小：</span><span className="text-white/85">{movie.sizeText || '—'}</span></div>
                  <div><span className="text-white/45">格式：</span><span className="text-white/85">{(movie.format || '—').toUpperCase()}</span></div>
                </div>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
