<div align="center">

# 🎙️ Voxril

**用自己的声音翻唱、一键拆分人声与伴奏，还能跟着伴奏直播开唱 —— 全程离线。**

选一个音色、选一首歌、点一下。Voxril 会自动拆出人声、把歌声换成你的声音、再贴回伴奏，导出完整的翻唱文件。只想要分轨？一键就能把人声和伴奏分别存成两个文件。想自己唱？直播模式会实时把你的麦克风修到伴奏的旋律上。所有处理都在你自己电脑上完成：不上传、不注册、不订阅。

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
  <a href="#-三步做出一首翻唱">
    <img src="https://img.shields.io/badge/🎬_怎么用-三步做翻唱-blue?style=for-the-badge" alt="怎么用">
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
🎵 一首歌 ─▶ ✂️ 拆成人声 + 伴奏 ─┬─▶ 🔄 歌声换成你的音色 ─▶ 🎚 贴回伴奏 ─▶ 🎧 你的翻唱.wav
                                └─▶ 🎤 跟着伴奏实时修音，直接开唱
```

不需要懂 AI。每个界面只有一个明显的按钮，看不懂的选项保持默认就行。

### 🔊 先听，再决定

**[▶ 试听 A/B 对比 →](https://voxril.cosvast.com/#demos)**

同一段 30 秒人声、同一次演唱，只换目标音色：两条都对齐到 -16 LUFS、不做任何后期，切换时只有音色在变。

| 对比 | 你会听到 |
|---|---|
| 音色 A | 原唱人声 → 同一句换成音色 A |
| 音色 B | 原唱人声 → 同一句换成音色 B |

页面上还有带伴奏的完整成品，想听整首歌的效果可以直接放。

### Voxril 是什么

Voxril 是一款**桌面端 AI 声音工作室**，支持 macOS 与 Windows：翻唱、分轨、直播修音都在一个应用里。
它在本地跑 RVC v2（Retrieval-based Voice Conversion）流程，把一首歌变成用你自己训练的音色演唱的翻唱。
它提供：

- **一键翻唱** —— 人声分离 → 声音转换 → 混音，一次跑完
- **一键分轨** —— 任意歌曲拆成 `vocals`（人声）和 `instrumental`（伴奏），支持 BS-RoFormer 与 MDX-Net，可单曲或整个文件夹批量
- **直播修音** —— 对着伴奏开唱，实时把人声修到原曲旋律上，带同步歌词和悬浮桌面歌词窗
- **你自己的声音** —— 10–30 分钟干净人声即可训练，也能直接导入现成的 `G_*.pth`
- **完全本地** —— 不注册、不上传、不按首收费；只有首次启动配置和可选的在线歌词搜索需要联网

技术上它是 Tauri 2 + React 19 的桌面应用，内置 CPython 3.12、PyTorch（Apple Silicon 走 MPS，
Windows 默认 CPU）、用于直播模式的 Rust 实时音频引擎和成品库。开源协议为 Apache License 2.0，允许商用。

---

## 🎬 做第一首翻唱

Voxril 启动后就停在 **一键翻唱** 页。点一个按钮，它会自动跑完整条流程：分离人声 → 转换音色 → 合成作品。

**先要有一个声音** —— 可以[训练自己的](#-让它唱出你自己的声音)（录 10–30 分钟），也可以在 **模型管理** 里导入别人的 `G_*.pth`。准备好之后，以后每首歌都只要点一下。

1. **① 选择声音** —— 点一下顶部的音色卡片。
2. **② 选择原唱歌曲** —— 点 **选择原唱歌曲**，选 `mp3`、`wav`、`flac`、`m4a` 都行。
3. **③ 点 一键生成翻唱** —— 进度卡片会依次显示三个阶段。

跑完后，成品会出现在 **翻唱作品** 卡片里，可以直接播放；它同时会进入 **作品列表**，在那里可以加星标、**定稿**（移到永久的 `outputs/final` 文件夹）或删除（先移入回收站，7 天后自动清除）。

可选的 **生成配置** 会打开调参抽屉：变调、音高提取算法、检索特征比例、人声音量。配置按音色保存，绝大多数人不用打开。

<details>
<summary><b>想自己一步步操作？（高级模式）</b></summary>

顶栏的 **高级模式** 菜单里是手动分步：**人声分离** 和 **语音转换**。

### 1 · 把歌拆开

打开 **人声分离** → 点文件按钮选一首歌 → 点 **开始分离**。跑完之后会得到两份文件：`vocals`（只有人声）和 `instrumental`（只有伴奏）。

<p align="center">
  <img src="docs/screenshots/vocal-separation.jpg" alt="人声分离界面" width="760">
</p>

### 2 · 换掉歌声

打开 **语音转换**：

| 这一栏 | 怎么填 |
|---|---|
| 声音模型 | 从列表里随便选一个音色 |
| 音频文件 | 选第 1 步得到的那个「只有人声」的文件 |
| 其他所有选项 | **都不用动**，默认值就是对的 |

点 **开始转换** 等它跑完。

<p align="center">
  <img src="docs/screenshots/voice-conversion.jpg" alt="语音转换界面" width="760">
</p>

### 3 · 贴回伴奏

还在这个页面，往下滚，点开 **合成作品** → 点 **合成**。成品会写进成品库。

</details>

> **文件在哪？** 工作区固定在你确认的数据目录下的 `workspace/`，与 Python 环境、基础模型同一个总文件夹，按四层结构组织：`inputs/`（素材）· `work/`（中间产物）· `outputs/draft` + `outputs/final`（成品）· `models/`（音色资产）。改数据目录即改工作区（重启生效）。

---

## ✂️ 一键拆分人声与伴奏

分离可以单独做 —— 不做翻唱也能直接拿到分轨。

在 **高级模式** 菜单里打开 **人声分离**，选一首歌（或整个文件夹），挑一个分离模型，点 **开始分离**。每首歌会得到两个文件：`vocals`（只有人声）和 `instrumental`（只有伴奏），默认以 FLAC 写进工作区。

这两条分轨是后面所有流程的原料：一键翻唱会同时用到它们，直播模式则拿伴奏当背景、拿原唱人声当音高参考。

| 选项 | 含义 | 建议 |
|---|---|---|
| 分离模型 | 用哪个分离模型 | 一般用 `BS-RoFormer`；MDX-Net 系列适合只想要主唱或想去掉和声 |
| 音频来源 | 单曲或整个文件夹 | 先试单曲 |
| 输出文件夹 / 格式 | 结果放哪、存成什么格式 | 默认文件夹；FLAC（无损） |

---

## 🎤 直播：跟着伴奏实时修音

直播模式是一条实时链路，不是离线转换：麦克风 → F0 检测 → 贴住原曲旋律 → 相位声码器移调 → 与伴奏实时混合。歌词会同步滚动，也能弹出成悬浮的桌面歌词窗。

1. **先准备歌曲** —— 按上面的步骤拆出 `vocals` 和 `instrumental`。直播需要伴奏当背景、原唱人声当音高参考。
2. **打开 AI 直播唱歌** —— 选好 **麦克风** 和 **监听/输出** 设备，再选 **预处理歌曲**。
3. **点 Go Live 开唱** —— 控制台会显示实时音高、电平、连续度和引擎延迟。唱的时候可以拖动 **音高偏移**，立即生效。
4. **歌词** —— 为预处理歌曲搜索歌词，歌词会在面板里滚动，也能弹出 **桌面歌词** 悬浮窗。

| 选项 | 含义 | 建议 |
|---|---|---|
| 麦克风 / 监听输出 | 直播链路的输入与输出设备 | 你的麦克风，以及耳机（防止啸叫） |
| 预处理歌曲 | 提供伴奏和目标旋律的那首已分离歌曲 | 已经分离好的任意歌曲 |
| 音高偏移（半音） | 实时升降修音后的音高 | `0`，开唱时再拖 |

**要直播出去：** 把 **监听/输出** 指向直播软件的虚拟音频设备即可 —— macOS 上常用 BlackHole 做桥接。直播时不要再跑训练、分离或转换，这条实时链路需要整机资源。

---

## 📥 先把它装上（只需一次）

1. 到 [Releases](https://github.com/Harrison-Yuan/Voxril/releases) 下载安装包：macOS 选 `.dmg`（拖进「应用程序」），Windows 选 `x64-setup.exe`，双击打开。

   > **Windows 安装说明**：安装向导会跟随系统语言显示中文 / English，并在 **选择安装位置** 页面支持自定义安装目录（默认 `%LOCALAPPDATA%\Voxril`，装到 D 盘等任意路径都不需要管理员权限）。数据目录（Python 环境与模型）在**首次启动时确认**，默认跟随安装目录。

2. 如果 macOS 不让打开（未签名版本会出现），打开「终端」（`⌘ + 空格` 搜索 `终端` / `Terminal`），把下面这一整行粘进去回车：

   ```bash
   xattr -dr com.apple.quarantine /Applications/Voxril.app
   ```

3. 第一次打开会先让你**确认数据目录**——Python 环境与基础模型（约 5 GB）放在这里。默认是 Windows 上的 `<安装目录>\data`（装到 D 盘就全在 D 盘）、macOS 上的 `~/Library/Application Support/com.rvc.webui`；弹窗会显示该磁盘剩余空间，C 盘紧张就换到其他盘。从旧版升级会沿用原目录，不会重新下载。
4. 确认后它会自动创建内置 Python 环境、下载模型（约 1 GB），进度会显示在界面里；**这段时间别关掉它**。如果下载卡住或失败（国内网络访问 `huggingface.co` 或 PyPI 经常如此），打开 **设置 → 模型与依赖下载源**：模型选 **国内镜像**，Python 依赖选 **清华镜像**；模型下载中断后再次下载会从断点继续。
5. 打开 **模型管理**，每一行都显示绿色 **已就绪** 就说明准备好了；有红色的点 **下载**。工作区就在数据目录下的 `workspace/`，**设置** 页面可以直接打开它。

**开始之前你需要：** Apple 芯片的 Mac（M1–M4）、macOS 14 以上、内存 8 GB（推荐 16 GB）、至少 6 GB 空闲硬盘（想训练自己的音色建议预留 20 GB），以及首次配置时的网络。Python 已内置，**不需要自己安装**。完整清单见下方「硬件要求与平台支持」。

---

## 🎤 让它唱出「你自己的声音」

翻唱只能用 Voxril 认识的音色：自己训练一个，或导入别人的 `.pth`。训练是一次性的活。

1. **直接录（推荐）**：打开 **训练模型**，在第 1 步点 **录制我的声音**。跟着提词器读 10–20 分钟，程序会先检查麦克风、底噪和削顶，录完自动填好训练集路径。
2. **也可以导入已有录音**：准备 10–30 分钟干净人声，放进一个文件夹（例如 `桌面/我的声音`），在第 1 步点 **选择文件夹**。两种方式都要求**没有伴奏、没有回声和明显噪音**。
3. **确认参数后开始训练**：
   - **实验名称**：录音时会用你填的声音名，也可以改成 `myvoice`
   - **采样率 / 音高算法 / 并行进程数**：都不用动
   - 依次执行，每次都等它跑完：**开始数据预处理** → **F0 特征提取** → **音频特征提取** → **开始训练模型**。结束后会自动构建特征索引，**索引完成前这个音色还不能用**。
   - 训练是几个小时的事，建议睡前开始。
4. 每次训练都会留下一个 **批次**：页面上能看到批次列表、占用体积、日志，也能重置或删除；完成的权重会按音色归档，训练新批次不会顶掉旧批次。
5. 回到 **一键翻唱**，你的音色已经出现在卡片里，选它就能生成。

之后所有音色都在 **模型管理** 里管理：基础模型、你训练的、以及从别处导入的（`.pth` / `.zip`）。

<p align="center">
  <img src="docs/screenshots/model-management.jpg" alt="模型管理界面：基础模型与训练好的音色" width="760">
</p>

---

## 👶 完全没用过 AI 工具？

应用里到处都会出现这五个词，先认识一下：

| 词 | 说人话就是 |
|---|---|
| 模型 / 音色 | 一个「声音文件」，比如「你的声音」 |
| 训练 | 让软件听你说话唱歌，记住你的声音 |
| 分离 | 把一首歌拆成「只有伴奏」和「只有人声」 |
| 转换 | 把别人的歌声换成另一个声音 |
| 合成 | 把换好的声音贴回伴奏，变成一首完整的歌 |

**三件值得知道的事**

- 第一次启动慢、下载久是正常的，别反复开关。
- 训练时电脑会发热、风扇会响，属于正常现象。
- 所有处理都在你自己的电脑上，声音不会上传到任何服务器。

**新手最常问**

| 问题 | 答案 |
|---|---|
| 不装 Python 能直接用吗？ | 不需要装 Python，应用已内置运行时；首次配置被中断的话，重启 Voxril 即可继续 |
| 系统提示打不开 | 用上面那行终端命令，或右键图标选「打开」 |
| Windows 能装到 D 盘吗？ | 可以。安装向导的「选择安装位置」页面直接改成目标目录即可 |
| 数据、模型、Python 环境存在哪？ | 首次启动时由你确认。默认：Windows 是安装目录下的 `data/`（装到 D 盘就全在 D 盘），macOS 是 `~/Library/Application Support/com.rvc.webui`。从旧版升级会沿用原来的数据目录，不会重新下载 |
| 安装目录没有写入权限怎么办？ | 程序会在装任何东西之前弹窗要求另选数据目录（建议非系统盘、预留 20 GB），选完重启生效；不会把几 GB 数据悄悄放到 C 盘 |
| C 盘满了，能把数据搬到 D 盘吗？ | 可以。设置 → 数据目录 → 更改位置，会复制已有环境与模型（约 5 GB），完成后立即清理旧目录并重启生效 |
| 卸载会删掉模型吗？ | 不会。卸载只移除程序文件，`data/` 里的模型和 Python 环境会保留，需要时手动删除 |
| 模型下载卡住 / 失败 | **设置 → 模型与依赖下载源** → 模型侧选 **国内镜像**；中断后重试会从断点续传，某个源失败会自动换下一个 |
| Python 环境装得慢 / 超时 | **设置 → Python 依赖源** 选 **清华镜像**（或阿里云），然后重启 Voxril |
| 训练要多久？ | 看数据量和机器，时间很长，建议睡前开始 |
| 中途能停吗？ | 训练可以停，下次从上次保存的进度继续；首次下载模型时别中途关 |
| 唱出来跑调 / 怪声 | 先把 **变调** 调回 0，再试 ±1；仍然怪就降低 **检索特征比例** |
| 翻唱能商用吗？ | 软件本身可自由商用（Apache-2.0）；但歌曲版权、原录音和被你模仿的歌手声音仍需另行取得权利人许可，见[使用边界与免责声明](docs/disclaimer.md) |

---

## 🧩 每个选项是什么意思

平时不用看这一节 —— 默认值适合绝大多数人。想调效果时再回来查。

### 一键翻唱 · 生成配置

| 选项 | 含义 | 建议 |
|---|---|---|
| 变调（半音） | 整首歌的升降调 | 同性别 `0`；女→男 `-12`；男→女 `+12` |
| 音高提取算法 | 音高跟踪方式 | `RMVPE`；低音用 `Harvest`，想快用 `PM` |
| 检索特征比例 | 多贴近训练出的音色 | `0.75`；不稳就调低，想更像就调高 |
| 人声音量（dB） | 人声相对伴奏的音量，`0` = 还原原曲的人声/伴奏比例 | `0`；嫌人声轻再加，链尾有限幅不会破音 |

抽屉里的配置按音色保存，以后用这个音色翻唱会自动沿用。

### 人声分离

| 选项 | 含义 | 建议 |
|---|---|---|
| 分离模型 | 用哪个分离模型 | 一般用 `BS-RoFormer`；MDX-Net 系列适合只想要主唱或想去掉和声 |
| 音频来源 | 单曲或整个文件夹 | 先试单曲 |
| 输出文件夹 / 格式 | 结果放哪、存成什么格式 | 默认文件夹；FLAC（无损） |

### 模型训练

| 选项 | 含义 | 建议 |
|---|---|---|
| 实验名称 | 这个音色叫什么 | 自己能认出的名字 |
| 训练集路径 | 放录音的文件夹 | 第 1 步那个文件夹 |
| 目标采样率 | 训练用的音质档位 | 唱歌 `40k`，说话 `32k`，追求音质 `48k` |
| 音高提取算法 | 怎么跟踪音高 | `RMVPE`；低音用 `Harvest`，想快用 `PM` |
| 并行进程数 | 同时用几个进程处理音频 | 4（Apple 芯片可以调高） |
| 总训练轮数 / 保存频率 | 训练多久、多久存一次 | 200 / 每 25 轮 |
| 特征索引 | 决定「像不像目标音色」 | 训练后会自动构建，也可以手动点 |

产物在 `experiments/<实验名>/v2_40k/`（`G_*.pth` + `added_*.index`）。完成的权重会归档到 `models/<音色>/weights/`，每个批次记录在 `models/<音色>/runs/`。

### 语音转换

| 选项 | 含义 | 建议 |
|---|---|---|
| 声音模型 | 用哪个音色来唱 | 你训练或导入的那个 |
| 音高提取算法 | 音高跟踪方式 | `RMVPE` |
| 变调（半音） | 整体升降调 | 同性别 `0`；女→男 `-12`；男→女 `+12` |
| 检索特征比例 | 多贴近训练出的音色 | `0.75`；不稳就调低，想更像就调高 |

产物进成品库，文件名形如 `<歌曲>_<音色>_<批次>_key<变调>_<时分>.wav`（旧布局在 `converted/`，新布局在 `outputs/draft/`）。

### 合成作品

| 选项 | 含义 | 建议 |
|---|---|---|
| 新的人声音频 | 转换后的人声 | 会自动填好 |
| 伴奏音频 | 第 1 步得到的伴奏 | 会自动识别；识别不到点 **快速** 手动选 |
| 输出文件夹 | 成品放哪 | `<工作区>/outputs/draft` |
| 人声音量（dB） | 人声相对伴奏的音量 | 6 dB |

产物是 `merged_*.wav`。在成品库里点 **定稿**，会把满意的作品移到 `outputs/final/` 永久保留。

### AI 直播唱歌

| 选项 | 含义 | 建议 |
|---|---|---|
| 麦克风 / 监听输出 | 直播链路的输入与输出设备 | 你的麦克风，以及耳机（防止啸叫） |
| 预处理歌曲 | 提供伴奏和音高参考的已分离歌曲 | 已经分离好的任意歌曲 |
| 音高偏移（半音） | 实时升降修音后的音高 | `0`，开唱时再拖 |

输出：修音后的人声与伴奏实时混合，从监听设备播出；把它指向虚拟音频设备就能直播出去。

### 💡 提升效果的小建议

- 数据集要「干」：无混响、无伴奏、麦克风距离一致。
- 唱人声优先用 40k 音色，通常比 32k 更自然。
- 翻唱跑调时先 ±1 个半音微调 **变调**，不要急着重训。
- 轮数不是越多越好：小数据集 200–400 轮足够，再多容易过拟合。
- 保留 `G_*.pth` 原文件，它就是你音色的备份。

---

## 💡 和云端变声服务比，为什么要用这个

| 常见痛点 | Voxril |
|---|---|
| 按月收费，音频还要传到别人服务器 | 免费开源、纯本地，音频不出本机 |
| RVC 只能靠浏览器里的 Gradio 加一堆脚本和 ffmpeg 拼起来 | 一个原生应用：分离 → 转换 → 合成 → 导出 |
| 人声转换容易，做成成品还得手动拼轨 | 一键翻唱自动跑完分离 → 转换 → 合成，直接写出成品文件 |
| 想要分轨还得另开一个分离工具 | 一键把任意歌曲拆成人声 + 伴奏，单曲或整个文件夹都行 |
| 想直播开唱还得再搭一套插件链 | 内置直播模式：麦克风 → 实时修音 → 伴奏，同步歌词 |
| 成品散落在各种半命名的文件夹里 | 成品库：星标、**定稿**（永久保留）、回收站 7 天 |
| 训练音色通常要大数据集 | 内置 RVC v2 流程，几分钟干净人声就能训 |
| 模型、索引、日志散落各处 | 统一工作区 + 模型管理 |

---

## ❓ 常见问题

**Voxril 免费吗？**
免费，采用 [Apache License 2.0](LICENSE)：可自由使用、修改和再分发，**包括商业用途**。许可不覆盖的是歌曲和歌手，见下面「许可证」一节。

**会上传我的音频或音色模型吗？**
不会。分离、转换、混音和直播修音全部在本机完成。只有首次启动（安装 Python 依赖并下载基础模型，约 1 GB）和可选的在线歌词搜索会联网，配置完成后可完全离线使用。

**支持哪些系统？**
macOS 14（Sonoma）及以上、Apple Silicon（M1–M4）；Windows 10/11 x64。不支持 Intel Mac，也没有 Linux 版。

**需要自己装 Python，或者配独立显卡吗？**
都不需要。CPython 3.12 已内置；macOS 用 PyTorch MPS 走统一内存，Windows 版默认 CPU 推理，有 NVIDIA 显卡时可在「模型管理」页一键安装 CUDA 版 PyTorch（支持断点续传），训练会自动改用 GPU、半精度与显存匹配的 batch。

**训练一个音色需要多少音频？**
10–30 分钟干净、无伴奏、单人的人声。混响、人声后面垫着音乐、麦克风距离忽远忽近，比数据量少更伤质量。

**训练素材应该怎么录？**
在 **训练模型** 第 1 步点 **录制我的声音**：提词器会带着你读 10–20 分钟，先检查麦克风、底噪和削顶，录完自动填好训练集路径。如果用自己的设备录，记住四点：安静的房间、不要伴奏和混响、麦克风离嘴 15–20 cm、全程使用同一套设备与距离。

**和 RVC WebUI 有什么区别？**
转换内核相同，都是 RVC v2。Voxril 把它包成原生应用：一键分离 → 转换 → 混音、模型管理、成品库，而不是浏览器里的 Gradio 加一堆脚本和手写 ffmpeg。

**训练好的音色能备份或迁移吗？**
可以。音色就是普通的 `G_*.pth` 文件，在**模型管理**里导入即可。留着 `.pth` 就是备份，复用音色永远不需要重新训练。

**外语歌也能翻唱吗？**
能。声音转换改的是音色和音高，不改歌词，所以与语言无关。

**不做翻唱，只想要分轨可以吗？**
可以。**人声分离** 本身就是独立的一键操作：每首歌会写出一个 `vocals` 人声文件和一个 `instrumental` 伴奏文件，默认 FLAC 格式。

**能用来直播吗？**
可以。**AI 直播唱歌** 会拿一首已分离的歌曲当伴奏和音高参考，实时修你的麦克风，并与伴奏一起播出。把 **监听/输出** 选成直播软件的虚拟音频设备即可 —— macOS 上常用 BlackHole 做桥接。

**做出来的翻唱能公开发布或商用吗？**
软件许可只覆盖程序本身，不包含歌曲版权，也不包含被克隆声音本人的授权。发布前这两项都要自行谈妥。

**macOS 提示「已损坏」或「无法验证开发者」怎么办？**
目前 DMG 未签名。执行一次 `xattr -dr com.apple.quarantine /Applications/Voxril.app`，之后正常打开即可。

---

## 🧭 工作原理

```
歌曲 ──▶ 人声分离 ─┬─▶ 人声 ──▶ HuBERT + F0 ──▶ RVC v2 ──┐
                   └─▶ 伴奏 ────────────────────────────┴─▶ 翻唱文件
```

直播模式不走离线 RVC：麦克风 → F0 检测 → 贴住原唱旋律 → 相位声码器修音，再与伴奏实时混合。

<details>
<summary><b>硬件要求与平台支持</b></summary>

| 项目 | 最低要求 | 推荐 |
|---|---|---|
| 系统 | macOS 14 (Sonoma) / Windows 10、11（64 位） | 最新正式版系统 |
| 芯片 | Apple Silicon M1 / x64 CPU | M2、M3、M4（Pro / Max 训练更快） |
| 内存 | 8 GB | 16 GB 及以上 |
| 硬盘 | 6 GB 可用空间 | 20 GB 以上 |
| 显卡 | 不需要独立显卡 | — |
| 音频设备 | 任意麦克风（训练录音、实时修音） | 耳机 + 独立麦克风（直播修音防啸叫） |
| 网络 | 首次启动需联网 | 配置完成后可完全离线 |

- **不支持 Intel Mac**：随包 `ffmpeg` 为 arm64，且 PyTorch 加速依赖 Apple Silicon 的 MPS。
- **6 GB 只是起步**：应用 + 内置 Python 运行时 + 基础模型。训练时数据集、特征缓存和批次权重会额外占用，30 分钟素材约 1–3 GB；长期训练建议预留 20 GB 以上。
- **8 GB 内存能跑但会慢**：训练和 BS-RoFormer 人声分离最吃内存，内存不足会大量使用交换空间；16 GB 是舒适线。
- **不需要独立显卡**：macOS 走 PyTorch MPS（统一内存）；Windows 版默认 CPU 推理，有 NVIDIA 显卡可在「模型管理」页一键安装 CUDA 版 PyTorch 加速训练（按驱动选择 cu130 / cu128 / cu126）。
- **Python 已内置**：随包 CPython 3.12，无需自行安装。

| 平台 | 状态 |
|---|---|
| macOS 14+ · Apple Silicon（M1–M4） | ✅ 正式支持 —— 提供 DMG，PyTorch MPS 加速 |
| Windows 10/11 · x64 | ✅ 提供 NSIS 安装包 —— 默认 CPU 推理 |

</details>

<details>
<summary><b>架构与模块划分</b></summary>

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

**工作区结构：** 工作区位于数据目录下的 `workspace/`，只有这一套四层结构：`inputs/`（原始与训练音频）· `work/`（datasets、runs、cache、cover 任务）· `outputs/draft` + `outputs/final` · `models/<音色>/weights`。

</details>

<details>
<summary><b>开发与发版</b></summary>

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

**发版：** 推一个 `v*` tag；也可以在 Actions 里手动运行 **Release** 重打已有 tag。[release.yml](.github/workflows/release.yml) 用 Tauri CLI 构建 `.app`，再用 `hdiutil` 打成 DMG，版本号取自 tag，随 Release 上传 `SHA256SUMS.txt`；配置了 Apple 签名 secrets 时会自动签名并公证，用户双击即可打开。具体 secrets、冷启动检查清单与排错见 [docs/releasing.md](docs/releasing.md)。

</details>

---

## ⚠️ 已知限制

- **macOS 仅支持 Apple Silicon**（不支持 Intel Mac）；Windows 提供 x64 安装包，默认 CPU 推理；暂无 Linux 版本
- macOS DMG **未签名、未公证**，首次打开会被 Gatekeeper 拦截
- 基础模型**不随仓库分发**（体积与授权原因），首次启动时下载
- 首次配置需要联网安装 Python 依赖并下载模型（无需系统 Python）
- **直播修音是实时链路**：需要整机资源（不能同时跑训练或分离），并且建议戴耳机，否则麦克风会收到伴奏造成啸叫

---

## 🗺 路线图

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
- [ ] 预训练音色展示（下载即玩）
- [x] Windows 支持（x64 安装包，默认 CPU 推理）

---

## 🤝 参与贡献

Voxril 是公开开发的，非常欢迎 PR —— 小改动同样欢迎。

| 我想… | 从这里开始 |
|---|---|
| 报告 Bug | 开一个 **Bug 报告**，模板会引导你写清复现步骤 |
| 提功能建议 | 开一个 **功能建议**，先说遇到的问题，再说期望的方案 |
| 修点小东西 | [可以认领的任务](docs/contributor-tasks.md) —— 文案、i18n、文档、测试 |
| 改模型或音质 | 请先开 Issue 讨论，达成一致再写代码 |
| 改进 Windows 体验 | 安装包已提供，欢迎反馈 CPU 推理性能与设备兼容问题 |

- 开发环境、提交前自检和 PR 规则都写在 [CONTRIBUTING.md](CONTRIBUTING.md)
- 只改界面可以在浏览器里开发：`pnpm -C web dev`，不需要模型和 Python 环境
- 一般会在一周内给出第一次回复
- ⭐ 觉得有用就点个 Star，或分享给需要本地 AI 翻唱工具的人

---

## 🙏 致谢

- **RVC — Retrieval-based Voice Conversion WebUI**（MIT）：`infer/lib/infer_pack`、UVR5 分离代码
- **UVR / BS-RoFormer** 模型仓库
- **HuBERT / ContentVec**、**RMVPE**、**FCPE** 模型作者
- **python-build-standalone**（PSF-2.0）：内置 Python 运行时

上游许可声明汇总在 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。

---

## 📄 许可证

**Apache License 2.0** —— 可自由使用、修改和再分发，**包括商业用途**，条件是保留许可证与声明、并标注你改动过的文件。Apache-2.0 还包含每位贡献者授予你的专利许可；如果你就专利问题起诉本项目，该许可自动终止。

它**不**授予两样东西：

- **歌曲与歌手。** 许可只覆盖软件本身。发布翻唱仍需要自行取得词曲著作权、原录音制作者权，以及你所模仿声音的权利人许可。
- **第三方组件。** 源自 RVC 的文件保留其原始 MIT 许可，全文见 [`LICENSE-RVC`](LICENSE-RVC)；audio-slicer 同为 MIT。随包分发的 FFmpeg 与 Python 运行时、以及运行时下载的模型权重各自遵循其许可证，完整清单见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。

"Voxril" 名称与图标不在本许可授予范围内。

Voxril 早期采用 PolyForm Noncommercial 1.0.0，2026 年 12 月起改为 Apache-2.0。

使用边界、发布前仍需自行取得的第三方权利，以及完整免责声明见 [`docs/disclaimer.md`](docs/disclaimer.md)。该文件**不给 Apache-2.0 增加任何额外限制**。

---

<div align="center">

**为 AI 音乐社区而建 ❤️**

[![Star History](https://api.star-history.com/svg?repos=Harrison-Yuan/Voxril&type=Date)](https://star-history.com/#Harrison-Yuan/Voxril&Date)

### ⭐ 如果 Voxril 对你有帮助，点个 Star。让更多需要它的人找到它。

</div>
