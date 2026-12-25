import { useCallback, useEffect, useState } from 'react'
import { Toaster, toast } from 'sonner'
import type { Movie, MovieResponse, ProgressMap } from '@/types'
import { TooltipProvider } from '@/components/ui/tooltip'
import { LoginScreen } from '@/components/LoginScreen'
import { MobileLoginScreen } from '@/mobile/LoginScreen'
import { DesktopLayout } from '@/layouts/DesktopLayout'
import { MobileLayout } from '@/layouts/MobileLayout'
import { getClientType, isTouchLayout } from '@/lib/device'
import {
  ApiError, checkSession, logout,
  fetchMovies, fetchProgress, loadLocalProgress, saveLocalProgress,
  pushProgress, clearProgress,
} from '@/lib/api'
import {
  loadWatchlist, saveWatchlist,
} from '@/lib/local'

export default function App() {
  const [authenticated, setAuthenticated] = useState<boolean>(() => window.__AUTH__ ?? false)
  const [data, setData] = useState<MovieResponse | null>(null)
  const [progress, setProgress] = useState<ProgressMap>({})
  const [watchlist, setWatchlist] = useState<string[]>(() => loadWatchlist())
  const [error, setError] = useState('')
  const client = getClientType()
  const touch = isTouchLayout(client)

  // 轻提示用 sonner：2 秒消失
  const showToast = useCallback((msg: string) => { toast(msg, { duration: 2000 }) }, [])

  // 开发模式（Vite 直连）不会注入 window.__AUTH__，用会话接口兜底
  useEffect(() => {
    if (authenticated) return
    checkSession().then((s) => { if (s.authenticated) setAuthenticated(true) }).catch(() => {})
  }, [authenticated])

  const reload = useCallback(async (forceRefresh = false) => {
    try {
      const [movieData, serverProgress] = await Promise.all([fetchMovies(forceRefresh), fetchProgress()])
      setData(movieData)
      setProgress({ ...serverProgress, ...loadLocalProgress() })
      setError('')
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setAuthenticated(false)
        return
      }
      console.error('加载数据失败', e)
      setError('无法连接到本地服务，请确认 server.js 正在运行')
    }
  }, [])

  useEffect(() => { if (authenticated) reload() }, [authenticated, reload])

  const onProgress = useCallback((id: string, position: number, duration: number, title: string, completed: boolean) => {
    const item = { position, duration, title, completed, updatedAt: Date.now() }
    setProgress((prev) => {
      const next = { ...prev, [id]: { ...(prev[id] || {}), ...item } }
      saveLocalProgress(next)
      return next
    })
    pushProgress(id, item)
  }, [])

  const handleActor = useCallback((actor: string) => {
    window.dispatchEvent(new CustomEvent('filmbox:actor', { detail: actor }))
  }, [])

  const handleToggleWatchlist = useCallback((m: Movie) => {
    setWatchlist((prev) => {
      const has = prev.includes(m.id)
      const next = has ? prev.filter((id) => id !== m.id) : [...prev, m.id]
      saveWatchlist(next)
      showToast(has ? '已从我的片单移除' : '已加入我的片单')
      return next
    })
  }, [showToast])

  const handleClearProgress = useCallback(async () => {
    setProgress({})
    saveLocalProgress({})
    await clearProgress()
    showToast('播放记录已清除')
  }, [showToast])

  const handleClearHistory = useCallback(async () => {
    if (!window.confirm('确定清除所有播放记录吗？')) return
    await handleClearProgress()
  }, [handleClearProgress])

  const handleLogout = useCallback(async () => {
    await logout()
    setAuthenticated(false)
    setData(null)
    setProgress({})
  }, [])

  if (!authenticated) {
    return touch ? <MobileLoginScreen onSuccess={() => setAuthenticated(true)} /> : <LoginScreen onSuccess={() => setAuthenticated(true)} />
  }

  const noop = () => {}
  const layoutProps = {
    data, progress, error, onReload: reload,
    onDetail: noop, onPlay: noop, onActor: handleActor,
    onClearHistory: handleClearHistory, onClearProgress: handleClearProgress, onToast: showToast,
    onLogout: handleLogout,
    watchlist,
    onToggleWatchlist: handleToggleWatchlist,
  }

  return (
    <TooltipProvider>
      {touch ? (
        <MobileLayout {...layoutProps} onProgress={onProgress} />
      ) : (
        <DesktopLayout {...layoutProps} onProgress={onProgress} />
      )}
      <Toaster position="top-center" theme="dark" toastOptions={{ style: { background: '#20222a', color: '#f2f3f5', border: '1px solid rgba(255,255,255,.09)', fontSize: '13px' } }} />
    </TooltipProvider>
  )
}
