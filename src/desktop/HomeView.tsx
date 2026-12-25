import { useMemo, useState } from 'react'
import { ChevronRight, Info, Play, Shuffle } from 'lucide-react'
import type { Movie, ProgressMap } from '@/types'
import type { TagMap } from '@/lib/local'
import { cn } from '@/lib/utils'
import { PreviewVideo, previewStart } from '@/mobile/PreviewVideo'
import { continueList, isHidden, metaParts, pickCatsFor, pickPool, shuffle, type PickCat } from '@/mobile/contract'
import type { SourceFolderItem } from './Sidebar'
import { ContinueTile, FolderTile, VideoTile } from './ui'

export interface HomeViewProps {
  movies: Movie[]
  sourceFolders: SourceFolderItem[]
  progress: ProgressMap
  watchlist: string[]
  tags: TagMap
  preview: boolean
  loading: boolean
  onPlay: (m: Movie) => void
  onDetail: (m: Movie) => void
  onToggleWatchlist: (m: Movie) => void
  onOpenSource: (rel: string) => void
  onOpenBrowse: () => void
}

export function HomeView({
  movies, sourceFolders, progress, watchlist, tags, preview, loading,
  onPlay, onDetail, onToggleWatchlist, onOpenSource, onOpenBrowse,
}: HomeViewProps) {
  const [pickCat, setPickCat] = useState<PickCat>('全部')
  const [pickIdx, setPickIdx] = useState(0)

  const pickCats = useMemo(() => pickCatsFor(movies, tags), [movies, tags])
  const activeCat = pickCat !== '全部' && !pickCats.includes(pickCat) ? '全部' : pickCat

  const pool = useMemo(
    () => shuffle(pickPool(movies, activeCat, progress, tags)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [movies, activeCat, tags],
  )
  const featured = pool.length > 0 ? pool[pickIdx % pool.length] : null

  const cont = useMemo(() => continueList(movies, progress), [movies, progress])
  const recent = useMemo(
    () => movies.filter((m) => !isHidden(m)).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)).slice(0, 12),
    [movies],
  )

  return (
    <div className="mx-auto max-w-[1440px] space-y-10 px-8 py-7">
      {/* 今晚看什么？宽屏随机推荐舞台 */}
      <section>
        {loading ? (
          <div className="h-[340px] w-full animate-pulse rounded-2xl bg-m-surface" />
        ) : featured ? (
          <div className="relative overflow-hidden rounded-2xl border border-m-line bg-m-surface shadow-[0_24px_64px_rgba(0,0,0,.45)]">
            <div className="relative h-[340px] w-full lg:h-[380px]">
              <PreviewVideo
                key={featured.id}
                movie={featured}
                mode={preview ? 'clip' : 'frame'}
                startAt={previewStart(featured)}
                at={previewStart(featured) * (featured.duration || 1)}
                active
                noCover
                className="absolute inset-0 h-full w-full"
              />
              {/* 左侧+底部丝滑暗幕，保证文字在任何亮画面上清晰通透 */}
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0"
                style={{
                  background: 'linear-gradient(90deg, rgba(14,15,18,0.96) 0%, rgba(14,15,18,0.78) 42%, rgba(14,15,18,0.18) 100%)',
                }}
              />
              <div aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#14151a] via-transparent to-black/25" />

              <div className="relative z-10 flex h-full max-w-[600px] flex-col justify-between p-8">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[12px] font-semibold tracking-wider text-m-fg-3">今晚看什么？</span>
                    {pickCats.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pl-1">
                        {pickCats.map((c) => {
                          const on = c === activeCat
                          return (
                            <button
                              key={c}
                              type="button"
                              onClick={() => { setPickCat(c); setPickIdx(0) }}
                              className={cn(
                                'h-7 rounded-full px-3 text-[12px] font-medium transition-colors',
                                on ? 'bg-m-btn font-semibold text-m-btn-fg' : 'bg-white/10 text-m-fg-2 hover:bg-white/15 hover:text-m-fg',
                              )}
                            >
                              {c}
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <h1 className="line-clamp-2 text-[34px] font-semibold leading-[1.18] tracking-tight text-m-fg lg:text-[40px]">
                    {featured.title}
                  </h1>
                  {metaParts(featured, ['studio', 'episodes', 'year', 'duration', 'size']).length > 0 && (
                    <p className="mt-2.5 text-[13px] text-m-fg-2">
                      {metaParts(featured, ['studio', 'episodes', 'year', 'duration', 'size']).join(' · ')}
                    </p>
                  )}
                  {featured.desc && featured.desc.trim() !== '来自本地硬盘的影片' && (
                    <p className="mt-2.5 line-clamp-2 text-[14px] leading-relaxed text-m-fg-2">{featured.desc}</p>
                  )}

                  <div className="mt-6 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => onPlay(featured)}
                      className="inline-flex h-11 items-center gap-2 rounded-full bg-m-btn px-6 text-[14px] font-semibold text-m-btn-fg shadow transition-transform hover:opacity-95 active:scale-[.98]"
                    >
                      <Play size={17} fill="currentColor" />立即播放
                    </button>
                    <button
                      type="button"
                      onClick={() => onDetail(featured)}
                      className="inline-flex h-11 items-center gap-2 rounded-full bg-white/10 px-5 text-[14px] font-medium text-m-fg ring-1 ring-white/15 backdrop-blur-md transition-colors hover:bg-white/[.16]"
                    >
                      <Info size={16} />详情
                    </button>
                    {pool.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setPickIdx((i) => i + 1)}
                        className="inline-flex h-11 items-center gap-2 rounded-full bg-white/[.07] px-5 text-[14px] font-medium text-m-fg-2 ring-1 ring-white/10 backdrop-blur-md transition-colors hover:bg-white/[.14] hover:text-m-fg"
                      >
                        <Shuffle size={15} />换一部
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex h-[220px] items-center justify-center rounded-2xl border border-m-line bg-white/[.02] text-[14px] text-m-fg-2">
            当前片库里还没有可直接播放的影片
          </div>
        )}
      </section>

      {/* 继续观看 */}
      {cont.length > 0 && (
        <section>
          <SectionHeader title="继续观看" note={`${cont.length} 部未看完`} />
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
            {cont.slice(0, 8).map((m) => (
              <ContinueTile key={m.id} movie={m} progress={progress} onPlay={onPlay} onDetail={onDetail} />
            ))}
          </div>
        </section>
      )}

      {/* 片源目录快览：直接展示影库下的一级片源文件夹，一步直达 */}
      {sourceFolders.length > 0 && (
        <section>
          <SectionHeader
            title="片源目录"
            note={`${sourceFolders.length} 个片源`}
            action={
              <button type="button" onClick={onOpenBrowse} className="inline-flex items-center gap-0.5 text-[13px] font-medium text-m-fg-2 transition-colors hover:text-m-fg">
                进入影库<ChevronRight size={15} />
              </button>
            }
          />
          <div className="grid grid-cols-3 gap-5 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {sourceFolders.slice(0, 12).map((f) => (
              <FolderTile
                key={f.rel}
                name={f.name}
                sub={f.count != null ? `${f.count} 项` : undefined}
                onOpen={() => onOpenSource(f.rel)}
              />
            ))}
          </div>
        </section>
      )}

      {/* 最近添加 / 片库浏览 */}
      {recent.length > 0 && (
        <section>
          <SectionHeader
            title="片库影片"
            note={`共 ${movies.filter((m) => !isHidden(m)).length} 部`}
            action={
              <button type="button" onClick={onOpenBrowse} className="inline-flex items-center gap-0.5 text-[13px] font-medium text-m-fg-2 transition-colors hover:text-m-fg">
                进入影库<ChevronRight size={15} />
              </button>
            }
          />
          <div className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {recent.map((m) => (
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
        </section>
      )}
    </div>
  )
}

function SectionHeader({ title, note, action }: { title: string; note?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-4 flex items-baseline justify-between gap-4">
      <div className="flex items-baseline gap-2.5">
        <h2 className="text-[18px] font-semibold tracking-tight text-m-fg">{title}</h2>
        {note && <span className="text-[12px] text-m-fg-3">{note}</span>}
      </div>
      {action}
    </div>
  )
}
