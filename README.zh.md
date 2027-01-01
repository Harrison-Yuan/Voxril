<div align="center">

# 🎙️ Voxril

**用自己的声音翻唱任何一首歌 —— 全程离线。**

选一个音色，选一首歌，点一下。Voxril 自动拆出人声、换成你的声音、再贴回伴奏，导出一首完整的翻唱。
只想要分轨？一键就能拿到。想自己唱？直播模式实时把你的麦克风修到伴奏的旋律上。
不上传、不注册、不订阅 —— 所有处理都在你自己的电脑上完成。

<p>
  <a href="https://github.com/Harrison-Yuan/Voxril/releases">
    <img src="https://img.shields.io/badge/📥_下载_for_macOS-8A2BE2?style=for-the-badge&logo=apple&logoColor=white" alt="下载 macOS 版">
  </a>
  <a href="https://github.com/Harrison-Yuan/Voxril/releases">
    <img src="https://img.shields.io/badge/📥_下载_for_Windows-0078D6?style=for-the-badge&logo=windows&logoColor=white" alt="下载 Windows 版">
  </a>
  <a href="https://voxril.cosvast.com/#demos">
    <img src="https://img.shields.io/badge/🔊_试听对比-22c55e?style=for-the-badge" alt="试听对比">
  </a>
  <a href="docs/guide.zh.md">
    <img src="https://img.shields.io/badge/📖_使用指南-blue?style=for-the-badge" alt="使用指南">
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/许可证-Apache--2.0-blue?style=for-the-badge" alt="License">
  </a>
</p>

<p>
  <img src="https://img.shields.io/badge/macOS_14+-000?logo=apple&logoColor=fff&style=flat-square" alt="macOS 14+">
  <img src="https://img.shields.io/badge/Apple_Silicon_M1–M4-000?logo=apple&logoColor=fff&style=flat-square" alt="Apple Silicon">
  <img src="https://img.shields.io/badge/Windows_10/11_x64-000?logo=windows&logoColor=fff&style=flat-square" alt="Windows 10/11">
  <img src="https://img.shields.io/badge/内存_8_GB_起-000?style=flat-square" alt="8 GB RAM">
  <img src="https://img.shields.io/badge/Tauri_2-000?logo=tauri&logoColor=ffc131&style=flat-square" alt="Tauri 2">
  <img src="https://img.shields.io/badge/React_19-000?logo=react&logoColor=61dafb&style=flat-square" alt="React 19">
  <img src="https://img.shields.io/badge/PyTorch_MPS-000?logo=pytorch&logoColor=ee4c2c&style=flat-square" alt="PyTorch MPS">
  <a href="README.md"><img src="https://img.shields.io/badge/Docs-English-8b5cf6?style=flat-square" alt="English docs"></a>
</p>

</div>

<p align="center">
  <img src="docs/screenshots/one-click-cover.jpg" alt="Voxril 一键翻唱界面" width="900">
</p>

```
🎵 一首歌 ─▶ ✂️ 人声 + 伴奏 ─┬─▶ 🔄 歌声换成你的音色 ─▶ 🎚 贴回伴奏 ─▶ 🎧 你的翻唱.wav
                            └─▶ 🎤 跟着伴奏实时修音，直接开唱
```

## ✨ 核心亮点

| 🔒 完全本地 | 🐍 零配置 | 🎤 你自己的声音 | 🧩 免费开源 |
|:---|:---|:---|:---|
| 不联网、不注册、不按首收费。音频与音色模型不出本机。 | 内置 Python 3.12 —— 不用装 Python，不用搭 Gradio，不用写脚本拼 ffmpeg。 | 10–30 分钟干净人声即可训练，也能直接导入现成的 `G_*.pth`。 | Apache-2.0，个人与商业用途都免费。 |

## 🎯 你能得到什么

- **一键翻唱** —— 分离 → 转换 → 合成一次跑完，直接写出成品文件。[→](docs/guide.zh.md#做第一首翻唱)
- **一键分轨** —— 任意歌曲、甚至整个文件夹，拆成 `vocals` 与 `instrumental`，可选 BS-RoFormer 与 MDX-Net。[→](docs/guide.zh.md#拆分人声与伴奏)
- **直播修音** —— 麦克风实时修到原曲旋律，与伴奏一起播出，带同步歌词与悬浮桌面歌词窗。[→](docs/guide.zh.md#直播跟着伴奏实时修音)
- **你自己的声音** —— 内置录音向导、完整 RVC v2 训练流程、按音色归档的训练批次、模型管理，以及支持星标、定稿、7 天回收站的成品库。[→](docs/guide.zh.md#让它唱出你自己的声音)

## 🚀 三步做出一首翻唱

Voxril 启动就停在 **一键翻唱** 页，一个按钮跑完整条流程。

1. **① 选择声音** —— 点一下顶部的音色卡片。
2. **② 选择原唱歌曲** —— 选 `mp3`、`wav`、`flac`、`m4a` 都行。
3. **③ 点 一键生成翻唱** —— 进度卡片依次显示三个阶段，成品直接进入成品库。

> 先要有一个音色 —— [训练自己的](docs/guide.zh.md#让它唱出你自己的声音)，或在 **模型管理** 里导入 `G_*.pth`。准备好之后，以后每首歌都只要点一下。

## 📥 安装

1. 到 [Releases](https://github.com/Harrison-Yuan/Voxril/releases) 下载安装包 —— macOS 选 `.dmg`，Windows 选 `x64-setup.exe`。
2. 首次启动确认 **数据目录**（内置 Python 环境与基础模型，约 5 GB），其余会自动配置（约 1 GB 下载）。
3. 打开 **模型管理**，每一行都是绿色 **已就绪** 就可以开唱。

**需要：** Apple 芯片 Mac（M1–M4，macOS 14+）或 Windows 10/11 x64、8 GB 内存（推荐 16 GB）、6 GB 空闲硬盘（训练建议 20 GB），以及仅在首次启动需要联网。

macOS 提示未签名打不开？在终端执行 `xattr -dr com.apple.quarantine /Applications/Voxril.app`

完整步骤、国内镜像、迁移数据目录、硬件与平台支持：**[docs/install.zh.md](docs/install.zh.md)**

## 🔊 先听，再决定

**[▶ 试听 A/B 对比 →](https://voxril.cosvast.com/#demos)** —— 同一段 30 秒人声、同一次演唱，只换目标音色；等响度对齐、不做后期，切换时只有音色在变。

## 💡 和云端变声服务比，为什么要用这个

| 常见痛点 | Voxril |
|---|---|
| 按月收费，音频还要传到别人服务器 | 免费开源、纯本地，音频不出本机 |
| RVC 只能靠浏览器里的 Gradio 加一堆脚本和 ffmpeg 拼起来 | 一个原生应用：分离 → 转换 → 合成 → 导出 |
| 人声转换容易，做成成品还得手动拼轨 | 一键翻唱自动跑完，直接写出成品文件 |
| 想要分轨还得另开一个分离工具 | 一键把任意歌曲拆成人声 + 伴奏，单曲或整个文件夹都行 |
| 想直播开唱还得再搭一套插件链 | 内置直播模式：麦克风 → 实时修音 → 伴奏，同步歌词 |
| 成品散落在各种半命名的文件夹里 | 成品库：星标、**定稿**（永久保留）、回收站 7 天 |
| 模型、索引、日志散落各处 | 统一工作区 + 模型管理 |

## 📚 文档

| 想看什么 | 去哪看 |
|---|---|
| 完整教程 —— 高级模式、分轨、直播、训练 | [docs/guide.zh.md](docs/guide.zh.md) |
| 每个选项是什么意思 + 小技巧 | [docs/guide.zh.md#每个选项是什么意思](docs/guide.zh.md#每个选项是什么意思) |
| 常见问题与新手词汇 | [docs/guide.zh.md#常见问题](docs/guide.zh.md#常见问题) |
| 安装、数据目录、下载源、排错 | [docs/install.zh.md](docs/install.zh.md) |
| 硬件要求、平台支持、已知限制 | [docs/install.zh.md#硬件要求与平台支持](docs/install.zh.md#硬件要求与平台支持) |
| 架构、开发、发版、路线图 | [docs/development.zh.md](docs/development.zh.md) |
| 参与贡献 | [CONTRIBUTING.md](CONTRIBUTING.md) |
| 使用边界与免责声明 | [docs/disclaimer.md](docs/disclaimer.md) |

## 📄 许可证与致谢

**Apache License 2.0** —— 可自由使用、修改和再分发，包括商业用途。它不授予歌曲、原录音以及你所模仿声音的权利，这些需自行取得许可。源自 RVC 的文件保留其 MIT 许可（[LICENSE-RVC](LICENSE-RVC)）；随包分发的 FFmpeg、Python 运行时与运行时下载的模型权重各自遵循其许可证 —— 见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

建立在 **RVC WebUI**、**UVR / BS-RoFormer**、**HuBERT / ContentVec**、**RMVPE / FCPE** 与 **python-build-standalone** 之上。"Voxril" 名称与图标不在许可授予范围内。

<div align="center">

**为 AI 音乐社区而建 ❤️**

[![Star History](https://api.star-history.com/svg?repos=Harrison-Yuan/Voxril&type=Date)](https://star-history.com/#Harrison-Yuan/Voxril&Date)

### ⭐ 如果 Voxril 对你有帮助，点个 Star。让更多需要它的人找到它。

</div>
