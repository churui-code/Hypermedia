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
  /** 来源：按目录约定是根目录下第二层文件夹名（片商 / 分类 / 作者 / 其他） */
  studio?: string | null
  /** 合集 / 多集：文件夹里多个视频合成一部作品时的分集列表（各集有自己的 id，播放和进度按集记） */
  episodes?: Episode[]
  /** 作为某部作品的分集时指向该作品 */
  parentId?: string | null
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
  total: number
  /** 服务端下发的局域网访问地址（如 http://192.168.1.8:8080），「我的」页展示给家人用 */
  lanUrls?: string[]
  /** 影库根目录（常规影库 + 短视频） */
  roots?: BrowseRoot[]
  /** 每个根目录下的一级文件夹，首页「影库目录」直接列这些 */
  folders?: Array<{ root: number; entries: Array<{ name: string; rel: string }> }>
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
