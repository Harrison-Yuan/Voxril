//! 媒体处理层：ffmpeg 封装。
//!
//! 定位、探测、裁剪、回封、混音、静音切分全部收在这里，供 Voxril 与配音产品共用。
//! 设计约束：
//! - 不依赖 tauri，也不依赖 workspace 布局（路径由调用方给）；
//! - 不在此层登记数据库或写 run.json，副作用只发生在磁盘上的指定输出文件；
//! - 解析函数（[`probe::parse_media_info`]、[`split::parse_silence`]）与执行分离，
//!   便于用固定文本做单元测试，不需要真实媒体文件。

pub mod edit;
pub mod ffmpeg;
pub mod mix;
pub mod probe;
pub mod split;

pub use ffmpeg::Ffmpeg;
pub use probe::MediaInfo;
