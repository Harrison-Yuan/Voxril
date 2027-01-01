<div align="center">

# 🎙️ Voxril

**Cover any song in your own voice — entirely offline.**

Pick a voice. Pick a song. Click once. Voxril splits the song, swaps the vocals for your voice and writes a finished cover file.
Only need the stems? One click. Rather sing it yourself? Live mode retunes your microphone over the backing track as you sing.
No cloud, no account, no upload — everything runs on your own computer.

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
  <a href="docs/guide.md">
    <img src="https://img.shields.io/badge/📖_User_guide-blue?style=for-the-badge" alt="User guide">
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
  <a href="README.zh.md"><img src="https://img.shields.io/badge/Docs-中文-8b5cf6?style=flat-square" alt="中文文档"></a>
</p>

</div>

<p align="center">
  <img src="docs/screenshots/one-click-cover.jpg" alt="Voxril one-click cover screen" width="900">
</p>

```
🎵 a song ─▶ ✂️ vocals + instrumental ─┬─▶ 🔄 swap vocals for your voice ─▶ 🎚 back on the music ─▶ 🎧 your cover.wav
                                       └─▶ 🎤 sing along live, retuned in real time
```

## ✨ Highlights

| 🔒 Fully local | 🐍 Zero setup | 🎤 Your own voice | 🧩 Free & open source |
|:---|:---|:---|:---|
| No cloud, no account, no per-song fee. Your audio and models never leave your machine. | Python 3.12 is bundled — no system Python, no Gradio, no scripts, no manual ffmpeg. | Train from 10–30 minutes of clean vocals, or import an existing `G_*.pth`. | Apache-2.0, free for personal and commercial use. |

## 🎯 What you get

- **One-click covers** — separate → convert → merge runs as one job and writes a finished cover file. [→](docs/guide.md#your-first-cover)
- **One-click stems** — split any song, or a whole folder, into `vocals` and `instrumental` with BS-RoFormer or MDX-Net. [→](docs/guide.md#split-a-song-into-stems)
- **Live singing** — your mic is retuned to the original melody in real time over the backing track, with synced lyrics and a floating desktop lyric window. [→](docs/guide.md#sing-live)
- **Your own voice** — guided in-app recording, the full RVC v2 training pipeline, per-voice training batches, a model manager and an output library with star, finalize and a 7-day trash. [→](docs/guide.md#make-it-sound-like-you)

## 🚀 Three steps to your first cover

Voxril opens on **一键翻唱 (Cover)**. One button runs the whole pipeline.

1. **① Choose a voice** — click one of the voice cards at the top.
2. **② Choose the song** — pick an `mp3`, `wav`, `flac`, `m4a`…
3. **③ Click 一键生成翻唱** — the progress card walks through the three stages, and the cover lands in your output library.

> You need one voice first — [train your own](docs/guide.md#make-it-sound-like-you) or import a `G_*.pth` under **模型管理 (Models)**. After that, every new song is one click.

## 📥 Install

1. Download the installer from [Releases](https://github.com/Harrison-Yuan/Voxril/releases) — `.dmg` for macOS, `x64-setup.exe` for Windows.
2. On first launch, confirm the **data folder** that holds the bundled Python environment and base models (~5 GB); everything else sets itself up (~1 GB download).
3. Open **模型管理 (Models)** — every row green **已就绪** means you are ready.

**Needs:** Apple Silicon Mac (M1–M4) on macOS 14+ or Windows 10/11 x64, 8 GB RAM (16 GB recommended), 6 GB free disk (20 GB for training), and network on first launch only.

Unsigned macOS build won't open? `xattr -dr com.apple.quarantine /Applications/Voxril.app`

Full steps, mirrors for slow downloads, data-folder moves, hardware and platform support: **[docs/install.md](docs/install.md)**

## 🔊 Hear it first

**[▶ Play the A/B demos →](https://voxril.cosvast.com/#demos)** — one 30-second vocal, the same performance, two target voices, loudness-matched and unprocessed, so only the timbre changes.

## 💡 Why not a cloud voice service?

| The usual pain | Voxril |
|---|---|
| Monthly fees, and your audio is uploaded | Free and open source, fully offline |
| RVC lives in a Gradio page stitched together with scripts and ffmpeg | One native app: separate → convert → merge → export |
| Converting vocals is easy, finishing a cover is manual work | One-click cover writes the finished file for you |
| Stems mean launching a separate separation tool | One click splits any song, one file or a whole folder |
| Live singing means wiring up another plugin chain | Built-in live mode: mic → real-time retune → backing track, with synced lyrics |
| Results pile up in half-named folders | An output library with star, **定稿** (permanent) and a 7-day trash |
| Models, indexes and logs scattered in folders | One workspace with a model manager |

## 📚 Docs

| Topic | Read |
|---|---|
| Full walkthrough — advanced mode, stems, live, training | [docs/guide.md](docs/guide.md) |
| Every option explained + tips | [docs/guide.md#option-reference](docs/guide.md#option-reference) |
| FAQ & beginner glossary | [docs/guide.md#faq](docs/guide.md#faq) |
| Install, data folder, mirrors, troubleshooting | [docs/install.md](docs/install.md) |
| Hardware requirements, platform support, known limitations | [docs/install.md#hardware-requirements-and-platform-support](docs/install.md#hardware-requirements-and-platform-support) |
| Architecture, development, release, roadmap | [docs/development.md](docs/development.md) |
| Contributing | [CONTRIBUTING.md](CONTRIBUTING.md) |
| Usage boundaries & disclaimer | [docs/disclaimer.md](docs/disclaimer.md) |

## 📄 License & credits

**Apache License 2.0** — free to use, modify and redistribute, including commercially. It grants no rights to the song, the original recording or the voice you imitated; clear those yourself. Files derived from RVC keep their MIT terms ([LICENSE-RVC](LICENSE-RVC)); bundled FFmpeg, Python runtime and downloaded model weights follow their own licenses — see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Built on **RVC WebUI**, **UVR / BS-RoFormer**, **HuBERT / ContentVec**, **RMVPE / FCPE** and **python-build-standalone**. "Voxril" name and logo are not granted by the license.

<div align="center">

**Built with ❤️ for the AI music community**

[![Star History](https://api.star-history.com/svg?repos=Harrison-Yuan/Voxril&type=Date)](https://star-history.com/#Harrison-Yuan/Voxril&Date)

### ⭐ If Voxril is useful to you, star the repo. It helps more people find it.

</div>
