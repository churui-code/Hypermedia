/**
 * 展示给其他设备用的局域网地址。
 * 服务端下发的候选里优先选和当前访问 host 一致的；已经用局域网地址访问时直接用当前的；
 * 用 localhost / 127.0.0.1 打开时绝不显示它们——别的设备连不上。
 * 返回 `ip:port` 形式；没有可用地址时返回空串。
 */
export function lanHost(candidates: string[] | undefined, loc: { host: string } | undefined): string {
  const cur = (loc?.host || '').trim()
  const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(cur)
  const list = (candidates || []).map((u) => { try { return new URL(u).host } catch { return '' } }).filter(Boolean)
  if (cur && !isLocal) return cur
  const hit = list.find((h) => h === cur)
  return hit || list[0] || ''
}
