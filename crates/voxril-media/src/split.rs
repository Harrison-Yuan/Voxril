//! 静音切分：把长音频按停顿切成「台词级」片段。
//!
//! 这是配音产品的低成本切段方案：短剧、有声书、口播的对白之间天然有停顿，
//! 不需要 ASR 也能拿到可用的段落边界。用户随后可以手动增删、拖动边界。

use crate::ffmpeg::Ffmpeg;
use crate::probe;
use anyhow::Result;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::path::Path;

/// 一个时间区间（秒）。
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct TimeRange {
    pub start: f64,
    pub end: f64,
}

impl TimeRange {
    pub fn duration(&self) -> f64 {
        (self.end - self.start).max(0.0)
    }
}

/// 解析一个时间区间，越界的夹取到 `[0, total]`，`end <= start` 的直接丢弃。
///
/// 单独抽出来便于测试：silencedetect 的输出在边界（结尾无 silence_end、
/// 开头就是静音、浮点抖动导致 end 略小于 start）上有各种边角情况。
pub fn normalize(segments: Vec<TimeRange>, total: f64) -> Vec<TimeRange> {
    segments
        .into_iter()
        .filter_map(|s| {
            let start = s.start.max(0.0).min(total);
            let end = s.end.max(0.0).min(total);
            (end - start > 0.01).then_some(TimeRange { start, end })
        })
        .collect()
}

/// 解析 `silencedetect` 的 stderr 输出，得到静音区间。
pub fn parse_silence(stderr: &str) -> Vec<TimeRange> {
    let start_re = Regex::new(r"silence_start:\s*(-?[0-9.]+)").expect("静态正则");
    let end_re = Regex::new(r"silence_end:\s*(-?[0-9.]+)").expect("静态正则");

    let mut ranges = Vec::new();
    let mut pending_start: Option<f64> = None;
    // silencedetect 按行交替输出 start / end；同一行不会同时出现两者。
    for line in stderr.lines() {
        if let Some(c) = start_re.captures(line) {
            if let Ok(v) = c[1].parse::<f64>() {
                pending_start = Some(v.max(0.0));
            }
        } else if let Some(c) = end_re.captures(line) {
            if let (Some(start), Ok(end)) = (pending_start.take(), c[1].parse::<f64>()) {
                if end > start {
                    ranges.push(TimeRange { start, end });
                }
            }
        }
    }
    ranges
}

/// 静音区间 → 有声区间（即候选台词段）。
pub fn invert_silence(silence: &[TimeRange], total: f64) -> Vec<TimeRange> {
    let mut out = Vec::new();
    let mut cursor = 0.0_f64;
    for gap in silence {
        if gap.start > cursor {
            out.push(TimeRange {
                start: cursor,
                end: gap.start,
            });
        }
        cursor = cursor.max(gap.end);
    }
    if total > cursor {
        out.push(TimeRange {
            start: cursor,
            end: total,
        });
    }
    normalize(out, total)
}

/// 用 ffmpeg 探测静音并返回有声段。
///
/// `noise_db` 为静音阈值（相对满幅，取负值，如 -35），`min_silence_secs`
/// 为「短于这个长度的停顿不算切点」，默认建议 0.5：再小会把句内换气切成碎段。
pub fn split_by_silence(
    ffmpeg: &Ffmpeg,
    input: &Path,
    noise_db: f64,
    min_silence_secs: f64,
) -> Result<Vec<TimeRange>> {
    let info = probe::probe(ffmpeg, input)?;
    let total = info
        .duration_secs
        .ok_or_else(|| anyhow::anyhow!("无法确定时长，不能做静音切分：{}", input.display()))?;

    let args: Vec<String> = vec![
        "-hide_banner".into(),
        "-nostats".into(),
        "-i".into(),
        input.to_string_lossy().into_owned(),
        "-af".into(),
        format!("silencedetect=noise={noise_db}dB:d={min_silence_secs}"),
        "-f".into(),
        "null".into(),
        "-".into(),
    ];
    let stderr = ffmpeg.run(&args)?;
    let silence = parse_silence(&stderr);
    Ok(invert_silence(&silence, total))
}

#[cfg(test)]
mod tests {
    use super::*;

    const SILENCEDETECT_OUTPUT: &str = r#"[silencedetect @ 0x7f8] silence_start: 3.12
[silencedetect @ 0x7f8] silence_end: 4.55 | silence_duration: 1.43
[silencedetect @ 0x7f8] silence_start: 10.2
[silencedetect @ 0x7f8] silence_end: 11.9 | silence_duration: 1.7
[silencedetect @ 0x7f8] silence_start: 19.5
"#;

    #[test]
    fn parses_start_end_pairs() {
        let ranges = parse_silence(SILENCEDETECT_OUTPUT);
        assert_eq!(ranges.len(), 2);
        assert_eq!(ranges[0], TimeRange { start: 3.12, end: 4.55 });
        assert_eq!(ranges[1], TimeRange { start: 10.2, end: 11.9 });
        // 结尾只有 silence_start 没有 end：丢弃，不能猜一个终点
    }

    #[test]
    fn inverts_to_speech_segments() {
        let silence = vec![
            TimeRange { start: 3.0, end: 4.0 },
            TimeRange { start: 10.0, end: 11.0 },
        ];
        let speech = invert_silence(&silence, 20.0);
        assert_eq!(speech.len(), 3);
        assert_eq!(speech[0], TimeRange { start: 0.0, end: 3.0 });
        assert_eq!(speech[1], TimeRange { start: 4.0, end: 10.0 });
        assert_eq!(speech[2], TimeRange { start: 11.0, end: 20.0 });
    }

    #[test]
    fn leading_silence_produces_no_zero_length_segment() {
        let silence = vec![TimeRange { start: 0.0, end: 2.0 }];
        let speech = invert_silence(&silence, 5.0);
        assert_eq!(speech.len(), 1);
        assert_eq!(speech[0], TimeRange { start: 2.0, end: 5.0 });
    }

    #[test]
    fn all_silence_produces_nothing() {
        let silence = vec![TimeRange { start: 0.0, end: 5.0 }];
        assert!(invert_silence(&silence, 5.0).is_empty());
    }

    #[test]
    fn normalize_clamps_and_drops_empty() {
        let raw = vec![
            TimeRange { start: -1.0, end: 2.0 },
            TimeRange { start: 3.0, end: 3.0 },
            TimeRange { start: 8.0, end: 99.0 },
        ];
        let out = normalize(raw, 10.0);
        assert_eq!(out.len(), 2);
        assert_eq!(out[0], TimeRange { start: 0.0, end: 2.0 });
        assert_eq!(out[1], TimeRange { start: 8.0, end: 10.0 });
    }
}
