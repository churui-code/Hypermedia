import { useCallback, useEffect, useState, type FormEvent } from 'react'
import QRCode from 'qrcode'
import { Check, CircleAlert, Clapperboard, Copy, Database, FolderOpen, HardDrive, LogOut, RefreshCw, Sparkles, Trash2, Wifi } from 'lucide-react'
import type { CacheStatus, Movie, MovieResponse, ProgressMap } from '@/types'
import { Switch } from '@/components/ui/switch'
import { ApiError, clearMediaCache, fetchCacheStatus, updateLibraryDirs, warmMediaCache } from '@/lib/api'
import { lanHost } from '@/lib/lan'
import { continueList } from '@/mobile/contract'

export interface SettingsViewProps {
  data: MovieResponse | null
  movies: Movie[]
  progress: ProgressMap
  watchlistCount: number
  autoNext: boolean
  cardPreview: boolean
  onAutoNextChange: (on: boolean) => void
  onCardPreviewChange: (on: boolean) => void
  onRescan: () => void
  onDirsSaved: (msg: string) => void
  onCopyLan: () => void
  onClearProgress: () => void
  onLogout: () => void
  onToast?: (msg: string) => void
}

export function SettingsView({
  data, movies, progress, watchlistCount, autoNext, cardPreview,
  onAutoNextChange, onCardPreviewChange, onRescan, onDirsSaved, onCopyLan, onClearProgress, onLogout, onToast,
}: SettingsViewProps) {
  const contCount = continueList(movies, progress).length
  const host = lanHost(data?.lanUrls, typeof window !== 'undefined' ? window.location : undefined)
  const serverLib = data?.libraryDir ?? data?.libraryDirs?.[0] ?? data?.movieDirs?.[0] ?? ''
  const serverShorts = data?.shortsDir ?? data?.shortsDirs?.[0] ?? ''

  const [libPath, setLibPath] = useState(serverLib)
  const [shortsPath, setShortsPath] = useState(serverShorts)
  const [dirError, setDirError] = useState('')
  const [savingDirs, setSavingDirs] = useState(false)
  const [cacheStatus, setCacheStatus] = useState<CacheStatus | null>(null)
  const [cacheBusy, setCacheBusy] = useState(false)
  const [qrDataUrl, setQrDataUrl] = useState('')

  const lanUrl = host ? `http://${host}` : ''
  useEffect(() => {
    if (!lanUrl) { setQrDataUrl(''); return }
    let cancelled = false
    QRCode.toDataURL(lanUrl, {
      width: 240,
      margin: 1,
      color: { dark: '#0e0f12', light: '#ffffff' },
    }).then((url) => { if (!cancelled) setQrDataUrl(url) }).catch(() => {})
    return () => { cancelled = true }
  }, [lanUrl])

  const refreshCacheStatus = useCallback(() => {
    fetchCacheStatus().then(setCacheStatus).catch(() => {})
  }, [])

  useEffect(() => {
    refreshCacheStatus()
  }, [refreshCacheStatus, data?.total])

  // 后台正在预热缓存时每 3 秒自动刷新一次计数
  useEffect(() => {
    if (!cacheStatus?.warming) return
    const t = window.setInterval(refreshCacheStatus, 3000)
    return () => window.clearInterval(t)
  }, [cacheStatus?.warming, refreshCacheStatus])

  const handleWarmCache = async () => {
    if (cacheBusy) return
    setCacheBusy(true)
    try {
      const res = await warmMediaCache(true)
      setCacheStatus(res.status)
      onToast?.(res.queued > 0 ? `已加入 ${res.queued} 项后台缓存任务（播放正片时自动避让）` : '全部影片缓存已就绪')
    } catch {
      onToast?.('触发缓存预热失败')
    } finally {
      setCacheBusy(false)
    }
  }

  const handleClearCache = async () => {
    if (cacheBusy) return
    setCacheBusy(true)
    try {
      const res = await clearMediaCache()
      setCacheStatus(res.status)
      onToast?.('已清理本机封面与预览短片缓存')
    } catch {
      onToast?.('清理缓存失败')
    } finally {
      setCacheBusy(false)
    }
  }

  useEffect(() => { setLibPath(serverLib) }, [serverLib])
  useEffect(() => { setShortsPath(serverShorts) }, [serverShorts])

  const dirty = libPath.trim() !== serverLib || shortsPath.trim() !== serverShorts

  const submitDirs = async (e: FormEvent) => {
    e.preventDefault()
    if (savingDirs) return
    setSavingDirs(true)
    setDirError('')
    try {
      await updateLibraryDirs(libPath.trim(), shortsPath.trim())
      onDirsSaved('目录配置已保存并重新扫描')
    } catch (err) {
      setDirError(err instanceof ApiError ? err.message : '保存目录失败，请确认路径存在')
    } finally {
      setSavingDirs(false)
    }
  }

  const stats: Array<[string, string]> = [
    ['来源', data?.source === 'disk' ? '硬盘影库' : '演示数据'],
    ['影片', `${movies.length} 部`],
    ['我的片单', `${watchlistCount} 部`],
    ['看到一半', `${contCount} 部`],
  ]

  return (
    <div className="mx-auto max-w-[780px] space-y-5 px-8 py-7">
      <div>
        <h1 className="text-[24px] font-semibold tracking-tight text-m-fg">设置</h1>
        <p className="mt-1 text-[13px] text-m-fg-3">双入口目录配置、局域网共享与播放偏好</p>
      </div>

      {/* 影片库与双入口目录配置 */}
      <section className="rounded-2xl border border-m-line bg-white/[.03] p-5">
        <div className="flex items-center justify-between gap-4">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-m-fg">
            <HardDrive size={16} className="text-m-fg-3" />影片库
          </h2>
          <button
            type="button"
            onClick={onRescan}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-m-glass px-4 text-[13px] font-medium text-m-fg ring-1 ring-white/10 transition-colors hover:bg-white/15"
          >
            <RefreshCw size={14} />重新扫描
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {stats.map(([label, val]) => (
            <div key={label} className="rounded-xl bg-white/[.03] px-3.5 py-3">
              <div className="text-[12px] text-m-fg-3">{label}</div>
              <div className="mt-1 text-[20px] font-semibold text-m-fg">{val}</div>
            </div>
          ))}
        </div>

        <form onSubmit={submitDirs} className="mt-5 space-y-3 rounded-xl bg-black/25 p-4">
          <div>
            <label htmlFor="cfg-lib-dir" className="flex items-center justify-between gap-2 text-[13px] font-medium text-m-fg">
              <span className="inline-flex items-center gap-1.5"><FolderOpen size={14} className="text-m-fg-3" />通用影库路径</span>
              <span className="text-[11px] font-normal text-m-fg-3">影库 / 片源名称 / 片名 / 影片本体</span>
            </label>
            <input
              id="cfg-lib-dir"
              value={libPath}
              onChange={(e) => { setLibPath(e.target.value); if (dirError) setDirError('') }}
              placeholder="如 /Volumes/Disk/影库 或 ./demo/影库"
              className="mt-2 h-10 w-full rounded-lg bg-m-glass px-3 font-mono text-[12px] text-m-fg outline-none ring-1 ring-white/10 focus:ring-white/35 placeholder:font-sans placeholder:text-m-fg-3"
            />
          </div>

          <div>
            <label htmlFor="cfg-shorts-dir" className="flex items-center justify-between gap-2 text-[13px] font-medium text-m-fg">
              <span className="inline-flex items-center gap-1.5"><Clapperboard size={14} className="text-m-fg-3" />短视频路径</span>
              <span className="text-[11px] font-normal text-m-fg-3">短视频 / 片源名称 / 作者 / 影片本体</span>
            </label>
            <input
              id="cfg-shorts-dir"
              value={shortsPath}
              onChange={(e) => { setShortsPath(e.target.value); if (dirError) setDirError('') }}
              placeholder="如 /Volumes/Disk/短视频 或 ./demo/短视频（留空则关闭）"
              className="mt-2 h-10 w-full rounded-lg bg-m-glass px-3 font-mono text-[12px] text-m-fg outline-none ring-1 ring-white/10 focus:ring-white/35 placeholder:font-sans placeholder:text-m-fg-3"
            />
          </div>

          {dirError && (
            <p className="flex items-center gap-1.5 text-[12px] text-red-300">
              <CircleAlert size={13} className="shrink-0 text-m-accent" />
              <span>{dirError}</span>
            </p>
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="text-[11px] text-m-fg-3">磁盘上除此两处外的其它杂文件夹不会被扫描</span>
            <button
              type="submit"
              disabled={!dirty || savingDirs}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-m-btn px-4 text-[13px] font-semibold text-m-btn-fg transition-opacity hover:opacity-95 disabled:bg-m-surface-2 disabled:text-m-fg-3"
            >
              <Check size={14} />{savingDirs ? '保存中…' : '保存路径'}
            </button>
          </div>
        </form>
      </section>

      {/* 索引与本机 SSD 媒体缓存（4K 外接硬盘性能优化） */}
      <section className="rounded-2xl border border-m-line bg-white/[.03] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-m-fg">
            <Database size={16} className="text-m-fg-3" />索引与媒体缓存
          </h2>
          <div className="flex items-center gap-2">
            {cacheStatus?.ffmpeg && (
              <button
                type="button"
                disabled={cacheBusy}
                onClick={handleWarmCache}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-m-btn px-3.5 text-[12px] font-semibold text-m-btn-fg transition-opacity hover:opacity-95 disabled:opacity-50"
              >
                <Sparkles size={13} />{cacheStatus.warming ? `预热中 (${cacheStatus.queueLength})` : '预热封面与预览'}
              </button>
            )}
            <button
              type="button"
              disabled={cacheBusy || !cacheStatus || cacheStatus.cacheBytes === 0}
              onClick={handleClearCache}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/[.07] px-3.5 text-[12px] font-medium text-m-fg-2 ring-1 ring-white/10 transition-colors hover:bg-white/[.14] hover:text-m-fg disabled:opacity-40"
            >
              <Trash2 size={13} />清理缓存
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl bg-white/[.03] px-3.5 py-2.5">
            <div className="text-[11.5px] text-m-fg-3">索引引擎</div>
            <div className="mt-1 text-[16px] font-semibold uppercase text-m-fg">
              {cacheStatus?.engine || data?.capabilities?.engine || '—'}
            </div>
          </div>
          <div className="rounded-xl bg-white/[.03] px-3.5 py-2.5">
            <div className="text-[11.5px] text-m-fg-3">FFmpeg 加速</div>
            <div className="mt-1 text-[16px] font-semibold text-m-fg">
              {cacheStatus ? (cacheStatus.ffmpeg ? '已就绪' : '未安装') : '…'}
            </div>
          </div>
          <div className="rounded-xl bg-white/[.03] px-3.5 py-2.5">
            <div className="text-[11.5px] text-m-fg-3">封面 / 短片缓存</div>
            <div className="mt-1 text-[16px] font-semibold tabular-nums text-m-fg">
              {cacheStatus ? `${cacheStatus.thumbCount} / ${cacheStatus.previewCount}` : '—'}
            </div>
          </div>
          <div className="rounded-xl bg-white/[.03] px-3.5 py-2.5">
            <div className="text-[11.5px] text-m-fg-3">本机占用</div>
            <div className="mt-1 text-[16px] font-semibold tabular-nums text-m-fg">
              {cacheStatus?.cacheSizeText || '0 B'}
            </div>
          </div>
        </div>

        <p className="mt-3 text-[12px] leading-relaxed text-m-fg-3">
          {cacheStatus?.ffmpeg
            ? '封面与 720p 静音动态短片均缓存在本机 .cache/ 目录，不写入外接硬盘；播放正片时后台预热会自动暂停避让磁盘 I/O。'
            : '当前未检测到 ffmpeg，浏览卡片已自动回退前端抽帧。建议安装 ffmpeg（Windows: winget install Gyan.FFmpeg · macOS: brew install ffmpeg）后重启服务，即可开启 4K 零负担服务端封面与动态短片缓存。'}
        </p>
      </section>

      {/* 局域网地址 + 离线扫码二维码 */}
      <section className="rounded-2xl border border-m-line bg-white/[.03] p-5">
        <h2 className="flex items-center gap-2 text-[14px] font-semibold text-m-fg">
          <Wifi size={16} className="text-m-fg-3" />局域网访问
        </h2>
        <div className="mt-3 flex flex-col gap-4 rounded-xl bg-black/25 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <div className="truncate font-mono text-[17px] font-semibold text-m-fg">{lanUrl || '正在获取地址…'}</div>
            <div className="mt-1 text-[12px] leading-relaxed text-m-fg-3">
              同一 Wi-Fi 下的手机或平板直接扫右侧二维码即可打开，免手动输入地址
            </div>
            <button
              type="button"
              onClick={onCopyLan}
              className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-full bg-m-btn px-4 text-[13px] font-semibold text-m-btn-fg transition-transform hover:opacity-95 active:scale-[.97]"
            >
              <Copy size={14} />复制地址
            </button>
          </div>
          {qrDataUrl && (
            <div className="flex shrink-0 flex-col items-center gap-1.5 self-start sm:self-center">
              <div className="rounded-xl bg-white p-2 shadow-[0_8px_24px_rgba(0,0,0,.45)]">
                <img src={qrDataUrl} alt="局域网扫码访问二维码" className="h-[104px] w-[104px] rounded-md" />
              </div>
              <span className="text-[11px] text-m-fg-3">手机扫码直连</span>
            </div>
          )}
        </div>
      </section>

      {/* 播放偏好 */}
      <section className="divide-y divide-m-line rounded-2xl border border-m-line bg-white/[.03] px-5">
        <div className="flex items-center justify-between gap-4 py-4">
          <div>
            <div className="text-[14px] font-medium text-m-fg">首页推荐视频预览</div>
            <div className="mt-0.5 text-[12px] text-m-fg-3">首页「今晚看什么？」背景静音循环播放影片片段</div>
          </div>
          <Switch checked={cardPreview} onCheckedChange={onCardPreviewChange} aria-label="首页推荐视频预览" />
        </div>
        <div className="flex items-center justify-between gap-4 py-4">
          <div>
            <div className="text-[14px] font-medium text-m-fg">短视频自动连播</div>
            <div className="mt-0.5 text-[12px] text-m-fg-3">开启后播完自动切下一条，关闭则单条循环播放</div>
          </div>
          <Switch checked={autoNext} onCheckedChange={onAutoNextChange} aria-label="短视频自动连播" />
        </div>
      </section>

      {/* 数据与会话 */}
      <section className="divide-y divide-m-line rounded-2xl border border-m-line bg-white/[.03] px-5">
        <div className="flex items-center justify-between gap-4 py-4">
          <div>
            <div className="text-[14px] font-medium text-m-fg">清除播放记录</div>
            <div className="mt-0.5 text-[12px] text-m-fg-3">所有影片的续播进度将归零，「继续观看」随之清空</div>
          </div>
          <button
            type="button"
            onClick={onClearProgress}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white/[.07] px-4 text-[13px] font-medium text-m-fg ring-1 ring-white/10 transition-colors hover:bg-white/[.14]"
          >
            <Trash2 size={14} />清除记录
          </button>
        </div>
        <div className="flex items-center justify-between gap-4 py-4">
          <div>
            <div className="text-[14px] font-medium text-m-fg">退出访问</div>
            <div className="mt-0.5 text-[12px] text-m-fg-3">退出后下次打开需重新输入访问口令</div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white/[.07] px-4 text-[13px] font-medium text-m-fg ring-1 ring-white/10 transition-colors hover:bg-white/[.14]"
          >
            <LogOut size={14} />退出访问
          </button>
        </div>
      </section>
    </div>
  )
}
