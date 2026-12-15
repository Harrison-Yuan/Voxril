/**
 * 统一动画预设（Apple HIG 标准）
 * 与 novelai 官网共用同一套缓动与时长，保证家族视觉一致
 */

/** Apple 标准缓动曲线（easeOutExpo） */
export const EASE_APPLE = [0.22, 1, 0.36, 1] as const

export const DURATION = {
  fast: 0.2,
  normal: 0.3,
  slow: 0.45,
  slower: 0.7,
}

/** 滚动进入判定：只播一次，提前 60px 触发 */
export const VIEWPORT_ONCE = { once: true, margin: '-60px' } as const

/** 渐显上移 */
export const fadeUp = {
  hidden: { opacity: 0, y: 16 },
  visible: (delay: number = 0) => ({
    opacity: 1,
    y: 0,
    transition: { duration: DURATION.normal, delay, ease: EASE_APPLE },
  }),
}

/** 缩放渐显 */
export const scaleIn = {
  hidden: { opacity: 0, scale: 0.95 },
  visible: (delay: number = 0) => ({
    opacity: 1,
    scale: 1,
    transition: { duration: DURATION.slow, delay, ease: EASE_APPLE },
  }),
}
