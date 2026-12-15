#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod audio_engine;
mod commands;
#[cfg(target_os = "macos")]
mod dock_menu;
mod events;
mod gpu;
mod model_download;
mod os_integration;
mod recorder;
mod state;

// 共享内核：业务逻辑已抽到 voxril-core（零 tauri 依赖），这里以 re-export 的方式
// 引入，使原有 `crate::workspace_layout` / `crate::run_manifest` 等路径保持可用。
// 新增代码请直接写 `voxril_core::xxx`，不要在这里加 `mod`。
pub(crate) use voxril_core::{
    cleanup, database, decode_audio, download_settings, platform, process_killer, python,
    resources, run_manifest, task_scheduler, utils, workspace_layout,
};

use state::AppState;
use std::fs::File;
use std::io::Write;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::Emitter;
use tauri::Manager;

/// 单实例锁文件句柄 — 持锁期间保活到 main 结束。
///
/// 不用「写 PID 文件 + 判进程存活」那套：进程被 SIGKILL 或 `process::exit`
/// 时不会执行析构，锁文件会残留；残留 PID 还可能被别的进程复用，导致之后
/// 每次启动都误判「已在运行中」而秒退。改用 OS 级排他锁（flock / LockFileEx），
/// 锁的生命周期绑定文件句柄，进程怎么死都由内核回收，永不残留。
#[allow(dead_code)]
struct AppLock {
    file: File,
}


/// Windows 下 ort 使用 load-dynamic 模式，需要 ORT_DYLIB_PATH 指向
/// onnxruntime.dll。优先复用 Python 环境自带的 DLL，避免依赖外网 CDN。
#[cfg(target_os = "windows")]
fn setup_onnxruntime_dylib() {
    if std::env::var_os("ORT_DYLIB_PATH").is_some() {
        return;
    }
    let site_pkg = PathBuf::from("Lib").join("site-packages").join("onnxruntime").join("capi").join("onnxruntime.dll");
    let mut candidates = Vec::new();
    // 数据目录可能跟随安装目录（<安装目录>/data），统一走 resolver 保证与 AppState 一致
    candidates.push(crate::platform::resolve_data_dir().join("venv").join(&site_pkg));
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join(".venv").join(&site_pkg));
        candidates.push(cwd.join("venv").join(&site_pkg));
        if let Some(parent) = cwd.parent() {
            candidates.push(parent.join(".venv").join(&site_pkg));
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("onnxruntime.dll"));
        }
    }
    if let Some(path) = candidates.into_iter().find(|p| p.exists()) {
        std::env::set_var("ORT_DYLIB_PATH", &path);
        eprintln!("[ORT] 使用 {}", path.display());
    } else {
        eprintln!("[ORT] 未找到 onnxruntime.dll，实时变声功能不可用");
    }
}

#[cfg(not(target_os = "windows"))]
fn setup_onnxruntime_dylib() {}

#[tokio::main]
async fn main() {
    // ⚠️ 子命令路由：`voxril decode-audio --input ... --sr ...`
    //     用 Rust symphonia 解码音频，输出 raw f32 PCM 到 stdout。
    //     替换 Python ffmpeg/PyAV 子进程，消除系统依赖。
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(|s| s.as_str()) == Some("decode-audio") {
        decode_audio::run(&args);
        return;
    }

    // ═══════════════════════════════════════════════
    //  单实例锁定：防止用户重复打开应用
    // ═══════════════════════════════════════════════
    let lock_dir = dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("com.voxril.app");
    let _ = std::fs::create_dir_all(&lock_dir);
    let lock_path = lock_dir.join("voxril.lock");
    // 打开（而非 create_new）并尝试排他锁：另一实例持锁时 try_lock 失败。
    // 锁与句柄同生共死，进程崩溃/被杀后自动释放，不会留下"假占用"。
    let _lock: Option<AppLock> = match std::fs::OpenOptions::new()
        .create(true)
        .read(true)
        .write(true)
        .open(&lock_path)
    {
        Ok(mut f) => match f.try_lock() {
            Ok(()) => {
                // 锁内容只写 PID 便于排查，判活完全依赖 flock
                use std::io::Seek;
                let _ = f.set_len(0);
                let _ = f.seek(std::io::SeekFrom::Start(0));
                let _ = f.write_all(std::process::id().to_string().as_bytes());
                Some(AppLock { file: f })
            }
            Err(_) => {
                // 另一个实例确实持有锁
                eprintln!("Voxril 已在运行中");
                std::process::exit(0);
            }
        },
        Err(e) => {
            // 目录/文件不可写（受限环境）时降级为不加锁启动，避免完全无法打开
            eprintln!("[启动] 无法创建单实例锁 {:?}: {}，继续启动", lock_path, e);
            None
        }
    };

    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();

    setup_onnxruntime_dylib();

    let app_state = AppState::new().await.expect("Failed to initialize app state");
    let project_root = app_state.project_root.clone();
    let data_dir = app_state.data_dir.clone();

    // panic = abort：先落盘一条消息，便于定位「意外退出」这类没有控制台的崩溃
    {
        let crash_log = data_dir.join("panic.log");
        std::panic::set_hook(Box::new(move |info| {
            use std::io::Write;
            let location = info
                .location()
                .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
                .unwrap_or_else(|| "<unknown>".to_string());
            let payload = info
                .payload()
                .downcast_ref::<&str>()
                .copied()
                .or_else(|| info.payload().downcast_ref::<String>().map(|s| s.as_str()))
                .unwrap_or("<non-string panic>");
            let line = format!("[panic] {} | {}", location, payload);
            eprintln!("{}", line);
            if let Ok(mut file) = std::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(&crash_log)
            {
                let _ = writeln!(file, "{}", line);
                let _ = file.flush();
            }
        }));
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(app_state)
        .setup(move |app| {
            // macOS Dock 菜单 + 菜单栏（其他平台使用系统默认菜单）
            #[cfg(target_os = "macos")]
            if let Err(e) = dock_menu::setup_dock(app) {
                eprintln!("[Dock] 初始化失败: {}", e);
            }

            let handle = app.handle().clone();
              let executor = Arc::new(python::PythonExecutor::new(project_root, data_dir.clone()));
              let downloader = {
                  let state = handle.state::<AppState>();
                  state.model_downloader.clone()
              };

              // Cleanup live singing + download processes on window close
              let handle_clone = handle.clone();
              let data_dir_ws = data_dir.clone();
              if let Some(window) = app.get_webview_window("main") {
                  // 恢复窗口状态
                  crate::os_integration::restore_window_state(&data_dir, &window);
                  let win_for_close = window.clone();
                  window.on_window_event(move |event| {
                      if let tauri::WindowEvent::CloseRequested { .. } = event {
                          // 保存窗口状态
                          crate::os_integration::save_window_state(&data_dir_ws, &win_for_close);
                          // 清理放到独立线程：不要在 UI 回调里新建/阻塞 runtime。
                          // 在部分环境下嵌套 runtime 会 panic，而 panic=abort 会直接
                          // 表现为系统弹「Voxril 意外退出」。
                          let handle_thread = handle_clone.clone();
                          let (done_tx, done_rx) = std::sync::mpsc::channel::<()>();
                          std::thread::spawn(move || {
                              if let Ok(rt) = tokio::runtime::Builder::new_current_thread()
                                  .enable_all()
                                  .build()
                              {
                                  let state = handle_thread.state::<AppState>();
                                  rt.block_on(state.kill_all_children());
                              }
                              let _ = done_tx.send(());
                          });
                          // 最多等 5 秒，清理失败也不阻止窗口关闭
                          let _ = done_rx.recv_timeout(std::time::Duration::from_secs(5));
                          // Windows/Linux：关掉主窗就该结束整个应用。Tauri 要"所有窗口都关闭"
                          // 才退出事件循环——桌面歌词悬浮窗也是窗口，只要它开过，
                          // 主窗关了进程还挂着（issue：Windows 关闭窗口后 voxril 进程残留）。
                          // macOS 保留 Dock 常驻语义，不动。
                          #[cfg(not(target_os = "macos"))]
                          handle_clone.exit(0);
                      }
                  });
              }

             tokio::spawn(async move {
                 // 字幕偏好回填给音频引擎：歌词线程只读原子全局，不认识数据库
                 {
                     let state = handle.state::<AppState>();
                     let s = voxril_core::lyrics_settings::LyricsSettings::load(&state.db).await;
                     crate::audio_engine::accompaniment::LYRICS_MIN_HOLD_MS
                         .store(s.min_line_hold_ms, std::sync::atomic::Ordering::Relaxed);
                 }

                 // 数据目录迁移后：清理旧目录里属于本程序的条目。
                 // 迁移当时旧目录仍被本进程使用（Windows 上 dll 会被占用），所以放到下次启动补删
                 {
                     let current = handle.state::<AppState>().data_dir.clone();
                     let queue: Vec<PathBuf> = crate::platform::pending_cleanup_list()
                         .into_iter()
                         .filter(|old| !crate::platform::paths_equal(old, &current) && old.exists())
                         .collect();
                     if !queue.is_empty() {
                         tokio::spawn(async move {
                             let mut remaining: Vec<PathBuf> = Vec::new();
                             for old in queue {
                                 let probe = old.clone();
                                 // failures == 0 即视为清理完成：目录本身还在，
                                 // 说明只剩用户自己的文件，不该继续记在待清理列表里
                                 let cleaned = tokio::task::spawn_blocking(move || crate::platform::purge_data_dir(&probe) == 0)
                                     .await
                                     .unwrap_or(false);
                                 if !cleaned {
                                     remaining.push(old);
                                 }
                             }
                             let _ = crate::platform::save_pending_cleanup_list(&remaining);
                         });
                     }
                 }

                 let setup_h = handle.clone();

                 // 首启门控：全新安装时先等用户在引导里确认数据目录，
                 // 再开始装环境和下模型，避免把数 GB 写到用户没点头的位置
                 let gate_open = {
                     let mut gate = handle.state::<AppState>().env_setup_gate.subscribe();
                     loop {
                         if *gate.borrow_and_update() {
                             break true;
                         }
                         if gate.changed().await.is_err() {
                             break false;
                         }
                     }
                 };
                 if !gate_open {
                     return;
                 }

                 // 数据目录不可写时（如装进受保护目录），不安装环境、不下载模型，
                 // 由界面引导用户另选目录，避免把数 GB 数据静默塞进系统盘
                 let data_writable = {
                     let state = handle.state::<AppState>();
                     crate::platform::data_dir_writable(&state.data_dir)
                 };
                 if !data_writable {
                     return;
                 }

                 // 启动自动下载也要遵循用户在设置里选择的下载源
                 let (download_args, mut setup_args) = {
                     let state = handle.state::<AppState>();
                     let settings = crate::download_settings::DownloadSettings::load(&state.db).await;
                     (settings.cli_args(), settings.pip_cli_args())
                 };
                 // 让安装脚本复用当前解释器（优先内置 Python），不再依赖系统 Python
                 setup_args.insert(0, executor.python_cmd().to_string());
                 setup_args.insert(0, "--python".to_string());

                 // ═══════════════════════════════════════════════
                 //  启动时自动清理垃圾数据
                 // ═══════════════════════════════════════════════
                 {
                     let state = handle.state::<AppState>();
                     let project = state.project_root.clone();
                     let ws = state.workspace_root.read().await;
                     crate::cleanup::run_cleanup(&project, &ws);
                     // 清理过大的旧日志文件（已有逻辑，保留）
                     let exp_root = crate::workspace_layout::WorkspaceLayout::new(&*ws).runs_root();
                     if exp_root.exists() {
                         crate::utils::truncate_logs_in_dir(&exp_root);
                     }
                 }
                 let _ = executor
                     .run_script_streaming("tools/auto_setup_venv.py", setup_args, move |line| {
                         if line.starts_with("[SETUP]") {
                             let _ = setup_h.emit("setup-log", &line);
                         }
                     })
                     .await;

                 let cleanup_args = {
                     let mut args = vec!["clean".to_string()];
                     args.extend(download_args.clone());
                     args
                 };
                 let _ = downloader.run(&handle, cleanup_args, None).await;

                 let _ = downloader.run(&handle, download_args, None).await;
                 let _ = handle.emit("model-download-done", ());
             });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::workspace::get_workspace,
            commands::workspace::get_datasets_root,
            commands::workspace::deep_clean_cache,
            commands::config::get_config,
            commands::config::get_all_configs,
            commands::config::save_config,
            commands::config::delete_config,
            commands::config::get_last_experiment,
            commands::config::set_last_experiment,
            commands::download::get_download_settings,
            commands::download::set_download_settings,
            commands::lyrics::get_lyrics_settings,
            commands::lyrics::set_lyrics_settings,
            commands::update::check_update,
            commands::update::open_url,
            commands::about::get_app_info,
            commands::gpu::get_gpu_accel_status,
            commands::gpu::install_gpu_accel,
            commands::env::get_env_status,
            commands::env::get_data_dir_status,
            commands::env::set_data_dir,
            commands::env::confirm_data_dir,
            commands::env::get_dir_free_space,
            commands::env::probe_data_dir,
            commands::env::open_privacy_settings,
            commands::env::request_removable_access,
            commands::env::migrate_data_dir,
            commands::env::restart_app,
            commands::history::get_all_history,
            commands::history::add_history,
            commands::history::update_history,
            commands::history::delete_history,
            commands::history::delete_all_history,
            commands::workflow::get_workflow,
            commands::workflow::save_workflow,
            commands::workflow::delete_workflow,
            commands::train::preprocess_dataset,
            commands::train::extract_f0_features,
            commands::train::extract_audio_features,
            commands::train::train_model,
            commands::train::stop_training,
            commands::train::train_index,
            commands::train::build_index_cache,
            commands::train::get_train_status,
            commands::train::get_run_manifest,
            commands::train::get_run_usage,
            commands::train::get_experiment_path,
            commands::train::check_pretrained_models,
            commands::train::list_experiments,
            commands::train::start_log_stream,
            commands::train::start_train_progress_stream,
            commands::infer::convert_voice_streaming,
            commands::infer::cancel_infer,
            commands::infer::merge_audio,
            commands::infer::list_models,
            commands::infer::delete_model,
            commands::infer::delete_output,
            commands::infer::import_model,
            commands::infer::get_base_models_status,
            commands::infer::get_active_model_download,
            commands::infer::download_base_model,
            commands::infer::delete_base_model,
            commands::infer::get_model_storage_paths,
            commands::uvr::separate_vocals,
            commands::uvr::separate_vocals_streaming,
            commands::uvr::cancel_uvr,
            commands::cover::cover_generate,
            commands::cover::cancel_cover,
            commands::cover::list_cover_voices,
            commands::cover::get_cover_params,
            commands::cover::save_cover_params,
            commands::file::file_exists,
            commands::file::list_artifacts,
            commands::file::get_checkpoint_iteration,
            commands::file::read_text_file,
            commands::file::list_audio_files,
            commands::file::list_dataset_audio,
            commands::file::open_in_finder,
            commands::file::reveal_in_folder,
            commands::file::open_in_vscode,
            commands::file::reclaim_run,
            commands::file::reset_experiment,
            commands::file::purge_run,
            commands::file::remove_index_artifacts,
            commands::file::remove_checkpoint_artifacts,
            commands::storage::get_storage_report,
            commands::storage::reclaim_all_runs,
            commands::outputs::list_outputs,
            commands::outputs::finalize_output,
            commands::outputs::set_output_starred,
            commands::audio::get_audio_devices,
            commands::record::recording_devices,
            commands::record::recording_start,
            commands::record::recording_stop,
            commands::record::recording_cancel,
            commands::record::delete_recording,
            commands::record::list_recordings,
            commands::record::import_media,
            commands::live::start_live_singing,
            commands::live::set_live_f0_up_key,
            commands::live::set_audio_source,
            commands::live::set_accompaniment_pause,
            commands::live::seek_accompaniment,
            commands::live::get_accompaniment_status,
            commands::live::play_cover,
            commands::live::preload_cover,
            commands::live::stop_cover,
            commands::live::play_accompaniment,
            commands::live::play_current_accompaniment,
            commands::live::get_player_state,
            commands::live::stop_accompaniment,
            commands::live::stop_live_singing,
            commands::live::get_live_singing_status,
            commands::live::list_live_models,
            commands::live::export_pth_to_onnx,
            commands::live::extract_lyrics,
            commands::live::search_lyrics,
            commands::live::download_lyrics,
            commands::live::open_desktop_lyrics,
            commands::live::read_lrc_file,
            commands::live::list_separated_songs,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
