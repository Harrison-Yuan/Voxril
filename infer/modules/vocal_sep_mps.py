"""
人声分离模块 — 基于 audio-separator 的 BS-RoFormer (SDR 12.97)。
当前最高质量的人声分离模型之一，Apple Silicon MPS + CoreML 原生加速。
"""

import os
import logging
import math
import sys
import time
import shutil
import tempfile

# 线程数一律由宿主（src-tauri/src/python.rs common_env）按实时资源下发；这里只是
# 直接跑脚本时的兜底。注意：分离的关键路径是 MPS 串行前向，实测全程进程只占
# 0.04 个核，所以调线程数对分离速度几乎没有影响，兜底值不必过度设计。
os.environ.setdefault("KMP_DUPLICATE_LIB_OK", "TRUE")
_fallback_threads = str(max(2, (os.cpu_count() or 4) // 2))
for _var in ("OMP_NUM_THREADS", "MKL_NUM_THREADS", "OPENBLAS_NUM_THREADS"):
    os.environ.setdefault(_var, _fallback_threads)

logger = logging.getLogger(__name__)

_SEPARATOR = None
_env_data = os.environ.get("RVC_DATA_DIR")
if _env_data:
    _MODEL_DIR = os.path.join(_env_data, "assets", "uvr_models")
else:
    _MODEL_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "assets", "uvr_models")
_DEFAULT_MODEL = "model_bs_roformer_ep_317_sdr_12.9755.ckpt"

os.makedirs(_MODEL_DIR, exist_ok=True)


def _emit_progress(msg, file_tag="", step="", current=0, total=0):
    tag = f"[UVR_PROGRESS]{file_tag}"
    if step and total:
        tag += f"[{step}]"
        pct = int(current / max(total, 1) * 100)
        sys.stdout.write(f"{tag} {current}/{total} {pct}% {msg}\n")
    else:
        sys.stdout.write(f"{tag} {msg}\n")
    sys.stdout.flush()


def _ensure_model(model_name):
    """统一模型下载入口：内置分离模型一律走 tools/check_download_models.py。

    这样断点续传、互斥锁、下载源策略只维护一套，audio-separator 只负责加载。
    """
    project_root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    if project_root not in sys.path:
        sys.path.insert(0, project_root)
    try:
        from tools.check_download_models import (
            UVR_MODELS_DEF,
            download_uvr_model,
            ensure_uvr_aux_files,
        )
    except Exception as exc:
        logger.warning("统一模型下载器不可用，跳过预检查: %s", exc)
        return

    key = None
    min_mb = 0
    for k, meta in UVR_MODELS_DEF.items():
        if meta.get("filename") == model_name:
            key = k
            min_mb = int(meta.get("min_mb", 0) or 0)
            break

    # audio-separator 的 load_model 会自己去 GitHub 拉模型清单和该模型的配置 yaml，这两步
    # 完全绕开了本项目的下载器（没有镜像、没有加速前缀）。GitHub 不可达的机器上，几百 MB
    # 权重早下好了，照样一点「分离」就报连接被拒。先把随包附带的小文件落到模型目录，
    # 让库里的 download_file_if_not_exists 一律命中本地。
    try:
        ensure_uvr_aux_files(key)
    except Exception as exc:
        logger.warning("分离附带配置就位失败，加载时可能退回联网下载: %s", exc)

    if key is None:
        # 非内置模型（用户自备），保持原行为
        return

    model_path = os.path.join(_MODEL_DIR, model_name)
    ready = os.path.exists(model_path) and (
        not min_mb or os.path.getsize(model_path) >= min_mb * 1024 * 1024
    )
    if ready:
        return

    _emit_progress(f"检查/下载分离模型 {model_name} ...")
    download_uvr_model(key)
    if not (
        os.path.exists(model_path)
        and (not min_mb or os.path.getsize(model_path) >= min_mb * 1024 * 1024)
    ):
        raise RuntimeError(f"分离模型不完整: {model_name}，请在「模型管理」重新下载")


def _model_dim_t(separator):
    """读取当前模型自带的分块尺寸 dim_t；读不到（非 RoFormer）返回 0。"""
    inst = getattr(separator, "model_instance", None)
    cfg = getattr(inst, "model_data_cfgdict", None) if inst is not None else None
    try:
        return int(cfg.inference.dim_t)
    except (AttributeError, TypeError, ValueError):
        return 0


def _apply_dim_t_policy(separator):
    """按宿主下发的比例**缩短** RoFormer 的分块尺寸（dim_t），并同步对齐 overlap。

    必须在 load_model 之后调用：默认 dim_t 来自模型自带 yaml，而宿主只知道内存、
    不知道模型，所以下发的是比例而非绝对值。MDXCSeparator.demix() 每次推理都会重读
    self.segment_size 与 self.override_model_segment_size，改实例字段即可生效。

    0.44.2 的 RoFormer 分支是这样的串行循环：

        chunk_size = stft_hop_length * (dim_t - 1)
        step = min(overlap_seconds * sample_rate, chunk_size)   # overlap 单位是「秒」
        for i in range(0, samples, step):
            part = part.to(device); x = model(part.unsqueeze(0))[0]; x = x.cpu()
            result = overlap_add(result, x, ...)   # 在 CPU 上累加

    实测（本机 M 系 12 核 + MPS + autocast，30 秒素材）：

        dim_t 801 → 19.00s (1.58x)      dim_t 401 → 15.40s (1.95x), vs801 SI-SDR 25.3dB
        dim_t 601 → 16.09s (1.86x)      dim_t 129 → 10.52s (2.85x), vs801 SI-SDR 16.1dB
        dim_t 1201 → 33.52s (0.90x)     ← 放大是纯负收益

    两条结论决定了本函数的写法：

    1) **只能缩小，不能放大。** 默认 dim_t=801 时 chunk 恰好是 8 秒，正好等于默认
       overlap=8 秒，step==chunk_size；一旦放大 dim_t，chunk 变大而 step 仍被 clamp
       回 8 秒，相邻块重叠做冗余前向，实测比默认慢 76%。
    2) **改完 dim_t 必须把 overlap 一起抬到 chunk 长度。** 否则任何缩放比例下 step
       都可能小于 chunk_size（例如宿主仍下发 >8 秒的 chunk），产生重叠冗余。显式令
       overlap = chunk_size / sample_rate，可保证 step == chunk_size、零重叠。

    为什么缩小有收益：时间注意力是 O(dim_t²)、块数 ∝ 1/dim_t，总成本 ≈ O(dim_t)。
    代价是每块可见的时间上下文变短——这是「质量换速度」，所以比例由宿主按内存档位
    决定（宽裕 75%、紧张 50%），而不是无脑压到最小。

    另外：`use_autocast=True` 必须保留。它在 separator.py:1024 包裹 demix，实测关掉后
    19.25s → 27.62s（慢 43%）；而在此基础上再手动 `model.half()` 无额外收益（19.43s）。

    ⚠️ 0.47.0 起 overlap 语义改成「重叠窗口数」，默认读 yaml 的 num_overlap
    （BS-RoFormer 317 为 4），前向次数会直接涨 4 倍；升级依赖时必须重查这段换算。
    """
    def _env_int(name):
        try:
            return int(os.environ.get(name) or 0)
        except (TypeError, ValueError):
            return 0

    scale = _env_int("VOXRIL_SEP_DIM_T_SCALE")

    inst = getattr(separator, "model_instance", None)
    if inst is None or not hasattr(inst, "segment_size"):
        return None
    default = _model_dim_t(separator)
    if default <= 0:
        return None
    # 100 或非法值 = 保持模型默认（质量优先）；>100 一律视为非法，绝不放大
    if scale <= 0 or scale >= 100:
        return None

    target = max(128, min(int(default * scale / 100), default))
    if target >= default:
        return None

    inst.segment_size = target
    inst.override_model_segment_size = True
    chunk_samples, sr = 0, 44100
    try:
        cfg = inst.model_data_cfgdict
        hop = int(getattr(cfg.model, "stft_hop_length", 0) or cfg.audio.hop_length)
        sr = int(cfg.audio.sample_rate)
        chunk_samples = hop * (target - 1)
        # 关键：让 step == chunk_size，彻底消除重叠带来的冗余前向
        inst.overlap = chunk_samples / sr
    except (AttributeError, TypeError, ValueError, ZeroDivisionError):
        pass
    chunk_sec = chunk_samples / sr if chunk_samples else 0.0
    _emit_progress(
        "分离分块自适应：dim_t {} → {}（{}% 档，块长 {:.1f}s，零重叠；缩短分块=用质量换速度）".format(
            default, target, scale, chunk_sec
        )
    )
    return default, target


def _emit_timing(separator, output_files, t_load, t_sep, file_tag=""):
    """打印这次分离的分块数量、耗时与实时倍率。

    纯自动策略必须自带可观测性：没有这行数据就分不清时间究竟花在 MPS 前向、
    GPU↔CPU 往返还是模型加载上，也就无法验证调参是否真有效。所有异常一律吞掉——
    诊断信息绝不能影响正常分离。
    """
    try:
        wav = next((f for f in output_files if os.path.isfile(f)), None)
        if wav is None:
            return
        import soundfile as sf
        info = sf.info(wav)
        duration = info.frames / float(info.samplerate)
        if duration <= 0:
            return

        chunk_note = ""
        inst = getattr(separator, "model_instance", None)
        cfg = getattr(inst, "model_data_cfgdict", None) if inst is not None else None
        if cfg is not None:
            try:
                hop = int(getattr(cfg.model, "stft_hop_length", 0) or cfg.audio.hop_length)
                dim_t = int(
                    inst.segment_size
                    if getattr(inst, "override_model_segment_size", False)
                    else cfg.inference.dim_t
                )
                chunk_sec = hop * max(dim_t - 1, 1) / float(cfg.audio.sample_rate)
                if chunk_sec > 0:
                    chunks = max(1, int(math.ceil(duration / chunk_sec)))
                    chunk_note = f"，分块 {chunks}×{chunk_sec:.1f}s"
            except (AttributeError, TypeError, ValueError, ZeroDivisionError):
                pass

        mem_note = ""
        try:
            import torch
            if torch.backends.mps.is_available():
                mem_note = f"，MPS 驻留 {torch.mps.current_allocated_memory() / 1048576:.0f}MB"
        except Exception:
            pass

        rate = duration / t_sep if t_sep > 0 else 0.0
        _emit_progress(
            "计时：加载 {:.1f}s，推理 {:.1f}s，音频 {:.0f}s{}，实时倍率 {:.1f}x{}".format(
                t_load, t_sep, duration, chunk_note, rate, mem_note
            ),
            file_tag,
        )
    except Exception:
        pass


def _get_separator(model_name=None):
    global _SEPARATOR
    
    target_model = model_name if model_name else _DEFAULT_MODEL
    
    # 如果已有实例且模型不一致，则销毁旧实例（TODO: 缓存多个模型？）
    if _SEPARATOR is not None:
        if getattr(_SEPARATOR, 'model_file_name', '') == target_model:
            # 复用实例时也要重算：可用内存可能已随其它任务起落而变化
            _apply_dim_t_policy(_SEPARATOR)
            return _SEPARATOR
        else:
            _SEPARATOR = None

    # 统一先由本项目下载器确保模型完整，避免 audio-separator 自行下载半成品
    _ensure_model(target_model)

    model_path = os.path.join(_MODEL_DIR, target_model)
    if not os.path.exists(model_path):
        _emit_progress(f"模型文件未找到，开始下载 {target_model}...")
    else:
        file_size_mb = os.path.getsize(model_path) / (1024 * 1024)
        _emit_progress(f"加载模型 {target_model} (约 {file_size_mb:.1f}MB)...")

    from audio_separator.separator import Separator
    _SEPARATOR = Separator(
        log_level=20,
        model_file_dir=_MODEL_DIR,
        output_dir=None,
        output_format="WAV",
        use_autocast=True,
    )
    _SEPARATOR.model_file_name = target_model # 记录当前加载的模型
    _emit_progress("模型加载中...")
    _SEPARATOR.load_model(target_model)
    _emit_progress(f"模型 {target_model} 加载完成")
    # 分块尺寸依赖模型自带的 dim_t，只能在加载完成后调整
    _apply_dim_t_policy(_SEPARATOR)
    return _SEPARATOR


def separate(input_path, vocal_dir, instrumental_dir, format="wav", file_tag="", model_name=None):
    t_start = time.time()
    basename = os.path.splitext(os.path.basename(input_path))[0]
    logger.info(f"vocal_sep: input={input_path}, model={model_name}")

    try:
        t_load0 = time.time()
        separator = _get_separator(model_name)
        t_load = time.time() - t_load0

        os.makedirs(vocal_dir, exist_ok=True)
        os.makedirs(instrumental_dir, exist_ok=True)

        out_dir = tempfile.mkdtemp()

        _emit_progress("开始分离...", file_tag)
        separator.output_dir = out_dir
        if hasattr(separator, 'model_instance') and separator.model_instance:
            separator.model_instance.output_dir = out_dir
        _emit_progress("正在处理音频 (BS-RoFormer MPS 加速)...", file_tag)
        t_sep0 = time.time()
        separator.separate(input_path)
        t_sep = time.time() - t_sep0
        _emit_progress("分离完成，查找输出文件...", file_tag)

        found = []
        for fname in os.listdir(out_dir):
            fp = os.path.join(out_dir, fname)
            if not os.path.isfile(fp):
                continue
            ext = os.path.splitext(fname)[1].lower()
            if ext in ['.wav', '.flac', '.mp3', '.ogg', '.m4a', '.aac']:
                found.append(fp)

        found.sort()
        _emit_timing(separator, found, t_load, t_sep, file_tag)

        vocal_path = ""
        instrumental_path = ""

        for src in found:
            fname = os.path.basename(src)
            fn_lower = fname.lower()

            if "vocals" in fn_lower or "voc" in fn_lower:
                dst = os.path.join(vocal_dir, f"vocal_{basename}.{format}")
                shutil.move(src, dst)
                vocal_path = dst
            elif "instrumental" in fn_lower or "inst" in fn_lower or "other" in fn_lower:
                dst = os.path.join(instrumental_dir, f"instrument_{basename}.{format}")
                shutil.move(src, dst)
                instrumental_path = dst
            elif "no_vocals" in fn_lower:
                dst = os.path.join(instrumental_dir, f"instrument_{basename}.{format}")
                shutil.move(src, dst)
                instrumental_path = dst

        # Scan remaining files in out_dir — files the loop didn't match
        def _scan_remaining():
            items = []
            for fname in os.listdir(out_dir):
                fp = os.path.join(out_dir, fname)
                if not os.path.isfile(fp):
                    continue
                ext = os.path.splitext(fname)[1].lower()
                if ext in ['.wav', '.flac', '.mp3', '.ogg', '.m4a', '.aac']:
                    items.append(fp)
            items.sort()
            return items

        remaining = _scan_remaining()
        if not vocal_path and remaining:
            dst = os.path.join(vocal_dir, f"vocal_{basename}.{format}")
            shutil.move(remaining[0], dst)
            vocal_path = dst

        remaining = _scan_remaining()
        if not instrumental_path and remaining:
            dst = os.path.join(instrumental_dir, f"instrument_{basename}.{format}")
            shutil.move(remaining[-1], dst)
            instrumental_path = dst

        shutil.rmtree(out_dir, ignore_errors=True)

        elapsed = time.time() - t_start
        _emit_progress(f"分离完成 ({elapsed:.1f}s)", file_tag)
        logger.info(f"vocal_sep: done in {elapsed:.1f}s")

        return {
            "ok": bool(vocal_path) and bool(instrumental_path),
            "vocal_path": vocal_path,
            "instrumental_path": instrumental_path,
            "message": f"分离完成 ({elapsed:.1f}s)\nvocal: {vocal_path}\ninstrumental: {instrumental_path}",
        }

    except Exception as e:
        import traceback
        logger.error(f"vocal_sep: {traceback.format_exc()}")
        return {
            "ok": False,
            "vocal_path": "",
            "instrumental_path": "",
            "message": f"分离失败: {e}",
        }
    finally:
        # 主动释放 MPS 显存，避免后续任务（如声音转换）发生 OOM
        try:
            import torch
            if torch.backends.mps.is_available():
                torch.mps.empty_cache()
        except Exception:
            pass


def separate_batch(input_dir, vocal_dir, instrumental_dir, format="wav", model_name=None):
    results = []
    audio_exts = {".wav", ".mp3", ".flac", ".ogg", ".m4a", ".aac", ".opus"}

    files = sorted([
        f for f in os.listdir(input_dir)
        if os.path.splitext(f)[1].lower() in audio_exts
    ])

    total_files = len(files)
    for idx, f in enumerate(files):
        file_tag = f"[{idx+1}/{total_files}]"
        _emit_progress(f"开始分离: {f}", file_tag, "file", idx + 1, total_files)
        input_path = os.path.join(input_dir, f)
        result = separate(input_path, vocal_dir, instrumental_dir, format, file_tag=file_tag, model_name=model_name)
        results.append(result)
        status = "完成" if result.get("ok") else "失败"
        _emit_progress(f"分离{status}: {f}", file_tag, "file", idx + 1, total_files)

    return results
