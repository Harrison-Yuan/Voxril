import { useId } from 'react'

const VIEW = 64
const CORNER = 0.2255 * VIEW
const STROKE = 0.088 * VIEW
const CENTER = VIEW / 2

const V_LEFT = [CENTER - 0.255 * VIEW, CENTER - 0.205 * VIEW] as const
const V_RIGHT = [CENTER + 0.255 * VIEW, CENTER - 0.205 * VIEW] as const
const V_BOTTOM = [CENTER, CENTER + 0.235 * VIEW] as const
const V_PATH = `M${V_LEFT[0]} ${V_LEFT[1]} L${V_BOTTOM[0]} ${V_BOTTOM[1]} L${V_RIGHT[0]} ${V_RIGHT[1]}`

/** 与桌面端打包图标同源（tools/gen_icon.py）：同一组渐变停靠色与 V 笔画比例 */
const GRADIENT: Array<[number, string]> = [
  [0, '#7C3AED'],
  [0.55, '#6366F1'],
  [1, '#22D3EE'],
]

export function VoxMark({ size = 28 }: { size?: number }) {
  const gid = `vox-grad-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${VIEW} ${VIEW}`}
      aria-hidden="true"
      style={{ display: 'block' }}
    >
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2={VIEW} y2={VIEW} gradientUnits="userSpaceOnUse">
          {GRADIENT.map(([offset, color]) => (
            <stop key={offset} offset={offset} stopColor={color} />
          ))}
        </linearGradient>
      </defs>
      <rect width={VIEW} height={VIEW} rx={CORNER} fill={`url(#${gid})`} />
      <path
        d={V_PATH}
        stroke="#FFFFFF"
        strokeWidth={STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  )
}
