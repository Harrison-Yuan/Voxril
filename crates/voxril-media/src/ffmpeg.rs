//! ffmpeg 可执行文件定位与调用。

use anyhow::{anyhow, Result};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// 伴生 ffmpeg 的薄封装。
///
/// 不做参数拼装以外的任何决策：调用方负责给出完整的参数表与输出路径。
#[derive(Debug, Clone)]
pub struct Ffmpeg {
    bin: PathBuf,
}

impl Ffmpeg {
    /// 按项目根目录定位伴生 ffmpeg（打包在 `bin/` 下），找不到时回退到 PATH。
    pub fn locate(project_root: Option<&Path>) -> Self {
        Self {
            bin: voxril_core::platform::find_ffmpeg(project_root),
        }
    }

    /// 直接指定可执行文件（测试或用户自定义路径）。
    pub fn from_path(bin: impl Into<PathBuf>) -> Self {
        Self { bin: bin.into() }
    }

    pub fn bin(&self) -> &Path {
        &self.bin
    }

    /// 执行 ffmpeg 并返回 stderr。
    ///
    /// ffmpeg 的正常输出（编码进度、探测信息）都走 stderr，所以无论成功失败都
    /// 捕获 stderr：成功时供调用方解析，失败时作为错误上下文，免得只报一个退出码。
    pub fn run(&self, args: &[String]) -> Result<String> {
        let output = Command::new(&self.bin)
            .args(args)
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .output()
            .map_err(|e| anyhow!("ffmpeg 调用失败（{}）：{}", self.bin.display(), e))?;
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();
        if !output.status.success() {
            // 只回传尾部：ffmpeg 报错时前面全是无关的 Banner，关键信息总在最后几行
            let tail: String = stderr
                .lines()
                .rev()
                .take(12)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect::<Vec<_>>()
                .join("\n");
            return Err(anyhow!("ffmpeg 执行失败：{}", tail));
        }
        Ok(stderr)
    }
}
