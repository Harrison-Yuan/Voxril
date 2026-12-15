## ⚠️ Windows GPU 加速为实验特性

本版的「GPU 加速」（在「模型管理」页按需安装 CUDA 版 PyTorch）**尚未经拥有 NVIDIA 显卡的 Windows 用户实机验证**，仅通过代码审查与无卡环境测试。

- 无 N 卡或安装失败时不会损坏环境：脚本会回退到 CPU 版 PyTorch，训练继续可用。
- 若你在带 NVIDIA 显卡的 Windows 上试用，欢迎反馈问题或直接提修复 PR / commit，我们会在下个版本合并。
- 反馈时请附「关于」对话框里复制的诊断信息（含显卡型号、PyTorch 版本与推理后端）。

---

## 下载即用

1. 到下方 Assets 下载安装包：macOS 选 `.dmg`，Windows 选 `x64-setup.exe`
2. macOS：双击 `.dmg`，把 **Voxril** 拖进「应用程序」；Windows：运行安装包，可在「选择安装位置」页面自定义安装目录
3. 首次启动会先让你确认数据目录（默认 `<安装目录>\data`，弹窗显示该磁盘剩余空间，C 盘紧张可换盘）；随后自动创建内置 Python 环境并下载模型（约 1 GB），进度显示在界面里，**这段时间别关掉它**

> 从 GitHub 下载慢？同一份安装包镜像在 R2：`https://dl.cosvast.cn/voxril/<本 tag>/`，文件名与下方 Assets 完全一致。

## 硬件要求

| 项目 | 最低 | 推荐 |
|---|---|---|
| 系统 | macOS 14 (Sonoma) / Windows 10、11（64 位） | 最新正式版 |
| 芯片 | Apple Silicon M1 / x64 CPU | M2、M3、M4（Pro / Max 训练更快） |
| 内存 | 8 GB | 16 GB 及以上 |
| 硬盘 | 6 GB 可用空间（仅安装 + 基础模型） | 20 GB 以上（含训练数据与批次权重） |
| 显卡 | 不需要独立显卡 | — |
| 网络 | 首次启动需联网 | 之后可完全离线 |

- 不支持 Intel Mac；Python 已内置，无需自己安装。
- macOS 走 PyTorch MPS 加速；Windows 版默认 CPU，可在「模型管理」页安装 CUDA 版 PyTorch 启用 GPU 训练（实验特性）。

## 打不开怎么办（macOS）

如果提示「无法验证开发者」或「已损坏」，执行一次：

```bash
xattr -dr com.apple.quarantine /Applications/Voxril.app
```

已签名的版本不需要这一步，直接双击即可。

---

## ⚠️ Windows GPU acceleration is experimental

The **GPU acceleration** feature (install CUDA PyTorch from the **Model Management** page) has **not yet been validated on Windows machines with an NVIDIA GPU**. It has only been code-reviewed and tested in a GPU-less environment.

- A failed install will not break your environment: the script falls back to CPU PyTorch, so training keeps working.
- If you try it on a Windows box with an NVIDIA GPU, issues and fix PRs / commits are very welcome — we'll merge them in the next release.
- When reporting, please attach the diagnostics copied from the **About** dialog (GPU model, PyTorch version, inference backend).

---

### Download & run

1. Grab the installer from Assets below — `.dmg` for macOS, `x64-setup.exe` for Windows
2. macOS: open the `.dmg` and drag **Voxril** into **Applications**; Windows: run the installer and pick any folder on the **Choose Install Location** page
3. On first launch confirm the data folder (default `<install folder>\data`; the dialog shows free space on that drive — move off `C:` if needed). Then it creates the bundled Python environment and downloads models (~1 GB); progress is shown in the app, **don't quit while it runs**

> GitHub download too slow from your region? The identical files are mirrored on R2: `https://dl.cosvast.cn/voxril/<this tag>/` — same filenames as the Assets below.

### Hardware requirements

| Item | Minimum | Recommended |
|---|---|---|
| OS | macOS 14 (Sonoma) / Windows 10 or 11 (64-bit) | Latest stable |
| Chip | Apple Silicon M1 / x64 CPU | M2, M3, M4 (Pro / Max train faster) |
| Memory | 8 GB | 16 GB or more |
| Disk | 6 GB free (install + base models) | 20 GB or more (with training data and weights) |
| GPU | Not required | — |
| Network | Required on first launch | Fully offline afterwards |

Intel Macs are not supported. Python is bundled; no system Python needed.
macOS uses PyTorch MPS; the Windows build runs on CPU by default and can enable GPU training by installing CUDA PyTorch from the **Model Management** page (experimental).

Unsigned macOS builds need `xattr -dr com.apple.quarantine /Applications/Voxril.app`.
