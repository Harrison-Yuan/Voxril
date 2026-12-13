//! 混音：人声 + 伴奏。本模块是混音参数与 ffmpeg 调用的唯一真源
//! （Voxril 的一键翻唱与配音产品共用），壳层不得再自行拼装 filter。

use crate::ffmpeg::Ffmpeg;
use anyhow::Result;
use std::path::Path;

/// 构造两路混音的 filter_complex。
///
/// 三个环节各挡住一类实测出来的问题（素材：RVC 转换人声 + 分离伴奏）：
///
/// - `aformat`：转换人声是 40000Hz 单声道，伴奏是 44100Hz 立体声，而 `amix` 要求
///   各路采样率一致。以前靠 `-ac 1` 把结果压成单声道，代价是立体声声场整个丢掉；
///   现在显式把两路升到 44.1k 立体声（mono→stereo 即复制到左右），不再下混。
/// - `volume={gain}dB` + `amix normalize=0`：不衰减求和，0 dB 就等于「还原分离时
///   原曲的人声/伴奏比例」，所以默认值取 0 而不是正数。
/// - `alimiter`：必须留在链尾。RVC 输出在 infer/modules/vc/pipeline.py 里被峰值归一
///   到 0.99 FS，伴奏本身也常接近满幅（实测 TP −0.92 dBFS），两者相加**在 0 dB 就会
///   削顶**（实测峰值 1.0000、削顶样本 0.006%）。限幅后同一素材峰值降到 0.8910
///   （≈ −1 dBFS）、削顶样本 0.000%，用户往上加增益也不会破音。
///   ⚠️ 必须显式写 `level=false`：`alimiter` 的 `level`（自动电平）**默认是 true**，
///   它会把信号重新抬回满幅，实测 `limit=0.891` 单独使用时峰值仍是 1.0000、
///   削顶 0.0010%，等于完全没限住；加上 `level=false` 才拿到 0.8910 / 0.000%。
pub fn mix_filter(vocal_gain_db: f32) -> String {
    format!(
        "[0:a]aformat=sample_rates=44100:channel_layouts=stereo[inst];\
         [1:a]aformat=sample_rates=44100:channel_layouts=stereo,volume={vocal_gain_db}dB[vocal];\
         [inst][vocal]amix=inputs=2:normalize=0,alimiter=limit=0.891:level=false"
    )
}

/// 把转换后的人声与伴奏合成为一条音轨（wav）。
pub fn mix(
    ffmpeg: &Ffmpeg,
    vocal_path: &Path,
    instrumental_path: &Path,
    vocal_gain_db: f32,
    output_path: &Path,
) -> Result<()> {
    if let Some(parent) = output_path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let args: Vec<String> = vec![
        "-y".into(),
        "-i".into(),
        instrumental_path.to_string_lossy().into_owned(),
        "-i".into(),
        vocal_path.to_string_lossy().into_owned(),
        "-filter_complex".into(),
        mix_filter(vocal_gain_db),
        output_path.to_string_lossy().into_owned(),
    ];
    ffmpeg.run(&args)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filter_keeps_limiter_level_off() {
        let f = mix_filter(0.0);
        // 两路都显式对齐到 44.1k 立体声：不能再用 -ac 1 下混，否则伴奏声场丢失
        assert_eq!(
            f.matches("aformat=sample_rates=44100:channel_layouts=stereo")
                .count(),
            2
        );
        // 这条断言防的就是「有人觉得 level 可以省掉」：省掉等于限幅失效
        assert!(f.contains("alimiter=limit=0.891:level=false"));
        assert!(f.contains("amix=inputs=2:normalize=0"));
        assert!(f.contains("volume=0dB"));
    }

    #[test]
    fn gain_is_written_as_db() {
        assert!(mix_filter(3.0).contains("volume=3dB"));
        assert!(mix_filter(-3.0).contains("volume=-3dB"));
    }
}
