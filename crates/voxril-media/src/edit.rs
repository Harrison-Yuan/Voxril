//! 剪辑原语：提取音轨、精确裁剪、回封视频、时长校正。
//!
//! 时长校正是配音产品最容易翻车的地方：RVC 输出与输入不严格等长（分块边界、
//! 重采样），逐段拼回时间轴会累积漂移，几分钟后音画全错位。所以每一段在进入
//! 时间轴之前都要显式对齐到 `end - start`。

use crate::ffmpeg::Ffmpeg;
use anyhow::Result;
use std::path::Path;

/// 提取音轨为 PCM wav：配音链路后续要做分离/转换，用无损格式避免二次压缩。
pub fn extract_audio(
    ffmpeg: &Ffmpeg,
    input: &Path,
    output: &Path,
    sample_rate: Option<u32>,
) -> Result<()> {
    if let Some(parent) = output.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let mut args: Vec<String> = vec![
        "-y".into(),
        "-i".into(),
        input.to_string_lossy().into_owned(),
        "-vn".into(),
        "-acodec".into(),
        "pcm_s16le".into(),
    ];
    if let Some(sr) = sample_rate {
        args.push("-ar".into());
        args.push(sr.to_string());
    }
    args.push(output.to_string_lossy().into_owned());
    ffmpeg.run(&args)?;
    Ok(())
}

/// 精确裁剪一段音频。
///
/// `-ss` 放在 `-i` 之后：定位更慢但按解码后时间轴精确切，边界误差在毫秒级。
/// 对配音这种「必须对得上时间轴」的场景，不能为了速度用关键帧近似。
pub fn cut_audio(
    ffmpeg: &Ffmpeg,
    input: &Path,
    start: f64,
    end: f64,
    output: &Path,
) -> Result<()> {
    if let Some(parent) = output.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let args: Vec<String> = vec![
        "-y".into(),
        "-i".into(),
        input.to_string_lossy().into_owned(),
        "-ss".into(),
        format!("{start:.3}"),
        "-to".into(),
        format!("{end:.3}"),
        "-acodec".into(),
        "pcm_s16le".into(),
        output.to_string_lossy().into_owned(),
    ];
    ffmpeg.run(&args)?;
    Ok(())
}

/// 用新音轨替换视频里的音频，视频流直接复制（不重编码、秒级、无损）。
///
/// `apad` + `-shortest`：音频比视频短时补静音，以视频长度收尾，
/// 否则播放器会在音轨结束处停住，成片看起来像被截断。
pub fn remux_with_audio(
    ffmpeg: &Ffmpeg,
    video: &Path,
    audio: &Path,
    output: &Path,
) -> Result<()> {
    if let Some(parent) = output.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let args: Vec<String> = vec![
        "-y".into(),
        "-i".into(),
        video.to_string_lossy().into_owned(),
        "-i".into(),
        audio.to_string_lossy().into_owned(),
        "-map".into(),
        "0:v:0".into(),
        "-map".into(),
        "1:a:0".into(),
        "-c:v".into(),
        "copy".into(),
        "-c:a".into(),
        "aac".into(),
        "-b:a".into(),
        "192k".into(),
        "-af".into(),
        "apad".into(),
        "-shortest".into(),
        output.to_string_lossy().into_owned(),
    ];
    ffmpeg.run(&args)?;
    Ok(())
}

/// 是否需要用 `atempo` 压缩，而不是硬截断。
///
/// 只在「长了但不多」时变速：超过 25% 的压缩会把语速拉得明显不自然，
/// 宁可截断保自然度。这个阈值是主观可调的，集中在一个常量里便于后续调优。
const MAX_TEMPO_RATIO: f64 = 1.25;

/// 生成时长校正的音频 filter；无需校正时返回 None。
///
/// 纯函数，便于把边界条件直接写成测试，不必构造真实音频。
pub fn duration_fix_filter(actual: f64, target: f64) -> Option<String> {
    if target <= 0.0 || actual <= 0.0 {
        return None;
    }
    let diff = target - actual;
    if diff.abs() <= 0.03 {
        return None;
    }
    if diff > 0.0 {
        // 偏短：补静音到目标长度
        return Some(format!("apad=whole_dur={target:.3}"));
    }
    let ratio = actual / target;
    if ratio <= MAX_TEMPO_RATIO {
        // 偏长但幅度小：轻微加速
        Some(format!("atempo={ratio:.4}"))
    } else {
        // 偏长太多：截断，避免语速失真
        Some(format!("atrim=0:{target:.3}"))
    }
}

/// 把一段音频校正到目标时长后写出。
pub fn fit_duration(
    ffmpeg: &Ffmpeg,
    input: &Path,
    target_secs: f64,
    output: &Path,
) -> Result<()> {
    if let Some(parent) = output.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let filter = duration_fix_filter(
        crate::probe::probe(ffmpeg, input)?
            .duration_secs
            .unwrap_or(target_secs),
        target_secs,
    );
    let mut args: Vec<String> = vec![
        "-y".into(),
        "-i".into(),
        input.to_string_lossy().into_owned(),
    ];
    if let Some(f) = filter {
        args.push("-af".into());
        args.push(f);
    }
    args.push("-acodec".into());
    args.push("pcm_s16le".into());
    args.push(output.to_string_lossy().into_owned());
    ffmpeg.run(&args)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn equal_duration_needs_no_fix() {
        assert!(duration_fix_filter(10.0, 10.0).is_none());
        // 30ms 以内视为一致：抖动来自容器时间基，不值得为它变速
        assert!(duration_fix_filter(10.02, 10.0).is_none());
    }

    #[test]
    fn short_audio_is_padded() {
        let f = duration_fix_filter(9.0, 10.0).unwrap();
        assert!(f.starts_with("apad=whole_dur="));
    }

    #[test]
    fn slightly_long_audio_uses_tempo() {
        let f = duration_fix_filter(11.0, 10.0).unwrap();
        assert!(f.starts_with("atempo="));
        assert!(!f.contains("atrim"));
    }

    #[test]
    fn much_longer_audio_is_trimmed_instead_of_speedup() {
        // 14s → 10s 需要 1.4 倍速，超过 1.25 阈值，改为截断保自然度
        let f = duration_fix_filter(14.0, 10.0).unwrap();
        assert!(f.starts_with("atrim=0:"));
    }

    #[test]
    fn invalid_inputs_are_ignored() {
        assert!(duration_fix_filter(0.0, 10.0).is_none());
        assert!(duration_fix_filter(10.0, 0.0).is_none());
    }
}
