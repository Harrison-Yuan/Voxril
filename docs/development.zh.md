# Voxril 开发与架构

Voxril 由哪些部分构成、如何在本地构建，以及接下来的路线图。贡献规则与提交前自检见
[CONTRIBUTING.md](../CONTRIBUTING.md)，发版流程见 [releasing.md](releasing.md)。

---

## 架构与模块划分

```
┌─────────────────────────────────────────────────────────┐
│                  桌面外壳（Tauri 2）                      │
│  ┌──────────────┐  ┌──────────────┐  ┌────────────────┐ │
│  │  React SPA   │◀─▶  Rust 核心   │◀─▶  Python 引擎   │ │
│  │  (Vite + TS) │  │   (Commands) │  │  (PyTorch MPS) │ │
│  └──────────────┘  └──────────────┘  └────────────────┘ │
└─────────────────────────────────────────────────────────┘
```

| 层次 | 技术 | 用途 |
|---|---|---|
| 前端 | React 19 + TypeScript + Vite 8 | 界面与 Ant Design 6 暗色主题、Zustand 状态、React Router |
| Rust 核心 | Tauri 2 命令 | 文件与工作区、音频解码、合成导出、SQLite 历史、进程管理 |
| Python 引擎 | PyTorch MPS + ONNX Runtime | RVC v2 推理、训练流水线、人声分离（`audio-separator`） |

直播模式另有一条 Rust 实时音频引擎（`src-tauri/src/audio_engine/`）：麦克风采集 → F0 检测 → 贴住旋律 →
相位声码器修音 → 与伴奏实时混合。

---

## 工作区结构

工作区位于数据目录下的 `workspace/`，只有这一套四层结构：

| 目录 | 存放内容 |
|---|---|
| `inputs/` | 原始音频与训练素材 |
| `work/` | datasets、runs、cache、cover 任务 |
| `outputs/draft` + `outputs/final` | 草稿成品与定稿成品 |
| `models/<音色>/weights` | 按音色归档的权重、索引与训练批次 |

完整的产物生命周期与清理规则见 [ARTIFACT_LIFECYCLE_AND_WORKSPACE_LAYOUT.md](ARTIFACT_LIFECYCLE_AND_WORKSPACE_LAYOUT.md)。

---

## 开发环境

前置条件：Rust 工具链、Node 20+、pnpm 10+、Python 3.10+（仅开发需要；打包后的应用自带运行时）。

```bash
git clone https://github.com/Harrison-Yuan/Voxril.git
cd Voxril

# 内置 Python 运行时（不入库，打包前拉取一次）
bash tools/fetch_python_runtime.sh

# Python 侧 —— `pnpm build` 会用这个 .venv 跑 tools/verify_build_deps.py --quick
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

# 前端依赖（pnpm workspace 已包含 web/）
pnpm install

# Tauri CLI
cargo install tauri-cli --version "^2"   # 或：npm install -g @tauri-apps/cli@^2

pnpm dev    # 启动 Vite (1430) + Tauri 窗口
pnpm build  # 先递增补丁版本号，再打包 .dmg
```

只改界面可以在浏览器里开发：`pnpm -C web dev`，不需要模型和 Python 环境。

---

## 发版

推一个 `v*` tag；也可以在 Actions 里手动运行 **Release** 重打已有 tag。[release.yml](../.github/workflows/release.yml)
用 Tauri CLI 构建 `.app`，再用 `hdiutil` 打成 DMG，版本号取自 tag，随 Release 上传 `SHA256SUMS.txt`；配置了 Apple
签名 secrets 时会自动签名并公证，用户双击即可打开。具体 secrets、冷启动检查清单与排错见 [releasing.md](releasing.md)。

---

## 路线图

- [x] 声音模型训练（预处理 → 特征提取 → 训练 → 索引）
- [x] 人声分离（BS-RoFormer + MDX-Net）
- [x] 离线语音转换（PyTorch MPS + ONNX）
- [x] 人声与伴奏合成导出
- [x] 一键翻唱（分离 → 转换 → 合成一次跑完）
- [x] 成品库：星标、定稿、回收站 7 天
- [x] 按音色管理训练批次，历史权重归档保留
- [x] 直播修音：实时音高修正、同步歌词与桌面歌词窗
- [x] 内置 Python 运行时（用户无需自行安装 Python）
- [x] 首次使用引导向导
- [x] Windows 支持（x64 安装包，默认 CPU 推理）
- [ ] 预训练音色展示（下载即玩）
