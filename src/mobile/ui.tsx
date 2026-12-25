import { ArrowLeft } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ButtonHTMLAttributes, ReactNode } from 'react'

/** 品牌字标：红色宋体「映」+ 白色「室」。红色只允许出现在这里、进度条和片库页签的下划线 */
export function Brand({ className, size = 'md' }: { className?: string; size?: 'md' | 'lg' }) {
  return (
    <span aria-label="映室" className={cn('inline-flex items-baseline gap-px font-semibold leading-none text-m-fg', size === 'lg' ? 'text-[44px] gap-0.5' : 'text-[22px]', className)}>
      <span className="font-serif text-m-accent">映</span><span>室</span>
    </span>
  )
}

/* ---------- 基础控件：Pill / IconButton / TextButton ---------- */

type PillVariant = 'glass' | 'solid'
export interface PillProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: PillVariant
}
/** 44 高胶囊按钮：solid = 米白主操作；glass = 半透明面 + 1px 内描边 */
export function Pill({ variant = 'glass', className, ...props }: PillProps) {
  return (
    <button type="button" {...props}
      className={cn('inline-flex h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-[18px] text-[15px] font-medium text-m-fg transition-transform duration-150 active:scale-[.97] disabled:cursor-default disabled:bg-m-surface-2 disabled:text-m-fg-3 disabled:shadow-none',
        variant === 'solid' ? 'bg-m-btn font-semibold text-m-btn-fg' : 'bg-m-glass shadow-[inset_0_0_0_1px_rgba(255,255,255,0.14)]',
        className)} />
  )
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  on?: boolean
  label: string
}
/** 44×44 圆形图标按钮；on = 米白实心（已加入片单等激活态） */
export function IconButton({ on, label, className, children, ...props }: IconButtonProps) {
  return (
    <button type="button" aria-label={label} aria-pressed={props['aria-pressed']} {...props}
      className={cn('inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-m-fg transition-transform duration-150 active:scale-95',
        on ? 'bg-m-btn text-m-btn-fg' : 'bg-m-glass shadow-[inset_0_0_0_1px_rgba(255,255,255,.14)]', className)}>
      {children}
    </button>
  )
}

/** 文字按钮（展开/收起/清空等），44 高触控区 */
export function TextButton({ className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...props} className={cn('inline-flex h-11 items-center gap-0.5 px-2 text-[13px] font-medium tracking-[.01em] text-m-fg active:opacity-70', className)} />
}

/** 细竖线分隔的元信息 */
export function Meta({ parts, className }: { parts: Array<string | number | null | undefined>; className?: string }) {
  const items = parts.filter((p): p is string | number => p != null && p !== '')
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 whitespace-nowrap', className)}>
      {items.map((p, i) => (
        <span key={i} className="inline-flex items-center gap-x-2">
          {i > 0 && <i aria-hidden className="inline-block h-2.5 w-px bg-current opacity-30" />}
          <span>{p}</span>
        </span>
      ))}
    </span>
  )
}

/** 区块标题行：标题 + 可选说明 + 右侧「查看全部」 */
export function SectionHead({ title, note, more, className }: { title: string; note?: ReactNode; more?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-h-11 items-center justify-between gap-3 px-4', className)}>
      <div className="flex min-w-0 items-baseline gap-2">
        <h2 className="truncate text-[17px] font-semibold leading-[1.3] text-m-fg">{title}</h2>
        {note && <span className="shrink-0 text-[12px] tracking-[.01em] text-m-fg-3">{note}</span>}
      </div>
      {more}
    </div>
  )
}

/** 横向片单容器：首张从 16px 开始，后面露出下一张 */
export function HRow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('no-scrollbar -mx-4 flex snap-x gap-2.5 overflow-x-auto scroll-px-4 px-4 pb-1 pt-2', className)}>
      {children}
    </div>
  )
}

/** 分类芯片：可见 32 高胶囊，点击区 44 高；激活 = 米白实心 */
export function PickChips<T extends string>({ items, value, onChange, className, ariaLabel }: { items: ReadonlyArray<T>; value: T; onChange: (v: T) => void; className?: string; ariaLabel?: string }) {
  return (
    <div role="group" aria-label={ariaLabel || '分类'} className={cn('no-scrollbar -mx-4 flex snap-x gap-1 overflow-x-auto scroll-px-4 px-4', className)}>
      {items.map((c) => {
        const on = c === value
        return (
          <button key={c} type="button" onClick={() => onChange(c)} aria-pressed={on}
            className="flex h-11 shrink-0 snap-start items-center rounded-full px-0.5 text-[13px] font-medium tracking-[.01em] text-m-fg-2">
            <span className={cn('inline-flex h-8 items-center rounded-full px-3.5 transition-colors duration-150', on ? 'bg-m-btn font-semibold text-m-btn-fg' : 'bg-m-glass shadow-[inset_0_0_0_1px_rgba(255,255,255,0.1)]')}>{c}</span>
          </button>
        )
      })}
    </div>
  )
}

/** 顶栏入口：只有 20px 图标、无底色无边框，44×44 触控区；首页右上角的 搜索 / 短视频 / 我的 统一用这个 */
export function TopEntry({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick}
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center text-m-fg active:opacity-60">
      {children}
    </button>
  )
}

/** 二级页页头：返回箭头 + 标题（搜索 / 我的）；children 接在标题的位置（片库根目录的切换页签） */
export function PageTop({ title, onBack, className, children }: { title?: ReactNode; onBack: () => void; className?: string; children?: ReactNode }) {
  return (
    <div className={cn('flex h-14 items-center gap-1 pl-2 pr-4', className)}>
      <button type="button" onClick={onBack} aria-label="返回"
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center text-m-fg active:opacity-60">
        <ArrowLeft size={22} />
      </button>
      {title && <h1 className="truncate text-[20px] font-semibold leading-[1.3] text-m-fg">{title}</h1>}
      {children}
    </div>
  )
}

/** 页面底部留白：没有底栏了，只留安全区 */
export const PAGE_BOTTOM = 'pb-[calc(2rem+env(safe-area-inset-bottom,0px))]'
