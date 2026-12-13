//! 媒体探测：只读元数据，不改动任何文件。

use crate::ffmpeg::Ffmpeg;
use anyhow::{anyhow, Result};
use serde::{Deserialize, Serialize};
use std::path::Path;

/// 一路音轨的基本参数。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AudioInfo {
    pub codec: String,
    pub sample_rate: u32,
    pub channels: u32,
}

/// 媒体文件的结构化元数据。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MediaInfo {
    /// 时长（秒）。容器缺时长信息时为 None。
    pub duration_secs: Option<f64>,
    /// 是否含视频轨——决定导出时走「回封」还是「纯音频」。
    pub has_video: bool,
    pub video_codec: Option<String>,
    pub audio: Option<AudioInfo>,
}

impl MediaInfo {
    pub fn has_audio(&self) -> bool {
        self.audio.is_some()
    }
}

/// 探测媒体文件。
///
/// 用 `ffmpeg -i` 而非 ffprobe：伴生包里只分发 ffmpeg 一个二进制，
/// 多带一个 ffprobe 会让安装包和校验都翻倍。
pub fn probe(ffmpeg: &Ffmpeg, path: &Path) -> Result<MediaInfo> {
    // `-i` 单独使用时 ffmpeg 必然以非零退出（因为没有输出目标），
    // 所以这里不能走 run()，需要自己容忍退出码、只看 stderr。
    let output = std::process::Command::new(ffmpeg.bin())
        .arg("-hide_banner")
        .arg("-i")
        .arg(path)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::piped())
        .output()
        .map_err(|e| anyhow!("无法执行 ffmpeg 探测 {}：{}", path.display(), e))?;
    let stderr = String::from_utf8_lossy(&output.stderr);
    parse_media_info(&stderr).ok_or_else(|| {
        anyhow!(
            "无法解析媒体信息：{}（{}）",
            path.display(),
            stderr.lines().last().unwrap_or("")
        )
    })
}

/// 从 `ffmpeg -i` 的 stderr 中解析元数据。
///
/// 抽取出来单独测试：真实媒体难构造，但这段文本格式非常稳定。
pub fn parse_media_info(stderr: &str) -> Option<MediaInfo> {
    let duration_secs = parse_duration(stderr);
    let mut has_video = false;
    let mut video_codec = None;
    let mut audio = None;

    for line in stderr.lines() {
        let trimmed = line.trim();
        if !trimmed.starts_with("Stream #") {
            continue;
        }
        // 形如：Stream #0:1: Audio: aac (LC), 44100 Hz, stereo, fltp, 128 kb/s
        if trimmed.contains(": Video: ") && !has_video {
            has_video = true;
            video_codec = trimmed
                .split(": Video: ")
                .nth(1)
                .and_then(|rest| rest.split([' ', ',']).next())
                .map(|s| s.to_string());
        } else if trimmed.contains(": Audio: ") && audio.is_none() {
            let rest = trimmed.split(": Audio: ").nth(1).unwrap_or("");
            let codec = rest
                .split([' ', ','])
                .next()
                .unwrap_or("unknown")
                .to_string();
            let sample_rate = rest
                .split(',')
                .find_map(|part| part.trim().strip_suffix(" Hz"))
                .and_then(|n| n.trim().parse::<u32>().ok())
                .unwrap_or(0);
            let channels = match () {
                _ if rest.contains("stereo") => 2,
                _ if rest.contains("mono") => 1,
                _ => rest
                    .split(',')
                    .find_map(|part| part.trim().strip_suffix(" channels"))
                    .and_then(|n| n.trim().parse::<u32>().ok())
                    .unwrap_or(0),
            };
            audio = Some(AudioInfo {
                codec,
                sample_rate,
                channels,
            });
        }
    }

    // 只有视频没有音频也算有效探测结果：调用方据此提示「该文件没有音轨」，
    // 而不是笼统地报一个解析失败。
    if duration_secs.is_none() && !has_video && audio.is_none() {
        return None;
    }
    Some(MediaInfo {
        duration_secs,
        has_video,
        video_codec,
        audio,
    })
}

/// 解析 `Duration: 00:12:22.35, start: ...`。
fn parse_duration(stderr: &str) -> Option<f64> {
    let line = stderr.lines().find(|l| l.trim_start().starts_with("Duration:"))?;
    let value = line.split("Duration:").nth(1)?.trim();
    let stamp = value.split(',').next()?.trim();
    if stamp.starts_with('N') || stamp.is_empty() {
        // `Duration: N/A`：直播流或不完整文件
        return None;
    }
    let mut parts = stamp.split(':');
    let hours: f64 = parts.next()?.parse().ok()?;
    let minutes: f64 = parts.next()?.parse().ok()?;
    let seconds: f64 = parts.next()?.parse().ok()?;
    Some(hours * 3600.0 + minutes * 60.0 + seconds)
}

#[cfg(test)]
mod tests {
    use super::*;

    const VIDEO_WITH_AUDIO: &str = r#"Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'ep01.mp4':
  Metadata:
    major_brand     : isom
  Duration: 00:12:22.35, start: 0.000000, bitrate: 1520 kb/s
  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709), 1920x1080, 30 fps, 30 tbr, 15360 tbn
  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706D), 48000 Hz, stereo, fltp, 192 kb/s
"#;

    const AUDIO_ONLY: &str = r#"Input #0, wav, from 'vocal.wav':
  Duration: 00:03:02.50, bitrate: 1536 kb/s
  Stream #0:0: Audio: pcm_s16le ([1][0][0][0] / 0x0001), 40000 Hz, mono, s16, 1280 kb/s
"#;

    const NO_DURATION: &str = r#"Input #0, wav, from 'broken.wav':
  Duration: N/A, bitrate: N/A
  Stream #0:0: Audio: pcm_s16le, 44100 Hz, stereo
"#;

    #[test]
    fn parses_video_with_audio() {
        let info = parse_media_info(VIDEO_WITH_AUDIO).unwrap();
        assert_eq!(info.duration_secs, Some(742.35));
        assert!(info.has_video);
        assert_eq!(info.video_codec.as_deref(), Some("h264"));
        let audio = info.audio.unwrap();
        assert_eq!(audio.codec, "aac");
        assert_eq!(audio.sample_rate, 48000);
        assert_eq!(audio.channels, 2);
    }

    #[test]
    fn parses_audio_only_mono_40k() {
        let info = parse_media_info(AUDIO_ONLY).unwrap();
        assert!(!info.has_video);
        assert_eq!(info.duration_secs, Some(182.5));
        let audio = info.audio.unwrap();
        assert_eq!(audio.sample_rate, 40000);
        assert_eq!(audio.channels, 1);
    }

    #[test]
    fn missing_duration_still_returns_info() {
        let info = parse_media_info(NO_DURATION).unwrap();
        assert_eq!(info.duration_secs, None);
        assert_eq!(info.audio.unwrap().channels, 2);
    }

    #[test]
    fn garbage_returns_none() {
        assert!(parse_media_info("nothing useful here").is_none());
    }
}
