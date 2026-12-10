"""按需安装 CUDA 版 PyTorch，让有 NVIDIA 显卡的 Windows 机器用 GPU 训练。

参考 RVC 官方实践：
- 由 `nvidia-smi` 报告的驱动 CUDA 版本挑 torch 官方索引（cu130 / cu128 / cu126），
  驱动向下兼容，所以从新到旧依次尝试；
- 先 HEAD 探测对应 wheel 是否存在，再按 wheel 粒度 Range 断点续传下载到
  数据目录下的 `gpu-wheels/`，中断后重跑只补缺口；
- 用 `pip install --no-index --no-deps` 从本地 wheel 安装，最后自检
  `torch.cuda.is_available()`，成功才输出 `[GPU-INSTALL-OK]`。

所有输出都走 stdout（每行以 `[GPU]` 开头，进度行带百分比），上层按行转发到前端。
"""

import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen

# 进度与错误都需要稳定编码，Windows 管道默认按本地代码页输出中文会乱码
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

INDEX_TMPL = "https://download.pytorch.org/whl/{tag}/{filename}"
# 驱动支持的 CUDA 版本 → 可尝试的 torch 索引（从新到旧）。torch 官方 CUDA 轮子
# 向下兼容，所以新驱动也能装旧索引；12.4 以下视为驱动过旧，提示升级而不是硬装。
TAGS_BY_DRIVER = [
    ((13, 0), ["cu130", "cu128", "cu126"]),
    ((12, 8), ["cu128", "cu126"]),
    ((12, 4), ["cu126"]),
]

# Windows：子进程（nvidia-smi / pip）不要弹控制台窗口。POSIX 的 subprocess 不接受
# creationflags 参数，所以只在 NT 上附加。
_RUN_KWARGS = {"creationflags": 0x0800_0000} if os.name == "nt" else {}


def log(message: str):
    print(f"[GPU] {message}", flush=True)


def run(cmd, timeout=900):
    return subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
        **_RUN_KWARGS,
    )


def nvidia_info():
    """返回 (显卡名, 驱动 CUDA 版本)；没有 N 卡时返回 (None, None)。"""
    try:
        query = run(
            [
                "nvidia-smi",
                "--query-gpu=name,memory.total,driver_version",
                "--format=csv,noheader,nounits",
            ],
            timeout=20,
        )
    except Exception:
        return None, None
    if query.returncode != 0 or not query.stdout.strip():
        return None, None
    first = query.stdout.strip().splitlines()[0]
    name = first.split(",")[0].strip()
    driver_cuda = None
    try:
        full = run(["nvidia-smi"], timeout=20)
        match = re.search(r"CUDA Version:\s*([0-9]+(?:\.[0-9]+)?)", full.stdout)
        if match:
            driver_cuda = match.group(1)
    except Exception:
        pass
    return name or "NVIDIA GPU", driver_cuda


def parse_version(text):
    if not text:
        return None
    parts = []
    for piece in text.split("."):
        digits = re.match(r"\d+", piece)
        if not digits:
            break
        parts.append(int(digits.group(0)))
    return tuple(parts[:2]) if parts else None


def candidate_tags(driver_cuda):
    version = parse_version(driver_cuda)
    if not version:
        return []
    for minimum, tags in TAGS_BY_DRIVER:
        if version >= minimum:
            return tags
    return []


def installed_version(package):
    try:
        from importlib import metadata

        return metadata.version(package)
    except Exception:
        return None


def cuda_is_available():
    try:
        proc = run(
            [sys.executable, "-c", "import torch;print(torch.cuda.is_available())"],
            timeout=300,
        )
    except Exception:
        return False
    return proc.returncode == 0 and proc.stdout.strip().lower().endswith("true")


def wheel_url(tag, package, version):
    py = f"cp{sys.version_info.major}{sys.version_info.minor}"
    filename = f"{package}-{version}+{tag}-{py}-{py}-win_amd64.whl"
    # '+' 必须编码成 %2B，CDN 才会按字面量匹配文件名
    return INDEX_TMPL.format(tag=tag, filename=quote(filename, safe="-_.~"))


def probe_size(url):
    """HEAD 探测。存在返回字节数（未知为 0），不存在返回 None。

    索引页/错误页也会返回 200，所以过小的响应一律视为「该轮子不存在」，
    避免把 HTML 存成 .whl 再让 pip 报莫名其妙的错。
    """
    try:
        req = Request(url, method="HEAD", headers={"User-Agent": "Mozilla/5.0"})
        with urlopen(req, timeout=30) as resp:
            content_type = resp.headers.get("Content-Type", "")
            if "text/" in content_type or "html" in content_type:
                return None
            length = resp.headers.get("Content-Length")
            size = int(length) if length else 0
            return None if 0 < size < 512 * 1024 else size
    except HTTPError:
        return None
    except (URLError, OSError, ValueError):
        return None


def _mb(size):
    return size / (1024 * 1024)


def download(url, dest: Path, total_hint=0):
    """Range 断点续传下载；成功后写 `.ok` 标记，失败保留 `.part` 供下次续传。"""
    marker = dest.with_name(dest.name + ".ok")
    if dest.exists() and marker.exists():
        log(f"已下载 {dest.name}，跳过")
        return True

    part = dest.with_name(dest.name + ".part")
    for attempt in (1, 2, 3):
        resume = part.stat().st_size if part.exists() else 0
        if total_hint and resume > total_hint:
            part.unlink(missing_ok=True)
            resume = 0
        # 上次已经把内容下完、只是没来得及改名：直接收尾，别去发必然 416 的 Range
        if total_hint and resume == total_hint:
            part.replace(dest)
            marker.write_text(str(resume), encoding="utf-8")
            log(f"{dest.name} 下载完成")
            return True
        headers = {"User-Agent": "Mozilla/5.0", "Accept-Encoding": "identity"}
        if resume:
            headers["Range"] = f"bytes={resume}-"
            log(f"继续下载 {dest.name}（已有 {_mb(resume):.0f}MB）")
        else:
            log(f"开始下载 {dest.name}（约 {_mb(total_hint):.0f}MB）" if total_hint else f"开始下载 {dest.name}")
        try:
            req = Request(url, headers=headers)
            with urlopen(req, timeout=60) as resp:
                status = getattr(resp, "status", 200)
                if resume and status != 206:
                    log(f"{dest.name} 服务器不支持断点续传，从头下载")
                    resume = 0
                mode = "ab" if resume and status == 206 else "wb"
                length = int(resp.headers.get("Content-Length") or 0)
                total = resume + length if mode == "ab" else length
                if not total:
                    total = total_hint
                last_pct = -1
                last_report = 0.0
                with open(part, mode) as handle:
                    while True:
                        chunk = resp.read(1 << 18)
                        if not chunk:
                            break
                        handle.write(chunk)
                        written = handle.tell()
                        if total:
                            pct = min(100, written * 100 // total)
                            if pct != last_pct:
                                last_pct = pct
                                log(f"下载中 {dest.name} ... {pct}% ({_mb(written):.0f}MB)")
                        elif time.time() - last_report > 5:
                            # 总大小未知时按时间节流，否则每 256KB 一行会淹没日志
                            last_report = time.time()
                            log(f"下载中 {dest.name} ... {_mb(written):.0f}MB")
            size = part.stat().st_size if part.exists() else 0
            if total and size < total:
                raise RuntimeError(f"下载不完整（{_mb(size):.0f}/{_mb(total):.0f}MB）")
            part.replace(dest)
            marker.write_text(str(size), encoding="utf-8")
            log(f"{dest.name} 下载完成")
            return True
        except HTTPError as exc:
            if exc.code == 416:
                # 断点已失效（远端文件大小变了）：丢弃后重下，不占用重试次数
                log(f"{dest.name} 断点已失效，重新下载")
                part.unlink(missing_ok=True)
                continue
            log(f"{dest.name} 第 {attempt} 次下载失败：HTTP {exc.code}: {exc.reason}")
            if attempt < 3:
                time.sleep(2)
        except (URLError, OSError, RuntimeError) as exc:
            log(f"{dest.name} 第 {attempt} 次下载失败：{exc}")
            if attempt < 3:
                time.sleep(2)
    return False


def install_wheels(wheels):
    log("安装 CUDA 版 PyTorch（约需 1-3 分钟）...")
    proc = run(
        [sys.executable, "-m", "pip", "install", "--no-index", "--no-deps", "--force-reinstall"]
        + [str(w) for w in wheels],
        timeout=1800,
    )
    output = (proc.stdout or "") + (proc.stderr or "")
    if proc.returncode != 0:
        tail = [line for line in output.strip().splitlines() if line.strip()][-3:]
        log("pip 安装失败：" + (" / ".join(tail) if tail else "未知错误"))
        return False
    return True


def verify():
    code = (
        "import torch;"
        "print(torch.__version__);"
        "print('YES' if torch.cuda.is_available() else 'NO');"
        "print(torch.version.cuda or '');"
        "print(torch.cuda.get_device_name(0) if torch.cuda.is_available() else '')"
    )
    try:
        proc = run([sys.executable, "-c", code], timeout=600)
    except Exception as exc:
        log(f"自检失败：{exc}")
        return False
    lines = [line.strip() for line in proc.stdout.strip().splitlines()]
    if proc.returncode != 0 or len(lines) < 2 or lines[1] != "YES":
        detail = (proc.stderr or proc.stdout or "").strip().splitlines()
        log("自检未通过：" + (detail[-1] if detail else "torch.cuda.is_available() 为 False"))
        return False
    version = lines[0]
    cuda = lines[2] if len(lines) > 2 else ""
    device = lines[3] if len(lines) > 3 else ""
    print(f"[GPU-INSTALL-OK] torch {version} · CUDA {cuda} · {device}", flush=True)
    return True


def wheelhouse():
    base = os.environ.get("RVC_DATA_DIR")
    root = Path(base) if base else Path(tempfile.gettempdir()) / "voxril"
    return root / "gpu-wheels"


def main():
    if sys.platform != "win32":
        log("GPU 加速安装目前只支持 Windows")
        return 1

    name, driver_cuda = nvidia_info()
    if not name:
        log("未检测到 NVIDIA 显卡（nvidia-smi 不可用）")
        return 1
    log(f"检测到 {name}，驱动 CUDA {driver_cuda or '未知'}")

    torch_version = installed_version("torch")
    if not torch_version:
        log("未找到已安装的 PyTorch，请先完成首次环境初始化")
        return 1
    if "+cu" in torch_version.lower() or cuda_is_available():
        print(f"[GPU-INSTALL-OK] 已安装 CUDA 版 torch {torch_version}", flush=True)
        return 0

    tags = candidate_tags(driver_cuda)
    if not tags:
        log(f"驱动版 CUDA {driver_cuda or '未知'} 过旧，请先升级 NVIDIA 驱动（≥ 527）")
        return 1

    base_version = torch_version.split("+")[0]
    # torchaudio 必须与 torch 同版本（官方 CUDA 索引里成对发布）。已装的 CPU 版
    # 可能是 2.11.1 这种小版本，CUDA 索引里没有对应轮子，所以按 torch 的版本取。
    audio_version = base_version

    house = wheelhouse()
    house.mkdir(parents=True, exist_ok=True)

    for tag in tags:
        torch_url = wheel_url(tag, "torch", base_version)
        torch_size = probe_size(torch_url)
        if torch_size is None:
            log(f"官方索引没有 torch {base_version}+{tag}，换下一个 CUDA 版本")
            continue
        log(f"使用 CUDA {tag} 轮子（torch {base_version}，{_mb(torch_size):.0f}MB）")

        wheels = []
        torch_dest = house / torch_url.rsplit("/", 1)[-1].replace("%2B", "+")
        if not download(torch_url, torch_dest, torch_size):
            log("PyTorch 下载失败，可重试（已下载部分会续传）")
            return 1
        wheels.append(torch_dest)

        audio_url = wheel_url(tag, "torchaudio", audio_version)
        audio_size = probe_size(audio_url)
        if audio_size is None:
            log(f"没有 torchaudio {audio_version}+{tag}，保留现有 torchaudio")
        else:
            audio_dest = house / audio_url.rsplit("/", 1)[-1].replace("%2B", "+")
            if download(audio_url, audio_dest, audio_size):
                wheels.append(audio_dest)
            else:
                log("torchaudio 下载失败，仅安装 torch")

        if not install_wheels(wheels):
            # 安装中途失败时旧 torch 可能已被卸载，继续尝试下一个 CUDA 版本；
            # 全部失败会走末尾的 CPU 版恢复，保证环境可用。
            log("本次安装未完成，换下一个 CUDA 版本重试")
            continue
        if verify():
            shutil.rmtree(house, ignore_errors=True)
            return 0
        log("安装后自检未通过，换下一个 CUDA 版本重试")

    log("所有 CUDA 版本均未安装成功，回退到 CPU 版 PyTorch 以保持可用")
    restore = run(
        [
            sys.executable,
            "-m",
            "pip",
            "install",
            "--force-reinstall",
            f"torch=={base_version}",
            f"torchaudio=={base_version}",
        ],
        timeout=1800,
    )
    if restore.returncode == 0:
        log("已恢复 CPU 版 PyTorch，可稍后重试 GPU 加速安装")
    else:
        log("CPU 版 PyTorch 恢复失败，请重启应用让环境自检修复依赖")
    return 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(1)
    except Exception as exc:  # 兜底：任何异常都要落到前端日志里
        print(f"[GPU] 安装异常：{exc}", flush=True)
        sys.exit(1)
