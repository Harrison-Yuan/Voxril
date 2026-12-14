# SPDX-License-Identifier: MIT
# Derived from RVC-Project/Retrieval-based-Voice-Conversion-WebUI
# Copyright (c) 2023 liujing04, 源文雨, Ftps

import json
import os
import signal
import sys
import logging
import warnings

# Suppress PyTorch deprecation/MPS warnings that clutter log but are harmless
warnings.filterwarnings("ignore", category=FutureWarning)
warnings.filterwarnings("ignore", category=UserWarning, module="torch")

logger = logging.getLogger(__name__)

now_dir = os.getcwd()
sys.path.append(os.path.join(now_dir))

import datetime

from infer.lib.train import utils

hps = utils.get_hparams()
os.environ["CUDA_VISIBLE_DEVICES"] = hps.gpus.replace("-", ",")
n_gpus = len(hps.gpus.split("-"))
from random import randint, shuffle

import torch

# Apple Silicon — unified memory, do NOT set HIGH_WATERMARK_RATIO
# (incompatible with default_low_watermark_ratio_unified = 1.4)
if torch.backends.mps.is_available():
    os.environ.pop("PYTORCH_MPS_HIGH_WATERMARK_RATIO", None)
    os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

if torch.cuda.is_available():
    from torch.cuda.amp import GradScaler, autocast
elif torch.backends.mps.is_available():
    from torch.amp import autocast, GradScaler
else:
    from torch.cuda.amp import GradScaler, autocast

_amp_device_type = "cuda" if torch.cuda.is_available() else ("mps" if torch.backends.mps.is_available() else "cpu")

if _amp_device_type == "mps":
    def _mps_autocast(enabled=True):
        return autocast("mps", enabled=enabled)
    _amp_autocast = _mps_autocast
    _scaler_device = "mps"
else:
    _amp_autocast = autocast
    _scaler_device = "cuda"

# torch.cuda.amp.GradScaler（旧 API）的首个位置参数是 init_scale 而非 device，
# 传 "cuda" 会被 float() 转换直接崩（Windows CUDA 用户训练起不来，issue 反馈）。
# torch.amp.GradScaler（新 API）则要求 device 首参。按签名探测，不猜版本。
import inspect as _inspect

_scaler_takes_device = "device" in _inspect.signature(GradScaler.__init__).parameters


def _make_grad_scaler(enabled):
    if _scaler_takes_device:
        return GradScaler(_scaler_device, enabled=enabled)
    return GradScaler(enabled=enabled)

torch.backends.cudnn.deterministic = False
torch.backends.cudnn.benchmark = False
from time import sleep
from time import time as ttime

import torch.distributed as dist
import torch.multiprocessing as mp
from torch.nn import functional as F
from torch.nn.parallel import DistributedDataParallel as DDP
from torch.utils.data import DataLoader
from torch.utils.tensorboard import SummaryWriter

from infer.lib.infer_pack import commons
from infer.lib.train.data_utils import (
    DistributedBucketSampler,
    TextAudioCollate,
    TextAudioCollateMultiNSFsid,
    TextAudioLoader,
    TextAudioLoaderMultiNSFsid,
)

from infer.lib.infer_pack.models import (
    SynthesizerTrnMs768NSFsid as RVC_Model_f0,
    SynthesizerTrnMs768NSFsid_nono as RVC_Model_nof0,
    MultiPeriodDiscriminatorV2 as MultiPeriodDiscriminator,
)

from infer.lib.train.losses import (
    discriminator_loss,
    feature_loss,
    generator_loss,
    kl_loss,
)
from infer.lib.train.mel_processing import mel_spectrogram_torch, spec_to_mel_torch
from infer.lib.train.process_ckpt import savee

global_step = 0

# ── 优雅停止 / 续训状态 ────────────────────────────────────────────────
# 宿主（train.rs::stop_training）用 SIGTERM 杀训练进程，而 SIGTERM 默认直接终止
# 进程、不会补写定点。结果是停止点会退回到上一个 save_every_epoch，白跑若干轮，
# 严重时（首个保存周期之前）定点根本不存在，重开就是从头训练。
# 这里保存住 run() 里的对象引用，让信号处理器能就地补写一次定点。
_stop_state = {"armed": False, "ctx": None}


def _report(message, logger=None):
    """把关键标记同时写到 stdout（宿主会收进 train.log）和 train.log。

    信号处理器里不能依赖 logging 的文件 handler，因此 print 是主通道。
    """
    print(message, flush=True)
    if logger is not None:
        try:
            logger.info(message)
        except Exception:
            pass


def _write_train_state(epoch, status):
    """落盘当前进度，供进程被杀/崩溃后宿主回填训练轮次。"""
    try:
        with open(
            os.path.join(hps.model_dir, "train_state.json"), "w", encoding="utf-8"
        ) as f:
            json.dump(
                {
                    "epoch": int(epoch),
                    "global_step": int(global_step),
                    "total_epoch": int(hps.total_epoch),
                    "save_every_epoch": int(hps.save_every_epoch),
                    "status": status,
                }
            , f)
    except OSError:
        # 进度文件只是给宿主看的旁证，写失败不该打断训练
        pass


def _checkpoint_tag():
    """if_latest=1 时定点名固定（原地覆盖），否则按 global_step 滚动。"""
    return "2333333" if int(hps.if_latest) == 1 else str(global_step)


def _save_training_checkpoints(net_g, net_d, optim_g, optim_d, epoch, logger=None):
    """写出 G/D 定点（含 optimizer 状态）与进度文件。

    续训要求 G/D 成对存在，任一侧写失败都视为本次保存失败并如实上报，
    避免留下"看起来有定点、实际不可续"的半成品。
    """
    tag = _checkpoint_tag()
    path_g = os.path.join(hps.model_dir, "G_%s.pth" % tag)
    path_d = os.path.join(hps.model_dir, "D_%s.pth" % tag)
    try:
        utils.save_checkpoint(
            net_g, optim_g, hps.train.learning_rate, epoch, path_g
        )
        utils.save_checkpoint(
            net_d, optim_d, hps.train.learning_rate, epoch, path_d
        )
    except Exception as exc:
        _report(
            "[CHECKPOINT_SAVE_FAILED] epoch=%s err=%s: %s"
            % (epoch, exc.__class__.__name__, exc),
            logger,
        )
        return False
    if tag != "2333333":
        utils.clean_old_checkpoints(hps.model_dir, "G_*.pth")
        utils.clean_old_checkpoints(hps.model_dir, "D_*.pth")
    _write_train_state(epoch, "saved")
    _report("[CHECKPOINT_SAVED] epoch=%s step=%s" % (epoch, global_step), logger)
    return True


def _handle_stop_signal(signum, frame):
    """收到 SIGTERM/SIGINT：先补写定点，再退出，让"停止"不丢进度。

    重复信号不再尝试保存，直接退出，避免宿主轮询超时后强杀时卡在写盘上。
    """
    name = signal.Signals(signum).name if hasattr(signal, "Signals") else str(signum)
    ctx = _stop_state["ctx"]
    if not _stop_state["armed"]:
        _stop_state["armed"] = True
        if ctx is not None:
            _report("[STOP_REQUESTED] signal=%s epoch=%s" % (name, ctx["epoch"]), ctx["logger"])
            if _save_training_checkpoints(
                ctx["net_g"], ctx["net_d"], ctx["optim_g"], ctx["optim_d"], ctx["epoch"], ctx["logger"]
            ):
                _report("[GRACEFUL_STOP] epoch=%s step=%s" % (ctx["epoch"], global_step), ctx["logger"])
    os._exit(0)


def _pair_checkpoint_path(dir_path, pattern):
    """取最新定点路径；不存在时返回 None（latest_checkpoint_path 会 IndexError）。"""
    import glob as _glob

    f_list = _glob.glob(os.path.join(dir_path, pattern))
    if not f_list:
        return None
    f_list.sort(key=lambda f: int("".join(filter(str.isdigit, os.path.basename(f)))))
    return f_list[-1]


def _load_pretrain_pair(net_g, net_d, logger):
    """加载预训练底模，作为无法续训时的起点。"""
    if hps.pretrainG != "":
        if not os.path.exists(hps.pretrainG):
            raise FileNotFoundError(f"预训练 Generator 不存在: {hps.pretrainG}")
        state_g = _load_pretrain_state(hps.pretrainG)
        net_g_module = net_g.module if hasattr(net_g, "module") else net_g
        net_g_module.load_state_dict(state_g, strict=False)
        logger.info("loaded pretrained %s", hps.pretrainG)
    if hps.pretrainD != "":
        if not os.path.exists(hps.pretrainD):
            raise FileNotFoundError(f"预训练 Discriminator 不存在: {hps.pretrainD}")
        state_d = _load_pretrain_state(hps.pretrainD)
        net_d_module = net_d.module if hasattr(net_d, "module") else net_d
        net_d_module.load_state_dict(state_d)
        logger.info("loaded pretrained %s", hps.pretrainD)


class EpochRecorder:
    def __init__(self):
        self.last_time = ttime()

    def record(self):
        now_time = ttime()
        elapsed_time = now_time - self.last_time
        self.last_time = now_time
        elapsed_time_str = str(datetime.timedelta(seconds=elapsed_time))
        current_time = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        return f"[{current_time}] | ({elapsed_time_str})"


def _load_pretrain_state(path):
    """读取预训练/续训权重。

    兼容两种格式：RVC 官方预训练底的 "model" 键，以及 model.pth 的 "weight" 键。
    读不到权重时直接抛错，避免静默地从零开始训练。
    """
    obj = torch.load(path, map_location="cpu")
    if not isinstance(obj, dict):
        raise ValueError(f"权重文件不是 dict: {path}")
    state = obj.get("model") or obj.get("weight")
    if not state:
        raise KeyError(f"权重文件缺少 'model'/'weight' 键: {path}")
    if all(k.startswith("module.") for k in state):
        state = {k[len("module."):]: v for k, v in state.items()}
    return state


def _prepare_training_device():
    """打印训练设备，并按 RVC 官方实践决定是否启用 AMP 半精度。

    - CUDA 且算力 ≥7.0（Volta / RTX 20 系及以上）才开 fp16：更老的卡 fp16 反而更慢。
    - 只改运行时 hps，不动 configs/v2/*.json 模板（推理端仍按 fp32 约定）。
    """
    if not torch.cuda.is_available():
        print(
            "[train] 未检测到 CUDA，使用 CPU 训练；"
            "可在「模型管理」页安装 GPU 加速后重试",
            flush=True,
        )
        return
    name = torch.cuda.get_device_name(0)
    total_gb = torch.cuda.get_device_properties(0).total_memory / (1024 ** 3)
    try:
        major, _minor = torch.cuda.get_device_capability(0)
    except Exception:
        major = 0
    if major >= 7:
        hps.train.fp16_run = True
        print(
            f"[train] 训练设备：CUDA · {name}（{total_gb:.1f} GB 显存）· AMP fp16",
            flush=True,
        )
    else:
        print(
            f"[train] 训练设备：CUDA · {name}（{total_gb:.1f} GB 显存）· "
            "算力不足 7.0，保持 fp32",
            flush=True,
        )


def main():
    _prepare_training_device()
    n_gpus = torch.cuda.device_count()

    if torch.cuda.is_available() == False and torch.backends.mps.is_available() == True:
        n_gpus = 1
    if n_gpus < 1:
        print("NO GPU DETECTED: falling back to CPU - this may take a while")
        n_gpus = 1

    # macOS MPS / Windows: avoid multiprocessing which causes issues with Metal
    # and with the spawn start method (each worker would re-import the script).
    if n_gpus == 1 and sys.platform in ("darwin", "win32"):
        os.environ["MASTER_ADDR"] = "localhost"
        os.environ["MASTER_PORT"] = str(randint(20000, 55555))
        logger = utils.get_logger(hps.model_dir)
        run(0, 1, hps, logger)
        return

    os.environ["MASTER_ADDR"] = "localhost"
    os.environ["MASTER_PORT"] = str(randint(20000, 55555))
    children = []
    logger = utils.get_logger(hps.model_dir)
    for i in range(n_gpus):
        subproc = mp.Process(
            target=run,
            args=(i, n_gpus, hps, logger),
        )
        children.append(subproc)
        subproc.start()

    for i in range(n_gpus):
        children[i].join()


def run(rank, n_gpus, hps, logger: logging.Logger):
    global global_step
    if rank == 0:
        # logger = utils.get_logger(hps.model_dir)
        logger.info(hps)
        # utils.check_git_hash(hps.model_dir)
        writer = SummaryWriter(log_dir=hps.model_dir)
        writer_eval = SummaryWriter(log_dir=os.path.join(hps.model_dir, "eval"))

    dist.init_process_group(
        backend="gloo", init_method="env://", world_size=n_gpus, rank=rank
    )
    torch.manual_seed(hps.train.seed)
    device = torch.device("cuda", rank) if torch.cuda.is_available() else (torch.device("mps") if torch.backends.mps.is_available() else torch.device("cpu"))
    if torch.cuda.is_available():
        torch.cuda.set_device(rank)

    if hps.if_f0 == 1:
        train_dataset = TextAudioLoaderMultiNSFsid(hps.data.training_files, hps.data)
    else:
        train_dataset = TextAudioLoader(hps.data.training_files, hps.data)
    train_sampler = DistributedBucketSampler(
        train_dataset,
        hps.train.batch_size * n_gpus,
        # [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1200,1400],  # 16s
        [100, 200, 300, 400, 500, 600, 700, 800, 900],  # 16s
        num_replicas=n_gpus,
        rank=rank,
        shuffle=True,
    )
    # It is possible that dataloader's workers are out of shared memory. Please try to raise your shared memory limit.
    # num_workers=8 -> num_workers=4
    if hps.if_f0 == 1:
        collate_fn = TextAudioCollateMultiNSFsid()
    else:
        collate_fn = TextAudioCollate()
    # DataLoader 进程数优先采用宿主按实时资源下发的值；未注入时保持原来按设备一刀切。
    # MPS 上多进程 DataLoader 容易踩共享内存与 fork 安全问题，因此仍给它一个上限。
    try:
        _workers_from_host = int(os.environ.get("VOXRIL_TRAIN_NUM_WORKERS", "0") or 0)
    except ValueError:
        _workers_from_host = 0
    # 注意用 device.type 而不是 str(device)：torch.device("cuda", 0) 的字符串形式
    # 是 "cuda:0"，按 "cuda" 比较恒为 False，会让 CUDA 上拿不到 worker 与 pinned memory。
    _dev = device.type
    _workers_default = 0 if _dev == "mps" else (2 if _dev == "cuda" else 0)
    if _dev == "mps":
        num_workers = min(_workers_from_host, 2)
    elif _workers_from_host > 0:
        num_workers = _workers_from_host
    else:
        # 宿主显式下发 0（小内存机器）时要尊重它，不能被 `or` 覆盖回默认值
        num_workers = _workers_default
    train_loader = DataLoader(
        train_dataset,
        num_workers=num_workers,
        shuffle=False,
        # RVC 官方在 CUDA 上开 pin_memory，配合下面的 non_blocking 才能让
        # H2D 拷贝与计算重叠；CPU / MPS 上没有收益，关掉省内存。
        pin_memory=(_dev == "cuda"),
        collate_fn=collate_fn,
        batch_sampler=train_sampler,
        persistent_workers=False,
        prefetch_factor=None,
    )
    if hps.if_f0 == 1:
        net_g = RVC_Model_f0(
            hps.data.filter_length // 2 + 1,
            hps.train.segment_size // hps.data.hop_length,
            **hps.model,
            is_half=hps.train.fp16_run,
            sr=hps.sample_rate,
        )
    else:
        net_g = RVC_Model_nof0(
            hps.data.filter_length // 2 + 1,
            hps.train.segment_size // hps.data.hop_length,
            **hps.model,
            is_half=hps.train.fp16_run,
        )
    if str(device) != "cpu":
        net_g = net_g.to(device)
    net_d = MultiPeriodDiscriminator(hps.model.use_spectral_norm)
    if str(device) != "cpu":
        net_d = net_d.to(device)

    optim_g = torch.optim.AdamW(
        net_g.parameters(),
        hps.train.learning_rate,
        betas=hps.train.betas,
        eps=hps.train.eps,
    )
    optim_d = torch.optim.AdamW(
        net_d.parameters(),
        hps.train.learning_rate,
        betas=hps.train.betas,
        eps=hps.train.eps,
    )
    # net_g = DDP(net_g, device_ids=[rank], find_unused_parameters=True)
    # net_d = DDP(net_d, device_ids=[rank], find_unused_parameters=True)
    if hasattr(torch, "xpu") and torch.xpu.is_available():
        pass
    elif str(device) == "cuda":
        net_g = DDP(net_g, device_ids=[rank])
        net_d = DDP(net_d, device_ids=[rank])
    elif str(device) == "cpu":
        net_g = DDP(net_g)
        net_d = DDP(net_d)

    # 续训判定必须显式：原先的裸 except 会把"G/D 缺一侧""存档键名不符"
    # "反序列化失败"等所有情况一律吞成"首次训练"，静默从预训练底模重来。
    epoch_str = 1
    global_step = 0
    ckpt_g = _pair_checkpoint_path(hps.model_dir, "G_*.pth")
    ckpt_d = _pair_checkpoint_path(hps.model_dir, "D_*.pth")
    resumed = False
    # 只有 rank 0 持有写进 train.log 的 logger，其余 rank 走 stdout 以免 None 调用
    rlog = logger if rank == 0 else None

    if ckpt_g is None and ckpt_d is None:
        _report("[RESUME_NONE] 工作位无定点文件，按新训练启动", rlog)
        _load_pretrain_pair(net_g, net_d, rlog or logging.getLogger(__name__))
    elif ckpt_g is None or ckpt_d is None:
        missing = "G_*.pth" if ckpt_g is None else "D_*.pth"
        _report(
            "[RESUME_FAILED] 定点不完整，缺少 %s；按新训练从预训练底模开始，已有进度无法续用" % missing,
            rlog,
        )
        _load_pretrain_pair(net_g, net_d, rlog or logging.getLogger(__name__))
    else:
        try:
            _, _, _, epoch_d = utils.load_checkpoint(ckpt_d, net_d, optim_d)
            _, _, _, epoch_str = utils.load_checkpoint(ckpt_g, net_g, optim_g)
            epoch_str = int(epoch_str)
            epoch_d = int(epoch_d)
            global_step = (epoch_str - 1) * len(train_loader)
            resumed = True
            _report(
                "[RESUME_OK] epoch=%s step=%s from=%s" % (epoch_str, global_step, ckpt_g),
                rlog,
            )
            if epoch_d != epoch_str:
                _report(
                    "[RESUME_MISMATCH] G epoch=%s 与 D epoch=%s 不一致，按 G 的轮次继续"
                    % (epoch_str, epoch_d),
                    rlog,
                )
        except Exception as exc:
            epoch_str = 1
            global_step = 0
            _report(
                "[RESUME_FAILED] 定点加载失败（%s: %s）；按新训练从预训练底模开始"
                % (exc.__class__.__name__, exc),
                rlog,
            )
            _load_pretrain_pair(net_g, net_d, rlog or logging.getLogger(__name__))

    if resumed and epoch_str > hps.total_epoch:
        # 目标轮次不比已有定点高，训练循环会一轮都不跑；直接判定"已是最新"，
        # 别让宿主把它当成异常退出。
        _report(
            "[RESUME_NOOP] 已有定点 epoch=%s 不低于目标 total_epoch=%s，无需续训"
            % (epoch_str, hps.total_epoch),
            rlog,
        )
        if rank == 0:
            _write_train_state(epoch_str, "up_to_date")
        return

    if rank == 0:
        # 把保存所需引用交给信号处理器，让 stop_training 的 SIGTERM 变成"先落盘再退"
        _stop_state["ctx"] = {
            "net_g": net_g,
            "net_d": net_d,
            "optim_g": optim_g,
            "optim_d": optim_d,
            "epoch": epoch_str,
            "hps": hps,
            "logger": logger,
        }
        for _sig in (signal.SIGTERM, signal.SIGINT):
            try:
                signal.signal(_sig, _handle_stop_signal)
            except (ValueError, OSError, RuntimeError):
                # 非主线程或平台不支持时放弃挂钩，停止行为退化为原有强杀
                pass
        # train_state.epoch 表示"已跑完的轮数"，续训起点因此比 epoch_str 少一
        _write_train_state(epoch_str - 1 if resumed else 0, "running")

    scheduler_g = torch.optim.lr_scheduler.ExponentialLR(
        optim_g, gamma=hps.train.lr_decay, last_epoch=epoch_str - 2
    )
    scheduler_d = torch.optim.lr_scheduler.ExponentialLR(
        optim_d, gamma=hps.train.lr_decay, last_epoch=epoch_str - 2
    )

    scaler = _make_grad_scaler(hps.train.fp16_run)

    cache = []
    for epoch in range(epoch_str, hps.total_epoch + 1):
        if rank == 0 and _stop_state["ctx"] is not None:
            # 信号处理器要按"正在跑的这一轮"落盘，否则会退回上一轮
            _stop_state["ctx"]["epoch"] = epoch
        if rank == 0:
            train_and_evaluate(
                rank,
                epoch,
                hps,
                [net_g, net_d],
                [optim_g, optim_d],
                [scheduler_g, scheduler_d],
                scaler,
                [train_loader, None],
                logger,
                [writer, writer_eval],
                cache,
            )
        else:
            train_and_evaluate(
                rank,
                epoch,
                hps,
                [net_g, net_d],
                [optim_g, optim_d],
                [scheduler_g, scheduler_d],
                scaler,
                [train_loader, None],
                None,
                None,
                cache,
            )
        scheduler_g.step()
        scheduler_d.step()
        
        if str(device) == "mps":
            torch.mps.empty_cache()


def train_and_evaluate(
    rank, epoch, hps, nets, optims, schedulers, scaler, loaders, logger, writers, cache
):
    net_g, net_d = nets
    optim_g, optim_d = optims
    scheduler_g, scheduler_d = schedulers
    train_loader, eval_loader = loaders
    if writers is not None:
        writer, writer_eval = writers
        
    device = next(net_g.parameters()).device
    if rank == 0: logger.info(f"========> Training using device: {device} <========")

    train_loader.batch_sampler.set_epoch(epoch)
    global global_step

    net_g.train()
    net_d.train()

    # Prepare data iterator
    if hps.if_cache_data_in_gpu == True:
        # Use Cache
        data_iterator = cache
        if cache == []:
            # Make new cache
            for batch_idx, info in enumerate(train_loader):
                # Unpack
                if hps.if_f0 == 1:
                    (
                        phone,
                        phone_lengths,
                        pitch,
                        pitchf,
                        spec,
                        spec_lengths,
                        wave,
                        wave_lengths,
                        sid,
                    ) = info
                else:
                    (
                        phone,
                        phone_lengths,
                        spec,
                        spec_lengths,
                        wave,
                        wave_lengths,
                        sid,
                    ) = info
                # Load on CUDA
                if str(device) != "cpu":
                    phone = phone.to(device, non_blocking=True)
                    phone_lengths = phone_lengths.to(device, non_blocking=True)
                    if hps.if_f0 == 1:
                        pitch = pitch.to(device, non_blocking=True)
                        pitchf = pitchf.to(device, non_blocking=True)
                    sid = sid.to(device, non_blocking=True)
                    spec = spec.to(device, non_blocking=True)
                    spec_lengths = spec_lengths.to(device, non_blocking=True)
                    wave = wave.to(device, non_blocking=True)
                    wave_lengths = wave_lengths.to(device, non_blocking=True)
                # Cache on list
                if hps.if_f0 == 1:
                    cache.append(
                        (
                            batch_idx,
                            (
                                phone,
                                phone_lengths,
                                pitch,
                                pitchf,
                                spec,
                                spec_lengths,
                                wave,
                                wave_lengths,
                                sid,
                            ),
                        )
                    )
                else:
                    cache.append(
                        (
                            batch_idx,
                            (
                                phone,
                                phone_lengths,
                                spec,
                                spec_lengths,
                                wave,
                                wave_lengths,
                                sid,
                            ),
                        )
                    )
        else:
            # Load shuffled cache
            shuffle(cache)
    else:
        # Loader
        data_iterator = enumerate(train_loader)

    # Run steps
    epoch_recorder = EpochRecorder()
    for batch_idx, info in data_iterator:
        # Data
        ## Unpack
        if hps.if_f0 == 1:
            (
                phone,
                phone_lengths,
                pitch,
                pitchf,
                spec,
                spec_lengths,
                wave,
                wave_lengths,
                sid,
            ) = info
        else:
            phone, phone_lengths, spec, spec_lengths, wave, wave_lengths, sid = info
        ## Load on CUDA
        if (hps.if_cache_data_in_gpu == False) and str(device) != "cpu":
            phone = phone.to(device, non_blocking=True)
            phone_lengths = phone_lengths.to(device, non_blocking=True)
            if hps.if_f0 == 1:
                pitch = pitch.to(device, non_blocking=True)
                pitchf = pitchf.to(device, non_blocking=True)
            sid = sid.to(device, non_blocking=True)
            spec = spec.to(device, non_blocking=True)
            spec_lengths = spec_lengths.to(device, non_blocking=True)
            wave = wave.to(device, non_blocking=True)
            # wave_lengths = wave_lengths.to(device, non_blocking=True)

        # Calculate
        with _amp_autocast(enabled=hps.train.fp16_run):
            if hps.if_f0 == 1:
                (
                    y_hat,
                    ids_slice,
                    x_mask,
                    z_mask,
                    (z, z_p, m_p, logs_p, m_q, logs_q),
                ) = net_g(phone, phone_lengths, pitch, pitchf, spec, spec_lengths, sid)
            else:
                (
                    y_hat,
                    ids_slice,
                    x_mask,
                    z_mask,
                    (z, z_p, m_p, logs_p, m_q, logs_q),
                ) = net_g(phone, phone_lengths, spec, spec_lengths, sid)
            mel = spec_to_mel_torch(
                spec,
                hps.data.filter_length,
                hps.data.n_mel_channels,
                hps.data.sampling_rate,
                hps.data.mel_fmin,
                hps.data.mel_fmax,
            )
            y_mel = commons.slice_segments(
                mel, ids_slice, hps.train.segment_size // hps.data.hop_length
            )
            with _amp_autocast(enabled=False):
                if y_hat.size(-1) > hps.train.segment_size:
                    offset = (y_hat.size(-1) - hps.train.segment_size) // 2
                    y_hat = y_hat[:, :, offset:offset + hps.train.segment_size]
                y_hat_mel = mel_spectrogram_torch(
                    y_hat.float().squeeze(1),
                    hps.data.filter_length,
                    hps.data.n_mel_channels,
                    hps.data.sampling_rate,
                    hps.data.hop_length,
                    hps.data.win_length,
                    hps.data.mel_fmin,
                    hps.data.mel_fmax,
                )
            if hps.train.fp16_run == True:
                y_hat_mel = y_hat_mel.half()
            wave = commons.slice_segments(
                wave, ids_slice * hps.data.hop_length, hps.train.segment_size
            )  # slice

            # Discriminator
            y_d_hat_r, y_d_hat_g, _, _ = net_d(wave, y_hat.detach())
            with _amp_autocast(enabled=False):
                loss_disc, losses_disc_r, losses_disc_g = discriminator_loss(
                    y_d_hat_r, y_d_hat_g
                )
        optim_d.zero_grad()
        scaler.scale(loss_disc).backward()
        scaler.unscale_(optim_d)
        grad_norm_d = commons.clip_grad_value_(net_d.parameters(), None)
        scaler.step(optim_d)

        with _amp_autocast(enabled=hps.train.fp16_run):
            # Generator
            y_d_hat_r, y_d_hat_g, fmap_r, fmap_g = net_d(wave, y_hat)
            with _amp_autocast(enabled=False):
                loss_mel = F.l1_loss(y_mel, y_hat_mel) * hps.train.c_mel
                loss_kl = kl_loss(z_p, logs_q, m_p, logs_p, z_mask) * hps.train.c_kl
                loss_fm = feature_loss(fmap_r, fmap_g)
                loss_gen, losses_gen = generator_loss(y_d_hat_g)
                loss_gen_all = loss_gen + loss_fm + loss_mel + loss_kl
        
        optim_g.zero_grad()
        scaler.scale(loss_gen_all).backward()
        scaler.unscale_(optim_g)
        grad_norm_g = commons.clip_grad_value_(net_g.parameters(), None)
        scaler.step(optim_g)
        scaler.update()

        if str(device) == "mps" and global_step % 50 == 0:
            torch.mps.empty_cache()

        if rank == 0:
            if global_step % hps.train.log_interval == 0:
                lr = optim_g.param_groups[0]["lr"]
                if str(next(net_g.parameters()).device) == "mps":
                    current_mem = torch.mps.current_allocated_memory() // 1024 // 1024
                    driver_mem = torch.mps.driver_allocated_memory() // 1024 // 1024
                    logger.info(
                        "Train Epoch: {} [{:.0f}%] MPS mem: {}MB (driver: {}MB)".format(
                            epoch, 100.0 * batch_idx / len(train_loader), current_mem, driver_mem
                        )
                    )
                else:
                    logger.info(
                        "Train Epoch: {} [{:.0f}%]".format(
                            epoch, 100.0 * batch_idx / len(train_loader)
                        )
                    )
                # Amor For Tensorboard display
                if loss_mel > 75:
                    loss_mel = 75
                if loss_kl > 9:
                    loss_kl = 9

                logger.info([global_step, lr])
                logger.info(
                    f"loss_disc={loss_disc:.3f}, loss_gen={loss_gen:.3f}, loss_fm={loss_fm:.3f},loss_mel={loss_mel:.3f}, loss_kl={loss_kl:.3f}"
                )
                scalar_dict = {
                    "loss/g/total": loss_gen_all,
                    "loss/d/total": loss_disc,
                    "learning_rate": lr,
                    "grad_norm_d": grad_norm_d,
                    "grad_norm_g": grad_norm_g,
                }
                scalar_dict.update(
                    {
                        "loss/g/fm": loss_fm,
                        "loss/g/mel": loss_mel,
                        "loss/g/kl": loss_kl,
                    }
                )

                scalar_dict.update(
                    {"loss/g/{}".format(i): v for i, v in enumerate(losses_gen)}
                )
                scalar_dict.update(
                    {"loss/d_r/{}".format(i): v for i, v in enumerate(losses_disc_r)}
                )
                scalar_dict.update(
                    {"loss/d_g/{}".format(i): v for i, v in enumerate(losses_disc_g)}
                )
                image_dict = {
                    "slice/mel_org": utils.plot_spectrogram_to_numpy(
                        y_mel[0].data.cpu().numpy()
                    ),
                    "slice/mel_gen": utils.plot_spectrogram_to_numpy(
                        y_hat_mel[0].data.cpu().numpy()
                    ),
                    "all/mel": utils.plot_spectrogram_to_numpy(
                        mel[0].data.cpu().numpy()
                    ),
                }
                utils.summarize(
                    writer=writer,
                    global_step=global_step,
                    images=image_dict,
                    scalars=scalar_dict,
                )
        global_step += 1
    # /Run steps

    if epoch % hps.save_every_epoch == 0 and rank == 0:
        _save_training_checkpoints(net_g, net_d, optim_g, optim_d, epoch, logger)
        if hps.save_every_weights == "1":
            if hasattr(net_g, "module"):
                ckpt = net_g.module.state_dict()
            else:
                ckpt = net_g.state_dict()
            logger.info(
                "saving ckpt %s_e%s:%s"
                % (
                    hps.name,
                    epoch,
                    savee(
                        ckpt,
                        hps.sample_rate,
                        hps.if_f0,
                        hps.name + "_e%s_s%s" % (epoch, global_step),
                        epoch,
                        hps.version,
                        hps,
                    ),
                )
            )
        if str(device) == "mps":
            torch.mps.empty_cache()

    if rank == 0:
        logger.info("====> Epoch: {} {}".format(epoch, epoch_recorder.record()))
        # 逐轮回写进度：定点可能几十轮才落一次，但界面要能如实显示停在哪一轮
        _write_train_state(epoch, "running")
    if epoch >= hps.total_epoch and rank == 0:
        logger.info("Training is done. The program is closed.")

        if hasattr(net_g, "module"):
            ckpt = net_g.module.state_dict()
        else:
            ckpt = net_g.state_dict()
        logger.info(
            "saving final ckpt:%s"
            % (
                savee(
                    ckpt, hps.sample_rate, hps.if_f0, hps.name, epoch, hps.version, hps
                )
            )
        )
        utils.clean_old_checkpoints(hps.model_dir, "G_*.pth")
        utils.clean_old_checkpoints(hps.model_dir, "D_*.pth")
        _write_train_state(epoch, "done")
        sleep(1)
        os._exit(2333333)


if __name__ == "__main__":
    main()
