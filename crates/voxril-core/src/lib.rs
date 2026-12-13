//! Voxril 共享内核。
//!
//! 这里只放与 GUI 框架无关的业务逻辑：工作区布局、批次清单、数据库、清理策略、
//! Python 执行器、平台适配、资源探测、任务调度。
//!
//! 约束：**本 crate 不得依赖 tauri**。Voxril（创作向）与后续配音产品（生产向）
//! 各自在自己的 app 壳层里做命令注册、事件转发和窗口管理，内核只提供纯逻辑。

pub mod cleanup;
pub mod database;
pub mod decode_audio;
pub mod download_settings;
pub mod platform;
pub mod process_killer;
pub mod python;
pub mod resources;
pub mod run_manifest;
pub mod task_scheduler;
pub mod utils;
pub mod workspace_layout;

pub use task_scheduler::LivePhase;
