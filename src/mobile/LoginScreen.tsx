import { useRef, useState, type FormEvent } from 'react'
import { CircleAlert, Eye, EyeOff } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ApiError, login } from '@/lib/api'
import { Brand, Pill } from '@/mobile/ui'

/* =====================================================================
   移动端口令页（方向 C）：品牌字标 → 口令输入（可显示 / 隐藏）→ 进入映室
   没有账户体系，只有一个共享口令；不出现「登录」「注册」「语言选择」。
   ===================================================================== */

export interface MobileLoginScreenProps {
  onSuccess: () => void
}

const WRONG = '口令不对，请再试一次'

export function MobileLoginScreen({ onSuccess }: MobileLoginScreenProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (busy) return
    if (!password.trim()) {
      setError('请输入访问口令')
      inputRef.current?.focus()
      return
    }
    setBusy(true)
    setError('')
    try {
      await login(password)
      onSuccess()
    } catch (err) {
      // 服务端的说明若是在讲口令，直接用它；否则用固定句。已输入的内容保留
      setError(err instanceof ApiError && err.message.includes('口令') ? err.message : WRONG)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-m-page px-6 pt-[calc(env(safe-area-inset-top)+16px)]">
      <Brand size="lg" className="mt-5 justify-center" />

      <form onSubmit={submit} className="mx-auto my-auto w-full max-w-[400px] py-6" aria-busy={busy}>
        <h1 className="mb-5 text-center text-[24px] font-semibold leading-[1.25] text-m-fg">输入访问口令</h1>

        <div className={cn(
          'flex h-[54px] items-center gap-1 rounded-[14px] bg-m-glass pl-[18px] pr-[5px] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.14)]',
          error && 'shadow-[inset_0_0_0_1px_rgba(242,243,245,0.5)]',
        )}>
          <input
            ref={inputRef}
            id="login-input" type={show ? 'text' : 'password'} value={password}
            autoComplete="current-password" placeholder="口令" aria-label="访问口令"
            aria-invalid={error ? true : undefined} aria-describedby={error ? 'login-error' : undefined}
            onChange={(e) => { setPassword(e.target.value); if (error) setError('') }}
            className="h-full min-w-0 flex-1 bg-transparent text-[18px] tracking-[.06em] text-m-fg outline-none placeholder:tracking-normal placeholder:text-m-fg-3"
          />
          <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? '隐藏口令' : '显示口令'}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-m-fg-2 active:opacity-70">
            {show ? <EyeOff size={20} /> : <Eye size={20} />}
          </button>
        </div>

        {error && (
          <p id="login-error" role="alert" className="ml-1 mt-2.5 flex items-center gap-1.5 text-[13px] leading-[1.5] tracking-[.01em] text-m-fg">
            <CircleAlert size={16} className="shrink-0 text-m-fg-2" />
            {error}
          </p>
        )}

        <Pill variant="solid" type="submit" disabled={busy} className="mt-5 h-12 w-full text-[16px]">
          {busy ? '正在验证…' : '进入映室'}
        </Pill>
      </form>

      <p className="mb-8 text-center text-[13px] leading-[1.5] tracking-[.01em] text-m-fg-3">不知道口令？问一下架设映室的家人</p>
    </div>
  )
}
