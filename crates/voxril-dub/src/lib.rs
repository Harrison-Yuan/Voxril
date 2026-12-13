//! 配音产品的共享领域模型。
//!
//! 一个配音项目 = 一段源媒体 + 一套时间轴段落 + 每个段落绑定一个音色。
//! 与 Voxril 的训练批次（`run.json`）严格分离：批次描述「一次训练产出了什么」，
//! 项目描述「一次配音要交付什么」，生命周期、可变性、归属都不同。

pub mod project;
pub mod srt;

pub use project::{
    DubProject, Segment, SegmentStatus, SourceMedia, Stems, VoiceBinding, PROJECT_FILE,
};
