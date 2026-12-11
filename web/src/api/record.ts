import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { getCurrentWebview } from '@tauri-apps/api/webview'

export interface RecordingDevice {
  name: string
  isDefault: boolean
  channels: number
  sampleRate: number
  isVirtual: boolean
}

export interface TakeStats {
  path: string
  durationMs: number
  peak: number
  clippingRatio: number
  rmsDbfs: number
  sampleRate: number
}

export interface StartRecordingResponse {
  dir: string
  path: string
}

export interface RecordingLevel {
  peak: number
  rmsDbfs: number
  clipping: boolean
  seconds: number
}

export interface RecordingFile {
  name: string
  /** 绝对路径，试听时交给 convertFileSrc */
  path: string
  bytes: number
  /** 最后写入时间（毫秒），列表按它排序 */
  modifiedAt: number
}

export interface RecordingsList {
  /** 录音落盘目录（inputs/training/<voice>），由后端解析 */
  dir: string
  files: RecordingFile[]
}

export interface ImportMediaResult {
  /** 最终生效的训练集目录 */
  dir: string
  imported: number
  skipped: number
  /** folder = 直接引用拖进来的目录；workspace = 已收进 inputs/training */
  source: 'folder' | 'workspace' | string
}

/** 训练素材录音：每次 start/stop 产出一段 WAV，全部落在 inputs/training/<声音名>/。 */
export const recordApi = {
  devices(): Promise<RecordingDevice[]> {
    return invoke<RecordingDevice[]>('recording_devices')
  },

  start(voice: string, device: string, fileName: string): Promise<StartRecordingResponse> {
    return invoke<StartRecordingResponse>('recording_start', { voice, device, fileName })
  },

  stop(): Promise<TakeStats> {
    return invoke<TakeStats>('recording_stop')
  },

  /** 放弃当前录音并删除文件 */
  cancel(): Promise<void> {
    return invoke('recording_cancel')
  },

  remove(path: string): Promise<void> {
    return invoke('delete_recording', { path })
  },

  list(voice: string): Promise<RecordingsList> {
    return invoke<RecordingsList>('list_recordings', { voice })
  },

  /** 拖进来的素材归置成训练集：文件夹直接引用，散文件收进 inputs/training/<voice> */
  importMedia(voice: string, paths: string[]): Promise<ImportMediaResult> {
    return invoke<ImportMediaResult>('import_media', { voice, paths })
  },

  onLevel(callback: (level: RecordingLevel) => void): Promise<UnlistenFn> {
    return listen<RecordingLevel>('recording-level', (event) => callback(event.payload))
  },
}

export type DropEvent =
  | { type: 'enter'; paths: string[]; x: number; y: number }
  | { type: 'over'; paths: null; x: number; y: number }
  | { type: 'leave'; paths: null; x: null; y: null }
  | { type: 'drop'; paths: string[]; x: number; y: number }

/**
 * Tauri 把拖放坐标标注成物理像素，但 macOS 上 wry 取的是 NSView 的
 * `draggingLocation()`（点），只做 Y 轴翻转、不乘 backingScaleFactor，
 * 到手时已经是 CSS 像素。真正需要除以缩放比的只有 Windows / Linux，
 * 在 Retina 上多除一次会把命中点搬到左上角，热区判定全错。
 *
 * `navigator.platform` 虽已废弃，WKWebView 上仍稳定返回 `MacIntel`。
 */
const dropAxisScale = navigator.platform.toUpperCase().indexOf('MAC') >= 0 ? 1 : window.devicePixelRatio || 1

/** 把 Tauri 上报的拖放坐标统一成相对视口左上角的 CSS 像素，可直接和 DOM 矩形比对 */
const toCssPixels = (value: number) => value / dropAxisScale

/**
 * 系统级文件拖放（主窗口需 dragDropEnabled）。`enter` 就带路径，可以在松手前预览；
 * `x`/`y` 已归一为相对 webview 左上角的 CSS 像素。在纯浏览器里静默不可用。
 */
export async function onDropEvent(handler: (event: DropEvent) => void): Promise<UnlistenFn> {
  try {
    return await getCurrentWebview().onDragDropEvent((event) => {
      const payload = event.payload
      if (payload.type === 'leave') {
        handler({ type: 'leave', paths: null, x: null, y: null })
        return
      }
      const x = toCssPixels(payload.position.x)
      const y = toCssPixels(payload.position.y)
      if (payload.type === 'over') {
        handler({ type: 'over', paths: null, x, y })
        return
      }
      handler({ type: payload.type, paths: payload.paths, x, y })
    })
  } catch {
    return () => {}
  }
}
