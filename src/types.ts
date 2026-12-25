export interface Movie {
  id: string
  title: string
  original: string
  year: number | null
  season?: number | null
  episode?: number | null
  category: string
  genres: string[]
  actors?: string[]
  duration: number
  durationText: string
  size: number
  sizeText: string
  format: string
  resolution: string
  rating: number | null
  emoji: string
  colors: [string, string]
  desc: string
  demo: boolean
  playable: boolean
  /** 非浏览器原生格式（如 AVI / MKV），服务端装有 ffmpeg 时通过 HLS 实时转流播放 */
  transcode?: boolean
  /** 实时转流播放地址（/api/hls/:id/index.m3u8）；为空时直出 /video/:id */
  streamUrl?: string | null
  /** 同目录自动识别的外挂字幕（.srt / .vtt / .ass） */
  subtitles?: SubtitleTrack[]
  path?: string
  addedAt: number
  /** 封面（可选）：有则卡片/详情/播放器用图，没有用「无封面」排版方案 */
  poster?: string
  still?: string
  tall?: string
  /** 系列（可选）：服务端识别到同系列时下发 */
  series?: { name: string; index: number; total: number }
  /** 所在根目录序号、根内相对路径、所在文件夹（目录浏览用） */
  root?: number | null
  rel?: string
  dir?: string
  /** 来源：通用影库与短视频的第一层目录名（片源名称） */
  studio?: string | null
  /** 作者：短视频第二层目录名（短视频/片源名称/作者/影片） */
  author?: string | null
  /** 服务端媒体缓存状态（命中时前端零抽帧直出，彻底消除 4K 卡片抢带宽） */
  hasThumb?: boolean
  hasPreview?: boolean
  thumbUrl?: string | null
  previewUrl?: string | null
  /** 合集 / 多集：文件夹里多个视频合成一部作品时的分集列表（各集有自己的 id，播放和进度按集记） */
  episodes?: Episode[]
  /** 作为某部作品的分集时指向该作品 */
  parentId?: string | null
}

export interface SubtitleTrack {
  index: number
  label: string
  kind: 'srt' | 'vtt' | 'ass'
  url: string
}

export interface Episode {
  id: string
  title: string
  /** 「第 1 集」「S1E1」或文件名 */
  label: string
  season?: number | null
  episode?: number | null
  format: string
  playable: boolean
  transcode?: boolean
  streamUrl?: string | null
  subtitles?: SubtitleTrack[]
  size: number
  sizeText: string
  duration: number
  durationText: string
  rel: string
}

export interface BrowseRoot { id: number; kind: 'library' | 'shorts'; name: string }
export interface BrowseEntry {
  name: string
  kind: 'dir' | 'video'
  /** 根内相对路径 */
  rel: string
  /** 文件夹直接子项数（仅 dir） */
  count?: number
  /** 视频在片库里的 id（仅 video） */
  movieId?: string
}
export interface BrowseResponse {
  root: BrowseRoot
  path: string
  entries: BrowseEntry[]
}

export interface MovieResponse {
  movies: Movie[]
  categories: string[]
  actors: string[]
  source: 'disk' | 'demo'
  movieDirs: string[]
  libraryDir?: string
  shortsDir?: string
  libraryDirs?: string[]
  shortsDirs?: string[]
  total: number
  /** 服务端下发的局域网访问地址（如 http://192.168.1.8:8080），「我的」页展示给家人用 */
  lanUrls?: string[]
  /** 影库根目录（常规影库 + 短视频） */
  roots?: BrowseRoot[]
  /** 每个根目录下的一级文件夹，首页「影库目录」直接列这些 */
  folders?: Array<{ root: number; entries: Array<{ name: string; rel: string }> }>
  /** 服务端能力：索引引擎（sqlite/json）与 ffmpeg / ffprobe 就绪状态 */
  capabilities?: { engine: 'sqlite' | 'json'; ffmpeg: boolean; ffprobe: boolean }
}

export interface CacheStatus {
  engine: 'sqlite' | 'json'
  ffmpeg: boolean
  ffprobe: boolean
  ffmpegVersion?: string
  totalFiles: number
  probedFiles: number
  thumbCount: number
  previewCount: number
  cacheBytes: number
  cacheSizeText: string
  queueLength: number
  activeStreams: number
  warming: boolean
}

export interface ConvertJob {
  id: string
  title: string
  format: string
  status: 'queued' | 'running' | 'done' | 'error'
  pct: number
  error?: string
  replaceOriginal: boolean
  updatedAt: number
}

export interface StoryboardMeta {
  ready: boolean
  generating?: boolean
  ffmpeg?: boolean
  imageUrl?: string
  cols?: number
  rows?: number
  count?: number
  width?: number
  height?: number
  duration?: number
  interval?: number
}

export interface ProgressItem {
  position: number
  duration: number
  title: string
  completed?: boolean
  updatedAt?: number
}

export type ProgressMap = Record<string, ProgressItem>

export type Page = 'home' | 'library' | 'search' | 'settings'
