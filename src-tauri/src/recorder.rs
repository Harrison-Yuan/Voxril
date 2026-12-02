//! 训练素材录音：设备枚举 + cpal 采集 + WAV 落盘 + 实时电平。
//!
//! 训练预处理只吃「一个装满音频的文件夹」，因此这里不做切片、不做格式转换：
//! 按设备原生采样率写成单声道 32-bit float WAV，由 Python 侧统一重采样。
//!
//! 采集流必须留在创建它的线程上（`cpal::Stream` 不保证 Send），所以
//! `start` 会起一个控制线程持有 stream，命令侧只拿 stop 通道与结果通道。

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{SampleFormat, Stream, StreamConfig};
use hound::{SampleFormat as WavSampleFormat, WavSpec, WavWriter};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, Sender};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

/// 实时电平事件名：前端用来画音量条与削顶红灯。
pub const LEVEL_EVENT: &str = "recording-level";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingDevice {
    pub name: String,
    pub is_default: bool,
    pub channels: u16,
    pub sample_rate: u32,
    /// 虚拟声卡（BlackHole / Loopback 等）不适合当训练素材来源
    pub is_virtual: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TakeStats {
    pub path: String,
    pub duration_ms: u64,
    pub peak: f32,
    pub clipping_ratio: f32,
    pub rms_dbfs: f32,
    pub sample_rate: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingLevel {
    pub peak: f32,
    pub rms_dbfs: f32,
    pub clipping: bool,
    pub seconds: f32,
}

pub struct RecordingHandle {
    pub stop_tx: Sender<()>,
    pub result_rx: tokio::sync::oneshot::Receiver<Result<TakeStats, String>>,
    pub path: PathBuf,
}

pub struct StartOutcome {
    pub handle: RecordingHandle,
    pub dir: PathBuf,
    pub path: PathBuf,
}

fn is_virtual_device(name: &str) -> bool {
    let lower = name.to_lowercase();
    [
        "blackhole",
        "soundflower",
        "loopback",
        "wavtap",
        "virtual",
        "总线",
    ]
    .iter()
    .any(|k| lower.contains(k))
}

/// 列出可用输入设备；拿不到默认配置的设备也保留，采样率记为 0。
pub fn list_devices() -> Result<Vec<RecordingDevice>, String> {
    let host = cpal::default_host();
    let default_name = host.default_input_device().and_then(|d| d.name().ok());
    let devices = host.input_devices().map_err(|e| e.to_string())?;

    let mut out = Vec::new();
    for device in devices {
        let Ok(name) = device.name() else { continue };
        let (channels, sample_rate) = match device.default_input_config() {
            Ok(cfg) => (cfg.channels(), cfg.sample_rate().0),
            Err(_) => (0, 0),
        };
        out.push(RecordingDevice {
            is_default: Some(&name) == default_name.as_ref(),
            is_virtual: is_virtual_device(&name),
            name,
            channels,
            sample_rate,
        });
    }
    Ok(out)
}

fn resolve_device(host: &cpal::Host, name: &str) -> Result<cpal::Device, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return host
            .default_input_device()
            .ok_or_else(|| "没有可用的麦克风".to_string());
    }
    let devices = host.input_devices().map_err(|e| e.to_string())?;
    for device in devices {
        if device.name().ok().as_deref() == Some(trimmed) {
            return Ok(device);
        }
    }
    Err(format!("找不到输入设备：{}", trimmed))
}

/// 录音文件名只允许字母、数字与 `-_.`，且必须以 `.wav` 结尾。
pub fn safe_file_name(raw: &str) -> Result<String, String> {
    let name = raw.trim();
    if name.is_empty() || name.len() > 128 {
        return Err("录音文件名不合法".to_string());
    }
    let lower = name.to_ascii_lowercase();
    if !lower.ends_with(".wav") {
        return Err("录音文件必须是 .wav".to_string());
    }
    let stem = &name[..name.len() - 4];
    if stem.is_empty()
        || !stem
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
    {
        return Err("录音文件名只能包含字母、数字、-、_、.".to_string());
    }
    Ok(name.to_string())
}

/// 把采集样本汇总成质检指标。抽成纯函数，便于单测。
pub fn take_stats(
    path: &Path,
    frames: u64,
    peak: f32,
    sum_sq: f64,
    clipped: u64,
    sample_rate: u32,
) -> TakeStats {
    let duration_ms = if sample_rate > 0 {
        frames.saturating_mul(1000) / sample_rate as u64
    } else {
        0
    };
    let rms = if frames > 0 {
        (sum_sq / frames as f64).sqrt() as f32
    } else {
        0.0
    };
    let rms_dbfs = if rms > 1e-9 {
        (20.0 * rms.log10()).max(-120.0)
    } else {
        -120.0
    };
    let clipping_ratio = if frames > 0 {
        clipped as f32 / frames as f32
    } else {
        0.0
    };
    TakeStats {
        path: path.to_string_lossy().to_string(),
        duration_ms,
        peak,
        clipping_ratio,
        rms_dbfs,
        sample_rate,
    }
}

fn build_typed_stream<T, F>(
    device: &cpal::Device,
    config: &StreamConfig,
    chunk_tx: Sender<Vec<f32>>,
    app: AppHandle,
    sample_rate: u32,
    convert: F,
) -> Result<Stream, String>
where
    T: cpal::SizedSample,
    F: Fn(T) -> f32 + Send + 'static,
{
    let channels = config.channels as usize;
    let mut frames_written: u64 = 0;
    let mut last_emit = Instant::now();

    device
        .build_input_stream(
            config,
            move |data: &[T], _: &cpal::InputCallbackInfo| {
                if channels == 0 || data.is_empty() {
                    return;
                }
                let frames = data.len() / channels;
                if frames == 0 {
                    return;
                }

                let mut mono = Vec::with_capacity(frames);
                let mut peak = 0.0f32;
                let mut sum_sq = 0.0f64;
                for frame in 0..frames {
                    let mut sum = 0.0f32;
                    for ch in 0..channels {
                        sum += convert(data[frame * channels + ch]);
                    }
                    let sample = sum / channels as f32;
                    peak = peak.max(sample.abs());
                    sum_sq += (sample as f64) * (sample as f64);
                    mono.push(sample);
                }
                frames_written += frames as u64;

                // 写盘线程负责最终统计；这里失败一般意味着磁盘满
                let _ = chunk_tx.send(mono);

                if last_emit.elapsed() >= Duration::from_millis(50) {
                    last_emit = Instant::now();
                    let rms = (sum_sq / frames as f64).sqrt() as f32;
                    let rms_dbfs = if rms > 1e-9 {
                        (20.0 * rms.log10()).max(-120.0)
                    } else {
                        -120.0
                    };
                    let _ = app.emit(
                        LEVEL_EVENT,
                        RecordingLevel {
                            peak,
                            rms_dbfs,
                            clipping: peak >= 0.999,
                            seconds: frames_written as f32 / sample_rate.max(1) as f32,
                        },
                    );
                }
            },
            |err| eprintln!("[录音] 输入流错误: {}", err),
            None,
        )
        .map_err(|e| e.to_string())
}

fn build_stream(
    device: &cpal::Device,
    config: &StreamConfig,
    sample_format: SampleFormat,
    chunk_tx: Sender<Vec<f32>>,
    app: AppHandle,
    sample_rate: u32,
) -> Result<Stream, String> {
    match sample_format {
        SampleFormat::F32 => {
            build_typed_stream::<f32, _>(device, config, chunk_tx, app, sample_rate, |s| s)
        }
        SampleFormat::I16 => build_typed_stream::<i16, _>(
            device,
            config,
            chunk_tx,
            app,
            sample_rate,
            |s| s as f32 / 32768.0,
        ),
        SampleFormat::U16 => build_typed_stream::<u16, _>(
            device,
            config,
            chunk_tx,
            app,
            sample_rate,
            |s| (s as f32 - 32768.0) / 32768.0,
        ),
        other => Err(format!("暂不支持该设备的采样格式：{:?}", other)),
    }
}

/// 开始一次录音。返回时采集流已确认启动，错误会在这一步直接抛出。
pub fn start(
    dir: &Path,
    device_name: &str,
    file_name: &str,
    app: AppHandle,
) -> Result<StartOutcome, String> {
    let file_name = safe_file_name(file_name)?;
    fs::create_dir_all(dir).map_err(|e| format!("创建录音目录失败：{}", e))?;
    let path = dir.join(&file_name);
    // 同名文件只可能来自上一次异常中断；覆盖它，别让用户卡在「已存在」上
    if path.exists() {
        let _ = fs::remove_file(&path);
    }

    let host = cpal::default_host();
    let device = resolve_device(&host, device_name)?;
    let supported = device
        .default_input_config()
        .map_err(|e| format!("读取麦克风配置失败：{}", e))?;
    let sample_rate = supported.sample_rate().0;
    let channels = supported.channels();
    let sample_format = supported.sample_format();
    let config = StreamConfig {
        channels,
        sample_rate: cpal::SampleRate(sample_rate),
        buffer_size: cpal::BufferSize::Default,
    };

    let (chunk_tx, chunk_rx): (Sender<Vec<f32>>, Receiver<Vec<f32>>) = mpsc::channel();
    let (stop_tx, stop_rx) = mpsc::channel::<()>();
    let (result_tx, result_rx) = tokio::sync::oneshot::channel();
    let (ready_tx, ready_rx) = mpsc::sync_channel::<Result<(), String>>(1);

    let write_path = path.clone();
    let writer = std::thread::Builder::new()
        .name("voxril-recorder-writer".into())
        .spawn(move || -> Result<TakeStats, String> {
            let spec = WavSpec {
                channels: 1,
                sample_rate,
                bits_per_sample: 16,
                sample_format: WavSampleFormat::Int,
            };
            let mut writer =
                WavWriter::create(&write_path, spec).map_err(|e| format!("创建 WAV 失败：{}", e))?;
            let mut frames: u64 = 0;
            let mut peak = 0.0f32;
            let mut sum_sq = 0.0f64;
            let mut clipped: u64 = 0;

            for chunk in chunk_rx {
                for sample in &chunk {
                    let abs = sample.abs();
                    if abs > peak {
                        peak = abs;
                    }
                    sum_sq += (*sample as f64) * (*sample as f64);
                    if abs >= 0.999 {
                        clipped += 1;
                    }
                    // 训练只需要 16-bit；float 只会让文件大两倍
                    let quantized = (sample.clamp(-1.0, 1.0) * i16::MAX as f32) as i16;
                    writer
                        .write_sample(quantized)
                        .map_err(|e| format!("写入 WAV 失败：{}", e))?;
                }
                frames += chunk.len() as u64;
            }

            writer.finalize().map_err(|e| format!("收尾 WAV 失败：{}", e))?;
            if frames == 0 {
                return Err("没有采集到音频数据".to_string());
            }
            Ok(take_stats(
                &write_path,
                frames,
                peak,
                sum_sq,
                clipped,
                sample_rate,
            ))
        })
        .map_err(|e| format!("启动录音写盘线程失败：{}", e))?;

    let control_app = app.clone();
    let cleanup_path = path.clone();
    std::thread::Builder::new()
        .name("voxril-recorder-stream".into())
        .spawn(move || {
            let started = build_stream(
                &device,
                &config,
                sample_format,
                chunk_tx,
                control_app,
                sample_rate,
            )
            .and_then(|stream| {
                stream
                    .play()
                    .map_err(|e| format!("启动采集失败：{}", e))?;
                let _ = ready_tx.send(Ok(()));
                // 阻塞到命令侧要求停止；这期间 stream 必须留在这个线程
                let _ = stop_rx.recv();
                drop(stream);
                Ok(())
            });

            // 无论启动成功还是失败，都要关闭写盘通道并回收写盘线程
            let write_result = writer
                .join()
                .map_err(|_| "录音写盘线程异常退出".to_string())
                .and_then(|r| r);

            let outcome = match (started, write_result) {
                (Err(e), _) => Err(e),
                (_, Err(e)) => Err(e),
                (Ok(()), Ok(stats)) => Ok(stats),
            };
            // 失败时清理空文件；放到写盘线程结束之后，Windows 上才能删掉
            if outcome.is_err() {
                let _ = fs::remove_file(&cleanup_path);
            }
            let _ = result_tx.send(outcome);
        })
        .map_err(|e| format!("启动录音线程失败：{}", e))?;

    // 等采集流确认启动；失败时清掉可能已建的空文件
    match ready_rx.recv_timeout(Duration::from_secs(8)) {
        Ok(Ok(())) => Ok(StartOutcome {
            handle: RecordingHandle {
                stop_tx,
                result_rx,
                path: path.clone(),
            },
            dir: dir.to_path_buf(),
            path,
        }),
        Ok(Err(e)) => {
            let _ = stop_tx.send(());
            Err(e)
        }
        Err(_) => {
            let _ = stop_tx.send(());
            Err("启动录音超时，请检查麦克风是否被其它程序占用".to_string())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn safe_file_name_accepts_takes_and_rejects_paths() {
        assert_eq!(safe_file_name("take-01.wav").unwrap(), "take-01.wav");
        assert!(safe_file_name("").is_err());
        assert!(safe_file_name("a.mp3").is_err());
        assert!(safe_file_name("../a.wav").is_err());
        assert!(safe_file_name("a/b.wav").is_err());
        assert!(safe_file_name("中文.wav").is_err());
    }

    #[test]
    fn take_stats_reports_duration_and_clipping() {
        let path = Path::new("/tmp/take.wav");
        // 1 秒 48k 采样，前半幅值 0.5，后半满幅
        let frames = 48_000u64;
        let sum_sq = 24_000f64 * 0.25 + 24_000f64 * 1.0;
        let stats = take_stats(path, frames, 1.0, sum_sq, 24_000, 48_000);
        assert_eq!(stats.duration_ms, 1000);
        assert!((stats.clipping_ratio - 0.5).abs() < 1e-6);
        assert_eq!(stats.sample_rate, 48_000);
        assert!(stats.rms_dbfs > -10.0 && stats.rms_dbfs < 0.0);
    }

    #[test]
    fn take_stats_handles_empty_audio() {
        let stats = take_stats(Path::new("/tmp/empty.wav"), 0, 0.0, 0.0, 0, 48_000);
        assert_eq!(stats.duration_ms, 0);
        assert_eq!(stats.rms_dbfs, -120.0);
        assert_eq!(stats.clipping_ratio, 0.0);
    }
}
