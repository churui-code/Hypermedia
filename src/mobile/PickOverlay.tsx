import { useEffect, useMemo, useState } from 'react'
import { X } from 'lucide-react'
import type { Movie, ProgressMap } from '@/types'
import { cn } from '@/lib/utils'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { pickCatsFor, pickPool, shuffle, type MobileActions, type PickCat } from './contract'
import type { TagMap } from '@/lib/local'
import { IconButton, PickChips, Pill } from './ui'
import { Deck } from './Deck'

export type PickOverlayProps = {
  open: boolean
  movies: Movie[]
  progress: ProgressMap
  /** 打开时限定的分类，默认「全部」 */
  cat?: PickCat
  /** 用户标签（分类芯片和牌堆按标签筛） */
  tags?: TagMap
  /** 播放器盖在上面时为 true：点外面不关抽卡 */
  locked?: boolean
  /** 顶张卡片用真实影片片段当画面 */
  preview?: boolean
  onClose: () => void
} & Pick<MobileActions, 'onDetail' | 'onPlay'>

/**
 * 选片抽卡（全屏）：标题 + 关闭、分类芯片、大牌堆、
 * 「左右滑动换一张」提示。牌堆本身（卡片、滑动、换一部 / 就看这部）在 Deck 里。
 */
export function PickOverlay({ open, movies, progress, cat: initialCat = '全部', tags = {}, locked = false, preview = false, onClose, onDetail, onPlay }: PickOverlayProps) {
  const [cat, setCat] = useState<PickCat>(initialCat)
  // 每次打开都按外壳带来的分类重置
  useEffect(() => { if (open) setCat(initialCat) }, [open, initialCat])

  const cats = useMemo(() => pickCatsFor(movies, tags), [movies, tags])
  // 同一分类内顺序固定，「换一部」由 Deck 往后翻
  const pool = useMemo(() => shuffle(pickPool(movies, cat, progress, tags)), [movies, cat, progress, tags])

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        // 播放器盖在上面时焦点会离开弹窗，不能因此把抽卡关掉
        onFocusOutside={(e) => e.preventDefault()} onInteractOutside={(e) => { if (locked) e.preventDefault() }}
        className={cn(
          // 铺满整屏、平板上居中一列；只保留淡入淡出
          'top-0 flex h-dvh max-w-[560px] translate-y-0 flex-col gap-0 overflow-x-hidden overflow-y-auto overscroll-contain',
          'border-0 bg-m-page p-0 text-m-fg shadow-none outline-none sm:rounded-none',
          'pt-[calc(env(safe-area-inset-top)+8px)] pb-4 duration-300 data-[state=open]:!zoom-in-100 data-[state=closed]:!zoom-out-100',
          '[&>button]:hidden', // 去掉 shadcn 自带的小关闭叉，用下面 44px 的
        )}>
        <div className="flex min-h-11 shrink-0 items-center justify-between gap-3 px-4">
          <DialogTitle className="text-[20px] font-semibold leading-[1.3] tracking-normal text-m-fg">抽一部</DialogTitle>
          <IconButton label="关闭" onClick={onClose}><X size={20} /></IconButton>
        </div>

        {cats.length > 0 && (
          <div className="shrink-0 px-4">
            <PickChips items={cats} value={cat} onChange={setCat} ariaLabel="抽卡标签" />
          </div>
        )}

        <div className="min-h-2 flex-1" />

        {pool.length > 0 ? (
          <Deck cards={pool} progress={progress} size="lg" preview={preview} onDetail={onDetail} onPlay={onPlay} className="mt-0 shrink-0" />
        ) : (
          <div className="mx-4 mt-5 flex h-[435px] shrink-0 flex-col items-center justify-center gap-2 rounded-[18px] bg-m-surface">
            <p className="px-6 text-center text-[15px] leading-[1.5] text-m-fg-2">这里还没有能抽的影片</p>
            {cat !== '全部' && <Pill onClick={() => setCat('全部')}>看全部</Pill>}
          </div>
        )}

        <p className="mt-3 shrink-0 px-4 text-center text-[12px] leading-[1.5] tracking-[.01em] text-m-fg-3">左右滑动换一张，点卡片看详情</p>

        <div className="min-h-2 flex-1" />
      </DialogContent>
    </Dialog>
  )
}
