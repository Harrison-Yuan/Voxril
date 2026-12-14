<div align="center">

# 🎙️ Voxril

**Cover any song in your own voice, split any track into stems, and sing live — entirely offline.**

Pick a voice, pick a song, click once. Voxril splits the song, swaps the vocals for your voice and puts the track back together as a finished cover file. Only need the stems? One click saves the vocals and the instrumental as separate files. Rather sing it yourself? Live mode retunes your microphone in real time over the backing track. Everything runs on your own computer — no cloud, no account, no subscription.

<p>
  <a href="https://github.com/Harrison-Yuan/Voxril/releases">
    <img src="https://img.shields.io/badge/📥_Download_for_macOS-8A2BE2?style=for-the-badge&logo=apple&logoColor=white" alt="Download for macOS">
  </a>
  <a href="https://github.com/Harrison-Yuan/Voxril/releases">
    <img src="https://img.shields.io/badge/📥_Download_for_Windows-0078D6?style=for-the-badge&logo=windows&logoColor=white" alt="Download for Windows">
  </a>
  <a href="https://voxril.cosvast.com/#demos">
    <img src="https://img.shields.io/badge/🔊_Hear_the_demos-22c55e?style=for-the-badge" alt="Hear the demos">
  </a>
  <a href="#-three-steps-to-your-first-cover">
    <img src="https://img.shields.io/badge/🎬_How_to_use_in_3_steps-blue?style=for-the-badge" alt="How to use">
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-Apache--2.0-blue?style=for-the-badge" alt="License">
  </a>
</p>

<p>
  <img src="https://img.shields.io/badge/macOS_14+-000?logo=apple&logoColor=fff&style=flat-square" alt="macOS 14+">
  <img src="https://img.shields.io/badge/Apple_Silicon_M1–M4-000?logo=apple&logoColor=fff&style=flat-square" alt="Apple Silicon">
  <img src="https://img.shields.io/badge/Windows_10/11_x64-000?logo=windows&logoColor=fff&style=flat-square" alt="Windows 10/11">
  <img src="https://img.shields.io/badge/8_GB_RAM_or_more-000?style=flat-square" alt="8 GB RAM">
  <img src="https://img.shields.io/badge/Tauri_2-000?logo=tauri&logoColor=ffc131&style=flat-square" alt="Tauri 2">
  <img src="https://img.shields.io/badge/React_19-000?logo=react&logoColor=61dafb&style=flat-square" alt="React 19">
  <img src="https://img.shields.io/badge/PyTorch_MPS-000?logo=pytorch&logoColor=ee4c2c&style=flat-square" alt="PyTorch MPS">
  <a href="README.zh.md"><img src="https://img.shields.io/badge/文档-中文-8b5cf6?style=flat-square" alt="中文文档"></a>
</p>

</div>

<p align="center">
  <img src="docs/screenshots/one-click-cover.jpg" alt="Voxril one-click cover screen" width="900">
</p>

```
🎵 a song ─▶ ✂️ split vocals / instrumental ─┬─▶ 🔄 swap vocals for your voice ─▶ 🎚 back on the music ─▶ 🎧 your cover.wav
                                            └─▶ 🎤 sing along live, retuned in real time
```

You don't need to understand the AI. Every screen has one obvious button, and anything you don't understand can stay at its default.

### 🔊 Hear it first

**[▶ Play the A/B demos →](https://voxril.cosvast.com/#demos)**

One 30-second stretch of a vocal, the same performance, two target voices — loudness-matched at -16 LUFS and left unprocessed, so the only thing that changes when you switch is the timbre.

| Pair | What you hear |
|---|---|
| Voice A | the original vocal → the same line in voice A |
| Voice B | the original vocal → the same line in voice B |

The page also carries the finished mixes with the instrumental, if you'd rather hear a complete cover than a dry vocal.

### What Voxril is

Voxril is a **desktop AI voice studio** for macOS and Windows: covers, stems and live singing in
one app. It runs the RVC v2 (Retrieval-based Voice Conversion) pipeline locally to turn a song into
a cover sung in a voice you trained yourself. What it does:

- **One-click covers** — vocal separation → voice conversion → merge, in a single run
- **One-click stems** — split any song into `vocals` and `instrumental` (BS-RoFormer or MDX-Net), one file or a whole folder
- **Live singing** — sing through your mic while Voxril retunes it to the melody of the backing track in real time, with synced lyrics and a floating desktop lyric window
- **Your own voice** — train from 10–30 minutes of clean vocals, or import an existing `G_*.pth`
- **Fully local** — no account, no upload, no per-song fee; only first-launch setup and optional lyric search use the network

Technically it is a Tauri 2 + React 19 desktop app with a bundled CPython 3.12, PyTorch (MPS on
Apple Silicon, CPU by default on Windows), a Rust real-time audio engine for live mode, and an
output library. Open source under the Apache License 2.0, including commercial use.

---

## 🎬 Your first cover

Voxril opens on **一键翻唱 (Cover)**. One button runs the whole pipeline: separate the vocals, convert them to your voice, merge the track back together.

**You need one voice first** — either [train your own](#-make-it-sound-like-you) from 10–30 minutes of recordings, or import a `G_*.pth` in **模型管理 (Models)**. After that, every new song is one click.

1. **① Choose a voice** — click one of the voice cards at the top.
2. **② Choose the song** — click **选择原唱歌曲** and pick an `mp3`, `wav`, `flac`, `m4a`…
3. **③ Click 一键生成翻唱** — the progress card walks through the three stages as they run.

When it finishes, the cover appears in the **翻唱作品** card with a player. It is also listed in **作品列表**, where you can star it, **定稿** (move it to the permanent `outputs/final` folder) or delete it (moved to a trash folder and purged after 7 days).

Optional **生成配置** opens the tuning drawer: transpose, pitch method, retrieval ratio and vocal level. Settings are saved per voice; most people never need to touch them.

<details>
<summary><b>Prefer to run each stage yourself? (advanced mode)</b></summary>

The top bar's **高级模式 (Advanced)** menu holds the manual steps: **人声分离 (Separate)** and **语音转换 (Convert)**.

### 1 · Split the song

Open **人声分离** → click the file button and pick your song → click **开始分离**. You get two halves: `vocals` (voice only) and `instrumental` (music only), both in your workspace.

<p align="center">
  <img src="docs/screenshots/vocal-separation.jpg" alt="Separate a song into vocals and instrumental" width="760">
</p>

### 2 · Swap the voice

Open **语音转换**:

| Field | What to do |
|---|---|
| 声音模型 | Pick any voice from the list |
| 音频文件 | Choose the `vocals` file produced in step 1 |
| Everything else | **Leave it alone** — the defaults are fine |

Click **开始转换** and wait.

<p align="center">
  <img src="docs/screenshots/voice-conversion.jpg" alt="Voice conversion screen" width="760">
</p>

### 3 · Put it back on the music

Scroll down on the same page and expand **合成作品 (Merge)** → click **合成**. The finished cover lands in the output library.

</details>

> **Where are my files?** The workspace is the `workspace/` folder inside the data folder you confirm — same place as the Python environment and base models. It uses one four-layer layout: `inputs/` (source audio) · `work/` (intermediate results) · `outputs/draft` + `outputs/final` · `models/` (voice assets). Moving the data folder moves the workspace with it (restart required).

---

## ✂️ Split a song into stems

Separation is its own one-click job — you don't need to make a cover to get it.

Open **人声分离 (Separate)** from the **高级模式 (Advanced)** menu, pick a song (or a whole folder), choose a separation model and click **开始分离**. Each song comes out as two files: `vocals` (voice only) and `instrumental` (music only), written to the workspace in FLAC by default.

The stems are the raw material for everything else: the cover pipeline uses both halves, and live mode uses the instrumental as the backing track and the original vocal as its pitch reference.

| Option | Meaning | Suggested |
|---|---|---|
| 分离模型 | Which separation model to use | `BS-RoFormer` for general use; the MDX-Net variants isolate lead vocals or strip backing harmonies |
| 音频来源 | A single song or a whole folder | Single song for a quick test |
| 输出文件夹 / 格式 | Where and in what format to write results | Default folder; FLAC (lossless) |

---

## 🎤 Sing live

Live mode is a real-time chain, not a conversion job: your microphone → F0 detection → snap to the original melody → phase-vocoder pitch shift → mixed with the instrumental while you sing. It also shows the lyrics and can pop them out into a floating desktop window.

1. **Prepare the song** — separate it into `vocals` and `instrumental` first (above). Live mode needs the instrumental as backing track and the vocal as the pitch reference.
2. **Open AI 直播唱歌 (Live)** — choose your **麦克风 (microphone)** and **监听/输出 (monitor / output)** device, then pick the **预处理歌曲 (preset song)**.
3. **Click Go Live and sing** — the console shows live pitch, level, continuity and engine latency. Drag **音高偏移 (pitch shift)** while singing; it takes effect immediately.
4. **Lyrics** — search lyrics for the preset song: they scroll in the lyrics panel and can pop out into the floating **桌面歌词 (desktop lyrics)** window.

| Option | Meaning | Suggested |
|---|---|---|
| 麦克风 / 监听输出 | Input and output devices for the live chain | Your mic, and headphones to avoid feedback |
| 预处理歌曲 | The separated song that supplies the backing track and target melody | Any song you have already separated |
| 音高偏移（半音） | Transposes the retuned voice in real time | `0`, adjusted while singing |

**To stream:** route the **监听/输出** device to your broadcasting app — on macOS, BlackHole works as the virtual audio bridge. Don't train, separate or convert while live; the real-time chain needs the machine to itself.

---

## 📥 Install it (first time only)

1. Download the installer from [Releases](https://github.com/Harrison-Yuan/Voxril/releases): `.dmg` for macOS (drag **Voxril** into **Applications**) or `x64-setup.exe` for Windows, then open it.

   > **Windows installer**: the wizard follows the system language (Chinese / English) and lets you change the install folder on the **Choose Install Location** page (default `%LOCALAPPDATA%\Voxril`; any folder such as `D:\Apps\Voxril` works without administrator rights). The data folder (Python environment + models) is confirmed on **first launch** and follows the install folder by default.

2. If macOS refuses to open it (this happens with unsigned builds), paste this into Terminal (`⌘ + Space` → type `Terminal`):

   ```bash
   xattr -dr com.apple.quarantine /Applications/Voxril.app
   ```

3. On first launch Voxril asks you to **confirm the data folder** that holds the Python environment and base models (~5 GB). The default is `<install folder>\data` on Windows (so installing on `D:` keeps everything on `D:`) and `~/Library/Application Support/com.rvc.webui` on macOS; the dialog shows the free space on that drive — move it elsewhere if `C:` is tight. Upgrading from an older version keeps the existing folder and never re-downloads.
4. Everything else sets itself up — it creates the bundled Python environment and downloads the models (~1 GB). Progress is shown in the app; **don't quit while it's running**. If downloads stall (common on networks where `huggingface.co` or PyPI is slow), open **设置 (Settings) → 模型与依赖下载源**: pick **国内镜像** for models and **清华镜像** for Python packages. Interrupted model downloads resume from the breakpoint when you retry.
5. Open **模型管理 (Models)** — every row should be a green **已就绪**. Anything red needs a click on **下载**. The workspace lives in `workspace/` under your data folder; **设置 (Settings)** has a button to open it.

**Before you start you need:** an Apple Silicon Mac (M1–M4) on macOS 14+, 8 GB of RAM (16 GB recommended), at least 6 GB of free disk (20 GB if you plan to train your own voice), and internet for that first setup. Python is bundled — you don't need to install it. See **Hardware requirements & platform support** below for the full list.

---

## 🎤 Make it sound like *you*

A cover can only sound like a voice Voxril knows: train your own, or import someone else's `.pth`. Training is a one-time job.

1. **Record inside the app (recommended)**: open **训练模型 (Train)** and click **录制我的声音 (Record my voice)** in step 1. Read along for 10–20 minutes; the wizard checks your mic, noise floor and clipping, then fills in the dataset path for you.
2. **Or import existing recordings**: prepare 10–30 minutes of clean vocals in one folder (e.g. `Desktop/my voice`) and click **选择文件夹 (Choose Folder)** in step 1. Either way: no music, no echo, no obvious noise.
3. **Check the settings and train**:
   - **实验名称**: the voice name you used while recording; you can also type `myvoice`
   - **采样率 / 音高算法 / 并行进程数**: don't touch them
   - Run these in order, waiting for each to finish: **开始数据预处理** → **F0 特征提取** → **音频特征提取** → **开始训练模型**. The retrieval index is built automatically at the end — the voice is only usable once the index is done.
   - Training takes hours, not minutes — start it before bed.
4. Every run is kept as a **批次 (batch)**. The page lists them with sizes, logs, and reset/delete buttons; finished weights are archived per voice, so old batches keep working after you train a new one.
5. Back on **一键翻唱**, your voice now appears as a card. Pick it and go.

Later, manage everything from **模型管理 (Models)** — base models, your trained voices, and models you import from elsewhere (`.pth` / `.zip`).

<p align="center">
  <img src="docs/screenshots/model-management.jpg" alt="Model management: base models and trained voices" width="760">
</p>

---

## 👶 Never used AI tools before?

Five words that appear everywhere in the app:

| Word | Plain meaning |
|---|---|
| 模型 / voice | A "voice file" — e.g. your own voice |
| 训练 (train) | Let the app listen to you and remember your voice |
| 分离 (separate) | Split a song into "instrumental only" and "vocals only" |
| 转换 (convert) | Replace someone's singing with another voice |
| 合成 (merge) | Put the new vocals back on the instrumental to make a full song |

**Three things worth knowing**

- A slow first launch and a long download are normal — don't keep quitting and reopening.
- Your computer gets warm and the fans may spin during training. That's expected.
- Everything runs on your own machine; your audio is never uploaded.

**Beginner FAQ**

| Question | Answer |
|---|---|
| Do I need to install Python? | No — Voxril ships its own runtime. If first-time setup was interrupted, just restart the app |
| macOS won't open the app | Use the Terminal line above, or right-click the icon → **Open** |
| Can I install to another drive on Windows? | Yes — change the folder on the **Choose Install Location** page of the installer |
| Where are data, models and the Python environment stored? | You confirm this on first launch. Default: the `data/` folder inside the install directory on Windows (install on `D:` and everything stays there), `~/Library/Application Support/com.rvc.webui` on macOS. Upgrades keep using the existing data folder — no re-download |
| What if the install folder is read-only? | Voxril asks you to pick another data folder before installing anything (prefer a non-system drive, 20 GB free). It never silently puts several GB on `C:` |
| `C:` is full — can I move data to `D:`? | Yes. Settings → Data folder → Change location copies the existing environment and models (~5 GB), removes the old folder right away, then restart to apply |
| Does uninstalling delete my models? | No. Uninstall only removes program files; models and the Python environment in `data/` are kept. Delete them manually if you want the space back |
| Model download stalls or fails | **设置 → 模型与依赖下载源** → choose **国内镜像** for models; downloads resume from where they stopped, and a failed source falls back to the next one |
| Python setup is slow or times out | **设置 → Python 依赖源** → **清华镜像** (or Aliyun), then restart Voxril |
| How long does training take? | Depends on your data and hardware; it's long — start it before bed |
| Can I stop halfway? | Training resumes from the last checkpoint; don't quit during the first model download |
| The result sounds off-key | Set **变调** back to 0, then try ±1; if it still sounds odd, lower **检索特征比例** |
| Can I use covers commercially? | The code is open source; the song belongs to its rights holders — check the licensing yourself |

---

## 🧩 What each option means

Open this only when you're curious — the defaults work for almost everyone.

### 一键翻唱 · 生成配置 (Cover)

| Option | Meaning | Suggested |
|---|---|---|
| 变调（半音） | Pitch shift applied to the song | `0` same gender, `-12` female→male, `+12` male→female |
| 音高提取算法 | How pitch is tracked | `RMVPE`; `Harvest` for low voices, `PM` for speed |
| 检索特征比例 | How strongly the voice sticks to the trained timbre | `0.75`; lower if unstable, higher for a closer match |
| 人声音量 (dB) | Vocal level against the instrumental; `0` restores the original mix balance | `0`; raise it if the vocal sits too low — the limiter at the end of the chain keeps it from clipping |

The drawer saves these per voice, so every later cover with that voice reuses them.

### 人声分离 (Separate)

| Option | Meaning | Suggested |
|---|---|---|
| 分离模型 | Which separation model to use | `BS-RoFormer` for general use; the MDX-Net variants isolate lead vocals or strip backing harmonies |
| 音频来源 | A single song or a whole folder | Single song for a quick test |
| 输出文件夹 / 格式 | Where and in what format to write results | Default folder; FLAC (lossless) |

### 模型训练 (Train)

| Option | Meaning | Suggested |
|---|---|---|
| 实验名称 | The name of this voice | Anything you'll recognise |
| 训练集路径 | Folder with your recordings | The folder from step 1 |
| 目标采样率 | Audio resolution the voice is trained at | `40k` for singing, `32k` for speech, `48k` for maximum quality |
| 音高提取算法 | How pitch is tracked | `RMVPE`; `Harvest` for low voices, `PM` for speed |
| 并行进程数 | How many CPU workers preprocess your audio | 4 (raise it on Apple Silicon) |
| 总训练轮数 / 保存频率 | How long to train and how often to save | 200 / every 25 |
| 特征索引 | Makes the result sound like the target voice | Build it (automatic after training) |

Output: `experiments/<name>/v2_40k/` (`G_*.pth` + `added_*.index`). Archived weights are kept under `models/<voice>/weights/`; each run is recorded as a batch under `models/<voice>/runs/`.

### 语音转换 (Convert)

| Option | Meaning | Suggested |
|---|---|---|
| 声音模型 | Which voice to sing with | The one you trained or imported |
| 音高提取算法 | Pitch tracking method | `RMVPE` |
| 变调（半音） | Pitch shift | `0` same gender, `-12` female→male, `+12` male→female |
| 检索特征比例 | How strongly the model sticks to the trained timbre | `0.75`; lower if unstable, higher for a closer match |

Output: the output library — `<song>_<voice>_<run>_key<n>_<HHMM>.wav` (old layout `converted/`, new layout `outputs/draft/`).

### 合成作品 (Merge)

| Option | Meaning | Suggested |
|---|---|---|
| 新的人声音频 | The converted vocal | Auto-filled |
| 伴奏音频 | The instrumental from step 1 | Auto-detected; use **快速** to pick it manually |
| 输出文件夹 | Where the cover is written | `<workspace>/outputs/draft` |
| 人声音量 (dB) | Vocal level against the music | 6 dB |

Output: `merged_*.wav`. Hit **定稿** in the output library to move a keeper into `outputs/final/`.

### AI 直播唱歌 (Live)

| Option | Meaning | Suggested |
|---|---|---|
| 麦克风 / 监听输出 | Input and output devices for the live chain | Your mic, and headphones to avoid feedback |
| 预处理歌曲 | The separated song used as backing track and pitch reference | A song you have already separated |
| 音高偏移（半音） | Transpose the retuned voice, adjustable while live | `0`, adjusted while singing |

Output: your retuned voice plus the instrumental, played live through the monitor device — point it at a virtual audio device to broadcast.

### 💡 Tips

- Keep the dataset dry: no reverb, no music bed, consistent mic distance.
- A 40k voice usually sounds better on sung material than 32k.
- If the cover sounds off-key, nudge **变调** by one semitone before re-training.
- More epochs isn't always better: 200–400 is enough for a small dataset, beyond that the model overfits.
- Keep your `G_*.pth` files — they are your voice backups.

---

## 💡 Why not just use a cloud voice service?

| The usual pain | Voxril |
|---|---|
| Monthly fees, and your audio is uploaded | Free and open source, fully offline |
| RVC lives in a Gradio page stitched together with scripts and ffmpeg | One native app: separate → convert → merge → export |
| Converting vocals is easy, finishing a cover is manual work | One-click cover runs separate → convert → merge and writes the finished file for you |
| Getting stems means launching a separate separation tool | One click splits any song into vocals + instrumental, one file or a whole folder |
| Singing live means another plugin chain to wire up | Built-in live mode: mic → real-time retune → backing track, with synced lyrics |
| Results pile up in half-named folders | An output library with star, **定稿** (permanent) and a 7-day trash |
| Training a voice normally needs a big dataset | The RVC v2 pipeline trains from a few minutes of clean vocals |
| Models, indexes and logs scattered in folders | One workspace with a model manager |

---

## ❓ FAQ

**Is Voxril free?**
Yes — [Apache License 2.0](LICENSE). Free to use, modify and redistribute, commercially included. What the license does not cover is the song and the singer; see below.

**Does it upload my audio or my voice model?**
No. Separation, conversion, merging and live singing all run on your machine. The only network access is the first launch (installing Python packages and downloading the base models, ~1 GB) and the optional online lyric search. After setup it works fully offline.

**Which systems are supported?**
macOS 14 (Sonoma) or later on Apple Silicon (M1–M4), and Windows 10/11 x64. Intel Macs and Linux are not supported.

**Do I need to install Python, or have a discrete GPU?**
No. CPython 3.12 ships with the app. macOS uses PyTorch MPS on unified memory; the Windows build runs on CPU by default, and you can swap in a CUDA PyTorch build if you have an NVIDIA card.

**How much audio do I need to train a voice?**
10–30 minutes of clean, dry, single-speaker vocals. Reverb, a music bed behind the voice, and inconsistent mic distance hurt quality more than a small dataset does.

**How should I record the training audio?**
Open **训练模型 (Train)** and click **录制我的声音 (Record my voice)** in step 1: a teleprompter walks you through 10–20 minutes, checks your mic, noise floor and clipping, and fills in the dataset path for you. If you record elsewhere, use a quiet room, no music or reverb, keep the mic 15–20 cm away, and stay with the same mic and distance across sessions.

**How is this different from RVC WebUI?**
Same RVC v2 conversion core. Voxril wraps it in a native app: one-click separate → convert → merge, a model manager, and an output library — instead of a Gradio page stitched together with scripts and manual ffmpeg.

**Can I back up or move my trained voice?**
Yes. Voices are ordinary `G_*.pth` files; import them in **模型管理 (Models)**. Keep the `.pth` as your backup — retraining is never required to reuse a voice.

**Does it work with songs in any language?**
Yes. Voice conversion changes timbre and pitch, not lyrics, so it is language-agnostic.

**Can I get stems without making a cover?**
Yes. **人声分离 (Separate)** is a standalone one-click job: it writes a `vocals` file and an `instrumental` file per song, in FLAC by default.

**Can I use Voxril for livestreaming?**
Yes. **AI 直播唱歌 (Live)** retunes your mic in real time against a separated song and plays the result with the backing track. Choose your broadcasting app's virtual audio device as the **监听/输出** target — on macOS, BlackHole is the usual bridge.

**Can I publish the covers I make, or use them commercially?**
The app license covers the software only — it grants no rights to the song or to the person whose voice you cloned. Clear both before publishing anything. See [Usage boundaries & disclaimer](docs/disclaimer.md).

**macOS says the app is damaged or can't be verified.**
The DMG is currently unsigned. Run `xattr -dr com.apple.quarantine /Applications/Voxril.app` once, then open it normally.

---

## 🧭 How it works

```
song ──▶ vocal separation ─┬─▶ vocals ──▶ HuBERT + F0 ──▶ RVC v2 ──┐
                           └─▶ instrumental ──────────────────────┴─▶ cover file
```

Live mode skips the offline RVC pass: your mic → F0 detection → snap to the vocal's melody → phase-vocoder retune, mixed with the instrumental in real time.

<details>
<summary><b>Hardware requirements &amp; platform support</b></summary>

| Item | Minimum | Recommended |
|---|---|---|
| OS | macOS 14 (Sonoma) / Windows 10 or 11 (64-bit) | Latest stable release |
| Chip | Apple Silicon M1 / x64 CPU | M2, M3, M4 (Pro / Max train faster) |
| Memory | 8 GB | 16 GB or more |
| Disk | 6 GB free | 20 GB or more |
| GPU | Not required | — |
| Audio | Any microphone (training, live retune) | Headphones + dedicated mic (avoids feedback when live) |
| Network | Required on first launch | Fully offline afterwards |

- **Intel Macs are not supported**: the bundled `ffmpeg` is arm64 and PyTorch acceleration relies on Apple Silicon MPS.
- **6 GB is just the start**: app + bundled Python runtime + base models. Training adds datasets, feature caches and batch weights — roughly 1–3 GB for 30 minutes of audio. Budget 20 GB+ for regular training.
- **8 GB works but is slow**: training and BS-RoFormer vocal separation are the most memory-hungry steps; 8 GB machines swap heavily. 16 GB is the comfortable line.
- **No discrete GPU needed**: macOS uses PyTorch MPS (unified memory); the Windows build runs on CPU by default, and you can swap in CUDA PyTorch if you have an NVIDIA card.
- **Python is bundled**: CPython 3.12 ships with the app; no system Python required.

| Platform | Status |
|---|---|
| macOS 14+ · Apple Silicon (M1–M4) | ✅ Supported — official DMG, PyTorch MPS acceleration |
| Windows 10/11 · x64 | ✅ NSIS installer available — CPU inference by default |

</details>

<details>
<summary><b>Architecture &amp; module map</b></summary>

```
┌─────────────────────────────────────────────────────────┐
│                   Desktop Shell (Tauri 2)                │
│  ┌──────────────┐  ┌──────────────┐  ┌────────────────┐ │
│  │  React SPA   │◀─▶  Rust Core   │◀─▶  Python Engine  │ │
│  │  (Vite + TS) │  │  (Commands)  │  │  (PyTorch MPS)  │ │
│  └──────────────┘  └──────────────┘  └────────────────┘ │
└─────────────────────────────────────────────────────────┘
```

| Layer | Technology | Purpose |
|---|---|---|
| Frontend | React 19 + TypeScript + Vite 8 | UI, Ant Design 6 dark theme, Zustand state, React Router |
| Rust core | Tauri 2 commands | file/workspace handling, audio decoding, merge & export, SQLite history, process control |
| Python engine | PyTorch MPS + ONNX Runtime | RVC v2 inference, training pipeline, vocal separation (`audio-separator`) |

**Workspace layout:** the workspace is the `workspace/` folder inside your data folder, and there is only one layout: `inputs/` (raw + training audio) · `work/` (datasets, runs, cache, cover jobs) · `outputs/draft` + `outputs/final` · `models/<voice>/weights`.

</details>

<details>
<summary><b>Development &amp; release</b></summary>

Prerequisites: Rust toolchain, Node 20+, pnpm 10+, Python 3.10+ (for development only — the packaged app bundles its own runtime).

```bash
git clone https://github.com/Harrison-Yuan/Voxril.git
cd Voxril

# Bundled Python runtime (not committed; fetched once for packaging)
bash tools/fetch_python_runtime.sh

# Python side — `pnpm build` runs tools/verify_build_deps.py --quick against this venv
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

# Frontend dependencies (pnpm workspace includes web/)
pnpm install

# Tauri CLI
cargo install tauri-cli --version "^2"   # or: npm install -g @tauri-apps/cli@^2

pnpm dev    # Vite on :1430 + the Tauri window
pnpm build  # bumps the patch version, then builds the .dmg
```

**Releasing:** push a `v*` tag — or run the **Release** workflow manually to rebuild an existing tag. [release.yml](.github/workflows/release.yml) builds the `.app` with the Tauri CLI, wraps it into a DMG with `hdiutil`, takes the version from the tag, publishes the Release with a `SHA256SUMS.txt`, and signs + notarizes the build when the Apple secrets are configured (so users can double-click it). See [docs/releasing.md](docs/releasing.md) for the secrets, the cold-start checklist and troubleshooting.

</details>

---

## ⚠️ Known limitations

- **macOS is Apple Silicon only** (no Intel Macs); Windows ships an x64 installer with CPU inference; no Linux build yet
- The macOS DMG is **unsigned and not notarized**, so Gatekeeper warns on first open
- Base models are **not committed to git** (size / licensing); they download on first launch
- First-run setup needs network access to install Python packages and download models (no system Python needed)
- **Live singing is real-time**: it needs the machine to itself (no training or separation in parallel) and headphones, otherwise the mic picks up the backing track

---

## 🗺 Roadmap

- [x] Voice model training (preprocess → feature extraction → train → index)
- [x] Vocal separation (BS-RoFormer + MDX-Net)
- [x] Offline voice conversion (PyTorch MPS + ONNX)
- [x] Merge converted vocals with the instrumental and export
- [x] One-click cover pipeline (separate → convert → merge in a single run)
- [x] Output library with star, finalize and a 7-day trash
- [x] Per-voice training batches with archived weights
- [x] Live singing with real-time retune, synced lyrics and a desktop lyric window
- [x] Bundle a Python runtime so users don't need to install Python
- [x] One-click onboarding wizard for first-time users
- [ ] Pre-trained voice gallery (download & sing)
- [x] Windows support (x64 installer, CPU inference by default)

---

## 🤝 Contributing

Voxril is developed in the open and pull requests are genuinely welcome — including small ones.

| I want to… | Start here |
|---|---|
| Report a bug | Open a **Bug report**; the template asks for the details needed to reproduce it |
| Suggest a feature | Open a **Feature request** and describe the problem before the solution |
| Fix something small | [Good first issues](docs/contributor-tasks.md) — UI copy, i18n, docs, tests |
| Change models or audio quality | Open an issue first; these changes are discussed before code |
| Improve the Windows experience | The installer is available; feedback on CPU performance and device compatibility is welcome |

- [CONTRIBUTING.md](CONTRIBUTING.md) covers the dev setup, the pre-PR checks and the PR rules
- UI-only changes can be developed in a browser: `pnpm -C web dev`, no models or Python venv needed
- Expect a first response within about a week
- ⭐ Star the repo, or share it with someone who wants a local AI cover tool

---

## 🙏 Acknowledgements

- **RVC — Retrieval-based Voice Conversion WebUI** (MIT): `infer/lib/infer_pack`, UVR5 separation code
- **UVR / BS-RoFormer** model repositories
- **HuBERT / ContentVec**, **RMVPE**, **FCPE** model authors
- **python-build-standalone** (PSF-2.0): the bundled Python runtime

Upstream license notices are collected in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

---

## 📄 License

**Apache License 2.0** — free to use, modify and redistribute, **including commercially**, as long as you keep the license and notices and state your changes. Apache-2.0 also carries an explicit patent grant from every contributor; that grant ends if you sue the project over patents.

Two things it does **not** give you:

- **The song and the singer.** The license covers the software only. Publishing a cover still requires the rights to the composition, to the original recording, and to the voice you imitated. Clear those yourself.
- **Upstream components.** Files derived from RVC keep their original MIT terms, reproduced in [`LICENSE-RVC`](LICENSE-RVC); audio-slicer is MIT as well. The bundled FFmpeg and Python runtime, and the model weights downloaded at runtime, each follow their own licenses — the full list is in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

The name "Voxril" and its logo are not granted by this license.

Voxril was previously released under PolyForm Noncommercial 1.0.0 and was relicensed to Apache-2.0 in December 2026.

Usage boundaries, the third-party rights you still need to clear, and the full disclaimer live in [`docs/disclaimer.md`](docs/disclaimer.md). That document adds no restriction to Apache-2.0.

---

<div align="center">

**Built with ❤️ for the AI music community**

[![Star History](https://api.star-history.com/svg?repos=Harrison-Yuan/Voxril&type=Date)](https://star-history.com/#Harrison-Yuan/Voxril&Date)

### ⭐ If Voxril is useful to you, star the repo. It helps more people find it.

</div>
