//! 版本与运行环境信息。
//!
//! 面向两个场景：用户自查当前装的是什么版本，以及报障时一键复制完整诊断文本。
//! 读取策略上刻意避开进程启动——Python 版本读 `pyvenv.cfg`、依赖版本扫
//! `*.dist-info` 目录名，只有 ffmpeg 必须执行一次 `--version`，并且带超时兜底。

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Manager, State};
use tokio::time::timeout;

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
    pub data_dir: String,
    pub workspace_root: String,
}

/// 与 `get_env_status` 保持一致的 venv 候选顺序。
fn venv_roots(state: &AppState) -> Vec<PathBuf> {
    vec![
        state.project_root.join(".venv"),
        state.project_root.join("venv"),
        state.data_dir.join("venv"),
    ]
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

/// site-packages 位置：macOS/Linux 是 `lib/python3.X/`，Windows 是 `Lib/site-packages/`。
fn site_packages_dirs(venv: &Path) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    for lib in ["lib", "Lib"] {
        let base = venv.join(lib);
        if let Ok(entries) = fs::read_dir(&base) {
            for entry in entries.flatten() {
                let path = entry.path();
                let is_python = path
                    .file_name()
                    .map(|n| n.to_string_lossy().starts_with("python"))
                    .unwrap_or(false);
                if is_python {
                    dirs.push(path.join("site-packages"));
                }
            }
        }
        dirs.push(base.join("site-packages"));
    }
    dirs
}

/// 从 `torch-2.12.0.dist-info` 这类目录名里取版本，不用 import 就能拿到。
fn dist_version(venv: &Path, package: &str) -> Option<String> {
    let prefix = format!("{package}-");
    for dir in site_packages_dirs(venv) {
        let Ok(entries) = fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            let Some(rest) = name.strip_prefix(prefix.as_str()) else { continue };
            if let Some(version) = rest.strip_suffix(".dist-info") {
                let version = version.trim();
                if !version.is_empty() {
                    return Some(version.to_string());
                }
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

    let venv = venv_roots(&state).into_iter().find(|p| p.join("pyvenv.cfg").exists());
    let python_version = venv.as_ref().and_then(|v| python_version_from_cfg(v));
    let torch_version = venv.as_ref().and_then(|v| dist_version(v, "torch"));
    let ffmpeg_version = ffmpeg_version(&state.project_root).await;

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
