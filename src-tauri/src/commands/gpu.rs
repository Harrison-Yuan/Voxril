//! GPU 加速（CUDA 版 PyTorch）的状态查询与按需安装。
//!
//! 参考 RVC 官方实践：按驱动支持的 CUDA 版本挑对应的 cuXXX 索引，安装官方轮子。
//! 下载按 wheel 粒度断点续传，失败保留已下载部分，重试只补缺口；装好后训练
//! 进程下次启动就会用上显卡，无需重启应用。

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use crate::gpu::{self, GpuInfo};
use crate::python::PythonExecutor;
use crate::state::AppState;

pub const EVENT_LOG: &str = "gpu-install-log";
pub const EVENT_DONE: &str = "gpu-install-done";

/// 同一时间只允许一个安装任务。
static INSTALLING: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Serialize)]
pub struct GpuAccelStatus {
    /// NVIDIA 显卡清单；空数组 = 确实没有 N 卡
    pub gpus: Vec<GpuInfo>,
    /// nvidia-smi 存在但没探成功（驱动异常），gpus 此时为空
    pub probe_failed: bool,
    pub driver_version: Option<String>,
    /// 驱动支持的 CUDA 版本，用于说明「驱动够不够新」
    pub driver_cuda: Option<String>,
    pub torch_version: Option<String>,
    /// "cuda" | "cpu" | "unknown"
    pub torch_backend: String,
    pub venv_ready: bool,
    pub installing: bool,
}

#[derive(Clone, Serialize)]
pub struct InstallLogPayload {
    /// 从 `[GPU] 下载中 xxx ... 45%` 里解析出的整体进度；未知时为 None
    pub percent: Option<u32>,
    pub message: String,
}

#[derive(Clone, Serialize)]
pub struct InstallDonePayload {
    pub ok: bool,
    pub message: String,
}

#[tauri::command]
pub async fn get_gpu_accel_status(state: State<'_, AppState>) -> Result<GpuAccelStatus, String> {
    // 两次 nvidia-smi（query + 无参数）都放阻塞线程，别占住异步运行时
    let (probe, driver_cuda) = tokio::task::spawn_blocking(|| {
        let probe = gpu::probe_nvidia();
        let cuda = gpu::probe_driver_cuda();
        (probe, cuda)
    })
    .await
    .unwrap_or_default();
    let venv = gpu::installed_venv(&state);
    let torch_version = venv.as_ref().and_then(|v| gpu::dist_version(v, "torch"));
    let torch_backend = match venv.as_ref().and_then(|v| gpu::torch_has_cuda(v)) {
        Some(true) => "cuda",
        Some(false) => "cpu",
        None => "unknown",
    };
    Ok(GpuAccelStatus {
        probe_failed: probe.gpus.is_none(),
        gpus: probe.gpus.unwrap_or_default(),
        driver_version: probe.driver_version,
        driver_cuda,
        torch_version,
        torch_backend: torch_backend.to_string(),
        venv_ready: venv.is_some(),
        installing: INSTALLING.load(Ordering::SeqCst),
    })
}

#[tauri::command]
pub async fn install_gpu_accel(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    if gpu::installed_venv(&state).is_none() {
        return Err("Python 环境尚未就绪，请等待首次初始化完成".to_string());
    }
    let probe = tokio::task::spawn_blocking(gpu::probe_nvidia)
        .await
        .unwrap_or_default();
    let Some(gpus) = probe.gpus else {
        return Err("NVIDIA 驱动探测失败，请确认驱动正常后重试".to_string());
    };
    if gpus.is_empty() {
        return Err("未检测到 NVIDIA 显卡".to_string());
    }
    if INSTALLING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("GPU 加速正在安装中".to_string());
    }

    let executor = PythonExecutor::new(state.project_root.clone(), state.data_dir.clone());
    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let ok_flag = Arc::new(AtomicBool::new(false));
        let last_line = Arc::new(Mutex::new(String::new()));
        let flag = ok_flag.clone();
        let last = last_line.clone();
        let emitter = app_handle.clone();

        let result = executor
            .run_script_streaming("tools/install_gpu_torch.py", Vec::new(), move |line| {
                // 只有脚本打出成功标记才算成功；退出码不可靠（pip 的 stderr 已并入 stdout）
                if line.contains("[GPU-INSTALL-OK]") {
                    flag.store(true, Ordering::SeqCst);
                }
                if let Ok(mut slot) = last.lock() {
                    *slot = line.clone();
                }
                let _ = emitter.emit(
                    EVENT_LOG,
                    InstallLogPayload {
                        percent: parse_percent(&line),
                        message: line,
                    },
                );
            })
            .await;

        let ok = ok_flag.load(Ordering::SeqCst);
        let message = if ok {
            "GPU 加速已就绪，训练会自动使用显卡".to_string()
        } else if let Err(e) = result {
            format!("安装进程启动失败：{e}")
        } else {
            let tail = last_line.lock().map(|s| s.clone()).unwrap_or_default();
            if tail.is_empty() {
                "安装失败，可重试（已下载的部分会续传）".to_string()
            } else {
                format!("安装失败：{tail}")
            }
        };
        INSTALLING.store(false, Ordering::SeqCst);
        let _ = app_handle.emit(EVENT_DONE, InstallDonePayload { ok, message });
    });
    Ok(())
}

fn parse_percent(line: &str) -> Option<u32> {
    static RE: OnceLock<regex::Regex> = OnceLock::new();
    let re = RE.get_or_init(|| regex::Regex::new(r"(\d{1,3})%").expect("valid percent regex"));
    let percent: u32 = re.captures(line)?.get(1)?.as_str().parse().ok()?;
    (percent <= 100).then_some(percent)
}
