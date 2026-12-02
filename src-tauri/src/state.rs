use crate::database::Database;
use crate::model_download::ModelDownloader;
use crate::recorder::RecordingHandle;
use crate::task_scheduler::TaskScheduler;
use anyhow::Result;
use std::path::PathBuf;
use std::sync::Arc;
use tokio::sync::{Mutex, RwLock};

/// 直播引擎生命周期阶段。
///
/// 配合 `live_singing_stop` 确保 start/stop 在任意阶段都能收敛：
/// `Idle → Starting → Running → Stopping → Idle`
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LivePhase {
    Idle,
    Starting,
    Running,
    Stopping,
}

/// 工作区目录名：固定位于数据目录之下，与 Python 环境、基础模型共用同一个总文件夹。
const WORKSPACE_DIR_NAME: &str = "workspace";

pub struct AppState {
    pub db: Database,
    pub workspace_root: RwLock<PathBuf>,
    pub project_root: PathBuf,
    pub python_cmd: PathBuf,
    pub data_dir: PathBuf,
    /// PID for the running one-shot inference process (offline voice conversion).
    pub infer_pid: Mutex<Option<u32>>,
    pub uvr_pid: Mutex<Option<u32>>,
    /// 全项目唯一的模型下载管理器（启动自检与手动下载共用）。
    pub model_downloader: Arc<ModelDownloader>,
    /// 训练进程 PID
    pub train_pid: Mutex<Option<u32>>,
    /// 任务调度：按资源类别（加速器 / CPU 重活 / 实时直播）分配互斥槽位。
    /// 原先是一个全局字符串令牌，既挡住了本可并行的 CPU 阶段，又漏掉了 10 个入口。
    pub tasks: TaskScheduler,
    /// 直播 AI 唱歌引擎的生命周期阶段
    pub live_singing_phase: Arc<RwLock<LivePhase>>,
    pub live_singing_stop: Mutex<Option<tokio::sync::oneshot::Sender<()>>>,
    /// 首启门控：`true` 才允许安装 Python 环境与下载模型。
    /// 全新安装时置 `false`，等用户在引导里确认数据目录后放行，
    /// 避免把数 GB 数据写到用户没点头的位置。
    pub env_setup_gate: tokio::sync::watch::Sender<bool>,
    /// 训练素材录音的当前会话；同一时间只允许一条采集流。
    pub recording: Mutex<Option<RecordingHandle>>,
}

impl AppState {
    /// 关闭时清理所有子进程，不放过任何僵尸
    pub async fn kill_all_children(&self) {
        let mut all_pids = Vec::new();

        // 收集所有已知 PID
        if let Some(pid) = *self.infer_pid.lock().await {
            all_pids.push(pid);
        }
        if let Some(pid) = *self.uvr_pid.lock().await {
            all_pids.push(pid);
        }
        all_pids.extend(self.model_downloader.take_pids().await);
        if let Some(pid) = *self.train_pid.lock().await {
            all_pids.push(pid);
        }

        // 停掉正在进行的训练素材录音，避免关窗后采集流残留
        if let Some(handle) = self.recording.lock().await.take() {
            let _ = handle.stop_tx.send(());
        }

        // 杀死已知进程 + 兜底孤儿 + Python 残留
        crate::process_killer::kill_all(&all_pids);

        // 停止直播引擎
        let mut phase = self.live_singing_phase.write().await;
        if *phase != LivePhase::Idle {
            if let Some(stop_tx) = self.live_singing_stop.lock().await.take() {
                let _ = stop_tx.send(());
            }
            *phase = LivePhase::Idle;
        }
        drop(phase);
    }
}

fn detect_project_root() -> PathBuf {
    let current_dir = std::env::current_dir().unwrap_or_default();

    // Development mode: running from src-tauri/ directory
    if current_dir.join("Cargo.toml").exists()
        && current_dir.join("tauri.conf.json").exists()
        && current_dir.file_name().and_then(|s| s.to_str()) == Some("src-tauri")
    {
        if let Some(parent) = current_dir.parent() {
            return parent.to_path_buf();
        }
        return current_dir;
    }

    // Production mode: Windows installer places resources next to the exe
    #[cfg(target_os = "windows")]
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(dir) = exe_path.parent() {
            // 上级目录资源（Tauri v2 将 ../assets 等放到 _up_/ 下）
            let up = dir.join("_up_");
            if up.join("infer").exists() || up.join("tools").exists() {
                return up;
            }
            if dir.join("infer").exists() || dir.join("tools").exists() {
                return dir.to_path_buf();
            }
        }
    }

    // Production mode: check if running inside a macOS .app bundle
    if let Ok(exe_path) = std::env::current_exe() {
        let path_str = exe_path.to_string_lossy();
        if path_str.contains(".app/Contents/MacOS/") {
            let resources = exe_path
                .parent()
                .and_then(|p| p.parent())
                .map(|p| p.join("Resources"));
            if let Some(ref r) = resources {
                // Tauri v2 places external resources (../*) under _up_/
                let up = r.join("_up_");
                if up.join("infer").exists() || up.join("tools").exists() {
                    return up;
                }
                if r.join("infer").exists() || r.join("tools").exists() {
                    return r.clone();
                }
            }
        }
    }

    // Fallback: search upward for project markers (infer/ + web/)
    let mut dir = Some(current_dir.as_path());
    while let Some(d) = dir {
        if d.join("infer").exists() && d.join("web").exists() {
            return d.to_path_buf();
        }
        dir = d.parent();
    }

    current_dir
}

impl AppState {
    pub async fn new() -> Result<Self> {
        let project_root = detect_project_root();

        // 数据目录（Python 环境、基础模型、运行配置）先解析；
        // 工作区固定在它下面的 `workspace/`，装到哪就统一放到哪，不再单独配置。
        let data_dir = crate::platform::resolve_data_dir();
        let workspace_root = data_dir.join(WORKSPACE_DIR_NAME);
        tokio::fs::create_dir_all(&workspace_root).await?;
        crate::workspace_layout::WorkspaceLayout::new(&workspace_root).ensure_skeleton()?;

        let db_path = workspace_root.join("state.db");
        let db = Database::new(&db_path).await?;

        // Find python
        let venv_python = crate::platform::venv_python_rel();
        let python_cmd = if project_root.join(".venv").join(venv_python).exists() {
            project_root.join(".venv").join(venv_python)
        } else if project_root.join("venv").join(venv_python).exists() {
            project_root.join("venv").join(venv_python)
        } else if data_dir.join("venv").join(venv_python).exists() {
            // 首次启动由 tools/auto_setup_venv.py 创建的应用级虚拟环境
            data_dir.join("venv").join(venv_python)
        } else if let Some(bundled) = crate::platform::find_bundled_python(Some(project_root.as_path())) {
            // 随包分发的内置运行时，用户无需自装 Python
            bundled
        } else {
            PathBuf::from(crate::platform::default_python_cmd())
        };

        // ⚠️ DMG 修复：将 configs/ 从只读 bundle 复制到可写数据目录
        //      Python config.py 需要写 configs/v2/40k.json（use_fp32_config）
        //      在 .app 内 Resources/ 是只读的，必须复制到 data_dir。
        {
            let src = project_root.join("configs");
            let dst = data_dir.join("configs");
            if src.exists() && (!dst.exists() || dst.read_dir().map(|mut d| d.next().is_none()).unwrap_or(true)) {
                let _ = std::fs::create_dir_all(&dst);
                if let Ok(entries) = std::fs::read_dir(&src) {
                    for entry in entries.flatten() {
                        let ft = entry.file_type().ok();
                        let name = entry.file_name();
                        if ft.map(|t| t.is_file()).unwrap_or(false) {
                            let _ = std::fs::copy(entry.path(), dst.join(&name));
                        }
                    }
                }
                eprintln!("[状态] configs/ 已复制到 {}", dst.display());
            }
        }

        let model_downloader = Arc::new(ModelDownloader::new(
            project_root.clone(),
            data_dir.clone(),
        ));

        // 首启门控：以下任一成立就不用再问用户
        // - 用户选过 / 迁移过数据目录（指针文件存在）
        // - 目标目录里已有环境与模型（升级用户，绝不能重新下载）
        // 开发环境同样会问一次：确认默认目录后即写入指针，之后不再打扰
        let env_setup_ready = crate::platform::saved_data_dir().is_some()
            || crate::platform::data_dir_has_payload(&data_dir);
        let (env_setup_gate, _) = tokio::sync::watch::channel(env_setup_ready);

        // 调度器与直播阶段共享同一份状态，避免出现第二个真相源
        let live_singing_phase = Arc::new(RwLock::new(LivePhase::Idle));
        let tasks = TaskScheduler::new(live_singing_phase.clone());

        Ok(Self {
            db,
            workspace_root: RwLock::new(workspace_root),
            project_root,
            python_cmd,
            data_dir,
            infer_pid: Mutex::new(None),
            uvr_pid: Mutex::new(None),
            model_downloader,
            train_pid: Mutex::new(None),
            tasks,
            live_singing_phase,
            live_singing_stop: Mutex::new(None),
            env_setup_gate,
            recording: Mutex::new(None),
        })
    }
}
