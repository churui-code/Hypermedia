import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Pill, type PillProps } from '@/mobile/ui'

/* =====================================================================
   确认框（方向 C）：米白确定 + 半透明取消，不用红色
   ===================================================================== */

export interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (o: boolean) => void
  title: string
  text: string
  okLabel: string
  onOk: () => void
}

export function ConfirmDialog({ open, onOpenChange, title, text, okLabel, onOk }: ConfirmDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-w-[340px] gap-0 rounded-[18px] border-m-line bg-m-surface-2 p-[22px] text-m-fg shadow-[0_24px_60px_rgba(0,0,0,.5)] sm:rounded-[18px]">
        <AlertDialogTitle className="text-[17px] font-semibold leading-[1.35] text-m-fg">{title}</AlertDialogTitle>
        <AlertDialogDescription className="mt-2 text-[15px] leading-[1.55] text-m-fg-2">{text}</AlertDialogDescription>
        <div className="mt-5 flex gap-2.5">
          <AlertDialogCancel asChild>
            <AsPill variant="glass" className="flex-1">取消</AsPill>
          </AlertDialogCancel>
          <AlertDialogAction asChild>
            <AsPill variant="solid" className="flex-1" onClick={onOk}>{okLabel}</AsPill>
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** asChild 会把 shadcn 按钮的类名并到子元素上盖掉 Pill 的样式，这里只接住 ref / 事件，丢掉 className */
function AsPill({ className: _injected, ...rest }: PillProps) {
  return <Pill {...rest} />
}
