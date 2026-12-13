//! 字幕（SRT）导入：把字幕时间轴直接变成配音段落。
//!
//! 出海短剧团队手上通常已经有 SRT，导入即可得到精确的分段边界与台词，
//! 完全不需要 ASR。这是低成本切段的首选路径，静音切分作为没有字幕时的兜底。

use crate::project::{Segment, SegmentStatus};
use anyhow::{bail, Result};

/// 一条字幕。
#[derive(Debug, Clone, PartialEq)]
pub struct SubtitleCue {
    pub index: u32,
    pub start: f64,
    pub end: f64,
    pub text: String,
}

/// 解析 SRT 文本。
///
/// 容错策略：单条字幕坏了就跳过，不让整份文件失败——用户从各种渠道拿到的
/// SRT 质量参差（BOM、Windows 换行、缺序号、时间用点号），能用的部分先导入，
/// 比整份拒绝有用得多。
pub fn parse_srt(content: &str) -> Vec<SubtitleCue> {
    // 去 BOM，统一换行
    let content = content.trim_start_matches('\u{feff}').replace("\r\n", "\n");
    // 空行分块；但文本内部可能有多行，所以按「空行后紧跟序号」切分
    let blocks: Vec<&str> = content.split("\n\n").collect();

    let mut cues = Vec::new();
    for block in blocks {
        let mut lines = block.lines().filter(|l| !l.trim().is_empty());
        let Some(first) = lines.next() else { continue };
        // 序号行可缺失：第一行直接是时间轴时也能解析
        let (index, timing_line) = if first.contains("-->") {
            (0, first)
        } else {
            (first.trim().parse::<u32>().unwrap_or(0), match lines.next() {
                Some(l) => l,
                None => continue,
            })
        };
        let Some((start, end)) = parse_timing(timing_line) else {
            continue;
        };
        let text = lines.collect::<Vec<_>>().join("\n").trim().to_string();
        cues.push(SubtitleCue {
            index,
            start,
            end,
            text,
        });
    }
    cues
}

/// 解析 `00:00:12,400 --> 00:00:15,820`（毫秒分隔符兼容 `,` 与 `.`）。
fn parse_timing(line: &str) -> Option<(f64, f64)> {
    // 有些 SRT 会在箭头后附带坐标（`X1:0 X2:640 ...`），先裁掉
    let timing = line.split("-->").collect::<Vec<_>>();
    if timing.len() != 2 {
        return None;
    }
    let start = parse_timestamp(timing[0].trim())?;
    let end_part = timing[1].trim().split_whitespace().next()?;
    let end = parse_timestamp(end_part)?;
    (end > start).then_some((start, end))
}

fn parse_timestamp(stamp: &str) -> Option<f64> {
    let normalized = stamp.replace(',', ".");
    let mut parts = normalized.split(':');
    let hours: f64 = parts.next()?.trim().parse().ok()?;
    let minutes: f64 = parts.next()?.trim().parse().ok()?;
    let seconds: f64 = parts.next()?.trim().parse().ok()?;
    Some(hours * 3600.0 + minutes * 60.0 + seconds)
}

/// 字幕 → 配音段落（尚未绑定角色）。
pub fn cues_to_segments(cues: &[SubtitleCue]) -> Vec<Segment> {
    cues.iter()
        .enumerate()
        .map(|(i, cue)| Segment {
            id: format!("s{:02}", i + 1),
            start: cue.start,
            end: cue.end,
            voice_id: None,
            text: cue.text.clone(),
            status: SegmentStatus::Pending,
            output: None,
            duration_fix: None,
        })
        .collect()
}

/// 一步到位：读取 SRT 文本并转成段落；一条都解析不出来时报错。
pub fn import_srt(content: &str) -> Result<Vec<Segment>> {
    let cues = parse_srt(content);
    if cues.is_empty() {
        bail!("没有解析到任何字幕条目");
    }
    Ok(cues_to_segments(&cues))
}

#[cfg(test)]
mod tests {
    use super::*;

    const STANDARD: &str = "1\n00:00:12,400 --> 00:00:15,820\n你好，我是女主角。\n\n2\n00:00:16,100 --> 00:00:18,000\n这是第二句台词。\n";

    #[test]
    fn parses_standard_srt() {
        let cues = parse_srt(STANDARD);
        assert_eq!(cues.len(), 2);
        assert_eq!(cues[0].index, 1);
        assert!((cues[0].start - 12.4).abs() < 1e-6);
        assert!((cues[0].end - 15.82).abs() < 1e-6);
        assert_eq!(cues[0].text, "你好，我是女主角。");
        assert_eq!(cues[1].text, "这是第二句台词。");
    }

    #[test]
    fn handles_crlf_and_bom() {
        let with_bom = format!("\u{feff}{}", STANDARD.replace('\n', "\r\n"));
        let cues = parse_srt(&with_bom);
        assert_eq!(cues.len(), 2);
        assert_eq!(cues[0].text, "你好，我是女主角。");
    }

    #[test]
    fn handles_dot_millis_and_multiline_text() {
        let content = "1\n00:00:01.000 --> 00:00:02.500\n第一行\n第二行\n";
        let cues = parse_srt(content);
        assert_eq!(cues.len(), 1);
        assert_eq!(cues[0].text, "第一行\n第二行");
    }

    #[test]
    fn skips_broken_block_but_keeps_others() {
        let content = "1\nnot a timing line\n坏块\n\n2\n00:00:03,000 --> 00:00:04,000\n好块\n";
        let cues = parse_srt(content);
        assert_eq!(cues.len(), 1);
        assert_eq!(cues[0].text, "好块");
    }

    #[test]
    fn converts_to_numbered_segments() {
        let cues = parse_srt(STANDARD);
        let segs = cues_to_segments(&cues);
        assert_eq!(segs[0].id, "s01");
        assert_eq!(segs[1].id, "s02");
        assert!(segs.iter().all(|s| s.voice_id.is_none()));
        assert_eq!(segs[1].text, "这是第二句台词。");
    }

    #[test]
    fn empty_content_errors() {
        assert!(import_srt("").is_err());
        assert!(import_srt("完全不是字幕").is_err());
    }
}
