# Voxril user guide

Everything the app does, step by step, with every option explained. You don't need to understand the AI:
every screen has one obvious button, and anything you don't understand can stay at its default.

New to AI tools? Start with the [beginner glossary](#beginner-glossary-and-faq). Looking for installation
and hardware? See [install.md](install.md). Tech stack and architecture: [development.md](development.md).

---

## Your first cover

Voxril opens on **一键翻唱 (Cover)**. One button runs the whole pipeline: separate the vocals, convert them
to your voice, merge the track back together.

**You need one voice first** — either [train your own](#make-it-sound-like-you) from 10–30 minutes of
recordings, or import a `G_*.pth` in **模型管理 (Models)**. After that, every new song is one click.

1. **① Choose a voice** — click one of the voice cards at the top.
2. **② Choose the song** — click **选择原唱歌曲** and pick an `mp3`, `wav`, `flac`, `m4a`…
3. **③ Click 一键生成翻唱** — the progress card walks through the three stages as they run.

When it finishes, the cover appears in the **翻唱作品** card with a player. It is also listed in **作品列表**,
where you can star it, **定稿** (move it to the permanent `outputs/final` folder) or delete it (moved to a
trash folder and purged after 7 days).

Optional **生成配置** opens the tuning drawer: transpose, pitch method, retrieval ratio and vocal level.
Settings are saved per voice; most people never need to touch them.

> **Where are my files?** The workspace is the `workspace/` folder inside the data folder you confirm — same
> place as the Python environment and base models. It uses one four-layer layout: `inputs/` (source audio) ·
> `work/` (intermediate results) · `outputs/draft` + `outputs/final` · `models/` (voice assets). Moving the
> data folder moves the workspace with it (restart required). Details: [development.md#workspace-layout](development.md#workspace-layout).

---

## Run each stage yourself (advanced mode)

The top bar's **高级模式 (Advanced)** menu holds the manual steps: **人声分离 (Separate)** and
**语音转换 (Convert)**.

### 1 · Split the song

Open **人声分离** → click the file button and pick your song → click **开始分离**. You get two halves:
`vocals` (voice only) and `instrumental` (music only), both in your workspace.

<p align="center">
  <img src="screenshots/vocal-separation.jpg" alt="Separate a song into vocals and instrumental" width="760">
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
  <img src="screenshots/voice-conversion.jpg" alt="Voice conversion screen" width="760">
</p>

### 3 · Put it back on the music

Scroll down on the same page and expand **合成作品 (Merge)** → click **合成**. The finished cover lands in
the output library.

---

## Split a song into stems

Separation is its own one-click job — you don't need to make a cover to get it.

Open **人声分离 (Separate)** from the **高级模式 (Advanced)** menu, pick a song (or a whole folder), choose a
separation model and click **开始分离**. Each song comes out as two files: `vocals` (voice only) and
`instrumental` (music only), written to the workspace in FLAC by default.

The stems are the raw material for everything else: the cover pipeline uses both halves, and live mode uses
the instrumental as the backing track and the original vocal as its pitch reference.

| Option | Meaning | Suggested |
|---|---|---|
| 分离模型 | Which separation model to use | `BS-RoFormer` for general use; the MDX-Net variants isolate lead vocals or strip backing harmonies |
| 音频来源 | A single song or a whole folder | Single song for a quick test |
| 输出文件夹 / 格式 | Where and in what format to write results | Default folder; FLAC (lossless) |

---

## Sing live

Live mode is a real-time chain, not a conversion job: your microphone → F0 detection → snap to the original
melody → phase-vocoder pitch shift → mixed with the instrumental while you sing. It also shows the lyrics
and can pop them out into a floating desktop window.

1. **Prepare the song** — separate it into `vocals` and `instrumental` first (above). Live mode needs the
   instrumental as backing track and the vocal as the pitch reference.
2. **Open AI 直播唱歌 (Live)** — choose your **麦克风 (microphone)** and **监听/输出 (monitor / output)**
   device, then pick the **预处理歌曲 (preset song)**.
3. **Click Go Live and sing** — the console shows live pitch, level, continuity and engine latency. Drag
   **音高偏移 (pitch shift)** while singing; it takes effect immediately.
4. **Lyrics** — search lyrics for the preset song: they scroll in the lyrics panel and can pop out into the
   floating **桌面歌词 (desktop lyrics)** window.

| Option | Meaning | Suggested |
|---|---|---|
| 麦克风 / 监听输出 | Input and output devices for the live chain | Your mic, and headphones to avoid feedback |
| 预处理歌曲 | The separated song that supplies the backing track and target melody | Any song you have already separated |
| 音高偏移（半音） | Transposes the retuned voice in real time | `0`, adjusted while singing |

**To stream:** route the **监听/输出** device to your broadcasting app — on macOS, BlackHole works as the
virtual audio bridge. Don't train, separate or convert while live; the real-time chain needs the machine
to itself.

---

## Make it sound like *you*

A cover can only sound like a voice Voxril knows: train your own, or import someone else's `.pth`. Training
is a one-time job.

1. **Record inside the app (recommended)**: open **训练模型 (Train)** and click **录制我的声音 (Record my voice)**
   in step 1. Read along for 10–20 minutes; the wizard checks your mic, noise floor and clipping, then
   fills in the dataset path for you.
2. **Or import existing recordings**: prepare 10–30 minutes of clean vocals in one folder (e.g.
   `Desktop/my voice`) and click **选择文件夹 (Choose Folder)** in step 1. Either way: no music, no echo,
   no obvious noise.
3. **Check the settings and train**:
   - **实验名称**: the voice name you used while recording; you can also type `myvoice`
   - **采样率 / 音高算法 / 并行进程数**: don't touch them
   - Run these in order, waiting for each to finish: **开始数据预处理** → **F0 特征提取** → **音频特征提取**
     → **开始训练模型**. The retrieval index is built automatically at the end — the voice is only usable
     once the index is done.
   - Training takes hours, not minutes — start it before bed.
4. Every run is kept as a **批次 (batch)**. The page lists them with sizes, logs, and reset/delete buttons;
   finished weights are archived per voice, so old batches keep working after you train a new one.
5. Back on **一键翻唱**, your voice now appears as a card. Pick it and go.

Later, manage everything from **模型管理 (Models)** — base models, your trained voices, and models you
import from elsewhere (`.pth` / `.zip`).

<p align="center">
  <img src="screenshots/model-management.jpg" alt="Model management: base models and trained voices" width="760">
</p>

---

## Beginner glossary and FAQ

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
| macOS won't open the app | Use the Terminal line in [install.md](install.md#install), or right-click the icon → **Open** |
| Where are data, models and the Python environment stored? | You confirm this on first launch; see [install.md](install.md#first-launch-and-data-folder) |
| Model download stalls or fails | **设置 → 模型与依赖下载源** → choose **国内镜像** for models; downloads resume from where they stopped |
| Python setup is slow or times out | **设置 → Python 依赖源** → **清华镜像** (or Aliyun), then restart Voxril |
| How long does training take? | Depends on your data and hardware; it's long — start it before bed |
| Can I stop halfway? | Training resumes from the last checkpoint; don't quit during the first model download |
| The result sounds off-key | Set **变调** back to 0, then try ±1; if it still sounds odd, lower **检索特征比例** |
| Can I use covers commercially? | The code is open source; the song belongs to its rights holders — check the licensing yourself |

More install questions: [install.md#install-troubleshooting](install.md#install-troubleshooting).

---

## Option reference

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

Output: `experiments/<name>/v2_40k/` (`G_*.pth` + `added_*.index`). Archived weights are kept under
`models/<voice>/weights/`; each run is recorded as a batch under `models/<voice>/runs/`.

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

Output: your retuned voice plus the instrumental, played live through the monitor device — point it at a
virtual audio device to broadcast.

### 💡 Tips

- Keep the dataset dry: no reverb, no music bed, consistent mic distance.
- A 40k voice usually sounds better on sung material than 32k.
- If the cover sounds off-key, nudge **变调** by one semitone before re-training.
- More epochs isn't always better: 200–400 is enough for a small dataset, beyond that the model overfits.
- Keep your `G_*.pth` files — they are your voice backups.

---

## FAQ

**Is Voxril free?**
Yes — [Apache License 2.0](../LICENSE). Free to use, modify and redistribute, commercially included. What
the license does not cover is the song and the singer; see [disclaimer.md](disclaimer.md).

**Does it upload my audio or my voice model?**
No. Separation, conversion, merging and live singing all run on your machine. The only network access is
the first launch (installing Python packages and downloading the base models, ~1 GB) and the optional
online lyric search. After setup it works fully offline.

**Which systems are supported?**
macOS 14 (Sonoma) or later on Apple Silicon (M1–M4), and Windows 10/11 x64. Intel Macs and Linux are not
supported. See [install.md](install.md#hardware-requirements-and-platform-support).

**Do I need to install Python, or have a discrete GPU?**
No. CPython 3.12 ships with the app. macOS uses PyTorch MPS on unified memory; the Windows build runs on
CPU by default, and you can swap in a CUDA PyTorch build if you have an NVIDIA card.

**How much audio do I need to train a voice?**
10–30 minutes of clean, dry, single-speaker vocals. Reverb, a music bed behind the voice, and inconsistent
mic distance hurt quality more than a small dataset does.

**How should I record the training audio?**
Open **训练模型 (Train)** and click **录制我的声音 (Record my voice)** in step 1: a teleprompter walks you
through 10–20 minutes, checks your mic, noise floor and clipping, and fills in the dataset path for you. If
you record elsewhere, use a quiet room, no music or reverb, keep the mic 15–20 cm away, and stay with the
same mic and distance across sessions.

**How is this different from RVC WebUI?**
Same RVC v2 conversion core. Voxril wraps it in a native app: one-click separate → convert → merge, a model
manager, and an output library — instead of a Gradio page stitched together with scripts and manual ffmpeg.

**Can I back up or move my trained voice?**
Yes. Voices are ordinary `G_*.pth` files; import them in **模型管理 (Models)**. Keep the `.pth` as your
backup — retraining is never required to reuse a voice.

**Does it work with songs in any language?**
Yes. Voice conversion changes timbre and pitch, not lyrics, so it is language-agnostic.

**Can I get stems without making a cover?**
Yes. **人声分离 (Separate)** is a standalone one-click job: it writes a `vocals` file and an `instrumental`
file per song, in FLAC by default.

**Can I use Voxril for livestreaming?**
Yes. **AI 直播唱歌 (Live)** retunes your mic in real time against a separated song and plays the result with
the backing track. Choose your broadcasting app's virtual audio device as the **监听/输出** target — on
macOS, BlackHole is the usual bridge.

**Can I publish the covers I make, or use them commercially?**
The app license covers the software only — it grants no rights to the song or to the person whose voice you
cloned. Clear both before publishing anything. See [Usage boundaries & disclaimer](disclaimer.md).

**macOS says the app is damaged or can't be verified.**
The DMG is currently unsigned. Run `xattr -dr com.apple.quarantine /Applications/Voxril.app` once, then
open it normally.

---

## How it works

```
song ──▶ vocal separation ─┬─▶ vocals ──▶ HuBERT + F0 ──▶ RVC v2 ──┐
                           └─▶ instrumental ──────────────────────┴─▶ cover file
```

Live mode skips the offline RVC pass: your mic → F0 detection → snap to the vocal's melody → phase-vocoder
retune, mixed with the instrumental in real time.
