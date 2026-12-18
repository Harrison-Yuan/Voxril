"""
检查并下载项目必需模型文件，支持单模型下载、状态查询。

特性：
- 多下载源：官方 / 国内镜像 / 自定义，自动模式按可用性排序
- 断点续传：中断后保留 .part，下次从断点继续
- 完整性校验：已知文件的 SHA256 + 精确字节数 + 大小下限
- 失败自动切换下一个源

每行以 [MODEL] 标记输出，便于前端通过 Tauri 事件流捕获。
"""
import argparse
import hashlib
import json
import os
import shutil
import sys
import time
from contextlib import contextmanager
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

# Parse CLI arguments first (overrides RVC_DATA_DIR env)
_parser = argparse.ArgumentParser(add_help=False)
_parser.add_argument("--data-dir")
_parser.add_argument("--source", default="auto")
_parser.add_argument("--hf-endpoint", default="")
_parser.add_argument("--gh-proxy", default="")
_known, _rest = _parser.parse_known_args()
if _known.data_dir:
    os.environ["RVC_DATA_DIR"] = _known.data_dir

# 下载源：auto（自动排序）| official（官方）| cn（国内镜像）| custom（自定义）
SOURCE = (_known.source or "auto").strip().lower()
HF_ENDPOINT_OVERRIDE = (_known.hf_endpoint or "").strip().rstrip("/")
GH_PROXY_OVERRIDE = (_known.gh_proxy or "").strip().rstrip("/")

DEFAULT_HF = "https://huggingface.co"
MIRROR_HF = "https://hf-mirror.com"
# 公共 GitHub 加速前缀；仅在自动/国内模式下作为直连失败后的回退
GH_PROXIES = ["https://ghfast.top", "https://gh-proxy.com"]

# Use RVC_DATA_DIR if set (from Rust), otherwise fall back to project root
_env_data = os.environ.get("RVC_DATA_DIR")
if _env_data:
    ASSETS_DIR = Path(_env_data) / "assets"
else:
    ASSETS_DIR = Path(__file__).resolve().parent.parent / "assets"

PRETRAINED_DIR = ASSETS_DIR / "pretrained_v2"


def _pretrained(model_id, sha256, size_bytes, min_mb):
    """RVC v2 预训练底模条目。

    校验和取自 huggingface 的 LFS oid（与训练页 `assets/pretrained_v2/{id}.pth`
    的命名一一对应）；`min_mb` 刻意留了余量，只用来挡住明显半截的文件，
    真正的完整性由 sha256 判定。
    """
    return {
        "path": PRETRAINED_DIR / f"{model_id}.pth",
        "repo": "lj1995/VoiceConversionWebUI",
        "file": f"pretrained_v2/{model_id}.pth",
        "sha256": sha256,
        "min_mb": min_mb,
        "size": size_bytes,
        "name": f"RVC v2 预训练 {model_id}",
    }


# 12 个底模 = {G,D} × {f0,非f0} × {32k,40k,48k}。模型管理页只展示训练默认要的
# f0G40k / f0D40k 两项；其余采样率由训练页在缺文件时按需静默下载。
PRETRAINED_MODELS = {
    "f0G32k": _pretrained("f0G32k", "2332611297b8d88c7436de8f17ef5f07a2119353e962cd93cda5806d59a1133d", 73950049, 60),
    "f0G40k": _pretrained("f0G40k", "3b2c44035e782c4b14ddc0bede9e2f4a724d025cd073f736d4f43708453adfcb", 73106273, 60),
    "f0G48k": _pretrained("f0G48k", "b5d51f589cc3632d4eae36a315b4179397695042edc01d15312e1bddc2b764a4", 75465569, 60),
    "f0D32k": _pretrained("f0D32k", "bd7134e7793674c85474d5145d2d982e3c5d8124fc7bb6c20f710ed65808fa8a", 142875703, 100),
    "f0D40k": _pretrained("f0D40k", "6b6ab091e70801b28e3f41f335f2fc5f3f35c75b39ae2628d419644ec2b0fa09", 142875703, 100),
    "f0D48k": _pretrained("f0D48k", "2269b73c7a4cf34da09aea99274dabf99b2ddb8a42cbfb065fb3c0aa9a2fc748", 142875703, 100),
    "G32k": _pretrained("G32k", "869b26a47f75168d6126f64ac39e6de5247017a8658cfd68aca600f7323efb9f", 73811639, 60),
    "G40k": _pretrained("G40k", "a3843da7fde33db1dab176146c70d6c2df06eafe9457f4e3aa10024e9c6a4b69", 72959671, 60),
    "G48k": _pretrained("G48k", "2e2b1581a436d07a76b10b9d38765f64aa02836dc65c7dee1ce4140c11ea158b", 75318967, 60),
    "D32k": _pretrained("D32k", "d8043378cc6619083d385f5a045de09b83fb3bf8de45c433ca863b71723ac3ca", 142875703, 100),
    "D40k": _pretrained("D40k", "471378e894e7191f89a94eda8288c5947b16bbe0b10c3f1f17efdb7a1d998242", 142875703, 100),
    "D48k": _pretrained("D48k", "db01094a93c09868a278e03dafe8bb781bfcc1a5ba8df168c948bf9168c84d82", 142875703, 100),
}

MODELS = {
    "hubert": {
        # vec-768-layer-12.onnx: RVC v2 标准特征提取模型，输出 768 维
        "path": ASSETS_DIR / "hubert" / "vec-768-layer-12.onnx",
        "repo": "ozada/onnx_rvc",
        "file": "vec-768-layer-12.onnx",
        # 备用仓库：主仓库不可用时按顺序尝试
        "fallbacks": [("NaruseMioShirakana/MoeSS-SUBModel", "vec-768-layer-12.onnx")],
        "sha256": "b3886e7dff1495cda514f94f4680a7b1261e05d6929f5c764cdb17934b413c2a",
        "min_mb": 200,
        "name": "vec-768-layer-12 (特征提取 ONNX)",
    },
    # 注意：contentvec-f.onnx 已弃用，项目统一使用 vec-768-layer-12.onnx
    "rmvpe": {
        "path": ASSETS_DIR / "rmvpe" / "rmvpe.onnx",
        "repo": "lj1995/VoiceConversionWebUI",
        "file": "rmvpe.onnx",
        "sha256": "5370e71ac80af8b4b7c793d27efd51fd8bf962de3a7ede0766dac0befa3660fd",
        "min_mb": 80,
        "name": "RMVPE (F0 音高提取 ONNX)",
    },
    "fcpe": {
        "path": ASSETS_DIR / "fcpe" / "fcpe.onnx",
        "repo": "gzivdo/fcpe-onnx",
        "file": "fcpe.onnx",
        "sha256": "b7e4f3871b10641869b7ac5a2d56ed94deb37552c0336d77e17ad6e66760adf0",
        "min_mb": 35,
        "name": "FCPE (F0 音高提取 ONNX，直播实时)",
    },
    # 训练默认底模（40k + f0）：定义取 PRETRAINED_MODELS，避免两处校验和漂移
    "f0G40k": {**PRETRAINED_MODELS["f0G40k"], "name": "RVC v2 Generator f0G40k (预训练)"},
    "f0D40k": {**PRETRAINED_MODELS["f0D40k"], "name": "RVC v2 Discriminator f0D40k (预训练)"},
}

UVR_REPO = "https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models"
# audio-separator 官方托管的权重/配置 release，MDX-Net 之外的 RoFormer 系模型在这里
AS_MODEL_REPO = "https://github.com/nomadkaraoke/python-audio-separator/releases/download/model-configs"
# 社区镜像池：原样托管官方发布的分离模型（TRvlvr 的 MDX-Net 系 + audio-separator 的 RoFormer 系）。
# 逐个核对过 Content-Length，与官方 release 字节一致，因此两边可以共用同一份 SHA256。
# 走 HuggingFace 的好处是能复用 _hf_endpoints() 的官方/镜像探测，国内明显快于 GitHub release 直连。
UVR_MIRROR_REPO = "Politrees/UVR_resources"
UVR_MODEL_DIR = ASSETS_DIR / "uvr_models"
UVR_MODELS_DEF = {
    "bs_roformer": {
        "filename": "model_bs_roformer_ep_317_sdr_12.9755.ckpt",
        "url": f"{UVR_REPO}/model_bs_roformer_ep_317_sdr_12.9755.ckpt",
        "mirror_path": "models/Roformer/BandSplit/model_bs_roformer_ep_317_sdr_12.9755.ckpt",
        "sha256": "5b84f37e8d444c8cb30c79d77f613a41c05868ff9c9ac6c7049c00aefae115aa",
        "min_mb": 400,
        "name": "BS-RoFormer (人声/伴奏分离)",
    },
    "inst_main": {
        "filename": "UVR_MDXNET_Main.onnx",
        "url": f"{UVR_REPO}/UVR_MDXNET_Main.onnx",
        "mirror_path": "models/MDXNet/UVR_MDXNET_Main.onnx",
        "sha256": "8289784cda38543ff431add4070662813311a8cccfc0112ca82f76d9dba2b4ca",
        "min_mb": 40,
        "name": "MDX-Net Main Vocals (主唱提取)",
    },
    # Karaoke 槽位改用 MelBand RoFormer（aufr33/viperx）：主唱 SDR 9.45 vs MDX-B Karaoke 7.42，
    # 是现有分离选项里差距最大的一档；配置 yaml 由 audio-separator 按注册名自行拉取。
    "karaoke": {
        "filename": "mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956.ckpt",
        "url": f"{AS_MODEL_REPO}/mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956.ckpt",
        "mirror_path": "models/Roformer/MelBand/mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956.ckpt",
        "sha256": "1de20d459332fe8869aeb01327a31df0032262706e1365114e852dc271779813",
        "min_mb": 800,
        "name": "MelBand Karaoke (主唱/和声分离)",
    },
    "voc_ft": {
        "filename": "UVR-MDX-NET-Voc_FT.onnx",
        "url": f"{UVR_REPO}/UVR-MDX-NET-Voc_FT.onnx",
        "mirror_path": "models/MDXNet/UVR-MDX-NET-Voc_FT.onnx",
        "sha256": "534b2070fcc7df514b13ef660dc8cbb328679c2374d04354a5c42bb14ecce111",
        "min_mb": 40,
        "name": "MDX-Net Voc FT (经典提取)",
    },
    "kim_vocal": {
        "filename": "Kim_Vocal_2.onnx",
        "url": f"{UVR_REPO}/Kim_Vocal_2.onnx",
        "mirror_path": "models/MDXNet/Kim_Vocal_2.onnx",
        "sha256": "ce74ef3b6a6024ce44211a07be9cf8bc6d87728cc852a68ab34eb8e58cde9c8b",
        "min_mb": 40,
        "name": "Kim Vocal 2 (清晰人声)",
    },
}

_probe_cache = {}
_gh_probe_cache = {}


# ── 分离时的「附带小文件」──
#
# audio-separator 的 load_model() 每次都会先做两件完全绕开本项目下载器的事：
# 从 raw.githubusercontent.com 拉模型清单 download_checks.json，再按注册名从
# GitHub Release 拉 RoFormer 的配置 yaml。这两步没有镜像、没有加速前缀，于是
# GitHub 不可达的机器上，几百 MB 的权重明明下好了，一点「分离」就报
# `HTTPSConnectionPool(host='github.com' ... WinError 10061)`。
#
# 三个文件合计 32KB，且与上游 release 资产逐字节一致（SHA256 已核对），
# 所以随包附带在 configs/uvr/，加载前先落到模型目录。audio-separator 的
# download_file_if_not_exists 见到本地已有就不会再联网。
# 清单只增不减，随包版本对内置模型足够解析；升级 audio-separator 时应重新拉一份。
UVR_BUNDLE_DIR = Path(__file__).resolve().parent.parent / "configs" / "uvr"
UVR_SHARED_FILES = ["download_checks.json"]
UVR_MODEL_CONFIGS = {
    "bs_roformer": "model_bs_roformer_ep_317_sdr_12.9755.yaml",
    "karaoke": "mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956_config.yaml",
}
# 没随包附带时的兜底下载源（例如以后新增的分离模型）
UVR_AUX_SOURCES = {
    "download_checks.json": {
        "url": "https://raw.githubusercontent.com/TRvlvr/application_data/main/filelists/download_checks.json",
        "mirror_path": None,
    },
    "model_bs_roformer_ep_317_sdr_12.9755.yaml": {
        "url": f"{AS_MODEL_REPO}/model_bs_roformer_ep_317_sdr_12.9755.yaml",
        "mirror_path": "models/Roformer/BandSplit/config_bs_roformer_ep_317_sdr_12.9755.yaml",
    },
    "mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956_config.yaml": {
        "url": f"{AS_MODEL_REPO}/mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956_config.yaml",
        "mirror_path": "models/Roformer/MelBand/config_melband_roformer_karaoke_aufr33_viperx_sdr_10.1956.yaml",
    },
}


def ensure_uvr_aux_files(model_key=None):
    """把分离加载所需的小文件放进 uvr_models 目录：优先随包附带，缺失才联网。"""
    names = list(UVR_SHARED_FILES)
    if model_key in UVR_MODEL_CONFIGS:
        names.append(UVR_MODEL_CONFIGS[model_key])
    os.makedirs(UVR_MODEL_DIR, exist_ok=True)
    for name in names:
        dest = UVR_MODEL_DIR / name
        if dest.exists() and dest.stat().st_size > 0:
            continue
        bundled = UVR_BUNDLE_DIR / name
        if bundled.exists() and bundled.stat().st_size > 0:
            shutil.copy2(bundled, dest)
            print(f"[MODEL] 分离配置 {name} 已从随包文件就位", flush=True)
            continue
        info = UVR_AUX_SOURCES.get(name)
        if not info:
            print(f"[MODEL] 警告：{name} 既未随包也未登记下载源，分离可能失败", flush=True)
            continue
        urls = []
        if info.get("mirror_path"):
            urls.extend(_hf_urls(UVR_MIRROR_REPO, info["mirror_path"]))
        urls.extend(_gh_urls(info["url"]))
        dl_file(urls, dest)


def downloadable(model_id):
    """按 id 取可下载条目：基础依赖、全部底模、UVR 分离模型共用同一套下载入口。"""
    return MODELS.get(model_id) or PRETRAINED_MODELS.get(model_id) or UVR_MODELS_DEF.get(model_id)


def _probe(url, timeout=4):
    """探测源是否可用（只读 1 字节），结果缓存。"""
    if url in _probe_cache:
        return _probe_cache[url]
    ok = False
    try:
        req = Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urlopen(req, timeout=timeout) as response:
            response.read(1)
            ok = getattr(response, "status", 200) < 400
    except Exception:
        ok = False
    _probe_cache[url] = ok
    return ok


def _hf_endpoints():
    """按当前下载源返回 HuggingFace 端点顺序。"""
    custom = HF_ENDPOINT_OVERRIDE
    if SOURCE == "official":
        return [DEFAULT_HF]
    if SOURCE == "cn":
        return [custom] if custom else [MIRROR_HF]
    if SOURCE == "custom" and custom:
        return [custom, DEFAULT_HF]
    # auto：官方优先，不可达时镜像优先
    if custom:
        return [custom, DEFAULT_HF]
    if _probe(f"{DEFAULT_HF}/api/models/lj1995/VoiceConversionWebUI"):
        return [DEFAULT_HF, MIRROR_HF]
    return [MIRROR_HF, DEFAULT_HF]


def _hf_urls(repo, path):
    base = f"{repo}/resolve/main/{path}"
    return [f"{endpoint}/{base}" for endpoint in _hf_endpoints()]


def _gh_direct_ok(url, timeout=4):
    """探测 GitHub 直连是否可用（国内常被限速到 0，需优先走加速代理）。"""
    if url in _gh_probe_cache:
        return _gh_probe_cache[url]
    ok = False
    try:
        # 读取一小段数据并限时判断，避免"能连上但只有几 KB/s"仍被判为可用
        req = Request(
            url,
            headers={"User-Agent": "Mozilla/5.0", "Range": "bytes=0-131071"},
        )
        started = time.time()
        with urlopen(req, timeout=timeout) as response:
            data = response.read(131072)
            ok = (
                getattr(response, "status", 200) < 400
                and len(data) >= 65536
                # 2 秒内读到 128KB（≥64KB/s）才算直连可用
                and (time.time() - started) <= 2.0
            )
    except Exception:
        ok = False
    _gh_probe_cache[url] = ok
    return ok


def _gh_urls(url):
    """按当前下载源返回 GitHub 直链及其加速前缀。"""
    if SOURCE == "official":
        return [url]
    proxies = []
    if GH_PROXY_OVERRIDE:
        proxies.append(GH_PROXY_OVERRIDE)
    if SOURCE in ("auto", "cn"):
        proxies.extend(p for p in GH_PROXIES if p not in proxies)
    proxied = [f"{p}/{url}" for p in proxies]
    if SOURCE == "cn":
        return proxied + [url]
    # auto：先探测直连，直连不可用时优先加速代理（国内网络下直连常接近 0 字节/秒）
    if _gh_direct_ok(url):
        return [url] + proxied
    return proxied + [url]


def _model_urls(model_key):
    info = downloadable(model_key)
    urls = _hf_urls(info["repo"], info["file"])
    for repo, path in info.get("fallbacks", []):
        urls.extend(_hf_urls(repo, path))
    return urls


def _uvr_urls(model_key):
    """UVR 分离模型的下载源顺序。

    镜像池与官方 release 字节一致，且 HuggingFace 端点带官方/镜像自动切换，
    因此非 official 模式下优先 HF，GitHub 直链及其加速前缀作为回退。
    """
    info = UVR_MODELS_DEF[model_key]
    gh_urls = _gh_urls(info["url"]) if info.get("url") else []
    if SOURCE == "official" or not info.get("mirror_path"):
        return gh_urls
    hf_urls = _hf_urls(UVR_MIRROR_REPO, info["mirror_path"])
    return hf_urls + gh_urls


def _is_html_content(data):
    head = data[:512].decode("utf-8", errors="ignore").strip().lower()
    return head.startswith("<!doctype") or head.startswith("<html") or head.startswith("<!")


def _mb(size):
    return size / (1024 * 1024)


def _sha256_of(path):
    digest = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def _discard(part, meta_path):
    part.unlink(missing_ok=True)
    meta_path.unlink(missing_ok=True)


# ── 下载互斥锁：避免启动自检与手动下载并发写同一个 .part ──
_LOCK_STALE_SECS = 180
_LOCK_WAIT_SECS = 900

# 速度守卫：低于该速度视为下载源不可用，保留断点后换源。
# 600MB 级模型若用几 KB/s 的源，会一直占着下载锁，必须尽早放弃。
_MIN_RATE_BYTES = 48 * 1024
_RATE_WINDOW_SECS = 20


def _lock_path(dest: Path) -> Path:
    return dest.with_name(dest.name + ".lock")


@contextmanager
def _download_lock(dest: Path, wait_seconds: int = _LOCK_WAIT_SECS):
    """同一个目标文件只允许一个进程下载；等待者可安全等待或超时失败。"""
    lock = _lock_path(dest)
    os.makedirs(lock.parent, exist_ok=True)
    deadline = time.time() + wait_seconds
    last_notice = 0.0
    waited = False
    while True:
        try:
            fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            try:
                os.write(fd, str(os.getpid()).encode())
            finally:
                os.close(fd)
            break
        except FileExistsError:
            # 崩溃残留：超过阈值未更新心跳则清理
            try:
                if time.time() - lock.stat().st_mtime > _LOCK_STALE_SECS:
                    lock.unlink(missing_ok=True)
                    continue
            except OSError:
                pass
            if time.time() >= deadline:
                raise RuntimeError("等待其他下载任务超时，请稍后重试")
            if not waited:
                print("[MODEL] 另一个下载任务正在进行，等待其完成 ...", flush=True)
                waited = True
            elif time.time() - last_notice > 30:
                last_notice = time.time()
                print("[MODEL] 仍在等待其他下载任务 ...", flush=True)
            time.sleep(5)
        except OSError:
            # 无法创建锁（权限/路径异常）时不阻塞下载
            break
    try:
        yield
    finally:
        lock.unlink(missing_ok=True)


def _final_file_ok(dest: Path, min_mb: int) -> bool:
    if not dest.exists():
        return False
    size = dest.stat().st_size
    if size <= 0:
        return False
    if min_mb and size < min_mb * 1024 * 1024:
        return False
    return True


def _cleanup_parts(dest: Path):
    dest.with_name(dest.name + ".part").unlink(missing_ok=True)
    dest.with_name(dest.name + ".part.json").unlink(missing_ok=True)


def _finalize(part, dest, meta_path, total, min_mb, sha256):
    """校验并提交 .part 文件。校验失败时删除，避免下次续传坏文件。"""
    size = part.stat().st_size
    if total and size != total:
        if size > total:
            _discard(part, meta_path)
            raise RuntimeError(f"下载大小异常 ({size} > {total})")
        raise RuntimeError(
            f"文件不完整 ({_mb(size):.0f}MB / {_mb(total):.0f}MB)，下次将续传"
        )
    if min_mb and size < min_mb * 1024 * 1024:
        _discard(part, meta_path)
        raise RuntimeError(f"文件不完整 ({_mb(size):.0f}MB < {min_mb}MB)")
    if size == 0:
        _discard(part, meta_path)
        raise RuntimeError("下载文件为空")
    if sha256:
        print(f"[MODEL] 校验 {dest.name} ...", flush=True)
        actual = _sha256_of(part)
        if actual != sha256.lower():
            _discard(part, meta_path)
            raise RuntimeError(
                f"SHA256 校验失败（{actual[:12]}… != {sha256[:12]}…），已删除损坏文件"
            )
        print(f"[MODEL] 校验通过 {dest.name}", flush=True)
    os.replace(part, dest)
    meta_path.unlink(missing_ok=True)
    print(f"[MODEL] {dest.name} 下载完成 ({_mb(size):.0f}MB)", flush=True)


def _dl_once(url, dest, min_mb=0, sha256=None, retry_416=True):
    """从单个 URL 下载，支持 Range 断点续传。失败时保留 .part 供下次续传。"""
    os.makedirs(dest.parent, exist_ok=True)
    part = dest.with_name(dest.name + ".part")
    meta_path = dest.with_name(dest.name + ".part.json")

    resume = part.stat().st_size if part.exists() else 0
    etag = ""
    if resume and meta_path.exists():
        try:
            etag = json.loads(meta_path.read_text()).get("etag", "")
        except Exception:
            etag = ""

    headers = {"User-Agent": "Mozilla/5.0", "Accept-Encoding": "identity"}
    if resume:
        headers["Range"] = f"bytes={resume}-"
        if etag:
            headers["If-Range"] = etag
        print(f"[MODEL] 继续下载 {dest.name}（已有 {_mb(resume):.0f}MB）", flush=True)
    print(f"[MODEL] 下载中 {dest.name} 从 {urlparse(url).netloc} ...", flush=True)

    req = Request(url, headers=headers)
    try:
        with urlopen(req, timeout=30) as response:
            status = getattr(response, "status", 200)
            if status >= 400:
                raise RuntimeError(f"HTTP {status}: {response.reason}")

            content_type = response.headers.get("Content-Type", "")
            if "text/" in content_type or "html" in content_type:
                raise RuntimeError(f"服务器返回了无效 Content-Type: {content_type}")

            ranged = resume > 0 and status == 206
            if resume and not ranged:
                print("[MODEL] 服务器不支持断点续传，从头开始", flush=True)
                _discard(part, meta_path)
                resume = 0

            total = 0
            content_range = response.headers.get("Content-Range", "")
            if "/" in content_range:
                try:
                    total = int(content_range.rsplit("/", 1)[1])
                except ValueError:
                    total = 0
            elif response.headers.get("Content-Length"):
                total = resume + int(response.headers["Content-Length"])

            new_etag = response.headers.get("ETag", "")
            if new_etag:
                try:
                    meta_path.write_text(json.dumps({"etag": new_etag}))
                except Exception:
                    pass

            if total and resume >= total:
                _finalize(part, dest, meta_path, total, min_mb, sha256)
                return

            last_pct = -1
            last_report = 0.0
            last_beat = 0.0
            rate_start = time.time()
            rate_bytes = 0
            mode = "ab" if ranged else "wb"
            with open(part, mode) as f:
                while True:
                    chunk = response.read(262144)
                    if not chunk:
                        break
                    # 心跳：告诉其他下载进程当前任务仍然存活
                    if time.time() - last_beat > 5:
                        last_beat = time.time()
                        try:
                            _lock_path(dest).touch()
                        except OSError:
                            pass
                    if mode == "wb" and f.tell() == 0 and _is_html_content(chunk):
                        f.close()
                        _discard(part, meta_path)
                        raise RuntimeError("下载内容为 HTML 页面，不是有效的模型文件（可能是错误页面）")
                    f.write(chunk)
                    written = f.tell()
                    # 速度守卫：保留 .part 换源，避免慢源长期占着下载锁
                    rate_bytes += len(chunk)
                    now = time.time()
                    if now - rate_start >= _RATE_WINDOW_SECS:
                        rate = rate_bytes / (now - rate_start)
                        if rate < _MIN_RATE_BYTES:
                            raise RuntimeError(
                                f"下载速度过低 ({rate / 1024:.0f}KB/s)，切换下载源"
                            )
                        rate_start = now
                        rate_bytes = 0
                    if total > 0:
                        pct = min(99, int(written * 100 / total))
                        if pct != last_pct:
                            last_pct = pct
                            print(
                                f"[MODEL] 下载中 {dest.name} ... {pct}% ({_mb(written):.0f}MB)",
                                flush=True,
                            )
                    elif time.time() - last_report > 5:
                        last_report = time.time()
                        print(f"[MODEL] 下载中 {dest.name} ... {_mb(written):.0f}MB", flush=True)

        _finalize(part, dest, meta_path, total, min_mb, sha256)
    except HTTPError as e:
        if e.code == 416 and part.exists() and retry_416:
            print("[MODEL] 断点已失效，重新下载", flush=True)
            _discard(part, meta_path)
            return _dl_once(url, dest, min_mb, sha256, retry_416=False)
        raise RuntimeError(f"HTTP {e.code}: {e.reason}")
    except URLError as e:
        raise RuntimeError(f"网络错误: {e.reason}")


def dl_file(urls, dest, min_mb=0, sha256=None):
    """按顺序尝试所有下载源，失败自动换源；网络错误在当前源重试一次。"""
    with _download_lock(dest):
        # 已有完整成品：跳过并清掉历史断点，避免误用半成品
        if _final_file_ok(dest, min_mb):
            print(f"[MODEL] {dest.name} 已存在，跳过下载", flush=True)
            _cleanup_parts(dest)
            return
        # 明显不完整的旧成品会被 audio-separator 误认，先删除；.part 保留用于续传
        if dest.exists():
            print(f"[MODEL] {dest.name} 旧文件不完整，已删除", flush=True)
            dest.unlink(missing_ok=True)

        last_err = None
        for index, url in enumerate(urls):
            for attempt in (1, 2):
                try:
                    _dl_once(url, dest, min_mb=min_mb, sha256=sha256)
                    return
                except Exception as e:
                    last_err = e
                    print(f"[MODEL] 下载失败（{urlparse(url).netloc}）：{e}", flush=True)
                    # 校验失败或 4xx 重试没有意义，直接换源
                    fatal = "校验失败" in str(e) or "HTTP 4" in str(e) or "速度过低" in str(e)
                    if fatal:
                        break
                    if attempt == 1:
                        time.sleep(2)
                        print("[MODEL] 重试当前源...", flush=True)
            if index + 1 < len(urls):
                print("[MODEL] 切换下一个下载源...", flush=True)
        raise RuntimeError(f"所有下载源均失败: {last_err}")


def _model_begin(model_key):
    """标记当前正在处理的模型，供上层把日志归属到对应模型并展示其名称。"""
    info = downloadable(model_key) or {}
    payload = json.dumps(
        {"id": model_key, "name": info.get("name", model_key)},
        ensure_ascii=False,
    )
    print(f"[MODEL-BEGIN] {payload}", flush=True)


def _model_end(model_key):
    print(f"[MODEL-END] {model_key}", flush=True)


def download_uvr_model(model_key="bs_roformer"):
    model_def = UVR_MODELS_DEF[model_key]
    filename = model_def["filename"]
    uvr_path = UVR_MODEL_DIR / filename
    min_mb = model_def.get("min_mb", 0)
    os.makedirs(UVR_MODEL_DIR, exist_ok=True)
    ensure_uvr_aux_files(model_key)

    urls = _uvr_urls(model_key)
    if urls:
        dl_file(urls, uvr_path, min_mb=min_mb, sha256=model_def.get("sha256"))
    else:
        print(f"[MODEL] 下载中 {filename} ...", flush=True)
        from audio_separator.separator import Separator
        separator = Separator(log_level=20, model_file_dir=str(UVR_MODEL_DIR))
        separator.load_model(filename)
        mb = uvr_path.stat().st_size / (1024 * 1024) if uvr_path.exists() else 0
        print(f"[MODEL] {filename} 下载完成 ({mb:.0f}MB)", flush=True)


def check_uvr_model(model_key="bs_roformer"):
    _model_begin(model_key)
    try:
        # 权重早已下好的机器同样缺这些小文件，所以检查阶段就补，不只在下载分支里做
        ensure_uvr_aux_files(model_key)
        model_def = UVR_MODELS_DEF[model_key]
        filename = model_def["filename"]
        min_mb = model_def.get("min_mb", 0)
        uvr_path = UVR_MODEL_DIR / filename
        need_download = False
        if uvr_path.exists():
            mb = uvr_path.stat().st_size / (1024 * 1024)
            if mb < min_mb:
                print(f"[MODEL] {filename} 文件不完整 ({mb:.0f}MB < {min_mb}MB)，重新下载...", flush=True)
                uvr_path.unlink(missing_ok=True)
                need_download = True
            else:
                print(f"[MODEL] {filename} 模型已存在 ({mb:.0f}MB)", flush=True)
                # 成品完整时清理历史断点，避免占用磁盘/误判
                _cleanup_parts(uvr_path)
        else:
            print(f"[MODEL] {filename} 模型未找到，需要下载 (约{min_mb}MB)...", flush=True)
            need_download = True
        if need_download:
            download_uvr_model(model_key)
    finally:
        _model_end(model_key)


def get_status():
    status = []
    for key, info in MODELS.items():
        path = info["path"]
        exists = path.exists()
        size_mb = path.stat().st_size / (1024 * 1024) if exists else 0
        if exists and info.get("min_mb", 0) and size_mb < info["min_mb"]:
            exists = False
        status.append({"id": key, "name": info["name"], "exists": exists, "size_mb": size_mb})
    for key, info in UVR_MODELS_DEF.items():
        model_path = UVR_MODEL_DIR / info["filename"]
        exists = model_path.exists()
        size_mb = model_path.stat().st_size / (1024 * 1024) if exists else 0
        min_mb = info.get("min_mb", 0)
        if exists and size_mb < min_mb:
            exists = False
        status.append({"id": key, "name": info["name"], "exists": exists, "size_mb": size_mb})
    print(json.dumps(status), flush=True)


def download_specific(model_id):
    info = downloadable(model_id)
    if info is None:
        print(f"Unknown model id: {model_id}", flush=True)
        sys.exit(1)
    _model_begin(model_id)
    try:
        if model_id in UVR_MODELS_DEF and model_id not in MODELS and model_id not in PRETRAINED_MODELS:
            download_uvr_model(model_id)
        else:
            dl_file(_model_urls(model_id), info["path"],
                    min_mb=info.get("min_mb", 0), sha256=info.get("sha256"))
    finally:
        _model_end(model_id)


def clean_stale():
    """清理旧版 .tmp 残留，以及超过 7 天的未完成断点。"""
    cleaned = 0
    now = time.time()

    dirs_to_scan = set()
    for info in MODELS.values():
        dirs_to_scan.add(info["path"].parent)
    dirs_to_scan.add(UVR_MODEL_DIR)

    for d in dirs_to_scan:
        if not d.exists():
            continue
        for f in d.iterdir():
            if f.suffix == ".tmp" or f.name.endswith(".tmp"):
                f.unlink(missing_ok=True)
                print(f"[MODEL] 清理中断残留: {f.name}", flush=True)
                cleaned += 1
                continue
            if f.name.endswith(".part") or f.name.endswith(".part.json"):
                # 保留断点供续传，仅清理超过 7 天的
                try:
                    if now - f.stat().st_mtime > 7 * 86400:
                        f.unlink(missing_ok=True)
                        print(f"[MODEL] 清理过期断点: {f.name}", flush=True)
                        cleaned += 1
                except OSError:
                    pass

    # 清理小于 min_mb 的模型文件（不完整下载）；底模含其余采样率，一并覆盖
    for info in [*MODELS.values(), *PRETRAINED_MODELS.values()]:
        path = info["path"]
        min_mb = info.get("min_mb", 0)
        if path.exists() and min_mb > 0:
            mb = path.stat().st_size / (1024 * 1024)
            if mb < min_mb:
                path.unlink(missing_ok=True)
                print(f"[MODEL] 清理不完整模型: {path.name} ({mb:.0f}MB < {min_mb}MB)", flush=True)
                cleaned += 1

    for info in UVR_MODELS_DEF.values():
        model_path = UVR_MODEL_DIR / info["filename"]
        min_mb = info.get("min_mb", 0)
        if model_path.exists() and min_mb > 0:
            mb = model_path.stat().st_size / (1024 * 1024)
            if mb < min_mb:
                model_path.unlink(missing_ok=True)
                print(f"[MODEL] 清理不完整模型: {info['filename']} ({mb:.0f}MB < {min_mb}MB)", flush=True)
                cleaned += 1

    # 清理内容为 HTML 的模型文件（下载到错误页面）
    for info in [*MODELS.values(), *PRETRAINED_MODELS.values()]:
        path = info["path"]
        if path.exists() and path.stat().st_size < 1024 * 1024:
            try:
                head = path.read_bytes()[:512]
                if _is_html_content(head):
                    path.unlink(missing_ok=True)
                    print(f"[MODEL] 清理损坏模型(HTML): {path.name}", flush=True)
                    cleaned += 1
            except Exception:
                pass

    for info in UVR_MODELS_DEF.values():
        model_path = UVR_MODEL_DIR / info["filename"]
        if model_path.exists() and model_path.stat().st_size < 1024 * 1024:
            try:
                head = model_path.read_bytes()[:512]
                if _is_html_content(head):
                    model_path.unlink(missing_ok=True)
                    print(f"[MODEL] 清理损坏模型(HTML): {info['filename']}", flush=True)
                    cleaned += 1
            except Exception:
                pass

    print(f"[MODEL] 清理完成，共清理 {cleaned} 个文件", flush=True)


def migrate_old_assets():
    """从项目本地 assets/ 迁移到 RVC_DATA_DIR 下的统一目录。"""
    old_base = Path(__file__).resolve().parent.parent / "assets"
    if not old_base.exists():
        return
    for info in MODELS.values():
        new_path = info["path"]
        if new_path.exists():
            continue
        old_name = new_path.name
        # Search in the old flat structure or by relative path
        old_file = old_base / old_name
        if not old_file.exists():
            sub = old_base / new_path.parent.name / old_name
            if sub.exists():
                old_file = sub
            else:
                continue
        if old_file.exists():
            new_path.parent.mkdir(parents=True, exist_ok=True)
            import shutil
            shutil.copy2(old_file, new_path)
            mb = new_path.stat().st_size / (1024 * 1024)
            print(f"[MODEL] 已迁移 {old_name} ({mb:.0f}MB)", flush=True)
    for info in UVR_MODELS_DEF.values():
        model_path = UVR_MODEL_DIR / info["filename"]
        if model_path.exists():
            continue
        old_file = old_base / "uvr_models" / info["filename"]
        if not old_file.exists():
            old_file = old_base / info["filename"]
        if old_file.exists():
            model_path.parent.mkdir(parents=True, exist_ok=True)
            import shutil
            shutil.copy2(old_file, model_path)
            mb = model_path.stat().st_size / (1024 * 1024)
            print(f"[MODEL] 已迁移 {info['filename']} ({mb:.0f}MB)", flush=True)


def main():
    # Run migration on first launch
    if os.environ.get("RVC_DATA_DIR"):
        migrate_old_assets()

    # Rebuild argv without consumed CLI options
    args = _rest
    if args:
        cmd = args[0]
        if cmd == "status":
            get_status()
            return
        elif cmd == "download" and len(args) > 1:
            download_specific(args[1])
            return
        elif cmd == "clean":
            clean_stale()
            return

    print("[MODEL] 开始检查模型文件...", flush=True)
    for key, info in MODELS.items():
        _model_begin(key)
        try:
            path = info["path"]
            min_mb = info.get("min_mb", 0)
            if path.exists():
                mb = path.stat().st_size / (1024 * 1024)
                if min_mb and mb < min_mb:
                    print(f"[MODEL] {path.name} 不完整 ({mb:.0f}MB)，重新下载...", flush=True)
                    path.unlink(missing_ok=True)
                else:
                    print(f"[MODEL] {path.name} 已存在 ({mb:.0f}MB)", flush=True)
                    continue
            print(f"[MODEL] {path.name} 未找到，开始下载...", flush=True)
            dl_file(_model_urls(key), path, min_mb=min_mb, sha256=info.get("sha256"))
        finally:
            _model_end(key)
    for key in UVR_MODELS_DEF:
        check_uvr_model(key)
    print("[MODEL] 所有模型检查完成", flush=True)


if __name__ == "__main__":
    main()
