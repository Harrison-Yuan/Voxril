//! 歌词字幕偏好：目前只有「每句最短停留时长」。
//!
//! 歌词切句完全由 LRC 时间戳驱动，而网易云的谱子经常密到一行只显示 0.3 秒
//! （副歌重复段、`[00:01.00][00:05.00]` 这类一行多时间戳），用户反馈
//! 「字幕太快，跟不上」。这个偏好给每句话加一个最短停留时间，落在
//! `app_settings` 表里；音频引擎侧只读一个原子全局，所以改完立刻生效，
//! 不需要重启也不用重新加载歌词。

use crate::database::Database;
use serde::{Deserialize, Serialize};

const SETTING_KEY: &str = "lyrics_settings";

/// 0 = 不做最小停留，完全跟随 LRC 时间戳（旧行为）
pub const MIN_HOLD_FLOOR_MS: u64 = 0;
/// 上限 4 秒：再大字幕就会明显落后于演唱，不如直接调 0
pub const MIN_HOLD_CEIL_MS: u64 = 4000;
/// 默认 1.2 秒：够读完一句常见歌词，又不至于在密集段落明显滞后
pub const DEFAULT_MIN_HOLD_MS: u64 = 1200;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LyricsSettings {
    /// 每句歌词至少停留多少毫秒
    #[serde(default = "default_min_hold")]
    pub min_line_hold_ms: u64,
}

fn default_min_hold() -> u64 {
    DEFAULT_MIN_HOLD_MS
}

impl Default for LyricsSettings {
    fn default() -> Self {
        Self {
            min_line_hold_ms: DEFAULT_MIN_HOLD_MS,
        }
    }
}

impl LyricsSettings {
    pub async fn load(db: &Database) -> Self {
        match db.get_setting(SETTING_KEY).await {
            Ok(Some(raw)) => serde_json::from_str::<Self>(&raw).unwrap_or_default().normalized(),
            _ => Self::default(),
        }
    }

    pub async fn save(&self, db: &Database) -> Result<(), String> {
        let normalized = self.normalized();
        let raw = serde_json::to_string(&normalized)
            .map_err(|e| format!("序列化歌词设置失败: {}", e))?;
        db.set_setting(SETTING_KEY.to_string(), raw)
            .await
            .map_err(|e| format!("保存歌词设置失败: {}", e))
    }

    /// 越界值夹回可用区间，前端拿到的就是实际生效值
    pub fn normalized(&self) -> Self {
        Self {
            min_line_hold_ms: self.min_line_hold_ms.clamp(MIN_HOLD_FLOOR_MS, MIN_HOLD_CEIL_MS),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamps_out_of_range() {
        assert_eq!(
            LyricsSettings { min_line_hold_ms: 99_000 }.normalized().min_line_hold_ms,
            MIN_HOLD_CEIL_MS
        );
        assert_eq!(LyricsSettings { min_line_hold_ms: 800 }.normalized().min_line_hold_ms, 800);
    }

    #[test]
    fn missing_or_broken_payload_falls_back_to_default() {
        let s: LyricsSettings = serde_json::from_str("{}").unwrap();
        assert_eq!(s.min_line_hold_ms, DEFAULT_MIN_HOLD_MS);
        assert_eq!(LyricsSettings::default(), s);
    }

    /// 老版本库里没有这条记录，反序列化到一半的 JSON 也不能 panic
    #[test]
    fn unknown_fields_are_ignored() {
        let s: LyricsSettings = serde_json::from_str(r#"{"min_line_hold_ms":600,"font":"x"}"#).unwrap();
        assert_eq!(s.min_line_hold_ms, 600);
    }
}
