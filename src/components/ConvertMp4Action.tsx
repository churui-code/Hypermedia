import { useCallback, useEffect, useState } from 'react'
import { Check, CircleAlert, FileVideo, Loader2, RefreshCw, X } from 'lucide-react'
import type { ConvertJob, Movie } from '@/types'
import { ApiError, fetchConvertStatus, startConvertToMp4 } from '@/lib/api'
import { cn } from '@/lib/utils'

/** 追踪指定影片的转 MP4 后台任务状态（仅在有进行中任务时每 1.5s 轮询） */
export function useConvertJob(movieId: string | null | undefined, onConverted?: () => void) {
  const [job, setJob] = useState<ConvertJob | null>(null)

  const sync = useCallback(async () => {
    if (!movieId) return
    try {
      const jobs = await fetchConvertStatus()
      const hit = jobs.find((j) => j.id === movieId) || null
      setJob((prev) => {
        if (prev && (prev.status === 'queued' || prev.status === 'running') && hit?.status === 'done') {
          onConverted?.()
        }
        return hit
      })
    } catch { /* 忽略 */ }
  }, [movieId, onConverted])

  useEffect(() => {
    setJob(null)
    if (movieId) sync()
  }, [movieId, sync])

  useEffect(() => {
    if (!job || (job.status !== 'queued' && job.status !== 'running')) return
    const timer = window.setInterval(sync, 1500)
    return () => window.clearInterval(timer)
  }, [job, sync])

  return { job, setJob, refreshJob: sync }
}

export interface ConvertMp4DialogProps {
  movie: Movie | null
  ffmpegAvailable: boolean
  onClose: () => void
  onStarted: (job: ConvertJob) => void
}

/** 一键「转为标准 MP4」确认弹框（可选保留或替换原文件） */
export function ConvertMp4Dialog({ movie, ffmpegAvailable, onClose, onStarted }: ConvertMp4DialogProps) {
  const [replaceOriginal, setReplaceOriginal] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    if (movie) {
      setReplaceOriginal(false)
      setErr('')
      setSubmitting(false)
    }
  }, [movie?.id])

  if (!movie) return null

  const submit = async () => {
    if (submitting) return
    setSubmitting(true)
    setErr('')
    try {
      const res = await startConvertToMp4(movie.id, replaceOriginal)
      onStarted(res.job)
      onClose()
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : '启动转码失败')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="转为标准 MP4"
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[420px] rounded-2xl border border-m-line bg-[#181a21] p-5 text-m-fg shadow-[0_24px_70px_rgba(0,0,0,.7)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-white/[.07] text-m-fg">
              <FileVideo size={18} />
            </span>
            <div>
              <h3 className="text-[16px] font-semibold text-m-fg">转为标准 MP4</h3>
              <p className="text-[12px] text-m-fg-3">转码后所有手机、平板和浏览器均可原生秒播</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="grid h-8 w-8 place-items-center rounded-full text-m-fg-3 hover:bg-white/[.08] hover:text-m-fg"
          >
            <X size={16} />
          </button>
        </div>

        <div className="mt-4 rounded-xl bg-black/30 px-3.5 py-3">
          <div className="truncate text-[14px] font-medium text-m-fg">{movie.title}</div>
          <div className="mt-1 text-[12px] text-m-fg-3">
            当前格式：{movie.format.toUpperCase()} · {movie.sizeText}
          </div>
        </div>

        {!ffmpegAvailable ? (
          <div className="mt-4 rounded-xl border border-m-accent/35 bg-m-accent/10 px-3.5 py-3 text-[12.5px] leading-relaxed text-red-200">
            服务端尚未检测到 <span className="font-mono font-semibold text-white">ffmpeg</span>，无法执行转码。
            <div className="mt-1.5 text-[11.5px] text-red-200/85">
              Windows：<code className="rounded bg-black/30 px-1 py-0.5">winget install Gyan.FFmpeg</code>（或把 ffmpeg.exe 放进便携版 runtime/）
              <br />
              macOS：<code className="rounded bg-black/30 px-1 py-0.5">brew install ffmpeg</code>
            </div>
          </div>
        ) : (
          <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-xl bg-white/[.03] px-3.5 py-3 ring-1 ring-white/[.06] hover:bg-white/[.05]">
            <input
              type="checkbox"
              checked={replaceOriginal}
              onChange={(e) => setReplaceOriginal(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#f2f3f5]"
            />
            <span className="text-[13px] leading-snug text-m-fg-2">
              <span className="block font-medium text-m-fg">转完后替换原 {movie.format.toUpperCase()} 文件</span>
              <span className="mt-0.5 block text-[11.5px] text-m-fg-3">
                勾选后会在校验新文件完整后删除原文件，并自动保留播放进度、标签和片单；不勾选则并存保留两份。
              </span>
            </span>
          </label>
        )}

        {err && (
          <p className="mt-3 flex items-center gap-1.5 text-[12px] text-red-300">
            <CircleAlert size={13} className="shrink-0 text-m-accent" />
            <span>{err}</span>
          </p>
        )}

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center rounded-full bg-white/[.07] px-4 text-[13px] font-medium text-m-fg-2 hover:bg-white/[.12] hover:text-m-fg"
          >
            取消
          </button>
          <button
            type="button"
            disabled={!ffmpegAvailable || submitting}
            onClick={submit}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-m-btn px-4 text-[13px] font-semibold text-m-btn-fg transition-opacity hover:opacity-95 disabled:opacity-40"
          >
            {submitting ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
            {submitting ? '正在提交…' : '开始转码'}
          </button>
        </div>
      </div>
    </div>
  )
}

/** 行内按钮：根据当前任务状态展示「转为标准 MP4 / 转码中 XX% / 已转为 MP4」 */
export function ConvertMp4Button({
  format,
  job,
  onClick,
  className,
}: {
  format: string
  job: ConvertJob | null
  onClick: () => void
  className?: string
}) {
  if (format.toLowerCase() === 'mp4') return null
  const busy = job && (job.status === 'queued' || job.status === 'running')
  const done = job?.status === 'done'
  return (
    <button
      type="button"
      disabled={!!busy}
      onClick={onClick}
      className={cn(
        'inline-flex h-9 items-center gap-1.5 rounded-full bg-white/[.07] px-3.5 text-[13px] font-medium text-m-fg-2 transition-colors hover:bg-white/[.13] hover:text-m-fg disabled:opacity-80',
        done && 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/30',
        className,
      )}
    >
      {busy ? <Loader2 size={14} className="animate-spin" /> : done ? <Check size={14} /> : <RefreshCw size={14} />}
      {busy ? `转码中 ${job.pct}%` : done ? '已转为 MP4' : '转为标准 MP4'}
    </button>
  )
}
