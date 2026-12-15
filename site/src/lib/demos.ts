export type DemoClip = {
  /** 卡片标题：建议写「歌曲名 · 音色方向」 */
  title: string
  /** 目标音色名称，显示在卡片上 */
  voice: string
  /** 原唱人声（同一段），放到 site/public/demos/ 下 */
  before: string
  /** Voxril 转换后的成品，必须与 before 是同一段、同一调、同一响度 */
  after: string
}

/**
 * 试听区的数据。当前两组来自「不等不念不期不盼」的同一段原唱人声，
 * 分别换成 harrison 与 shine 两个音色，已做等响度对齐（-16 LUFS）。
 *
 * ⚠️ 这两组用的是原曲录音，只适合本地评估。公开发布前应替换为自己录制
 * 的授权人声，避免版权问题；替换后同步改 title / voice。
 *
 * 增加一组：把音频放进 site/public/demos/，在下面追加一条即可。
 */
export const DEMOS: DemoClip[] = [
  {
    title: '不等不念不期不盼',
    voice: '音色 A',
    before: '/demos/01-before.mp3',
    after: '/demos/01-after.mp3',
  },
  {
    title: '不等不念不期不盼',
    voice: '音色 B',
    before: '/demos/01-before.mp3',
    after: '/demos/02-after.mp3',
  },
]
