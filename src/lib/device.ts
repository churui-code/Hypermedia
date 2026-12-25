export type ClientType = 'desktop' | 'tablet' | 'mobile'

declare global {
  interface Window {
    __CLIENT__?: ClientType
    __AUTH__?: boolean
  }
}

/** 读取服务端按访问来源下发的设备类型；开发模式兜底用 UA 判断 */
export function getClientType(): ClientType {
  if (typeof window !== 'undefined') {
    if (window.__CLIENT__) return window.__CLIENT__
    const attr = document.documentElement.dataset.client as ClientType | undefined
    if (attr) return attr
    const ua = navigator.userAgent.toLowerCase()
    if (/ipad|tablet|android(?!.*mobile)/.test(ua)) return 'tablet'
    if (/iphone|ipod|android|mobile/.test(ua)) return 'mobile'
  }
  return 'desktop'
}

/** 平板走移动端交互（触摸、底部 Tab），但可保留更宽的网格 */
export function isTouchLayout(client: ClientType): boolean {
  return client !== 'desktop'
}
