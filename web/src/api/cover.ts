import { invoke } from '@tauri-apps/api/core'

/** 生成配置；不传即由后端使用默认值 */
export interface CoverParams {
  /** 变调（半音） */
  transpose: number
  /** 音高提取算法 */
  f0_method: string
  /** 检索特征比例 */
  index_rate: number
  /** 中值滤波半径：仅 Harvest 生效，>2 时启用音高平滑 */
  filter_radius: number
  /** 输出重采样率；0 表示跟随模型 */
  resample_sr: number
  /** 音量包络混合比例；1.0 表示不处理 */
  rms_mix_rate: number
  /** 辅音/静音保护；>=0.5 等同于关闭 */
  protect: number
  /** 混音时人声增益（dB） */
  vocal_gain: number
}

export interface CoverVoice {
  voice: string
  /** 该声音下最适合推理的权重标识 */
  model_name: string
  updated_at: number
}

export interface CoverRequest {
  model_name: string
  song_path: string
  params: CoverParams
}

export interface CoverResponse {
  ok: boolean
  message: string
  /** 最终翻唱作品（人声 + 伴奏） */
  mixed_path: string
}

export interface CoverProgress {
  event_id: string
  /** 所属阶段：separate / convert / merge */
  stage: string
  kind: 'progress' | 'log' | string
  percent: number
  message: string
}

export const DEFAULT_COVER_PARAMS: CoverParams = {
  transpose: 0,
  f0_method: 'rmvpe',
  index_rate: 0.75,
  filter_radius: 3,
  resample_sr: 0,
  rms_mix_rate: 1.0,
  protect: 0.33,
  // 0 dB = 还原分离时原曲的人声/伴奏比例；混音链尾已带限幅，往上加不会破音
  vocal_gain: 0,
}

export type CoverPresetKey = 'fast' | 'standard' | 'detail'

/** 三档预设：只改转换相关参数，变调与音量保持用户当前值 */
export const COVER_PARAM_PRESETS: Record<
  CoverPresetKey,
  Pick<CoverParams, 'f0_method' | 'index_rate' | 'filter_radius' | 'resample_sr' | 'rms_mix_rate' | 'protect'>
> = {
  fast: { f0_method: 'pm', index_rate: 0.5, filter_radius: 3, resample_sr: 0, rms_mix_rate: 1.0, protect: 0.33 },
  standard: { f0_method: 'rmvpe', index_rate: 0.75, filter_radius: 3, resample_sr: 0, rms_mix_rate: 1.0, protect: 0.33 },
  detail: { f0_method: 'rmvpe', index_rate: 0.9, filter_radius: 3, resample_sr: 0, rms_mix_rate: 1.0, protect: 0.33 },
}

export const coverApi = {
  /** 按声音聚合后的可选模型列表 */
  async listVoices(): Promise<CoverVoice[]> {
    return invoke<CoverVoice[]>('list_cover_voices')
  },

  /** 读取该声音保存过的生成配置，未保存过返回默认值 */
  async getParams(voice: string): Promise<CoverParams> {
    const res = await invoke<{ params: CoverParams }>('get_cover_params', { voice })
    return res.params
  },

  async saveParams(voice: string, params: CoverParams): Promise<void> {
    await invoke('save_cover_params', { voice, params })
  },

  async cancel(): Promise<void> {
    await invoke('cancel_cover')
  },
}
