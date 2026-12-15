import { invoke } from '@tauri-apps/api/core'

export interface LyricsSettings {
  /** 每句字幕最短停留（毫秒）；0 = 完全跟随 LRC 时间戳 */
  min_line_hold_ms: number
}

export const MIN_HOLD_FLOOR_MS = 0
export const MIN_HOLD_CEIL_MS = 4000

export const lyricsApi = {
  async get(): Promise<LyricsSettings> {
    return invoke('get_lyrics_settings')
  },

  /** 返回后端实际生效的值（越界会被夹回可用区间），界面直接回填它 */
  async set(settings: LyricsSettings): Promise<LyricsSettings> {
    return invoke('set_lyrics_settings', { settings })
  },
}
