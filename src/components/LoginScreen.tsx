import { useRef, useState, type FormEvent } from 'react'
import { CircleAlert, Eye, EyeOff, ArrowRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ApiError, login } from '@/lib/api'
import { Brand } from '@/mobile/ui'

interface LoginScreenProps {
  onSuccess: () => void
}

/** 桌面端口令门：与移动端统一的深炭蓝暗色磨砂风格，克制干净、无假控件 */
export function LoginScreen({ onSuccess }: LoginScreenProps) {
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
      setError(err instanceof ApiError ? err.message : '无法连接到本地服务，请稍后重试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-m-page px-6 text-m-fg">
      {/* 极淡的顶部氛围光晕 */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-40 left-1/2 h-[420px] w-[720px] -translate-x-1/2 rounded-full opacity-25 blur-[120px]"
        style={{ background: 'radial-gradient(circle, rgba(229,9,20,0.22) 0%, rgba(45,52,72,0.35) 45%, transparent 75%)' }}
      />

      <div className="relative z-10 w-full max-w-[400px]">
        <div className="mb-8 flex flex-col items-center text-center">
          <Brand size="lg" />
          <p className="mt-3 text-[14px] text-m-fg-2">家庭本地影库 · 局域网直连播放</p>
        </div>

        <form
          onSubmit={submit}
          aria-busy={busy}
          className="rounded-2xl border border-m-line bg-white/[.03] p-6 shadow-[0_24px_64px_rgba(0,0,0,.45)] backdrop-blur-md"
        >
          <label htmlFor="desktop-login-input" className="block text-[13px] font-medium text-m-fg-2">
            访问口令
          </label>
          <div className={cn(
            'mt-2 flex h-12 items-center gap-1 rounded-xl bg-m-glass pl-4 pr-1.5 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)] transition-shadow focus-within:shadow-[inset_0_0_0_1px_rgba(242,243,245,0.4)]',
            error && 'shadow-[inset_0_0_0_1px_rgba(229,9,20,0.65)]',
          )}>
            <input
              ref={inputRef}
              id="desktop-login-input"
              autoFocus
              type={show ? 'text' : 'password'}
              value={password}
              onChange={(e) => { setPassword(e.target.value); if (error) setError('') }}
              placeholder="输入共享口令"
              autoComplete="current-password"
              className="h-full min-w-0 flex-1 bg-transparent text-[15px] tracking-[.04em] text-m-fg outline-none placeholder:tracking-normal placeholder:text-m-fg-3"
            />
            <button
              type="button"
              onClick={() => setShow((v) => !v)}
              aria-label={show ? '隐藏口令' : '显示口令'}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-m-fg-2 transition-colors hover:bg-white/10 hover:text-m-fg"
            >
              {show ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>

          {error && (
            <p role="alert" className="mt-2.5 flex items-center gap-1.5 text-[12px] text-red-300">
              <CircleAlert size={14} className="shrink-0 text-m-accent" />
              <span>{error}</span>
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="mt-5 inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-full bg-m-btn text-[15px] font-semibold text-m-btn-fg transition-transform hover:opacity-95 active:scale-[.98] disabled:cursor-wait disabled:opacity-60"
          >
            {busy ? '正在验证…' : '进入映室'}
            {!busy && <ArrowRight size={17} />}
          </button>
        </form>

        <p className="mt-6 text-center text-[12px] text-m-fg-3">
          口令可在服务端 config.json 中配置，验证后 30 天免重复输入
        </p>
      </div>
    </div>
  )
}
