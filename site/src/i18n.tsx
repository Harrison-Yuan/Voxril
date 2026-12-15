import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

export type Lang = 'zh' | 'en'

const zh = {
  meta: {
    title: 'Voxril — 用自己的声音，离线翻唱任何一首歌',
  },
  nav: {
    features: '功能',
    demos: '试听',
    flow: '流程',
    faq: '常见问题',
    download: '下载',
    github: 'GitHub',
  },
  hero: {
    badge: '本地运行 · 不上传 · 无需账号',
    titleTop: '用你自己的声音',
    titleAccent: '翻唱任何一首歌',
    desc: '选一个音色，选一首歌，点一下。Voxril 自动拆出人声、换成你的音色、再贴回伴奏，导出一首完整的翻唱 —— 全程在你自己电脑上完成。',
    primary: '下载 Voxril',
    secondary: '在 GitHub 上查看',
    meta: 'macOS 14+ · Windows 10/11 · 8 GB 内存起',
    caption: '一键翻唱：分离 → 转换 → 合成，一次跑完',
    shotAlt: 'Voxril 一键翻唱界面截图',
  },
  trust: [
    { title: '完全本地', desc: '音频与音色不出本机' },
    { title: '无需 Python', desc: '运行时已随应用内置' },
    { title: '10–30 分钟', desc: '干净人声就能训练音色' },
    { title: '免费开源', desc: 'Apache-2.0，可自行构建' },
  ],
  flow: {
    eyebrow: '三步做出一首翻唱',
    title: '一首歌，三步变成你的声音',
    desc: '一键翻唱会把这三步连着跑完；想单独控制某一步，也可以在高级模式里拆开做。',
    steps: [
      {
        n: '01',
        title: '拆开歌曲',
        desc: 'BS-RoFormer 把一首歌拆成人声与伴奏，两份结果都留在你的工作区里。',
        image: '/screenshots/vocal-separation.jpg',
        alt: 'Voxril 人声分离界面',
      },
      {
        n: '02',
        title: '换成你的声音',
        desc: 'RVC v2 用 HuBERT 内容特征与 F0 音高，把歌声换成你训练或导入的音色。',
        image: '/screenshots/voice-conversion.jpg',
        alt: 'Voxril 语音转换界面',
      },
      {
        n: '03',
        title: '贴回伴奏',
        desc: '自动对齐采样率与声道，混音后导出成品 wav，直接进入成品库。',
        image: '/screenshots/one-click-cover.jpg',
        alt: 'Voxril 一键翻唱成品',
      },
    ],
  },
  features: {
    eyebrow: '核心能力',
    title: '一个原生应用，替掉一堆脚本',
    desc: '把 RVC 生态里散落的分离、转换、混音与文件管理，收进一套界面。',
    items: [
      {
        title: '一键翻唱',
        desc: '人声分离 → 声音转换 → 混音，一次跑完，直接写出成品文件，不用手动拼轨。',
      },
      {
        title: '高质量人声分离',
        desc: '默认 BS-RoFormer，另有 Mel-Band RoFormer 与 MDX-Net ONNX 模型可选，按素材取舍。',
      },
      {
        title: '训练自己的音色',
        desc: '内置 RVC v2 训练流程，10–30 分钟干净人声即可；也能直接导入现成的 G_*.pth。',
      },
      {
        title: '模型管理',
        desc: '音色、索引与训练日志统一放在一个工作区里，导入、切换、备份都是一次点击。',
      },
      {
        title: '成品库',
        desc: '星标、定稿（永久保留）、7 天回收站。成品不再散落在半命名的文件夹里。',
      },
      {
        title: '高级模式',
        desc: '单独跑分离、转换、合成，或调变调、音高算法、检索比例 —— 想细调的时候都在。',
      },
    ],
  },
  compare: {
    eyebrow: '为什么不用云端',
    title: '同样的 RVC 内核，换一种用法',
    desc: '云端变声服务的收费、上传与手动拼轨，在这里都不再是前提。',
    cloudLabel: '常见的云端方案',
    voxrilLabel: 'Voxril',
    rows: [
      {
        pain: '按月收费，音频还要上传到别人的服务器',
        answer: 'Apache-2.0 开源免费，音频不出本机',
      },
      {
        pain: 'RVC 只能靠 Gradio 页面、脚本和手写 ffmpeg 拼起来',
        answer: '一个原生应用：分离 → 转换 → 合成 → 导出',
      },
      {
        pain: '人声转换容易，做成一首成品还得手动拼轨',
        answer: '一键翻唱自动跑完三步，直接写出成品文件',
      },
    ],
  },
  demos: {
    eyebrow: '先听为快',
    title: '同一段人声，换个音色',
    desc: '每组都是同一段原曲人声。点一下切换，就能听到换成另一个音色后的差别。',
    before: '原唱',
    after: 'Voxril',
    play: '播放',
    pause: '暂停',
    voiceLabel: '目标音色',
    note: '同一段、等响度对齐、未做后期修音；效果取决于模型与原唱音域的匹配度。',
  },
  hardware: {
    eyebrow: '硬件要求',
    title: '跑得动吗',
    desc: '一台近几年的 Mac 或一台普通 Windows 电脑就够，不需要独立显卡。',
    columns: { item: '项目', min: '最低', rec: '推荐' },
    rows: [
      { label: '系统', min: 'macOS 14 (Sonoma) / Windows 10·11 64 位', rec: '最新正式版' },
      { label: '芯片', min: 'Apple Silicon M1 / x64 CPU', rec: 'M2 · M3 · M4' },
      { label: '内存', min: '8 GB', rec: '16 GB 及以上' },
      { label: '硬盘', min: '6 GB 可用空间', rec: '20 GB 以上' },
      { label: '显卡', min: '不需要独立显卡', rec: '—' },
      { label: '网络', min: '仅首次启动需要', rec: '之后完全离线' },
    ],
    note: '不支持 Intel Mac 与 Linux。6 GB 只是应用与基础模型的起步空间，常规训练建议预留 20 GB 以上。',
  },
  faq: {
    eyebrow: '常见问题',
    title: '你可能想先知道这些',
    desc: '更细的选项说明与训练教程在 GitHub 的 README 里。',
    items: [
      {
        q: 'Voxril 免费吗？',
        a: '是的，采用 Apache License 2.0 开源许可，个人与商业用途都免费。上游 RVC 组件保留其 MIT 许可。',
      },
      {
        q: '会上传我的音频或音色模型吗？',
        a: '不会。分离、转换、混音全部在本机完成。只有首次启动会联网安装 Python 依赖并下载基础模型（约 1 GB），之后可以完全离线使用。',
      },
      {
        q: '支持哪些系统？',
        a: 'macOS 14 (Sonoma) 及以上、Apple Silicon（M1–M4）；Windows 10/11 x64。不支持 Intel Mac，也没有 Linux 版。',
      },
      {
        q: '需要自己装 Python，或者配独立显卡吗？',
        a: '都不需要。CPython 3.12 已内置；macOS 用 PyTorch MPS 走统一内存，Windows 版默认 CPU 推理，有 NVIDIA 显卡时可以换成 CUDA 版 PyTorch。',
      },
      {
        q: '训练一个音色需要多少音频？',
        a: '10–30 分钟干净、无伴奏、单人的人声。混响、人声后面垫着音乐、麦克风距离忽远忽近，比数据量少更伤质量。',
      },
      {
        q: '和 RVC WebUI 有什么区别？',
        a: '转换内核相同，都是 RVC v2。Voxril 把它包成原生应用：一键分离 → 转换 → 混音、模型管理、成品库，而不是浏览器里的 Gradio 加一堆脚本和手写 ffmpeg。',
      },
      {
        q: '训练好的音色能备份或迁移吗？',
        a: '可以。音色就是普通的 G_*.pth 文件，在模型管理里导入即可。留着 .pth 就是备份，复用音色永远不需要重新训练。',
      },
      {
        q: '外语歌也能翻唱吗？',
        a: '能。声音转换改的是音色和音高，不改歌词，所以与语言无关。',
      },
      {
        q: '做出来的翻唱能公开发布或商用吗？',
        a: '软件许可只覆盖程序本身，不包含歌曲版权，也不包含被克隆声音本人的授权。发布前这两项都要自行谈妥。',
      },
      {
        q: 'macOS 提示「已损坏」或「无法验证开发者」怎么办？',
        a: '目前 DMG 未签名。执行一次 xattr -dr com.apple.quarantine /Applications/Voxril.app，之后正常打开即可。',
      },
    ],
  },
  download: {
    eyebrow: '下载',
    title: '把 Voxril 装到你的电脑上',
    desc: '安装包由 Cloudflare R2 镜像分发（国内直连更快），并保留 GitHub Releases 备用直链，按钮永远指向最新一版。',
    recommended: '推荐',
    macTitle: 'macOS',
    macReq: 'macOS 14 (Sonoma) 及以上',
    macNote: 'Apple 芯片（M1–M4）',
    winTitle: 'Windows',
    winReq: 'Windows 10 / 11',
    winNote: '64 位（x64）',
    downloadMac: '下载 macOS 版',
    downloadWin: '下载 Windows 版',
    reading: '正在读取最新版本…',
    fallback: '前往 Releases 下载',
    mirror: 'GitHub 备用直链',
    versionLabel: '最新版本',
    allFiles: '全部版本与 SHA256',
    unsigned:
      'macOS 版暂未签名。首次打开若提示「已损坏」或「无法验证开发者」，执行一次 xattr -dr com.apple.quarantine /Applications/Voxril.app 即可。',
    installNote: '首次启动会联网安装依赖并下载约 1 GB 基础模型，之后完全离线。',
  },
  closing: {
    title: '歌曲已经在硬盘里了',
    desc: '剩下的三步交给 Voxril：拆人声、换音色、贴回伴奏。',
    star: '给个 Star',
  },
  footer: {
    tagline: '本地 AI 变声与翻唱生成器',
    groups: [
      {
        title: '产品',
        links: [
          { label: '功能', href: '#features' },
          { label: '流程', href: '#flow' },
          { label: '下载', href: '#download' },
        ],
      },
      {
        title: '资源',
        links: [
          { label: 'README', href: 'https://github.com/Harrison-Yuan/Voxril#readme' },
          { label: 'Releases', href: 'https://github.com/Harrison-Yuan/Voxril/releases' },
          { label: 'Issues', href: 'https://github.com/Harrison-Yuan/Voxril/issues' },
        ],
      },
      {
        title: '许可',
        links: [
          {
            label: 'Apache License 2.0',
            href: 'https://github.com/Harrison-Yuan/Voxril/blob/main/LICENSE',
          },
          {
            label: '第三方声明',
            href: 'https://github.com/Harrison-Yuan/Voxril/blob/main/THIRD_PARTY_NOTICES.md',
          },
        ],
      },
    ],
    copyright: '© 2026 Voxril. 软件许可仅覆盖程序本身，不授予歌曲或声音的任何权利。',
  },
  a11y: {
    switchLang: 'Switch to English',
    mainNav: '主导航',
  },
}

export type Copy = typeof zh

const en: Copy = {
  meta: {
    title: 'Voxril — Turn any song into a cover in your own voice',
  },
  nav: {
    features: 'Features',
    demos: 'Listen',
    flow: 'How it works',
    faq: 'FAQ',
    download: 'Download',
    github: 'GitHub',
  },
  hero: {
    badge: 'Runs locally · No upload · No account',
    titleTop: 'Turn any song into a cover',
    titleAccent: 'in your own voice',
    desc: 'Pick a voice, pick a song, click once. Voxril splits the track, swaps the vocals for your voice and puts it back together as a finished cover — all on your own computer.',
    primary: 'Download Voxril',
    secondary: 'View on GitHub',
    meta: 'macOS 14+ · Windows 10/11 · 8 GB RAM',
    caption: 'One-click cover: separate → convert → merge, in a single run',
    shotAlt: 'Voxril one-click cover screen',
  },
  trust: [
    { title: 'Fully local', desc: 'Audio and voices never leave your machine' },
    { title: 'No Python setup', desc: 'The runtime ships with the app' },
    { title: '10–30 minutes', desc: 'Of clean vocals is enough to train a voice' },
    { title: 'Free & open source', desc: 'Apache-2.0, build it yourself' },
  ],
  flow: {
    eyebrow: 'Three steps to a cover',
    title: 'One song, three steps, your voice',
    desc: 'One-click cover runs all three for you. Prefer to drive each stage? Every step is also available in advanced mode.',
    steps: [
      {
        n: '01',
        title: 'Split the song',
        desc: 'BS-RoFormer separates the track into vocals and instrumental, both kept in your workspace.',
        image: '/screenshots/vocal-separation.jpg',
        alt: 'Voxril vocal separation screen',
      },
      {
        n: '02',
        title: 'Swap the voice',
        desc: 'RVC v2 uses HuBERT content features and F0 pitch to sing in a voice you trained or imported.',
        image: '/screenshots/voice-conversion.jpg',
        alt: 'Voxril voice conversion screen',
      },
      {
        n: '03',
        title: 'Put it back on the music',
        desc: 'Sample rates and channels are aligned automatically; the merged wav lands in your output library.',
        image: '/screenshots/one-click-cover.jpg',
        alt: 'Voxril finished cover screen',
      },
    ],
  },
  features: {
    eyebrow: 'Capabilities',
    title: 'One native app instead of a pile of scripts',
    desc: 'Separation, conversion, merging and file management — the scattered RVC workflow, gathered into one interface.',
    items: [
      {
        title: 'One-click covers',
        desc: 'Separation → conversion → merge in a single run, writing the finished file for you. No manual track assembly.',
      },
      {
        title: 'Quality separation',
        desc: 'BS-RoFormer by default, with Mel-Band RoFormer and MDX-Net ONNX models to choose from.',
      },
      {
        title: 'Train your own voice',
        desc: 'Built-in RVC v2 training from 10–30 minutes of clean vocals, or import an existing G_*.pth.',
      },
      {
        title: 'Model manager',
        desc: 'Voices, indexes and training logs live in one workspace. Import, switch and back up in a click.',
      },
      {
        title: 'Output library',
        desc: 'Star, finalize to a permanent folder, or delete to a 7-day trash. No more half-named folders.',
      },
      {
        title: 'Advanced mode',
        desc: 'Run separation, conversion or merging on their own, and tune transpose, pitch method or retrieval ratio.',
      },
    ],
  },
  compare: {
    eyebrow: 'Why not the cloud',
    title: 'The same RVC core, used differently',
    desc: 'Subscription fees, uploads and manual track assembly stop being prerequisites.',
    cloudLabel: 'Typical cloud service',
    voxrilLabel: 'Voxril',
    rows: [
      {
        pain: 'Monthly fees, and your audio is uploaded to someone else’s server',
        answer: 'Free and open source under Apache-2.0 — audio never leaves your machine',
      },
      {
        pain: 'RVC lives in a Gradio page stitched together with scripts and manual ffmpeg',
        answer: 'One native app: separate → convert → merge → export',
      },
      {
        pain: 'Converting vocals is easy; finishing a cover is manual work',
        answer: 'One-click cover runs all three stages and writes the finished file',
      },
    ],
  },
  demos: {
    eyebrow: 'Hear it first',
    title: 'Same take, different voice',
    desc: 'Every card is the same stretch of the original vocal. Flip the switch to hear it in a different voice.',
    before: 'Original',
    after: 'Voxril',
    play: 'Play',
    pause: 'Pause',
    voiceLabel: 'Target voice',
    note: 'Same passage, loudness-matched, no post-processing. Results depend on how well the model matches the original range.',
  },
  hardware: {
    eyebrow: 'Hardware',
    title: 'Will it run on my machine?',
    desc: 'A recent Mac or an ordinary Windows PC is enough. No discrete GPU required.',
    columns: { item: 'Item', min: 'Minimum', rec: 'Recommended' },
    rows: [
      { label: 'OS', min: 'macOS 14 (Sonoma) / Windows 10·11 64-bit', rec: 'Latest stable' },
      { label: 'Chip', min: 'Apple Silicon M1 / x64 CPU', rec: 'M2 · M3 · M4' },
      { label: 'Memory', min: '8 GB', rec: '16 GB or more' },
      { label: 'Disk', min: '6 GB free', rec: '20 GB or more' },
      { label: 'GPU', min: 'Not required', rec: '—' },
      { label: 'Network', min: 'First launch only', rec: 'Fully offline afterwards' },
    ],
    note: 'Intel Macs and Linux are not supported. 6 GB covers the app and base models; budget 20 GB+ if you train regularly.',
  },
  faq: {
    eyebrow: 'FAQ',
    title: 'Things you might want to know first',
    desc: 'Option-by-option reference and the training guide are in the GitHub README.',
    items: [
      {
        q: 'Is Voxril free?',
        a: 'Yes — Voxril is open source under the Apache License 2.0, free for personal and commercial use. Upstream RVC components keep their MIT license.',
      },
      {
        q: 'Does it upload my audio or voice model?',
        a: 'No. Separation, conversion and merging all run on your machine. The only network access is the first launch, which installs Python packages and downloads the base models (~1 GB). After that it works fully offline.',
      },
      {
        q: 'Which systems are supported?',
        a: 'macOS 14 (Sonoma) or later on Apple Silicon (M1–M4), and Windows 10/11 x64. Intel Macs and Linux are not supported.',
      },
      {
        q: 'Do I need to install Python, or have a discrete GPU?',
        a: 'No. CPython 3.12 ships with the app. macOS uses PyTorch MPS on unified memory; the Windows build runs on CPU by default, and you can swap in a CUDA PyTorch build if you have an NVIDIA card.',
      },
      {
        q: 'How much audio do I need to train a voice?',
        a: '10–30 minutes of clean, dry, single-speaker vocals. Reverb, a music bed behind the voice, and inconsistent mic distance hurt quality more than a small dataset does.',
      },
      {
        q: 'How is this different from RVC WebUI?',
        a: 'Same RVC v2 conversion core. Voxril wraps it in a native app: one-click separate → convert → merge, a model manager, and an output library — instead of a Gradio page stitched together with scripts and manual ffmpeg.',
      },
      {
        q: 'Can I back up or move my trained voice?',
        a: 'Yes. Voices are ordinary G_*.pth files; import them in the model manager. Keep the .pth as your backup — reusing a voice never requires retraining.',
      },
      {
        q: 'Does it work with songs in any language?',
        a: 'Yes. Voice conversion changes timbre and pitch, not lyrics, so it is language-agnostic.',
      },
      {
        q: 'Can I publish the covers I make, or use them commercially?',
        a: 'The app license covers the software only — it grants no rights to the song or to the person whose voice you cloned. Clear both before publishing anything.',
      },
      {
        q: 'macOS says the app is damaged or can’t be verified.',
        a: 'The DMG is currently unsigned. Run xattr -dr com.apple.quarantine /Applications/Voxril.app once, then open it normally.',
      },
    ],
  },
  download: {
    eyebrow: 'Download',
    title: 'Get Voxril on your computer',
    desc: 'Installers are mirrored on Cloudflare R2 for fast direct downloads, with GitHub Releases kept as a fallback — the buttons always point at the latest build.',
    recommended: 'Recommended',
    macTitle: 'macOS',
    macReq: 'macOS 14 (Sonoma) or later',
    macNote: 'Apple Silicon (M1–M4)',
    winTitle: 'Windows',
    winReq: 'Windows 10 / 11',
    winNote: '64-bit (x64)',
    downloadMac: 'Download for macOS',
    downloadWin: 'Download for Windows',
    reading: 'Reading the latest version…',
    fallback: 'Open Releases',
    mirror: 'GitHub mirror',
    versionLabel: 'Latest version',
    allFiles: 'All versions & SHA256',
    unsigned:
      'The macOS build is currently unsigned. If macOS says the app is damaged or can’t be verified, run xattr -dr com.apple.quarantine /Applications/Voxril.app once.',
    installNote: 'The first launch installs dependencies and downloads ~1 GB of base models; after that it runs fully offline.',
  },
  closing: {
    title: 'The song is already on your disk',
    desc: 'Let Voxril handle the remaining three steps: separate, convert, merge.',
    star: 'Star on GitHub',
  },
  footer: {
    tagline: 'Local AI voice changer and cover generator',
    groups: [
      {
        title: 'Product',
        links: [
          { label: 'Features', href: '#features' },
          { label: 'How it works', href: '#flow' },
          { label: 'Download', href: '#download' },
        ],
      },
      {
        title: 'Resources',
        links: [
          { label: 'README', href: 'https://github.com/Harrison-Yuan/Voxril#readme' },
          { label: 'Releases', href: 'https://github.com/Harrison-Yuan/Voxril/releases' },
          { label: 'Issues', href: 'https://github.com/Harrison-Yuan/Voxril/issues' },
        ],
      },
      {
        title: 'License',
        links: [
          {
            label: 'Apache License 2.0',
            href: 'https://github.com/Harrison-Yuan/Voxril/blob/main/LICENSE',
          },
          {
            label: 'Third-party notices',
            href: 'https://github.com/Harrison-Yuan/Voxril/blob/main/THIRD_PARTY_NOTICES.md',
          },
        ],
      },
    ],
    copyright:
      '© 2026 Voxril. The software license covers the app only and grants no rights to any song or voice.',
  },
  a11y: {
    switchLang: '切换到中文',
    mainNav: 'Main navigation',
  },
}

export const copy: Record<Lang, Copy> = { zh, en }

const STORAGE_KEY = 'voxril-site-lang'

function initialLang(): Lang {
  if (typeof window === 'undefined') return 'zh'
  const saved = window.localStorage.getItem(STORAGE_KEY)
  if (saved === 'zh' || saved === 'en') return saved
  return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

interface I18nValue {
  lang: Lang
  t: Copy
  setLang: (lang: Lang) => void
}

const I18nContext = createContext<I18nValue | null>(null)

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang)

  const setLang = useCallback((next: Lang) => {
    setLangState(next)
    window.localStorage.setItem(STORAGE_KEY, next)
  }, [])

  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
    document.title = copy[lang].meta.title
  }, [lang])

  const value = useMemo(() => ({ lang, t: copy[lang], setLang }), [lang, setLang])

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext)
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider')
  return ctx
}
