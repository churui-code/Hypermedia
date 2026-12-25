import { useState, type FormEvent } from 'react'
import { AlertCircle, ChevronDown, ChevronRight } from 'lucide-react'
import { ApiError, login } from '@/lib/api'
import loginBg from '@/assets/login-bg.jpg'

interface LoginScreenProps {
  onSuccess: () => void
}

/** 照 Netflix 落地页复刻的访问口令门：海报墙背景 + 大标题 + 并排输入与红色按钮 */
export function LoginScreen({ onSuccess }: LoginScreenProps) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (busy || !password) return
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
    <div className="relative min-h-screen overflow-hidden bg-black text-white">
      {/* 海报墙背景 */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${loginBg})` }} />
        {/* 中央压暗 + 上下渐隐，保证标题可读 */}
        <div className="absolute inset-0"
          style={{ background: 'radial-gradient(ellipse 62% 58% at 50% 44%, rgba(0,0,0,.86) 0%, rgba(0,0,0,.62) 55%, rgba(0,0,0,.35) 100%)' }} />
        <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/85" />
      </div>

      <div className="relative z-10 flex min-h-screen flex-col">
        {/* 顶部导航：左红字 logo，右语言选择 + 红色登录按钮 */}
        <header className="flex items-center justify-between px-8 py-5 sm:px-[6%]">
          <span className="font-serif text-[30px] font-black tracking-tighter text-primary sm:text-[34px]">映室</span>
          <div className="flex items-center gap-3">
            <div className="flex h-8 items-center gap-1.5 rounded border border-white/40 bg-black/60 px-2.5 text-[13px] text-white">
              <span>中文</span>
              <ChevronDown className="h-3.5 w-3.5" />
            </div>
            <button type="button" onClick={() => submit()}
              className="rounded bg-primary px-3.5 py-1.5 text-[14px] font-medium text-white hover:bg-primary/85">
              登录
            </button>
          </div>
        </header>

        {/* 居中主视觉 */}
        <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center px-5 pt-10 text-center sm:pt-[6vh]">
          <h1 className="text-[34px] font-bold leading-[1.18] tracking-tight text-white sm:text-[56px]">
            无限量的电影、电视节目，<br />以及更多精彩内容
          </h1>
          <p className="mt-4 text-[14px] text-white/90 sm:text-[15px]">家庭共享 · 局域网本地播放 · 随时观看</p>
          <p className="mt-8 text-[13px] text-white sm:text-[14px]">准备好观看了？请输入访问口令以继续。</p>

          <form onSubmit={submit} className="mt-4 flex w-full max-w-[580px] flex-col items-center gap-2 sm:flex-row sm:justify-center">
            <input
              autoFocus
              type="password"
              value={password}
              onChange={(e) => { setPassword(e.target.value); setError('') }}
              placeholder="访问口令"
              autoComplete="current-password"
              aria-label="访问口令"
              className="h-14 w-full rounded-[4px] border border-white/45 bg-black/70 px-4 text-[16px] text-white outline-none placeholder:text-white/55 focus:border-white"
            />
            <button type="submit" disabled={busy}
              className="flex h-14 w-full shrink-0 items-center justify-center gap-1 rounded-[4px] bg-primary px-7 text-[22px] font-medium text-white transition-colors hover:bg-primary/85 disabled:cursor-wait sm:w-[180px]">
              {busy ? '验证中' : '开始使用'}
              {!busy && <ChevronRight className="h-5 w-5" />}
            </button>
          </form>

          {error && (
            <div className="mt-4 flex items-center gap-2 rounded bg-primary/20 px-3 py-2 text-xs text-red-200">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span>{error}</span>
            </div>
          )}
        </main>

        {/* 底部红色弧光，过渡到下方内容 */}
        <div className="pointer-events-none relative h-24 w-full" aria-hidden="true">
          <svg viewBox="0 0 1440 120" preserveAspectRatio="none" className="h-full w-full">
            <defs>
              <linearGradient id="arcGlow" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#e50914" stopOpacity="0" />
                <stop offset="30%" stopColor="#e50914" stopOpacity=".85" />
                <stop offset="50%" stopColor="#ff4b6e" stopOpacity="1" />
                <stop offset="70%" stopColor="#e50914" stopOpacity=".85" />
                <stop offset="100%" stopColor="#e50914" stopOpacity="0" />
              </linearGradient>
              <radialGradient id="arcFill" cx="50%" cy="0%" r="70%">
                <stop offset="0%" stopColor="#2a0814" stopOpacity=".9" />
                <stop offset="100%" stopColor="#000" stopOpacity="1" />
              </radialGradient>
            </defs>
            <path d="M 0 40 Q 720 -30 1440 40 L 1440 120 L 0 120 Z" fill="url(#arcFill)" />
            <path d="M 0 40 Q 720 -30 1440 40" fill="none" stroke="#e50914" strokeWidth="14" opacity=".18" />
            <path d="M 0 40 Q 720 -30 1440 40" fill="none" stroke="url(#arcGlow)" strokeWidth="2.5" />
          </svg>
        </div>
      </div>

      <section className="relative z-10 bg-black px-8 pb-16 pt-2 text-center sm:px-12">
        <h2 className="text-[22px] font-bold text-white">现正热播</h2>
        <p className="mt-3 text-[13px] text-white/45">输入访问口令后即可浏览全部影片</p>
      </section>
    </div>
  )
}
