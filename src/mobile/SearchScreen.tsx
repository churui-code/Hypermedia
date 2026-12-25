import { ArrowLeft, Film, Layers, ListFilter, Search, Trash2, User, X } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Movie } from '@/types'
import { cn } from '@/lib/utils'
import { Cover } from '@/components/Cover'
import { SEARCH_CATS, searchMatch, suggest, trendingWords, type MobileActions, type SearchCat, type Suggestion } from '@/mobile/contract'
import { IconButton, PAGE_BOTTOM, PickChips, TextButton } from '@/mobile/ui'

/* =====================================================================
   搜索（方向 C）：空态 = 最近搜索 + 热门搜索；输入中 = 联想；提交后 = 3 列海报结果
   value / committed / cat / history 由外壳持有，页面只做展示。
   ===================================================================== */

export type SearchScreenProps = {
  movies: Movie[]
  value: string
  /** 已提交的词；null = 还没搜过 */
  committed: string | null
  cat: SearchCat
  history: string[]
  onChange: (q: string) => void
  onSubmit: (q: string) => void
  onClear: () => void
  onCat: (c: SearchCat) => void
  onDeleteHistory: (q: string) => void
  onClearHistory: () => void
  onBack: () => void
} & Pick<MobileActions, 'onDetail'>


const SUG_ICON = { 影片: Film, 演员: User, 类型: ListFilter, 分类: Layers } as const

export function SearchScreen({ movies, value, committed, cat, history, onChange, onSubmit, onClear, onCat, onDeleteHistory, onClearHistory, onDetail, onBack }: SearchScreenProps) {
  const text = value.trim()
  const hasText = text.length > 0
  // 输入框里的词就是已提交的词 → 显示结果；否则有空 → 联想；没空 → 空态
  const committedQ = committed !== null && committed === text ? committed : null

  return (
    <div className={PAGE_BOTTOM}>
      {/* 返回和输入框同一行：返回在左，输入框占剩余宽度 */}
      <div className="mt-2 flex items-center gap-1 pl-1 pr-4">
      <button type="button" onClick={onBack} aria-label="返回"
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center text-m-fg active:opacity-60">
        <ArrowLeft size={22} />
      </button>
      <div className="flex h-[50px] min-w-0 flex-1 items-center gap-2 rounded-full bg-m-glass pl-4 pr-1.5 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.14)] focus-within:shadow-[inset_0_0_0_1px_rgba(242,243,245,0.34)]">
        <Search size={20} className="shrink-0 text-m-fg-3" />
        <input
          id="search-input" type="text" value={value} autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false}
          enterKeyHint="search" aria-label="搜索" placeholder="片名、演员或类型"
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); if (hasText) onSubmit(text) }
          }}
          className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-m-fg outline-none placeholder:text-m-fg-3"
        />
        {hasText && (
          <IconButton label="清除" onClick={onClear} className="bg-transparent text-m-fg-2 shadow-none"><X size={16} /></IconButton>
        )}
        {hasText && committedQ === null && (
          <button type="button" onClick={() => onSubmit(text)}
            className="relative h-9 shrink-0 rounded-full bg-m-btn px-4 text-[13px] font-semibold tracking-[.01em] text-m-btn-fg before:absolute before:inset-x-0 before:-bottom-1 before:-top-1 active:scale-[.97]">
            搜索
          </button>
        )}
      </div>
      </div>

      {!hasText && (
        <EmptyState history={history} trending={trendingWords(movies)} onSubmit={onSubmit} onDelete={onDeleteHistory} onClearHistory={onClearHistory} />
      )}
      {hasText && committedQ === null && <SuggestList list={suggest(movies, text)} q={text} onSubmit={onSubmit} />}
      {committedQ !== null && <Results q={committedQ} movies={movies} cat={cat} onCat={onCat} onSubmit={onSubmit} onDetail={onDetail} />}
    </div>
  )
}

/** 区块标题行：15px/600 + 右侧可选动作 */
function Head({ title, right, className }: { title: string; right?: ReactNode; className?: string }) {
  return (
    <div className={cn('mt-3 flex min-h-11 items-center justify-between gap-3 px-4', className)}>
      <h2 className="text-[15px] font-semibold leading-[1.3] text-m-fg">{title}</h2>
      {right}
    </div>
  )
}

/** 32 高的玻璃胶囊，点击区 44 高 */
function Chip({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex h-11 shrink-0 items-center text-[13px] font-medium tracking-[.01em] text-m-fg">
      <span className="inline-flex h-8 items-center rounded-full bg-m-glass px-3.5 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.1)]">{children}</span>
    </button>
  )
}

/** 2:3 海报卡：有图用图，没图用 Cover 的排版封面；片名最多两行 */
function PosterCard({ m, onOpen, className }: { m: Movie; onOpen: (m: Movie) => void; className?: string }) {
  return (
    <button type="button" data-id={m.id} onClick={() => onOpen(m)} className={cn('block w-full min-w-0 text-left text-m-fg', className)}>
      <Cover movie={m} kind="poster" size="sm" className="aspect-[2/3] w-full rounded-lg" />
      <span className="mt-2 line-clamp-2 text-[13px] font-medium leading-[1.4]">{m.title}</span>
    </button>
  )
}

/* ---------- 空态：最近搜索（可单条删、可清空）+ 热门搜索 ---------- */
function EmptyState({ history, trending, onSubmit, onDelete, onClearHistory }: {
  history: string[]; trending: Array<{ word: string; count: number }>
  onSubmit: (q: string) => void; onDelete: (q: string) => void; onClearHistory: () => void
}) {
  return (
    <>
      <Head title="最近搜索" right={history.length > 0 && (
        <TextButton className="-mr-2 text-m-fg-2" onClick={onClearHistory}><Trash2 size={16} />清空</TextButton>
      )} />
      {history.length > 0 ? (
        <div className="px-4">
          <div className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto px-4">
            {history.map((q) => (
              <span key={q} className="relative inline-flex h-11 shrink-0 items-center before:absolute before:inset-x-0 before:inset-y-1.5 before:rounded-full before:bg-m-glass before:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.1)]">
                <button type="button" onClick={() => onSubmit(q)} className="relative h-11 min-w-[44px] pl-3.5 pr-2 text-[13px] font-medium tracking-[.01em] text-m-fg">{q}</button>
                <button type="button" onClick={() => onDelete(q)} aria-label={`删除${q}`}
                  className="relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-m-fg-3 active:opacity-70">
                  <X size={16} />
                </button>
              </span>
            ))}
          </div>
        </div>
      ) : (
        <p className="px-4 text-[15px] leading-[1.6] text-m-fg-2">搜过的片名、演员会留在这里</p>
      )}

      <Head title="热门搜索" />
      <div>
        {trending.map((t, i) => (
          <button key={t.word} type="button" onClick={() => onSubmit(t.word)} className="flex h-[52px] w-full items-center gap-3.5 px-4 text-left text-m-fg">
            <span className="w-4 shrink-0 text-center text-[16px] font-semibold text-m-fg-3">{i + 1}</span>
            <span className="flex-1 truncate text-[15px]">{t.word}</span>
            <span className="shrink-0 text-[13px] tracking-[.01em] text-m-fg-3">{t.count} 部</span>
          </button>
        ))}
      </div>
    </>
  )
}

/* ---------- 联想：片名 / 演员 / 类型 / 分类 ---------- */
function SuggestList({ list, q, onSubmit }: { list: Suggestion[]; q: string; onSubmit: (q: string) => void }) {
  if (!list.length) {
    return <p className="mx-4 mt-2 text-[15px] leading-[1.6] text-m-fg-2">没有匹配的片名、演员或类型，回车可以直接搜「{q}」</p>
  }
  return (
    <>
      <Head title="联想" />
      <div>
        {list.map((s) => {
          const Icon = SUG_ICON[s.type]
          const i = s.text.indexOf(q)
          return (
            <button key={s.text} type="button" onClick={() => onSubmit(s.text)} className="flex h-[52px] w-full items-center gap-3 px-4 text-left text-m-fg">
              <Icon size={20} className="shrink-0 text-m-fg-3" />
              <span className="flex-1 truncate text-[15px] text-m-fg-2">
                {i > -1 ? (
                  <>{s.text.slice(0, i)}<b className="font-semibold text-m-fg">{s.text.slice(i, i + q.length)}</b>{s.text.slice(i + q.length)}</>
                ) : s.text}
              </span>
              <span className="shrink-0 text-[12px] tracking-[.01em] text-m-fg-3">{s.type}</span>
            </button>
          )
        })}
      </div>
    </>
  )
}

/* ---------- 结果：结果数 + 分类芯片 + 3 列海报；无结果时回显搜索词并给建议 ---------- */
function Results({ q, movies, cat, onCat, onSubmit, onDetail }: {
  q: string; movies: Movie[]; cat: SearchCat
  onCat: (c: SearchCat) => void; onSubmit: (q: string) => void; onDetail: (m: Movie) => void
}) {
  const all = movies.filter((m) => searchMatch(m, q))
  const list = cat === '全部' ? all : all.filter((m) => m.category === cat)

  if (!list.length) {
    return (
      <>
        <div className="flex flex-col items-center px-6 pt-9 text-center">
          <p className="text-[17px] font-semibold leading-[1.4] text-m-fg">没有找到「{q}」</p>
          {all.length > 0 ? (
            <>
              <p className="mt-2 text-[15px] leading-[1.6] text-m-fg-2">「{q}」在别的分类里有 {all.length} 部，换个分类看看</p>
              <TextButton className="mt-1 text-m-fg-2" onClick={() => onCat('全部')}>看全部结果</TextButton>
            </>
          ) : (
            <p className="mt-2 text-[15px] leading-[1.6] text-m-fg-2">换个说法试试，可以用片名、演员或类型</p>
          )}
        </div>
        <Head title="热门搜索" />
        <div className="px-4">
          <div className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto px-4">
            {trendingWords(movies).map((t) => <Chip key={t.word} onClick={() => onSubmit(t.word)}>{t.word}</Chip>)}
          </div>
        </div>
      </>
    )
  }

  return (
    <>
      <p className="mt-1 flex min-h-11 items-center px-4 text-[13px] tracking-[.01em] text-m-fg-2">找到 {list.length} 部</p>
      <div className="px-4">
        <PickChips items={(SEARCH_CATS as readonly string[]).filter((c) => c === '全部' || all.some((m) => m.category === c))} value={cat} onChange={(c) => onCat(c as SearchCat)} />
      </div>
      <div className="grid grid-cols-3 gap-x-2 gap-y-4 px-4 pt-2">
        {list.map((m) => <PosterCard key={m.id} m={m} onOpen={onDetail} />)}
      </div>
    </>
  )
}
