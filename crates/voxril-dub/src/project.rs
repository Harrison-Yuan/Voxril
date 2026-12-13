//! 配音项目的领域模型与持久化。

use anyhow::{bail, Context, Result};
use chrono::Local;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

/// 项目文件名，固定放在项目目录根部。
pub const PROJECT_FILE: &str = "project.json";

/// 源媒体。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SourceMedia {
    /// 源文件路径（绝对路径或相对工作区根，由调用方约定）。
    pub path: String,
    /// 是否含视频轨：决定导出走「回封视频」还是「纯音频」。
    pub has_video: bool,
    /// 时长（秒）。时间轴上的所有边界都以此为准，越界会被校验拦下。
    pub duration_secs: f64,
    pub sample_rate: u32,
}

/// 分离出的干声与伴奏。可为空：尚未分离，或源本身是纯人声。
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Stems {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vocal: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instrumental: Option<String>,
}

/// 角色 → 音色的绑定。
///
/// 用本地模型文件路径而不是模型名：配音项目要能跨机器打开，
/// 模型名依赖 `models/` 的当前内容，路径至少能在同机迁移时复用。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct VoiceBinding {
    /// 项目内唯一 id（`v1`、`v2`…），供段落引用。
    pub id: String,
    /// 角色名，展示用（如「女主」「旁白」）。
    pub label: String,
    pub model: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub index: Option<String>,
    #[serde(default)]
    pub transpose: i32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SegmentStatus {
    Pending,
    Running,
    Done,
    Failed,
    /// 上游变化（换音色、改边界）导致已有产物过期。
    Stale,
}

impl Default for SegmentStatus {
    fn default() -> Self {
        Self::Pending
    }
}

/// 时间轴上的一个段落（一次发声）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Segment {
    pub id: String,
    pub start: f64,
    pub end: f64,
    /// 绑定的角色音色；未绑定为 None（可先切段后分配）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub voice_id: Option<String>,
    /// 台词文本。可从字幕导入，也可留空——配音本身不依赖文本。
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub status: SegmentStatus,
    /// 该段换声后的音频文件（相对项目目录）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output: Option<String>,
    /// 时长校正方式（`apad=…` / `atempo=…` / `atrim=…`），便于复现与排查漂移。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_fix: Option<String>,
}

impl Segment {
    pub fn duration(&self) -> f64 {
        (self.end - self.start).max(0.0)
    }
}

/// 一个配音项目。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DubProject {
    pub version: u32,
    pub id: String,
    pub created_at: i64,
    pub source: SourceMedia,
    #[serde(default)]
    pub stems: Stems,
    #[serde(default)]
    pub voices: Vec<VoiceBinding>,
    #[serde(default)]
    pub segments: Vec<Segment>,
}

impl DubProject {
    /// 当前 schema 版本。改变字段语义时递增，老项目读入后按需迁移。
    pub const SCHEMA_VERSION: u32 = 1;

    pub fn new(id: impl Into<String>, source: SourceMedia) -> Self {
        Self {
            version: Self::SCHEMA_VERSION,
            id: id.into(),
            created_at: Local::now().timestamp(),
            source,
            stems: Stems::default(),
            voices: Vec::new(),
            segments: Vec::new(),
        }
    }

    /// 结构校验。返回第一个问题，而不是收集所有问题：
    /// 调用方是「保存前把关」，一次只报一条足够，也能避免刷屏。
    pub fn validate(&self) -> Result<()> {
        if self.source.duration_secs <= 0.0 {
            bail!("源媒体时长非法：{}", self.source.duration_secs);
        }
        for voice in &self.voices {
            if voice.id.trim().is_empty() {
                bail!("存在 id 为空的角色");
            }
        }
        let voice_ids: Vec<&str> = self.voices.iter().map(|v| v.id.as_str()).collect();
        let mut prev_end = 0.0_f64;
        for seg in &self.segments {
            if seg.end <= seg.start {
                bail!("段落 {} 的结束时间不大于开始时间", seg.id);
            }
            if seg.start < 0.0 || seg.end > self.source.duration_secs + 0.5 {
                bail!(
                    "段落 {} 超出媒体范围（{:.3}–{:.3}，总长 {:.3}）",
                    seg.id,
                    seg.start,
                    seg.end,
                    self.source.duration_secs
                );
            }
            // 段落按时间轴顺序排列，且不重叠：重叠会让回填时两段音频叠加
            if seg.start < prev_end - 0.001 {
                bail!("段落 {} 与前一个段落时间重叠", seg.id);
            }
            prev_end = seg.end;
            if let Some(voice_id) = &seg.voice_id {
                if !voice_ids.contains(&voice_id.as_str()) {
                    bail!("段落 {} 引用了不存在的角色 {}", seg.id, voice_id);
                }
            }
        }
        Ok(())
    }

    /// 未绑定音色的段落数量——导出前的常见阻塞项。
    pub fn unbound_segment_count(&self) -> usize {
        self.segments.iter().filter(|s| s.voice_id.is_none()).count()
    }

    pub fn segment(&self, id: &str) -> Option<&Segment> {
        self.segments.iter().find(|s| s.id == id)
    }

    pub fn segment_mut(&mut self, id: &str) -> Option<&mut Segment> {
        self.segments.iter_mut().find(|s| s.id == id)
    }

    /// 按时间排序并重排 id（`s01`、`s02`…）。
    ///
    /// 切段、导入字幕、手动改边界之后统一调用，保证 id 与时间顺序一致，
    /// 否则日志和返工定位会错位。
    pub fn normalize(&mut self) {
        self.segments.sort_by(|a, b| {
            a.start
                .partial_cmp(&b.start)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        for (i, seg) in self.segments.iter_mut().enumerate() {
            seg.id = format!("s{:02}", i + 1);
        }
    }
}

/// 读写：先写临时文件再 rename，避免中途崩溃留下半截 JSON。
pub fn read_project(path: &Path) -> Result<DubProject> {
    let content = fs::read_to_string(path)
        .with_context(|| format!("读取配音项目失败: {}", path.display()))?;
    let project: DubProject = serde_json::from_str(&content)
        .with_context(|| format!("解析配音项目失败: {}", path.display()))?;
    if project.version > DubProject::SCHEMA_VERSION {
        bail!(
            "项目由更新版本创建（v{} > v{}），请升级应用",
            project.version,
            DubProject::SCHEMA_VERSION
        );
    }
    Ok(project)
}

pub fn write_project(path: &Path, project: &DubProject) -> Result<()> {
    project.validate()?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .with_context(|| format!("创建项目目录失败: {}", parent.display()))?;
    }
    let json = serde_json::to_string_pretty(project)?;
    let tmp: PathBuf = path.with_extension("json.tmp");
    fs::write(&tmp, json)
        .with_context(|| format!("写入临时文件失败: {}", tmp.display()))?;
    fs::rename(&tmp, path)
        .with_context(|| format!("替换项目文件失败: {}", path.display()))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn source() -> SourceMedia {
        SourceMedia {
            path: "/media/ep01.mp4".into(),
            has_video: true,
            duration_secs: 60.0,
            sample_rate: 48000,
        }
    }

    fn seg(id: &str, start: f64, end: f64, voice: Option<&str>) -> Segment {
        Segment {
            id: id.into(),
            start,
            end,
            voice_id: voice.map(|v| v.into()),
            text: String::new(),
            status: SegmentStatus::Pending,
            output: None,
            duration_fix: None,
        }
    }

    fn project_with_segments(segments: Vec<Segment>) -> DubProject {
        let mut p = DubProject::new("dub_1", source());
        p.voices.push(VoiceBinding {
            id: "v1".into(),
            label: "女主".into(),
            model: "/models/a.pth".into(),
            index: None,
            transpose: 0,
        });
        p.segments = segments;
        p
    }

    #[test]
    fn valid_project_passes() {
        let p = project_with_segments(vec![seg("s01", 1.0, 3.0, Some("v1")), seg("s02", 4.0, 6.0, None)]);
        assert!(p.validate().is_ok());
        assert_eq!(p.unbound_segment_count(), 1);
    }

    #[test]
    fn overlapping_segments_are_rejected() {
        let p = project_with_segments(vec![seg("s01", 1.0, 5.0, None), seg("s02", 4.0, 6.0, None)]);
        let err = p.validate().unwrap_err().to_string();
        assert!(err.contains("重叠"), "{err}");
    }

    #[test]
    fn out_of_range_segment_is_rejected() {
        let p = project_with_segments(vec![seg("s01", 1.0, 99.0, None)]);
        let err = p.validate().unwrap_err().to_string();
        assert!(err.contains("超出媒体范围"), "{err}");
    }

    #[test]
    fn unknown_voice_reference_is_rejected() {
        let p = project_with_segments(vec![seg("s01", 1.0, 2.0, Some("v9"))]);
        let err = p.validate().unwrap_err().to_string();
        assert!(err.contains("不存在的角色"), "{err}");
    }

    #[test]
    fn normalize_sorts_and_renumbers() {
        let mut p = project_with_segments(vec![seg("x", 5.0, 6.0, None), seg("y", 1.0, 2.0, None)]);
        p.normalize();
        assert_eq!(p.segments[0].id, "s01");
        assert_eq!(p.segments[0].start, 1.0);
        assert_eq!(p.segments[1].id, "s02");
    }

    #[test]
    fn project_roundtrip_without_tmp_leftover() {
        let dir = std::env::temp_dir().join(format!("voxril-dub-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join(PROJECT_FILE);
        let p = project_with_segments(vec![seg("s01", 1.0, 2.0, Some("v1"))]);
        write_project(&path, &p).unwrap();
        assert_eq!(read_project(&path).unwrap(), p);
        assert!(!path.with_extension("json.tmp").exists());
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn write_rejects_invalid_project() {
        let dir = std::env::temp_dir().join(format!("voxril-dub-bad-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join(PROJECT_FILE);
        let bad = project_with_segments(vec![seg("s01", 5.0, 5.0, None)]);
        assert!(write_project(&path, &bad).is_err());
        assert!(!path.exists());
        fs::remove_dir_all(&dir).ok();
    }
}
