import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

export interface EnvStatus {
  /** Python 依赖是否安装完成（应用级 venv 是否存在） */
  venv_ready: boolean
}

/** 数据目录不可写的成因。决定界面给「放行后重试」还是「换目录」 */
export type DirAccess =
  | 'writable'
  | 'denied'
  | 'unauthorized'
  | 'read_only'
  | 'missing'
  | 'full'
  | 'other'

export interface DataDirStatus {
  /** 当前数据目录（Python 环境、基础模型、配置） */
  path: string
  /** 是否可写；不可写时需要用户处理 */
  writable: boolean
  /** 不可写的具体成因 */
  access: DirAccess
  /** 成因的可读描述，可直接展示 */
  access_detail: string
  /** 是否需要先给系统授权（macOS 外置卷）：true 时主按钮是「重试」而不是「换目录」 */
  needs_authorization: boolean
  /** 用户是否已明确确认过位置（选过或迁移过） */
  confirmed: boolean
  /** 目录里是否已有环境与模型（升级用户不再走首启引导） */
  has_data: boolean
  /** 所在卷剩余字节，取不到为 null */
  free_bytes: number | null
  /** 建议预留字节 */
  recommended_bytes: number
}

export interface MigrateProgress {
  percent: number
  message: string
}

/** 独立显卡（后端只探测 NVIDIA，torch 官方 CUDA 轮子只支持它） */
export interface GpuInfo {
  name: string
  /** nvidia-smi 的 memory.total，单位 MiB */
  total_mib: number
  /** nvidia-smi 的 memory.free，单位 MiB；取不到时为 0 */
  free_mib?: number
}

/** GPU 加速（CUDA 版 PyTorch）状态 */
export interface GpuAccelStatus {
  /** NVIDIA 显卡清单；空数组 = 没有 N 卡 */
  gpus: GpuInfo[]
  /** nvidia-smi 存在但没探成功（驱动异常） */
  probe_failed: boolean
  driver_version: string | null
  /** 驱动支持的 CUDA 版本 */
  driver_cuda: string | null
  torch_version: string | null
  /** 当前 PyTorch 后端：cuda / cpu / unknown */
  torch_backend: 'cuda' | 'cpu' | 'unknown'
  venv_ready: boolean
  installing: boolean
}

export interface GpuInstallLog {
  /** 整体进度，未知时为 null（只展示日志） */
  percent: number | null
  message: string
}

export interface GpuInstallDone {
  ok: boolean
  message: string
}

/** 版本与运行环境信息（关于对话框用） */
export interface AppInfo {
  app_name: string
  version: string
  identifier: string
  license: string
  os: string
  arch: string
  cpu_cores: number
  /** updater 的平台标识，对应 latest-<target>.json */
  update_target: string
  python_version: string | null
  torch_version: string | null
  ffmpeg_version: string | null
  /** NVIDIA 显卡；null = 探测没跑成，空数组 = 确实没有 N 卡 */
  nvidia_gpus: GpuInfo[] | null
  /** 已安装的 PyTorch 是否自带 CUDA 后端；torch 未安装时 null */
  torch_cuda: boolean | null
  /** 实际会用的推理后端：cuda / mps / cpu */
  accelerator: string
  data_dir: string
  workspace_root: string
}

export const envApi = {
  async getAppInfo(): Promise<AppInfo> {
    return invoke<AppInfo>('get_app_info')
  },

  async getStatus(): Promise<EnvStatus> {
    return invoke<EnvStatus>('get_env_status')
  },

  async getDataDirStatus(): Promise<DataDirStatus> {
    return invoke<DataDirStatus>('get_data_dir_status')
  },

  /** 保存用户选择的数据目录，重启后生效 */
  async setDataDir(path: string): Promise<void> {
    await invoke('set_data_dir', { path })
  },

  /** 首启确认数据目录；返回 true 表示改选了别处，需要重启才生效 */
  async confirmDataDir(path: string): Promise<boolean> {
    return invoke<boolean>('confirm_data_dir', { path })
  },

  /** 查询某个目录所在卷的剩余空间（首启向导改选目录时用） */
  async getDirFreeSpace(path: string): Promise<number | null> {
    return invoke<number | null>('get_dir_free_space', { path })
  },

  /**
   * 选中目录后立即写探测（不保存指针）：外置卷首次访问会当场触发系统授权弹窗，
   * 让用户在选目录的当下完成授权。阻塞到用户在系统窗口里做出选择。
   */
  async probeDataDir(path: string): Promise<DataDirStatus> {
    return invoke<DataDirStatus>('probe_data_dir', { path })
  },

  /** 打开系统隐私设置页（macOS 外置卷授权入口） */
  async openPrivacySettings(): Promise<void> {
    await invoke('open_privacy_settings')
  },

  /**
   * 主动请求外置卷授权：先清掉本应用「可移动卷」的旧决定，再访问一次数据目录，
   * 让系统重新弹出授权窗口。会阻塞到用户在系统窗口里做出选择。
   */
  async requestRemovableAccess(): Promise<DataDirStatus> {
    return invoke<DataDirStatus>('request_removable_access')
  },

  /** 把现有环境与模型复制到新目录，成功后立即清理旧目录并写入新指针，重启生效 */
  async migrateDataDir(target: string, onProgress: (progress: MigrateProgress) => void): Promise<string> {
    const unlisten = await listen<MigrateProgress>('data-migrate-progress', (event) => onProgress(event.payload))
    try {
      return await invoke<string>('migrate_data_dir', { target })
    } finally {
      unlisten()
    }
  },

  async restart(): Promise<void> {
    await invoke('restart_app')
  },
}

/** GPU 加速（CUDA 版 PyTorch）的状态与按需安装 */
export const gpuApi = {
  async getStatus(): Promise<GpuAccelStatus> {
    return invoke<GpuAccelStatus>('get_gpu_accel_status')
  },

  /** 触发安装；立即返回，进度与结果通过事件推送 */
  async install(): Promise<void> {
    await invoke('install_gpu_accel')
  },

  async onLog(callback: (log: GpuInstallLog) => void): Promise<() => void> {
    return listen<GpuInstallLog>('gpu-install-log', (event) => callback(event.payload))
  },

  async onDone(callback: (done: GpuInstallDone) => void): Promise<() => void> {
    return listen<GpuInstallDone>('gpu-install-done', (event) => callback(event.payload))
  },
}
