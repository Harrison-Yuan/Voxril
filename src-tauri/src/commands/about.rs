//! 版本与运行环境信息。
//!
//! 面向两个场景：用户自查当前装的是什么版本，以及报障时一键复制完整诊断文本。
//! 读取策略上刻意避开 Python 进程启动——Python 版本读 `pyvenv.cfg`、依赖版本扫
//! `*.dist-info` 目录名、torch 是否带 CUDA 看安装形态；只有 ffmpeg 与 nvidia-smi
//! 需要执行外部命令，两者都带超时兜底，探不到就当未知。
//!
//! GPU / torch 的探测实现集中在 `crate::gpu`，与训练参数决策、GPU 加速安装共用。

use serde::Serialize;
use std::fs;
use std::path::Path;
use std::time::Duration;
use tauri::{AppHandle, Manager, State};
use tokio::time::timeout;

use crate::gpu::{self, GpuInfo};
use crate::platform;
use crate::state::AppState;

#[derive(Clone, Serialize)]
pub struct AppInfo {
    pub app_name: String,
    pub version: String,
    pub identifier: String,
    pub license: String,
    /// 人类可读的系统名（macOS / Windows）
    pub os: String,
    /// CPU 架构：aarch64 / x86_64
    pub arch: String,
    pub cpu_cores: usize,
    /// updater 用的平台标识，也是更新清单的文件名（latest-<target>.json）
    pub update_target: String,
    /// 内置 Python 运行时版本，未就绪时 None
    pub python_version: Option<String>,
    /// 已安装的 PyTorch 版本，未安装时 None
    pub torch_version: Option<String>,
    /// 伴生 ffmpeg 版本，取不到时 None
    pub ffmpeg_version: Option<String>,
    /// 机内 NVIDIA 显卡。None = 探测没跑成（超时等），空数组 = 确实没有 N 卡。
    /// 与「无卡」区分开，免得 nvidia-smi 偶发慢就把有卡的机器说成没卡。
    pub nvidia_gpus: Option<Vec<GpuInfo>>,
    /// 已安装的 PyTorch 是否自带 CUDA 后端；torch 未安装时 None
    pub torch_cuda: Option<bool>,
    /// 实际会用的推理后端：cuda / mps / cpu
    pub accelerator: String,
    pub data_dir: String,
    pub workspace_root: String,
}

/// `pyvenv.cfg` 里的 `version = 3.12.16`（旧版 python-build-standalone 写作 `version_info`）。
fn python_version_from_cfg(venv: &Path) -> Option<String> {
    let text = fs::read_to_string(venv.join("pyvenv.cfg")).ok()?;
    for line in text.lines() {
        let (key, value) = line.split_once('=')?;
        let key = key.trim();
        if key == "version" || key == "version_info" {
            let v = value.trim().split_whitespace().next()?.to_string();
            if !v.is_empty() {
                return Some(v);
            }
        }
    }
    None
}

/// ffmpeg 只在自带构建上跑一次 `--version`；超时或失败都当作未知，不影响对话框打开。
async fn ffmpeg_version(project_root: &Path) -> Option<String> {
    let bin = platform::find_ffmpeg(Some(project_root));
    let bin_str = bin.to_string_lossy().to_string();
    let mut cmd = platform::quiet_tokio_command(&bin_str);
    let output = timeout(Duration::from_secs(5), cmd.arg("-version").output()).await.ok()?.ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    // 首行形如：ffmpeg version 6.1.1 Copyright (c) 2000-2023 the FFmpeg developers
    let version = text.lines().next()?.split("version").nth(1)?;
    Some(version.split_whitespace().next()?.trim_start_matches('v').to_string())
}

#[tauri::command]
pub async fn get_app_info(app: AppHandle, state: State<'_, AppState>) -> Result<AppInfo, String> {
    let package = app.package_info();
    let version = package.version.to_string();
    let app_name = package.name.clone();

    let arch = std::env::consts::ARCH.to_string();
    let os = match std::env::consts::OS {
        "macos" => "macOS".to_string(),
        "windows" => "Windows".to_string(),
        "linux" => "Linux".to_string(),
        other => other.to_string(),
    };
    // 与 tauri.conf.json 里 endpoint 的 {{target}} 保持同一套命名，
    // 报障时可以直接对照 latest-<target>.json 是否发布成功
    let update_target = format!("{}-{arch}", os_to_target_os(&os));
    let cpu_cores = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(0);

    let venv = gpu::installed_venv(&state);
    let python_version = venv.as_ref().and_then(|v| python_version_from_cfg(v));
    let torch_version = venv.as_ref().and_then(|v| gpu::dist_version(v, "torch"));
    let torch_cuda = venv.as_ref().and_then(|v| gpu::torch_has_cuda(v));
    let ffmpeg_version = ffmpeg_version(&state.project_root).await;
    // nvidia-smi 最多等 4 秒，放到阻塞线程里跑，别占住异步运行时
    let nvidia_probe = tokio::task::spawn_blocking(gpu::probe_nvidia)
        .await
        .unwrap_or_default();
    let nvidia_gpus = nvidia_probe.gpus;

    // 与 configs/config.py 的 device_config() 同一条判定链：cuda → mps → cpu。
    // nvidia-smi 没探成功时以 torch 的安装形态为准，别把 CUDA 机器误报成 CPU。
    let accelerator = if cfg!(target_os = "macos") {
        "mps"
    } else if torch_cuda == Some(true) && !matches!(&nvidia_gpus, Some(list) if list.is_empty()) {
        "cuda"
    } else {
        "cpu"
    };

    let workspace_root = state.workspace_root.read().await.to_string_lossy().to_string();

    Ok(AppInfo {
        app_name: if app_name.is_empty() { "Voxril".to_string() } else { app_name },
        version,
        identifier: app.config().identifier.clone(),
        license: "PolyForm Noncommercial 1.0.0".to_string(),
        os,
        arch,
        cpu_cores,
        update_target,
        python_version,
        torch_version,
        ffmpeg_version,
        nvidia_gpus,
        torch_cuda,
        accelerator: accelerator.to_string(),
        data_dir: state.data_dir.to_string_lossy().to_string(),
        workspace_root,
    })
}

/// Rust 的 OS 名转成 Tauri updater 使用的 target 前缀。
fn os_to_target_os(os: &str) -> &str {
    match os {
        "macOS" => "darwin",
        "Windows" => "windows",
        "Linux" => "linux",
        other => other,
    }
}
