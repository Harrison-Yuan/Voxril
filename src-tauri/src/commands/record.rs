//! 训练素材录音命令：把用户念的句子录成 WAV，直接落到 `inputs/training/<声音名>/`。
//!
//! 目录解析只经过 `WorkspaceLayout`，文件名只允许安全字符；删除操作限定在
//! `inputs/training` 之下，避免误删用户其它文件。

use crate::recorder::{self, TakeStats};
use crate::state::AppState;
use crate::workspace_layout::{hardlink_or_copy, is_safe_component, WorkspaceLayout};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, State};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartRecordingResponse {
    pub dir: String,
    pub path: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingFile {
    pub name: String,
    /// 绝对路径：前端据此用 convertFileSrc 直接试听本段
    pub path: String,
    pub bytes: u64,
    /// 最后写入时间（毫秒），用于按录制顺序排列段落
    pub modified_at: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListRecordingsResponse {
    /// 录音落盘的绝对目录，由 WorkspaceLayout 解析，前端不自行拼路径
    pub dir: String,
    pub files: Vec<RecordingFile>,
}

#[tauri::command]
pub fn recording_devices() -> Result<Vec<recorder::RecordingDevice>, String> {
    recorder::list_devices()
}

#[tauri::command]
pub async fn recording_start(
    app: AppHandle,
    state: State<'_, AppState>,
    voice: String,
    device: String,
    file_name: String,
) -> Result<StartRecordingResponse, String> {
    let voice = voice.trim().to_string();
    if !is_safe_component(&voice) {
        return Err("声音名不合法：只能包含文字、数字、-、_".to_string());
    }

    let root = state.workspace_root.read().await.clone();
    let dir = WorkspaceLayout::new(&root).inputs_training_dir(&voice);

    // 实时演唱独占麦克风：先给出明确提示，而不是等 cpal 报设备错误
    if *state.live_singing_phase.read().await != crate::state::LivePhase::Idle {
        return Err("AI 直播唱歌正在使用麦克风，请先停止后再录音".to_string());
    }

    let mut slot = state.recording.lock().await;
    if slot.is_some() {
        return Err("已有录音正在进行，请先停止".to_string());
    }

    // 上次试录被强退时会留下 test-*.wav（3 秒环境噪声），别让它混进训练集
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if name.starts_with("test-")
                && path
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.eq_ignore_ascii_case("wav"))
                    .unwrap_or(false)
            {
                let _ = std::fs::remove_file(path);
            }
        }
    }

    let start_dir = dir.clone();
    let outcome = tauri::async_runtime::spawn_blocking(move || {
        recorder::start(&start_dir, &device, &file_name, app)
    })
    .await
    .map_err(|e| format!("录音任务异常：{}", e))??;

    let recorder::StartOutcome {
        handle,
        dir,
        path,
    } = outcome;
    *slot = Some(handle);

    Ok(StartRecordingResponse {
        dir: dir.to_string_lossy().to_string(),
        path: path.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub async fn recording_stop(state: State<'_, AppState>) -> Result<TakeStats, String> {
    let handle = state
        .recording
        .lock()
        .await
        .take()
        .ok_or_else(|| "没有正在进行的录音".to_string())?;
    let _ = handle.stop_tx.send(());
    match tokio::time::timeout(Duration::from_secs(10), handle.result_rx).await {
        Ok(Ok(result)) => result,
        Ok(Err(_)) => Err("录音线程异常结束".to_string()),
        Err(_) => Err("停止录音超时，请重试".to_string()),
    }
}

/// 放弃本次录音：停止并删除文件（试录环境检查也走这里）。
#[tauri::command]
pub async fn recording_cancel(state: State<'_, AppState>) -> Result<(), String> {
    let Some(handle) = state.recording.lock().await.take() else {
        return Ok(());
    };
    let path = handle.path.clone();
    let _ = handle.stop_tx.send(());
    let _ = tokio::time::timeout(Duration::from_secs(5), handle.result_rx).await;
    let _ = std::fs::remove_file(path);
    Ok(())
}

/// 删除一段已录好的音频（重录时用），只允许训练目录内的 .wav。
#[tauri::command]
pub async fn delete_recording(state: State<'_, AppState>, path: String) -> Result<(), String> {
    let root = state.workspace_root.read().await.clone();
    let base = WorkspaceLayout::new(&root)
        .root()
        .join("inputs")
        .join("training");
    let target = PathBuf::from(&path);

    let base = base
        .canonicalize()
        .map_err(|_| "训练目录不存在".to_string())?;
    let target = target
        .canonicalize()
        .map_err(|_| "录音文件不存在".to_string())?;
    if !target.starts_with(&base) {
        return Err("拒绝删除训练目录之外的文件".to_string());
    }
    if target
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("wav"))
        != Some(true)
    {
        return Err("只能删除 .wav 录音".to_string());
    }
    std::fs::remove_file(&target).map_err(|e| format!("删除录音失败：{}", e))
}

/// 列出某个声音已有的录音段落，供「逐段试听」与「显示录音位置」使用。
/// 试录的 `test-*.wav` 只是 3 秒环境底噪，不算段落，必须排除在训练集之外。
#[tauri::command]
pub async fn list_recordings(
    state: State<'_, AppState>,
    voice: String,
) -> Result<ListRecordingsResponse, String> {
    let voice = voice.trim();
    let root = state.workspace_root.read().await.clone();
    let dir = WorkspaceLayout::new(&root).inputs_training_dir(voice);
    let empty = ListRecordingsResponse {
        dir: dir.to_string_lossy().to_string(),
        files: Vec::new(),
    };
    if !is_safe_component(voice) {
        return Ok(empty);
    }

    let mut files = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            let name = match path.file_name().and_then(|n| n.to_str()) {
                Some(n) => n.to_string(),
                None => continue,
            };
            let is_wav = path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("wav"))
                .unwrap_or(false);
            if !is_wav || name.starts_with("test-") {
                continue;
            }
            // 写盘没收尾的半成品（时长字段为 0）不能算一段录音，也别让它混进训练集
            if recorder::wav_is_empty(&path) {
                continue;
            }
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            let modified_at = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0);
            files.push(RecordingFile {
                path: path.to_string_lossy().to_string(),
                name,
                bytes: meta.len(),
                modified_at,
            });
        }
    }
    // 按写入先后排列，界面里的第 1 段就是用户最先念的那一段
    files.sort_by_key(|f| (f.modified_at, f.name.clone()));
    Ok(ListRecordingsResponse {
        dir: dir.to_string_lossy().to_string(),
        files,
    })
}

/// 拖拽导入能识别的音频扩展名。
const AUDIO_EXTS: [&str; 6] = ["wav", "mp3", "flac", "m4a", "ogg", "aac"];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportMediaResponse {
    /// 最终生效的训练集目录
    pub dir: String,
    /// 归置进工作区的文件数
    pub imported: usize,
    /// 跳过的条目数（非音频、读不到、落盘失败）
    pub skipped: usize,
    /// `folder` = 直接引用拖进来的目录；`workspace` = 已收进 inputs/training
    pub source: String,
}

/// 在 `dir` 内挑一个不冲突的文件名，重名时追加 `-1`、`-2`……
fn unique_name(dir: &Path, file_name: &str) -> String {
    if !dir.join(file_name).exists() {
        return file_name.to_string();
    }
    let stem = Path::new(file_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("import");
    let ext = Path::new(file_name)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("wav");
    for index in 1..=999usize {
        let candidate = format!("{stem}-{index}.{ext}");
        if !dir.join(&candidate).exists() {
            return candidate;
        }
    }
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format!("{stem}-{stamp}.{ext}")
}

/// 把拖进窗口的素材归置成训练集目录：拖一个文件夹 = 直接引用它，拖若干音频 = 收进
/// `inputs/training/<声音名>/`（同盘硬链接、跨盘才复制，几乎不额外占空间）。
#[tauri::command]
pub async fn import_media(
    state: State<'_, AppState>,
    voice: String,
    paths: Vec<String>,
) -> Result<ImportMediaResponse, String> {
    let voice = voice.trim().to_string();
    if !is_safe_component(&voice) {
        return Err("声音名不合法：只能包含文字、数字、-、_".to_string());
    }
    if paths.is_empty() {
        return Err("没有拖入任何内容".to_string());
    }

    let root = state.workspace_root.read().await.clone();
    let layout = WorkspaceLayout::new(&root);
    let target = layout.inputs_training_dir(&voice);

    let result = tauri::async_runtime::spawn_blocking(move || -> Result<ImportMediaResponse, String> {
        // 只拖了一个文件夹：当作现成训练集直接引用，不动用户文件
        if paths.len() == 1 {
            let only = PathBuf::from(&paths[0]);
            if only.is_dir() {
                return Ok(ImportMediaResponse {
                    dir: only.to_string_lossy().to_string(),
                    imported: 0,
                    skipped: 0,
                    source: "folder".to_string(),
                });
            }
        }

        let files: Vec<PathBuf> = paths.iter().map(PathBuf::from).filter(|p| p.is_file()).collect();
        if files.len() != paths.len() {
            return Err("一次只能拖一个文件夹，或者拖若干个音频文件".to_string());
        }

        std::fs::create_dir_all(&target).map_err(|e| format!("创建训练目录失败：{}", e))?;
        let mut imported = 0usize;
        let mut skipped = 0usize;
        for src in files {
            let supported = src
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| AUDIO_EXTS.iter().any(|a| e.eq_ignore_ascii_case(a)))
                .unwrap_or(false);
            let Some(name) = src.file_name().and_then(|n| n.to_str()) else {
                skipped += 1;
                continue;
            };
            if !supported {
                skipped += 1;
                continue;
            }
            let dst = target.join(unique_name(&target, name));
            match hardlink_or_copy(&src, &dst) {
                Ok(_) => imported += 1,
                Err(_) => skipped += 1,
            }
        }

        if imported == 0 {
            return Err("没有可用的音频文件，支持 wav / mp3 / flac / m4a / ogg / aac".to_string());
        }
        Ok(ImportMediaResponse {
            dir: target.to_string_lossy().to_string(),
            imported,
            skipped,
            source: "workspace".to_string(),
        })
    })
    .await
    .map_err(|e| format!("导入任务异常：{}", e))??;

    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unique_name_avoids_existing_files() {
        let dir = std::env::temp_dir().join(format!("voxril-import-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        std::fs::write(dir.join("take.wav"), b"x").unwrap();

        assert_eq!(unique_name(&dir, "other.wav"), "other.wav");
        assert_eq!(unique_name(&dir, "take.wav"), "take-1.wav");
        std::fs::write(dir.join("take-1.wav"), b"x").unwrap();
        assert_eq!(unique_name(&dir, "take.wav"), "take-2.wav");

        let _ = std::fs::remove_dir_all(&dir);
    }
}
