import { useState } from 'react'
import { HardDrive, Monitor, Wifi, Trash2, RefreshCw, Check, FolderOpen, Info } from 'lucide-react'
import type { ProgressMap } from '@/types'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { lanHost } from '@/lib/lan'

interface SettingsPageProps {
  source: 'disk' | 'demo'
  movieDirs: string[]
  lanUrls: string[]
  total: number
  actors: string[]
  progress: ProgressMap
  onClearHistory: () => void
  onRefresh: () => void
}

export function SettingsPage({ source, movieDirs, lanUrls, total, actors, progress, onClearHistory, onRefresh }: SettingsPageProps) {
  const [cleared, setCleared] = useState(false)
  const watched = Object.values(progress).filter((p) => p.position > 5).length
  const lanIP = lanHost(lanUrls, typeof window !== 'undefined' ? window.location : undefined) || '正在获取地址…'

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 pb-16 pt-8 sm:px-8">
      <div>
        <h1 className="text-2xl font-bold tracking-wide text-white">设置</h1>
        <p className="mt-1 text-xs text-white/50">数据源、访问方式与播放记录</p>
      </div>

      <Card className="border-white/10 bg-card">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base font-semibold text-white"><HardDrive className="h-4 w-4 text-primary" />数据源</CardTitle>
          <CardDescription className="text-white/50">当前播放系统读取的影片来源</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between rounded border border-white/10 bg-black/30 px-4 py-3">
            <div className="flex items-center gap-3">
              <span className={`h-2 w-2 rounded-full ${source === 'disk' ? 'bg-emerald-400' : 'bg-primary'}`} />
              <div>
                <div className="text-sm font-medium text-white">{source === 'disk' ? '硬盘影库' : '演示数据'}</div>
                <div className="text-xs text-white/50">{total} 部影片 · {actors.length} 位演员 · {watched} 部有播放记录</div>
              </div>
            </div>
            <Button variant="outline" size="sm" className="rounded-full border-white/25 text-xs" onClick={onRefresh}>
              <RefreshCw className="h-3.5 w-3.5" />重新扫描
            </Button>
          </div>
          <div className="flex items-start gap-2 rounded bg-white/5 p-3 text-xs text-white/60">
            <FolderOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
            <div>
              <div className="mb-1 font-medium text-white">影片目录配置（config.json）</div>
              <div className="break-all font-mono text-[11px]">{movieDirs.length ? movieDirs.join('\n') : '（未配置）'}</div>
              <div className="mt-1.5">把影片硬盘挂载到运行服务的电脑上，修改 <code className="rounded bg-black/40 px-1">movieDirs</code> 后重启服务即可自动扫描。</div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="border-white/10 bg-card">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base font-semibold text-white"><Wifi className="h-4 w-4 text-primary" />局域网访问</CardTitle>
          <CardDescription className="text-white/50">同一 Wi-Fi 下的手机、平板、电脑均可打开</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-xs text-white/60">
          <div className="flex items-center justify-between rounded border border-white/10 bg-black/30 px-4 py-3">
            <div className="flex items-center gap-3">
              <Monitor className="h-4 w-4 text-primary" />
              <div>
                <div className="font-medium text-white">局域网访问地址</div>
                <div className="font-mono text-[11px]">{lanIP}</div>
              </div>
            </div>
          </div>
          <p>同一 Wi-Fi 下，其他设备（手机、平板）用浏览器打开这个地址即可。若连不上，检查系统防火墙是否允许 Node.js 入站连接。</p>
          <p>已启用访问口令：其他设备首次打开需输入 <code className="rounded bg-white/10 px-1">config.json</code> 中设置的口令，验证通过后 30 天内免重复输入。可在头像菜单中「退出访问」。</p>
        </CardContent>
      </Card>

      <Card className="border-white/10 bg-card">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base font-semibold text-white"><Trash2 className="h-4 w-4 text-primary" />播放记录</CardTitle>
          <CardDescription className="text-white/50">续播进度保存在服务端与浏览器两处</CardDescription>
        </CardHeader>
        <CardContent className="flex items-center justify-between gap-4">
          <div className="flex items-start gap-2 text-xs text-white/60">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
            <span>共 {watched} 部影片有进度记录。清除后「继续观看」将清空，且不可恢复。</span>
          </div>
          <Button variant="destructive" size="sm" className="shrink-0 rounded-full"
            onClick={() => { onClearHistory(); setCleared(true); setTimeout(() => setCleared(false), 2000) }}>
            {cleared ? <><Check className="h-3.5 w-3.5" />已清除</> : '清除记录'}
          </Button>
        </CardContent>
      </Card>

      <Separator className="bg-white/10" />
      <p className="text-center text-[11px] text-white/35">映室 · 家庭影库 · 局域网本地播放</p>
    </div>
  )
}
