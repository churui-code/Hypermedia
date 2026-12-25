import { useMemo } from 'react'
import type { Movie } from '@/types'
import { cn } from '@/lib/utils'

function hash(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

interface ArtProps {
  movie: Movie
  className?: string
  /** 16:9 横版（默认）或 3:4 竖版 */
  ratio?: 'landscape' | 'portrait'
  /** 仅作氛围背景，不叠加文字/徽记 */
  backdrop?: boolean
}

/** 程序化生成的影片画面：几何构图 + 渐变，零外部图片依赖 */
export function Art({ movie, className, ratio = 'landscape', backdrop = false }: ArtProps) {
  const svg = useMemo(() => {
    const [c1, c2] = movie.colors || ['#1b2033', '#3b4260']
    const variant = hash(movie.title + movie.id) % 5
    const uid = `a${hash(movie.id).toString(36)}`
    const W = 320, H = ratio === 'landscape' ? 180 : 427
    const cx = W / 2, cy = H / 2

    const shapes = [
      // 斜向光带
      <g key="0">
        <rect x="-60" y={H * 0.55} width="480" height={H * 0.38} transform={`rotate(-24 ${cx} ${cy})`} fill="url(#glow)" opacity=".5" />
        <rect x="-60" y={H * 0.78} width="480" height="10" transform={`rotate(-24 ${cx} ${cy})`} fill="#fff" opacity=".08" />
        <circle cx={W * 0.78} cy={H * 0.28} r={H * 0.42} fill="none" stroke="#fff" strokeOpacity=".12" strokeWidth="1" />
      </g>,
      // 同心圆
      <g key="1" fill="none" stroke="#fff">
        {[0.22, 0.38, 0.56, 0.76, 0.98].map((k, i) => (
          <circle key={k} cx={cx} cy={cy} r={H * k} strokeOpacity={0.17 - i * 0.025} strokeWidth="1" />
        ))}
        <circle cx={cx} cy={cy} r={H * 0.18} fill="url(#glow)" stroke="none" opacity=".65" />
      </g>,
      // 竖排光栅
      <g key="2">
        {Array.from({ length: 11 }, (_, i) => (
          <rect key={i} x={i * 32 + 8} y="0" width={i === 5 ? 10 : 1} height={H}
            fill="#fff" opacity={i === 5 ? 0.2 : 0.055} />
        ))}
        <rect x="0" y={H * 0.55} width={W} height={H * 0.45} fill="url(#glow)" opacity=".4" />
      </g>,
      // 星轨弧线
      <g key="3" fill="none" stroke="#fff">
        <path d={`M -30 ${H * 0.7} Q ${cx} ${H * 0.1} ${W + 30} ${H * 0.65}`} strokeOpacity=".18" strokeWidth="1" />
        <path d={`M -30 ${H * 0.82} Q ${cx} ${H * 0.22} ${W + 30} ${H * 0.77}`} strokeOpacity=".1" strokeWidth="1" />
        {[[0.18, 0.3], [0.38, 0.22], [0.6, 0.26], [0.78, 0.38], [0.28, 0.55], [0.68, 0.6]].map(([x, y], i) => (
          <circle key={i} cx={W * x} cy={H * y} r={i % 2 ? 1.8 : 1.1} fill="#fff" fillOpacity=".45" stroke="none" />
        ))}
        <circle cx={cx} cy={cy} r={H * 0.34} fill="url(#glow)" stroke="none" opacity=".45" />
      </g>,
      // 拱门 / 地平线
      <g key="4">
        <path d={`M ${W * 0.2} ${H} L ${W * 0.2} ${H * 0.45} A ${W * 0.3} ${H * 0.45} 0 0 1 ${W * 0.8} ${H * 0.45} L ${W * 0.8} ${H} Z`} fill="url(#glow)" opacity=".5" />
        <path d={`M ${W * 0.2} ${H} L ${W * 0.2} ${H * 0.45} A ${W * 0.3} ${H * 0.45} 0 0 1 ${W * 0.8} ${H * 0.45} L ${W * 0.8} ${H}`} fill="none" stroke="#fff" strokeOpacity=".18" strokeWidth="1" />
        <line x1="0" y1={H * 0.78} x2={W} y2={H * 0.78} stroke="#fff" strokeOpacity=".08" strokeWidth="1" />
      </g>,
    ][variant]

    return (
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" className="block h-full w-full" aria-hidden="true">
        <defs>
          <linearGradient id={`bg-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={c1} />
            <stop offset="100%" stopColor={c2} />
          </linearGradient>
          <radialGradient id="glow">
            <stop offset="0%" stopColor="#fff" stopOpacity=".32" />
            <stop offset="100%" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#000" stopOpacity=".18" />
            <stop offset="45%" stopColor="#000" stopOpacity="0" />
            <stop offset="100%" stopColor="#000" stopOpacity=".72" />
          </linearGradient>
        </defs>
        <rect width={W} height={H} fill={`url(#bg-${uid})`} />
        {shapes}
        {!backdrop && <rect width={W} height={H} fill="url(#shade)" />}
      </svg>
    )
  }, [movie.id, movie.title, movie.colors, ratio, backdrop])

  return <div className={cn('h-full w-full overflow-hidden', className)}>{svg}</div>
}
