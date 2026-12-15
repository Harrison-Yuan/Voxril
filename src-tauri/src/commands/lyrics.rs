use crate::state::AppState;
use tauri::State;
use voxril_core::lyrics_settings::LyricsSettings;

#[tauri::command]
pub async fn get_lyrics_settings(state: State<'_, AppState>) -> Result<LyricsSettings, String> {
    Ok(LyricsSettings::load(&state.db).await)
}

/// 保存并立刻生效：歌词线程每帧读 `LYRICS_MIN_HOLD_MS`，
/// 所以唱歌中途拖动滑块就能看到字幕节奏变化，不用重新加载歌词。
/// 返回实际生效值（越界会被夹回可用区间），界面直接采用它回填滑块。
#[tauri::command]
pub async fn set_lyrics_settings(
    settings: LyricsSettings,
    state: State<'_, AppState>,
) -> Result<LyricsSettings, String> {
    let normalized = settings.normalized();
    normalized.save(&state.db).await?;
    crate::audio_engine::accompaniment::LYRICS_MIN_HOLD_MS
        .store(normalized.min_line_hold_ms, std::sync::atomic::Ordering::Relaxed);
    Ok(normalized)
}
