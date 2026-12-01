use crate::state::AppState;
use serde::{Deserialize, Serialize};
use tauri::State;

#[derive(Debug, Serialize, Deserialize)]
pub struct WorkspaceResponse {
    pub workspace: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct CleanupResponse {
    pub freed_gb: f64,
    pub message: String,
}

#[tauri::command]
pub async fn get_workspace(state: State<'_, AppState>) -> Result<WorkspaceResponse, String> {
    let workspace = state.workspace_root.read().await;
    Ok(WorkspaceResponse {
        workspace: workspace.to_string_lossy().to_string(),
    })
}

/// 数据集根目录（分离后的人声/伴奏所在目录），由后端按布局解析。
#[tauri::command]
pub async fn get_datasets_root(state: State<'_, AppState>) -> Result<String, String> {
    let workspace = state.workspace_root.read().await;
    Ok(crate::workspace_layout::WorkspaceLayout::new(&*workspace)
        .datasets_root()
        .to_string_lossy()
        .to_string())
}

/// 深度清理构建缓存（target/、web/dist/、node_modules/.cache 等）
/// 由用户在设置页手动触发，不清除模型/音频/配置等资产。
#[tauri::command]
pub async fn deep_clean_cache(state: State<'_, AppState>) -> Result<CleanupResponse, String> {
    let project = state.project_root.clone();
    let ws = state.workspace_root.read().await.clone();

    // 在异步上下文中执行同步清理
    let freed_bytes = tokio::task::spawn_blocking(move || {
        crate::cleanup::deep_clean(&project, &ws)
    })
    .await
    .map_err(|e| format!("清理任务执行失败: {}", e))?;

    let freed_gb = freed_bytes as f64 / (1024.0 * 1024.0 * 1024.0);
    let message = if freed_gb > 0.1 {
        format!("释放了 {:.2} GB 磁盘空间", freed_gb)
    } else {
        "没有需要清理的构建缓存".to_string()
    };

    Ok(CleanupResponse { freed_gb, message })
}
