//! GPU 探测：显卡清单 / 显存 / 驱动，以及 venv 里 PyTorch 的 CUDA 后端形态。
//!
//! 只做「读」，不启动 Python 进程：`nvidia-smi` 拿型号与显存，`*.dist-info`
//! 目录名与 `torch/lib` 下的 cuDNN / cuBLAS dll 判断 torch 是否带 CUDA。
//! 「关于」对话框、训练参数决策、GPU 加速安装三处共用这一份判定，
//! 避免各写一套、把「有卡但跑 CPU」诊断错。

use serde::Serialize;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::mpsc;
use std::time::Duration;

use crate::state::AppState;

/// 单块 NVIDIA 显卡。
#[derive(Clone, Debug, Serialize)]
pub struct GpuInfo {
    pub name: String,
    /// `nvidia-smi` 的 memory.total，单位 MiB
    pub total_mib: u64,
    /// `nvidia-smi` 的 memory.free，单位 MiB；取不到时为 0
    pub free_mib: u64,
}

/// `nvidia-smi` 探测结果。
#[derive(Clone, Debug, Default, Serialize)]
pub struct NvidiaProbe {
    /// None = 探测没跑成（驱动异常 / 超时）；Some(空) = 确实没有 N 卡
    pub gpus: Option<Vec<GpuInfo>>,
    pub driver_version: Option<String>,
    /// 驱动支持的 CUDA 版本（`nvidia-smi` 头部），用于挑 torch 的 cuXXX 轮子
    pub driver_cuda: Option<String>,
}

enum SmiOutcome {
    Output(String),
    Missing,
    Failed,
}

/// 执行 `nvidia-smi`，带 4 秒超时。
///
/// 驱动刚装好或显卡处于异常电源状态时它可能卡住，所以放到独立线程里跑，
/// 超时按「探测失败」处理，绝不阻塞调用方。
fn nvidia_smi(args: &[&str]) -> SmiOutcome {
    let (tx, rx) = mpsc::channel();
    let owned: Vec<String> = args.iter().map(|a| a.to_string()).collect();
    std::thread::spawn(move || {
        let mut cmd = crate::platform::quiet_command("nvidia-smi");
        cmd.args(&owned)
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        let outcome = match cmd.output() {
            Ok(out) if out.status.success() => {
                SmiOutcome::Output(String::from_utf8_lossy(&out.stdout).to_string())
            }
            Ok(_) => SmiOutcome::Failed,
            Err(e) if e.kind() == ErrorKind::NotFound => SmiOutcome::Missing,
            Err(_) => SmiOutcome::Failed,
        };
        let _ = tx.send(outcome);
    });
    rx.recv_timeout(Duration::from_secs(4))
        .unwrap_or(SmiOutcome::Failed)
}

/// Apple Silicon 是统一内存的集成 GPU，不参与 CUDA 判定。
#[cfg(target_os = "macos")]
pub fn probe_nvidia() -> NvidiaProbe {
    NvidiaProbe {
        gpus: Some(Vec::new()),
        ..Default::default()
    }
}

#[cfg(not(target_os = "macos"))]
pub fn probe_nvidia() -> NvidiaProbe {
    let mut probe = NvidiaProbe::default();
    match nvidia_smi(&[
        "--query-gpu=name,memory.total,memory.free,driver_version",
        "--format=csv,noheader,nounits",
    ]) {
        // 命令不存在 = 没装 NVIDIA 驱动 = 确实没有 N 卡
        SmiOutcome::Missing => {
            probe.gpus = Some(Vec::new());
            return probe;
        }
        SmiOutcome::Failed => return probe,
        SmiOutcome::Output(text) => {
            let mut gpus = Vec::new();
            for line in text.lines() {
                let parts: Vec<&str> = line.split(',').map(|p| p.trim()).collect();
                if parts.len() < 3 || parts[0].is_empty() {
                    continue;
                }
                gpus.push(GpuInfo {
                    name: parts[0].to_string(),
                    total_mib: parts[1].parse().unwrap_or(0),
                    free_mib: parts[2].parse().unwrap_or(0),
                });
                if probe.driver_version.is_none() {
                    probe.driver_version = parts.get(3).map(|s| s.to_string()).filter(|s| !s.is_empty());
                }
            }
            probe.gpus = Some(gpus);
        }
    }
    if let SmiOutcome::Output(full) = nvidia_smi(&[]) {
        probe.driver_cuda = parse_driver_cuda(&full);
    }
    probe
}

/// `nvidia-smi` 头部形如 `| NVIDIA-SMI 560.94    Driver Version: 560.94    CUDA Version: 12.6 |`
#[cfg(not(target_os = "macos"))]
fn parse_driver_cuda(text: &str) -> Option<String> {
    let rest = text.split("CUDA Version:").nth(1)?;
    let version = rest
        .trim_start()
        .split(|c: char| !(c.is_ascii_digit() || c == '.'))
        .next()?;
    if version.is_empty() {
        None
    } else {
        Some(version.to_string())
    }
}

/// 与 `get_env_status` 保持一致的 venv 候选顺序。
pub fn venv_roots(state: &AppState) -> Vec<PathBuf> {
    vec![
        state.project_root.join(".venv"),
        state.project_root.join("venv"),
        state.data_dir.join("venv"),
    ]
}

/// 已就绪的应用级 venv（以 `pyvenv.cfg` 为准）。
pub fn installed_venv(state: &AppState) -> Option<PathBuf> {
    venv_roots(state)
        .into_iter()
        .find(|p| p.join("pyvenv.cfg").exists())
}

/// site-packages 位置：macOS/Linux 是 `lib/python3.X/`，Windows 是 `Lib/site-packages/`。
pub fn site_packages_dirs(venv: &Path) -> Vec<PathBuf> {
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
pub fn dist_version(venv: &Path, package: &str) -> Option<String> {
    let prefix = format!("{package}-");
    for dir in site_packages_dirs(venv) {
        let Ok(entries) = fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            let Some(rest) = name.strip_prefix(prefix.as_str()) else {
                continue;
            };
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

/// 版本号里的本地段能直接判定：`2.11.0+cu121` 有 CUDA，`2.11.0+cpu` 没有。
/// 没有本地段（PyPI 默认的 Windows 轮子）返回 None，交给 dll 探测。
pub fn cuda_from_version(version: &str) -> Option<bool> {
    let local = version.split_once('+').map(|(_, l)| l.to_ascii_lowercase())?;
    Some(local.starts_with("cu"))
}

/// 已装的 PyTorch 是否带 CUDA 后端。沿用本模块「不启动 Python 进程」的约定，
/// 只看安装痕迹：官方 CUDA 轮子的版本号带 `+cuXXX` 本地段，且把 cuDNN/CUPTI
/// 的 dll 铺在 `torch/lib` 下；PyPI 默认的 Windows 轮子两者皆无。
pub fn torch_has_cuda(venv: &Path) -> Option<bool> {
    let version = dist_version(venv, "torch")?;
    if let Some(cuda) = cuda_from_version(&version) {
        return Some(cuda);
    }
    let has_cuda_dll = site_packages_dirs(venv).iter().any(|site| {
        fs::read_dir(site.join("torch").join("lib"))
            .map(|entries| {
                entries.flatten().any(|e| {
                    let name = e.file_name().to_string_lossy().to_ascii_lowercase();
                    name.starts_with("cudnn") || name.starts_with("cublas64") || name.starts_with("cupti")
                })
            })
            .unwrap_or(false)
    });
    Some(has_cuda_dll)
}

/// 训练可用的显存档位；只有装了 CUDA 版 torch 才返回，避免「有卡但跑 CPU」时
/// 用显存推出 CPU 吃不下的大 batch。
pub fn cuda_training_vram(state: &AppState) -> Option<(u64, u64)> {
    let venv = installed_venv(state)?;
    if torch_has_cuda(&venv) != Some(true) {
        return None;
    }
    #[cfg(target_os = "macos")]
    {
        let _ = state;
        None
    }
    #[cfg(not(target_os = "macos"))]
    {
        let first = probe_nvidia().gpus?.into_iter().next()?;
        if first.total_mib == 0 {
            return None;
        }
        Some((first.total_mib, first.free_mib))
    }
}

#[cfg(test)]
mod tests {
    use super::cuda_from_version;

    #[test]
    fn pytorch_cuda_wheels_are_recognised() {
        assert_eq!(cuda_from_version("2.11.0+cu121"), Some(true));
        assert_eq!(cuda_from_version("2.5.1+CU124"), Some(true));
        assert_eq!(cuda_from_version("2.11.0+cpu"), Some(false));
        // PyPI 默认的 Windows 轮子没有本地段，需要落到 dll 探测
        assert_eq!(cuda_from_version("2.11.0"), None);
    }
}
