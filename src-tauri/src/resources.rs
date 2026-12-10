//! 机器资源探测 + 「资源 → 任务参数」映射。
//!
//! 目的：全自动决定分离、转换、训练的内存敏感参数。既要让大机器吃满带宽
//! （长分段、大 batch、多 worker），也要保证小机器不进深度 swap、不 OOM。
//!
//! 设计约束：
//! - 决策全部集中在本文件，Python 侧只消费结果（通过 `VOXRIL_*` 环境变量），
//!   避免像历史上那样把线程数、分段长度分散硬编码在四处。
//! - 只使用「当前可用内存」而不是「总内存」：总内存 64GB 但已开满浏览器的机器，
//!   和 16GB 空闲的机器，应该拿到不同的参数。
//! - 每一次决策都写 info 日志，纯自动策略必须可追溯，否则用户报「慢/崩」时无从下手。

use serde::Serialize;

/// 单次任务的内存安全系数。留给系统、其他 App 和内核缓存的余量。
/// 0.65 的取值依据：macOS 内存压力下压缩器会吃掉空闲页，按 1.0 预算必然触发 swap。
const MEM_SAFETY_RATIO: f64 = 0.65;

/// RVC v2 40k fp32 转换：每 1 秒分段长度对应的峰值内存成本（MB）。
///
/// 由 40000×2ch×4B≈320KB/s 的波形，加上 STFT / feats / 插值等中间张量反推。
/// 取偏保守的 32（宁可分段短一点）：分段长度直接决定会不会进 swap，
/// 而这条链路上还没有 OOM 自动降档重试，先把上限收紧。
const CONVERT_MB_PER_SEC: u64 = 32;

/// RVC v2 训练：每 +1 batch_size 的显存/统一内存成本（MB，fp32、含梯度与激活）。
/// 同样取保守值，宁可少开一档也不要训练中途 OOM 丢掉整个批次进度。
const TRAIN_MB_PER_BATCH: u64 = 1400;

#[derive(Debug, Clone, Serialize)]
pub struct SystemStats {
    /// 物理内存总量（MB）
    pub total_mem_mb: u64,
    /// 当前可安全使用的内存（MB）：free + inactive + purgeable 口径
    pub avail_mem_mb: u64,
    /// 逻辑核心数（QoS 感知的可用并行度）
    pub cpu_cores: usize,
    /// 1 分钟负载；Windows 下为 None
    pub load_avg_1m: Option<f64>,
}

/// 分离任务（audio-separator / MDXC-RoFormer）参数
#[derive(Debug, Clone, Serialize)]
pub struct SeparationPlan {
    /// 相对模型自带 dim_t 的**缩放百分比**，取值 1..=100（100 = 用模型默认，50 = 减半）。
    ///
    /// 只允许 ≤100：放大 dim_t 会让 step 仍按默认 overlap 走、块间重叠做冗余前向，
    /// 实测比默认慢 76%，是纯负收益（见 `separation()` 的实测表）。
    /// 下发比例而非绝对值，因为 Rust 侧只知道内存、不知道当前模型自带的 dim_t
    /// （BS-RoFormer 317 是 801，MelBand 系各不相同）。
    pub dim_t_scale_pct: u32,
    pub threads: usize,
    pub budget_mb: u64,
}

/// 离线转换（RVC 推理）分段参数
#[derive(Debug, Clone, Serialize)]
pub struct ConversionPlan {
    pub x_pad: u32,
    pub x_query: u32,
    pub x_center: u32,
    pub x_max: u32,
    pub threads: usize,
    pub budget_mb: u64,
}

/// 训练参数
#[derive(Debug, Clone, Serialize)]
pub struct TrainingPlan {
    pub batch_size: i32,
    pub num_workers: i32,
    pub cache_data_in_gpu: bool,
    pub threads: usize,
    pub budget_mb: u64,
}

impl SystemStats {
    /// 某类任务可支配的内存预算（MB）。
    ///
    /// `reserved_mb` 是调用方已经知道的固定占用（例如直播已加载的 ONNX 会话），
    /// 没有就传 0。这里只保留一个极小的地板（256MB）防止除零式误判——预算必须
    /// 反映真实情况，各任务自己的参数下限由 `conversion` / `training` 的档位决定，
    /// 否则小机器会拿到一个虚高的预算，进而开出会撑爆内存的分段。
    pub fn budget_mb(&self, reserved_mb: u64) -> u64 {
        let usable = self.avail_mem_mb.saturating_sub(reserved_mb);
        ((usable as f64 * MEM_SAFETY_RATIO) as u64).max(256)
    }

    /// 分离：只保留在 audio-separator 0.44.2 上**真正生效**的旋钮，且方向只能「调小」。
    ///
    /// 0.44.2 的 RoFormer 分支里（separator/architectures/mdxc_separator.py）：
    ///   chunk_size = stft_hop_length × (inference.dim_t - 1)
    ///   step       = min(overlap_秒 × sample_rate, chunk_size)   ← overlap 单位是「秒」
    /// batch_size 在该分支里根本没被使用（源码注释明说收益可忽略）；实测也证实
    /// 每块的固定开销只占墙钟 3.5%（60s 素材、8 块、全程进程 CPU 仅 1.4s），
    /// 所以**加线程/加核数对分离速度无效**——瓶颈是 MPS 上的串行前向本身。
    ///
    /// 唯一有效的旋钮是 dim_t，而且必须往小调。本机实测（30s 素材，MPS，autocast）：
    ///   dim_t  801 → 19.00s（1.58x 实时）
    ///   dim_t  601 → 16.09s（1.86x）
    ///   dim_t  401 → 15.40s（1.95x），与 801 输出的 SI-SDR 25.3dB
    ///   dim_t  301 → 13.35s（2.25x），21.2dB
    ///   dim_t  129 → 10.52s（2.85x），16.1dB
    /// 时间注意力是 O(dim_t²)，块数 ∝ 1/dim_t，所以总成本 ∝ dim_t——越小越快，
    /// 代价是每块看到的时间上下文变短（用质量换速度）。
    ///
    /// ⚠️ 绝不能超过模型默认值：dim_t=801 时 chunk 恰好等于默认 overlap=8 秒，一旦
    /// 放大到 1201（chunk=12s），step 仍被 clamp 成 8s → 相邻块重叠 1/3 做冗余前向，
    /// 实测 33.5s / 0.90x 实时，比默认**慢 76%**。放大分块是纯负收益。
    ///
    /// 因此这里只下发 ≤100 的比例：内存宽裕取 75%（约 601，保真优于 25dB），
    /// 内存紧张取 50%（约 401，既省峰值内存又更快）。Python 侧会同步把 overlap
    /// 抬到 chunk 长度，保证 step==chunk_size、任何档位都不产生重叠冗余。
    pub fn separation(&self) -> SeparationPlan {
        let budget = self.budget_mb(0);
        let dim_t_scale_pct = if budget >= 4096 { 75 } else { 50 };
        let plan = SeparationPlan {
            dim_t_scale_pct,
            threads: self.interactive_threads(),
            budget_mb: budget,
        };
        log::info!(
            "[RESOURCE] 分离参数 dim_t 取模型默认的 {}% threads={} (可用 {}MB / 总 {}MB → 预算 {}MB；\
             注：分离瓶颈是 MPS 串行前向，线程数不影响关键路径)",
            plan.dim_t_scale_pct,
            plan.threads,
            self.avail_mem_mb,
            self.total_mem_mb,
            budget
        );
        plan
    }

    /// 转换：分段长度决定「接缝数量 ↔ 内存峰值」的折中。
    ///
    /// 小机器沿用历史上 MPS 的 10 秒保守值；大机器可以把分段拉到 30 秒以上，
    /// 显著减少拼接点，同时减少逐段推理的 Python 侧固定开销。
    pub fn conversion(&self) -> ConversionPlan {
        let budget = self.budget_mb(0);
        let by_mem = (budget / CONVERT_MB_PER_SEC) as i64;
        // 分段的绝对上限按预算分档：内存紧张时长分段正是 OOM 的直接来源，此时即使
        // 按 MB/s 推算「放得下」也要压回保守值（历史上 MPS 固定 10 秒是实测安全的）。
        let mut cap: i64 = match budget {
            b if b < 1500 => 8,
            b if b < 4000 => 12,
            _ => 20,
        };
        // 负载高时再收紧：CPU 抢占会让长分段变成更长的墙钟时间
        if let Some(load) = self.load_avg_1m {
            if load > (self.cpu_cores as f64 * 1.5) {
                cap = cap.min(10);
            }
        }
        let x_center = by_mem.clamp(6, cap) as u32;
        let x_query = ((x_center / 2).clamp(4, 12)) as u32;
        let plan = ConversionPlan {
            x_pad: if budget < 2048 { 1 } else { 2 },
            x_query,
            x_center,
            x_max: x_center + 3,
            threads: self.interactive_threads(),
            budget_mb: budget,
        };
        log::info!(
            "[RESOURCE] 转换分段 x_pad={} x_query={} x_center={} x_max={} threads={} (预算 {}MB)",
            plan.x_pad,
            plan.x_query,
            plan.x_center,
            plan.x_max,
            plan.threads,
            budget
        );
        plan
    }

    /// 训练：batch_size 与是否把数据集常驻，按「实际会用的设备」决定。
    ///
    /// 传了 `gpu_vram_mb`（调用方确认已装 CUDA 版 torch 且检测到 N 卡）时按显存
    /// 定档，参考 RVC 官方建议：4G→2、6G→4、8G→6、12G 及以上→8（上限 8 防止
    /// batch 过大反而拖慢收敛）；否则仍按内存预算算 CPU 档位。
    ///
    /// `dataset_mb` 为训练集目录体积（音频原文件）。缓存进设备后特征张量通常
    /// 是原文件的数倍（44.1k 立体声 float32 vs 压缩音频），所以留 4 倍余量。
    pub fn training(&self, dataset_mb: u64, gpu_vram_mb: Option<(u64, u64)>) -> TrainingPlan {
        let budget = self.budget_mb(0);
        // 显存档位预留 2GB 给 CUDA context / cuDNN workspace 与桌面显示
        let batch_size = match gpu_vram_mb {
            Some((total, _)) => ((total / 1024).saturating_sub(2)).clamp(1, 8) as i32,
            None => (budget / TRAIN_MB_PER_BATCH).clamp(1, 8) as i32,
        };
        let num_workers = if self.avail_mem_mb < 2048 {
            0
        } else {
            // Windows 的 DataLoader worker 走 spawn，每个都要重新 import torch，
            // 内存与启动开销明显高于 macOS 的 fork；上限压到 2，避免 CPU 训练
            // 在小内存机器上被 worker 副本拖到换页。
            let cap = if cfg!(target_os = "windows") { 2 } else { 4 };
            (self.cpu_cores / 4).clamp(1, cap) as i32
        };
        let cache_data_in_gpu = match gpu_vram_mb {
            Some((total, _)) => {
                total >= 8192 && dataset_mb.saturating_mul(4) <= total.saturating_sub(2048)
            }
            None => budget >= 8192 && dataset_mb.saturating_mul(4) <= budget,
        };
        let plan = TrainingPlan {
            batch_size,
            num_workers,
            cache_data_in_gpu,
            // 训练是后台任务（nice=10），线程给少一点，把核让给交互与系统
            threads: self.background_threads(),
            budget_mb: budget,
        };
        log::info!(
            "[RESOURCE] 训练参数 batch_size={} num_workers={} cache={} threads={} (设备显存 {:?}MB, 训练集 {}MB, 内存预算 {}MB)",
            plan.batch_size,
            plan.num_workers,
            plan.cache_data_in_gpu,
            plan.threads,
            gpu_vram_mb.map(|(total, _)| total),
            dataset_mb,
            budget
        );
        plan
    }

    /// 交互任务（分离/转换）：既不快到抢爆内存，也不慢到用户等半分钟。
    fn interactive_threads(&self) -> usize {
        self.cpu_cores.div_ceil(2).clamp(2, 6)
    }

    /// 后台任务（训练/索引）：让路优先。
    fn background_threads(&self) -> usize {
        self.cpu_cores.div_ceil(4).clamp(1, 4)
    }

    /// BLAS / OMP / torch 线程预算。前台任务偏吞吐，后台任务偏让路。
    pub fn native_threads(&self, foreground: bool) -> usize {
        if foreground {
            self.interactive_threads()
        } else {
            self.background_threads()
        }
    }

    /// 注入 Python 子进程的环境变量。
    ///
    /// Python 侧（configs/config.py、infer/modules/vocal_sep_mps.py）读到就用，
    /// 读不到就退回各自的内置分档——保证直接跑脚本（不经 Tauri）依然可用。
    pub fn to_env(&self, native_threads: usize) -> Vec<(String, String)> {
        let sep = self.separation();
        let conv = self.conversion();
        vec![
            ("VOXRIL_TOTAL_MEM_MB".into(), self.total_mem_mb.to_string()),
            ("VOXRIL_AVAIL_MEM_MB".into(), self.avail_mem_mb.to_string()),
            ("VOXRIL_CPU_CORES".into(), self.cpu_cores.to_string()),
            ("VOXRIL_MEM_BUDGET_MB".into(), sep.budget_mb.to_string()),
            ("VOXRIL_SEP_DIM_T_SCALE".into(), sep.dim_t_scale_pct.to_string()),
            ("VOXRIL_INFER_X_PAD".into(), conv.x_pad.to_string()),
            ("VOXRIL_INFER_X_QUERY".into(), conv.x_query.to_string()),
            ("VOXRIL_INFER_X_CENTER".into(), conv.x_center.to_string()),
            ("VOXRIL_INFER_X_MAX".into(), conv.x_max.to_string()),
            ("VOXRIL_NATIVE_THREADS".into(), native_threads.to_string()),
        ]
    }
}

/// 探测当前机器资源。任何单项探测失败都不应阻断任务，取保守默认值即可。
///
/// 带 3 秒 TTL 缓存：同一个任务里通常要连算几份决策（训练既要 batch_size，
/// 又要通用 env），每次都重新 fork vm_stat 既慢又会把决策日志刷屏。
/// TTL 足够短，跨任务之间仍然是实时值。
pub fn probe() -> SystemStats {
    static CACHE: std::sync::OnceLock<std::sync::Mutex<Option<(std::time::Instant, SystemStats)>>> =
        std::sync::OnceLock::new();
    const TTL: std::time::Duration = std::time::Duration::from_secs(3);

    let cache = CACHE.get_or_init(|| std::sync::Mutex::new(None));
    if let Ok(guard) = cache.lock() {
        if let Some((at, stats)) = guard.as_ref() {
            if at.elapsed() < TTL {
                return stats.clone();
            }
        }
    }
    let stats = probe_fresh();
    if let Ok(mut guard) = cache.lock() {
        *guard = Some((std::time::Instant::now(), stats.clone()));
    }
    stats
}

fn probe_fresh() -> SystemStats {
    let (total_mem_mb, avail_mem_mb) = probe_memory_mb();
    let cpu_cores = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(2);
    let stats = SystemStats {
        total_mem_mb,
        avail_mem_mb,
        cpu_cores,
        load_avg_1m: probe_load_avg(),
    };
    log::info!(
        "[RESOURCE] 机器资源：总内存 {}MB，可用 {}MB，逻辑核心 {}，1 分钟负载 {:?}",
        stats.total_mem_mb,
        stats.avail_mem_mb,
        stats.cpu_cores,
        stats.load_avg_1m
    );
    stats
}

/// 目录下音频文件的总体积（MB）。
///
/// 只统计音频扩展名：训练目录下还有权重、日志、索引文件，把它们算进「数据集常驻」
/// 的预算会让缓存永远开不了。目录不存在时返回 0，调用方按「未知」保守处理。
pub fn audio_size_mb(path: &std::path::Path) -> u64 {
    const AUDIO_EXT: [&str; 7] = ["wav", "flac", "mp3", "ogg", "m4a", "aac", "opus"];
    if !path.exists() {
        return 0;
    }
    let mut bytes = 0u64;
    for entry in walkdir::WalkDir::new(path).into_iter().flatten() {
        if !entry.file_type().is_file() {
            continue;
        }
        let is_audio = entry
            .path()
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| AUDIO_EXT.contains(&e.to_ascii_lowercase().as_str()))
            .unwrap_or(false);
        if is_audio {
            bytes += entry.metadata().map(|m| m.len()).unwrap_or(0);
        }
    }
    bytes / (1024 * 1024)
}

// ── macOS ────────────────────────────────────────────────────────────────

#[cfg(target_os = "macos")]
fn probe_memory_mb() -> (u64, u64) {
    // 总量：sysctl hw.memsize（比 host_statistics 稳定，且不受压缩器口径影响）
    // hw.memsize 的单位是字节，这里必须换算成 MB
    let total = sysctl_u64("hw.memsize").unwrap_or(8 * 1024 * 1024 * 1024) / (1024 * 1024);
    let total = total.max(1024);
    // 可用量：vm_stat 的 free + inactive + purgeable
    //
    // 页大小必须从 vm_stat 自己的表头读：Apple Silicon 是 16384，Intel mac 是 4096。
    // 历史上这里写死 16384，会把 Intel 机器的可用内存高估 4 倍，从而放行必炸的任务。
    let avail = vm_stat_avail_mb().unwrap_or_else(|| (total as f64 * 0.35) as u64);
    (total, avail)
}

#[cfg(target_os = "macos")]
fn vm_stat_avail_mb() -> Option<u64> {
    let output = std::process::Command::new("/usr/bin/vm_stat").output().ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let re = regex::Regex::new(r"page size of (\d+) bytes").ok()?;
    let page_bytes = re
        .captures(&text)
        .and_then(|c| c.get(1))
        .and_then(|m| m.as_str().parse::<u64>().ok())
        .filter(|n| *n > 0)?;
    let pages = |label: &str| -> u64 {
        regex::Regex::new(&format!(r"{}:\s+(\d+)", label))
            .ok()
            .and_then(|re| re.captures(&text))
            .and_then(|c| c.get(1))
            .and_then(|m| m.as_str().parse::<u64>().ok())
            .unwrap_or(0)
    };
    let free = pages("Pages free") + pages("Pages inactive") + pages("Pages purgeable");
    Some(free * page_bytes / (1024 * 1024))
}

#[cfg(target_os = "macos")]
fn probe_load_avg() -> Option<f64> {
    let mut loads = [0f64; 3];
    if unsafe { libc::getloadavg(loads.as_mut_ptr(), 1) } == 1 {
        Some(loads[0])
    } else {
        None
    }
}

#[cfg(target_os = "macos")]
fn sysctl_u64(name: &str) -> Option<u64> {
    use std::ffi::CString;
    let c_name = CString::new(name).ok()?;
    let mut value: u64 = 0;
    let mut len = std::mem::size_of::<u64>();
    let ret = unsafe {
        libc::sysctlbyname(
            c_name.as_ptr(),
            &mut value as *mut u64 as *mut libc::c_void,
            &mut len,
            std::ptr::null_mut(),
            0,
        )
    };
    if ret == 0 {
        Some(value)
    } else {
        None
    }
}

// ── Windows ──────────────────────────────────────────────────────────────

#[cfg(target_os = "windows")]
fn probe_memory_mb() -> (u64, u64) {
    use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    let mut status: MEMORYSTATUSEX = unsafe { std::mem::zeroed() };
    status.dwLength = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
    let ok = unsafe { GlobalMemoryStatusEx(&mut status) };
    if ok != 0 {
        (
            status.ullTotalPhys / (1024 * 1024),
            status.ullAvailPhys / (1024 * 1024),
        )
    } else {
        (8 * 1024, 3 * 1024)
    }
}

#[cfg(target_os = "windows")]
fn probe_load_avg() -> Option<f64> {
    // Windows 没有 getloadavg 等价物；本轮不参与决策，内存预算已足够。
    None
}

// ── 其他平台（Linux 开发机）───────────────────────────────────────────────

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn probe_memory_mb() -> (u64, u64) {
    let read = |path: &str, key: &str| -> Option<u64> {
        let text = std::fs::read_to_string(path).ok()?;
        text.lines().find_map(|line| {
            let mut it = line.split_whitespace();
            (it.next() == Some(key)).then(|| it.next()?.trim_end_matches("kB").parse::<u64>().ok())?
        })
    };
    let total = read("/proc/meminfo", "MemTotal:").unwrap_or(8 * 1024 * 1024) / 1024;
    let avail = read("/proc/meminfo", "MemAvailable:").unwrap_or(total / 3);
    (total, avail)
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn probe_load_avg() -> Option<f64> {
    std::fs::read_to_string("/proc/loadavg")
        .ok()
        .and_then(|s| s.split_whitespace().next().and_then(|v| v.parse::<f64>().ok()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stats(total: u64, avail: u64, cores: usize, load: Option<f64>) -> SystemStats {
        SystemStats {
            total_mem_mb: total,
            avail_mem_mb: avail,
            cpu_cores: cores,
            load_avg_1m: load,
        }
    }

    #[test]
    fn small_machine_stays_conservative() {
        // 16GB 机器只剩 1.4GB：下调分块、短分段，batch=1 且不缓存数据集
        let s = stats(16 * 1024, 1400, 8, None);
        let sep = s.separation();
        assert_eq!(
            sep.dim_t_scale_pct, 50,
            "内存紧张时应缩短分块：既压峰值内存又更快（实测 401 档 1.95x）"
        );
        assert_eq!(s.training(600, None).batch_size, 1);
        assert!(
            s.conversion().x_center <= 10,
            "内存紧张时不能给出长分段：{}",
            s.conversion().x_center
        );
        // 预算有最小地板，不会被压成 0
        assert!(sep.budget_mb >= 256);
    }

    #[test]
    fn big_machine_uses_more_memory() {
        let s = stats(64 * 1024, 40 * 1024, 16, Some(2.0));
        let sep = s.separation();
        let conv = s.conversion();
        // 内存宽裕也只缩短到 75%，绝不放大（放大实测慢 76%）
        assert_eq!(sep.dim_t_scale_pct, 75);
        assert!(sep.budget_mb >= 4096);
        assert!(
            conv.x_center >= 16,
            "大机器应该用更长的分段：{}",
            conv.x_center
        );
        assert!(s.training(500, None).batch_size >= 8);
        assert!(s.training(500, None).cache_data_in_gpu);
    }

    #[test]
    fn loaded_machine_caps_segment_length() {
        let idle = stats(64 * 1024, 40 * 1024, 16, Some(1.0));
        let busy = stats(64 * 1024, 40 * 1024, 16, Some(30.0));
        assert!(busy.conversion().x_center < idle.conversion().x_center);
    }

    #[test]
    fn dataset_too_big_disables_cache() {
        let s = stats(32 * 1024, 20 * 1024, 10, None);
        // 预算充足但训练集过大（4 倍余量装不下）→ 不缓存
        assert!(!s.training(20 * 1024, None).cache_data_in_gpu);
        assert!(s.training(300, None).cache_data_in_gpu);
    }

    #[test]
    fn gpu_vram_uses_rvc_tiers() {
        let s = stats(16 * 1024, 1400, 8, None);
        // 显存档位对齐 RVC 官方建议：4G→2、6G→4、8G→6、12G 及以上→8
        assert_eq!(s.training(600, Some((4096, 3000))).batch_size, 2);
        assert_eq!(s.training(600, Some((6144, 5000))).batch_size, 4);
        assert_eq!(s.training(600, Some((8192, 7000))).batch_size, 6);
        assert_eq!(s.training(600, Some((12288, 11000))).batch_size, 8);
        assert_eq!(s.training(600, Some((24576, 23000))).batch_size, 8);
        // 6G 不缓存数据集；8G 且数据集不大才缓存
        assert!(!s.training(600, Some((6144, 5000))).cache_data_in_gpu);
        assert!(s.training(600, Some((8192, 7000))).cache_data_in_gpu);
    }

    #[test]
    fn separation_never_enlarges_dim_t() {
        // 无论内存多充裕，dim_t 比例都必须 ≤100：放大分块会让 step 仍按默认 overlap
        // 走、块间重叠做冗余前向，实测比默认慢 76%。
        for (total, avail) in [(8 * 1024u64, 1024u64), (32 * 1024, 8 * 1024), (128 * 1024, 110 * 1024)] {
            let s = stats(total, avail, 12, None);
            let pct = s.separation().dim_t_scale_pct;
            assert!(pct >= 1 && pct <= 100, "dim_t 比例越界：{pct}");
        }
    }

    #[test]
    fn threads_scale_with_cores_within_bounds() {
        let tiny = stats(8 * 1024, 2048, 2, None);
        assert_eq!(tiny.interactive_threads(), 2);
        let big = stats(128 * 1024, 90 * 1024, 24, None);
        assert_eq!(big.interactive_threads(), 6);
        assert_eq!(big.background_threads(), 4);
    }

    #[test]
    fn probe_returns_sane_values() {
        let s = probe();
        println!(
            "本机探测：总 {}MB / 可用 {}MB / 核心 {} / 负载 {:?} → 预算 {}MB",
            s.total_mem_mb,
            s.avail_mem_mb,
            s.cpu_cores,
            s.load_avg_1m,
            s.budget_mb(0)
        );
        println!("  分离：{:?}", s.separation());
        println!("  转换：{:?}", s.conversion());
        println!("  训练(1200MB 数据集)：{:?}", s.training(1200, None));
        assert!(s.total_mem_mb > 0);
        assert!(s.avail_mem_mb > 0);
        assert!(s.cpu_cores >= 1);
        assert!(s.avail_mem_mb <= s.total_mem_mb + 1024);
    }
}
