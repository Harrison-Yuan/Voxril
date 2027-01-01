# Voxril installation & platform support

How to install Voxril, what it needs, and how to get past the usual first-launch hiccups.
Usage walkthroughs live in [guide.md](guide.md).

---

## Install

1. Download the installer from [Releases](https://github.com/Harrison-Yuan/Voxril/releases): `.dmg` for
   macOS (drag **Voxril** into **Applications**) or `x64-setup.exe` for Windows, then open it.

   > **Windows installer**: the wizard follows the system language (Chinese / English) and lets you change
   > the install folder on the **Choose Install Location** page (default `%LOCALAPPDATA%\Voxril`; any folder
   > such as `D:\Apps\Voxril` works without administrator rights). The data folder (Python environment +
   > models) is confirmed on **first launch** and follows the install folder by default.

2. If macOS refuses to open it (this happens with unsigned builds), paste this into Terminal
   (`⌘ + Space` → type `Terminal`):

   ```bash
   xattr -dr com.apple.quarantine /Applications/Voxril.app
   ```

3. On first launch Voxril asks you to **confirm the data folder** — see below.

---

## First launch and data folder

On first launch Voxril asks you to **confirm the data folder** that holds the Python environment and base
models (~5 GB). The default is `<install folder>\data` on Windows (so installing on `D:` keeps everything on
`D:`) and `~/Library/Application Support/com.rvc.webui` on macOS; the dialog shows the free space on that
drive — move it elsewhere if `C:` is tight. Upgrading from an older version keeps the existing folder and
never re-downloads.

Then everything else sets itself up — it creates the bundled Python environment and downloads the models
(~1 GB). Progress is shown in the app; **don't quit while it's running**. If downloads stall (common on
networks where `huggingface.co` or PyPI is slow), open **设置 (Settings) → 模型与依赖下载源**: pick
**国内镜像** for models and **清华镜像** for Python packages. Interrupted model downloads resume from the
breakpoint when you retry.

Open **模型管理 (Models)** — every row should be a green **已就绪**. Anything red needs a click on **下载**.
The workspace lives in `workspace/` under your data folder; **设置 (Settings)** has a button to open it.
Its four-layer layout is described in [development.md#workspace-layout](development.md#workspace-layout).

**Before you start you need:** an Apple Silicon Mac (M1–M4) on macOS 14+, 8 GB of RAM (16 GB recommended),
at least 6 GB of free disk (20 GB if you plan to train your own voice), and internet for that first setup.
Python is bundled — you don't need to install it.

---

## Hardware requirements and platform support

| Item | Minimum | Recommended |
|---|---|---|
| OS | macOS 14 (Sonoma) / Windows 10 or 11 (64-bit) | Latest stable release |
| Chip | Apple Silicon M1 / x64 CPU | M2, M3, M4 (Pro / Max train faster) |
| Memory | 8 GB | 16 GB or more |
| Disk | 6 GB free | 20 GB or more |
| GPU | Not required | — |
| Audio | Any microphone (training, live retune) | Headphones + dedicated mic (avoids feedback when live) |
| Network | Required on first launch | Fully offline afterwards |

- **Intel Macs are not supported**: the bundled `ffmpeg` is arm64 and PyTorch acceleration relies on
  Apple Silicon MPS.
- **6 GB is just the start**: app + bundled Python runtime + base models. Training adds datasets, feature
  caches and batch weights — roughly 1–3 GB for 30 minutes of audio. Budget 20 GB+ for regular training.
- **8 GB works but is slow**: training and BS-RoFormer vocal separation are the most memory-hungry steps;
  8 GB machines swap heavily. 16 GB is the comfortable line.
- **No discrete GPU needed**: macOS uses PyTorch MPS (unified memory); the Windows build runs on CPU by
  default, and you can swap in CUDA PyTorch if you have an NVIDIA card (one-click install on the Models page,
  with resume support).
- **Python is bundled**: CPython 3.12 ships with the app; no system Python required.

| Platform | Status |
|---|---|
| macOS 14+ · Apple Silicon (M1–M4) | ✅ Supported — official DMG, PyTorch MPS acceleration |
| Windows 10/11 · x64 | ✅ NSIS installer available — CPU inference by default |

---

## Known limitations

- **macOS is Apple Silicon only** (no Intel Macs); Windows ships an x64 installer with CPU inference; no
  Linux build yet
- The macOS DMG is **unsigned and not notarized**, so Gatekeeper warns on first open
- Base models are **not committed to git** (size / licensing); they download on first launch
- First-run setup needs network access to install Python packages and download models (no system Python needed)
- **Live singing is real-time**: it needs the machine to itself (no training or separation in parallel) and
  headphones, otherwise the mic picks up the backing track

---

## Install troubleshooting

| Question | Answer |
|---|---|
| macOS won't open the app | Use the Terminal line in [Install](#install), or right-click the icon → **Open** |
| Can I install to another drive on Windows? | Yes — change the folder on the **Choose Install Location** page of the installer |
| Where are data, models and the Python environment stored? | You confirm this on first launch. Default: the `data/` folder inside the install directory on Windows (install on `D:` and everything stays there), `~/Library/Application Support/com.rvc.webui` on macOS. Upgrades keep using the existing data folder — no re-download |
| What if the install folder is read-only? | Voxril asks you to pick another data folder before installing anything (prefer a non-system drive, 20 GB free). It never silently puts several GB on `C:` |
| `C:` is full — can I move data to `D:`? | Yes. Settings → Data folder → Change location copies the existing environment and models (~5 GB), removes the old folder right away, then restart to apply |
| Does uninstalling delete my models? | No. Uninstall only removes program files; models and the Python environment in `data/` are kept. Delete them manually if you want the space back |
| Model download stalls or fails | **设置 → 模型与依赖下载源** → choose **国内镜像** for models; downloads resume from where they stopped, and a failed source falls back to the next one |
| Python setup is slow or times out | **设置 → Python 依赖源** → **清华镜像** (or Aliyun), then restart Voxril |
| Do I need to install Python? | No — Voxril ships its own runtime. If first-time setup was interrupted, just restart the app |
| macOS says the app is damaged or can't be verified | The DMG is unsigned: run `xattr -dr com.apple.quarantine /Applications/Voxril.app` once, then open it normally |
