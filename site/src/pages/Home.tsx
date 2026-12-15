import { useEffect, useRef, useState, type ReactNode } from 'react'
import { motion } from 'framer-motion'
import {
  AudioLines,
  Check,
  ChevronDown,
  Clock,
  Download,
  Github,
  Heart,
  Library,
  Mic2,
  PackageCheck,
  Pause,
  Play,
  Scissors,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  X,
  Zap,
} from 'lucide-react'
import { useI18n } from '@/i18n'
import { DEMOS, type DemoClip } from '@/lib/demos'
import { fadeUp, scaleIn, VIEWPORT_ONCE } from '@/lib/motion'
import { REPO_URL } from '@/lib/release'
import { cn } from '@/lib/utils'
import { buttonVariants } from '@/components/buttonVariants'
import { DownloadSection } from '@/components/DownloadSection'

/** 品牌光晕 + 点阵纹理（与 novelai 官网同一套背景语言） */
function Atmosphere() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute inset-x-0 top-0 h-[60vh] bg-grid-dots mask-fade-radial" />
      <div className="absolute left-1/2 top-0 h-[820px] w-[820px] -translate-x-1/2 rounded-full bg-gradient-radial from-brand-500/15 to-transparent opacity-30" />
      <div className="absolute left-0 top-1/4 h-[400px] w-[400px] rounded-full bg-gradient-radial from-brand-cyan/10 to-transparent opacity-30" />
      <div className="absolute bottom-0 right-0 h-[600px] w-[600px] rounded-full bg-gradient-radial from-brand-purple/10 to-transparent opacity-20" />
    </div>
  )
}

function SectionHeading({
  eyebrow,
  title,
  desc,
}: {
  eyebrow: string
  title: string
  desc?: string
}) {
  return (
    <motion.div
      initial="hidden"
      whileInView="visible"
      viewport={VIEWPORT_ONCE}
      className="mx-auto mb-14 max-w-2xl text-center"
    >
      <motion.div variants={fadeUp} custom={0}>
        <span className="inline-flex items-center gap-2 rounded-full border border-line-1 bg-surface-2 px-4 py-1.5 text-xs text-ink-secondary backdrop-blur">
          <Sparkles size={13} className="text-brand-400" />
          {eyebrow}
        </span>
      </motion.div>
      <motion.h2
        variants={fadeUp}
        custom={0.06}
        className="mt-6 bg-brand-gradient bg-clip-text text-3xl font-semibold tracking-tight text-transparent md:text-5xl"
      >
        {title}
      </motion.h2>
      {desc && (
        <motion.p variants={fadeUp} custom={0.12} className="mt-5 text-base text-ink-secondary md:text-lg">
          {desc}
        </motion.p>
      )}
    </motion.div>
  )
}

/** 应用截图外框：模拟一个 macOS 窗口，让截图像「真的在跑」 */
function AppShot({
  src,
  alt,
  caption,
  className,
}: {
  src: string
  alt: string
  caption?: string
  className?: string
}) {
  return (
    <div className={cn('relative', className)}>
      <div className="window-shell overflow-hidden rounded-appleLg border border-line-2">
        <div className="flex h-9 items-center gap-2 border-b border-line-2 bg-white/[0.03] px-4">
          <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]/80" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]/80" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#28c840]/80" />
          <span className="ml-3 text-[11px] text-ink-tertiary">Voxril</span>
        </div>
        <img src={src} alt={alt} className="block w-full" loading="lazy" />
      </div>
      {caption && <p className="mt-4 text-center text-xs text-ink-tertiary">{caption}</p>}
    </div>
  )
}

function FeatureCard({
  icon,
  title,
  desc,
  delay,
}: {
  icon: ReactNode
  title: string
  desc: string
  delay: number
}) {
  return (
    <motion.div
      initial="hidden"
      whileInView="visible"
      viewport={VIEWPORT_ONCE}
      variants={fadeUp}
      custom={delay}
      className="group relative h-full overflow-hidden rounded-apple border border-line-1 bg-surface-1 p-7 backdrop-blur-sm transition-all duration-300 hover:-translate-y-1 hover:border-line-2 hover:bg-surface-2 hover:shadow-apple"
    >
      <div className="pointer-events-none absolute -right-20 -top-20 h-48 w-48 rounded-full bg-brand-500/[0.08] opacity-0 blur-3xl transition-opacity duration-300 group-hover:opacity-100" />
      <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl border border-brand-400/20 bg-brand-500/10 transition-transform duration-300 group-hover:scale-110">
        {icon}
      </div>
      <h3 className="text-lg font-semibold tracking-tight text-ink-primary">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-ink-secondary">{desc}</p>
    </motion.div>
  )
}

const TRUST_ICONS = [ShieldCheck, PackageCheck, Clock, Heart]
const FEATURE_ICONS = [Zap, Scissors, AudioLines, Mic2, Library, SlidersHorizontal]

/** 单条 A/B 试听：同一段清唱，切换原声与转换结果 */
function DemoCard({ demo, index }: { demo: DemoClip; index: number }) {
  const { t } = useI18n()
  const audioRef = useRef<HTMLAudioElement>(null)
  const [side, setSide] = useState<'before' | 'after'>('after')
  const [playing, setPlaying] = useState(false)
  const [progress, setProgress] = useState(0)

  const src = side === 'after' ? demo.after : demo.before

  useEffect(() => {
    audioRef.current?.pause()
    setPlaying(false)
    setProgress(0)
  }, [src])

  const toggle = () => {
    const el = audioRef.current
    if (!el) return
    if (el.paused) {
      void el.play().catch(() => setPlaying(false))
    } else {
      el.pause()
    }
  }

  return (
    <div className="flex h-full flex-col rounded-apple border border-line-1 bg-surface-1 p-5 transition-colors hover:border-line-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] uppercase tracking-[0.2em] text-ink-tertiary">
            Demo {String(index + 1).padStart(2, '0')}
          </div>
          <div className="mt-1.5 truncate text-sm font-medium text-ink-primary">{demo.title}</div>
          <div className="mt-1 truncate text-xs text-ink-tertiary">
            {t.demos.voiceLabel} · {demo.voice}
          </div>
        </div>
        <div className="flex shrink-0 rounded-full border border-line-1 bg-surface-2 p-0.5">
          {(['before', 'after'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSide(s)}
              className={cn(
                'rounded-full px-3 py-1 text-[11px] transition-colors',
                side === s
                  ? 'bg-surface-3 text-ink-primary'
                  : 'text-ink-tertiary hover:text-ink-secondary',
              )}
            >
              {s === 'before' ? t.demos.before : t.demos.after}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-auto flex items-center gap-3 pt-6">
        <button
          type="button"
          onClick={toggle}
          aria-label={playing ? t.demos.pause : t.demos.play}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-gradient text-white shadow-apple transition-transform hover:scale-105"
        >
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-0.5" />}
        </button>
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-surface-3">
          <div
            className="h-full rounded-full bg-brand-400 transition-[width] duration-150"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      <audio
        ref={audioRef}
        src={src}
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false)
          setProgress(0)
        }}
        onTimeUpdate={(event) => {
          const el = event.currentTarget
          setProgress(el.duration ? (el.currentTime / el.duration) * 100 : 0)
        }}
      />
    </div>
  )
}

function DemoSection() {
  const { t } = useI18n()

  if (DEMOS.length === 0) return null

  return (
    <section id="demos" className="relative scroll-mt-20 px-6 py-20 md:py-28">
      <div className="container mx-auto">
        <SectionHeading eyebrow={t.demos.eyebrow} title={t.demos.title} desc={t.demos.desc} />
        <div className="mx-auto grid max-w-5xl grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {DEMOS.map((demo, index) => (
            <motion.div
              key={demo.after}
              initial="hidden"
              whileInView="visible"
              viewport={VIEWPORT_ONCE}
              variants={fadeUp}
              custom={index * 0.05}
            >
              <DemoCard demo={demo} index={index} />
            </motion.div>
          ))}
        </div>
        <p className="mx-auto mt-6 max-w-2xl text-center text-xs leading-relaxed text-ink-tertiary">
          {t.demos.note}
        </p>
      </div>
    </section>
  )
}

export default function Home() {
  const { t } = useI18n()

  return (
    <div id="top" className="relative min-h-screen w-full overflow-hidden text-ink-primary">
      <Atmosphere />

      {/* ==================== Hero ==================== */}
      <section className="relative px-6 pb-16 pt-32 md:pb-24 md:pt-40">
        <motion.div initial="hidden" animate="visible" className="mx-auto max-w-4xl text-center">
          <motion.div variants={fadeUp} custom={0}>
            <span className="inline-flex items-center gap-2 rounded-full border border-line-1 bg-surface-2 px-4 py-1.5 text-xs text-ink-secondary backdrop-blur md:text-sm">
              <Sparkles size={14} className="text-brand-400" />
              {t.hero.badge}
            </span>
          </motion.div>

          <motion.h1
            variants={fadeUp}
            custom={0.06}
            className="mt-8 text-balance text-5xl font-semibold leading-[1.06] tracking-tight md:text-7xl lg:text-display"
          >
            <span className="block text-ink-primary">{t.hero.titleTop}</span>
            <span className="mt-2 block bg-brand-gradient bg-clip-text text-transparent">
              {t.hero.titleAccent}
            </span>
          </motion.h1>

          <motion.p
            variants={fadeUp}
            custom={0.12}
            className="mx-auto mt-8 max-w-2xl text-lg leading-relaxed text-ink-secondary md:text-xl"
          >
            {t.hero.desc}
          </motion.p>

          <motion.div
            variants={fadeUp}
            custom={0.18}
            className="mt-10 flex flex-col justify-center gap-3 sm:flex-row"
          >
            <a
              href="#download"
              className={cn(buttonVariants({ variant: 'gradient', size: 'xl' }), 'gap-2')}
            >
              <Download className="h-4 w-4" />
              {t.hero.primary}
            </a>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className={cn(buttonVariants({ variant: 'outline', size: 'xl' }), 'gap-2')}
            >
              <Github className="h-4 w-4" />
              {t.hero.secondary}
            </a>
          </motion.div>

          <motion.p variants={fadeUp} custom={0.24} className="mt-6 text-xs text-ink-tertiary">
            {t.hero.meta}
          </motion.p>
        </motion.div>

        <motion.div
          initial="hidden"
          animate="visible"
          variants={scaleIn}
          custom={0.32}
          className="relative mx-auto mt-16 max-w-5xl"
        >
          <div className="pointer-events-none absolute -inset-x-10 -top-10 bottom-10 rounded-full bg-brand-600/15 blur-[100px]" />
          <AppShot
            src="/screenshots/one-click-cover.jpg"
            alt={t.hero.shotAlt}
            caption={t.hero.caption}
            className="relative"
          />
        </motion.div>
      </section>

      {/* ==================== 试听 ==================== */}
      <DemoSection />

      {/* ==================== 信任条 ==================== */}
      <section className="relative px-6 py-8">
        <div className="container mx-auto">
          <div className="grid grid-cols-2 gap-6 md:grid-cols-4">
            {t.trust.map((item, index) => {
              const Icon = TRUST_ICONS[index] ?? ShieldCheck
              return (
                <motion.div
                  key={item.title}
                  initial="hidden"
                  whileInView="visible"
                  viewport={VIEWPORT_ONCE}
                  variants={fadeUp}
                  custom={index * 0.05}
                  className="flex items-start gap-3"
                >
                  <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl border border-brand-400/20 bg-brand-500/10">
                    <Icon className="h-5 w-5 text-brand-400" />
                  </div>
                  <div>
                    <div className="text-sm font-medium text-ink-primary">{item.title}</div>
                    <div className="mt-0.5 text-xs leading-relaxed text-ink-secondary">
                      {item.desc}
                    </div>
                  </div>
                </motion.div>
              )
            })}
          </div>
        </div>
      </section>

      {/* ==================== 三步流程 ==================== */}
      <section id="flow" className="relative scroll-mt-20 px-6 py-20 md:py-28">
        <div className="container mx-auto">
          <SectionHeading eyebrow={t.flow.eyebrow} title={t.flow.title} desc={t.flow.desc} />

          <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
            {t.flow.steps.map((step, index) => (
              <motion.div
                key={step.n}
                initial="hidden"
                whileInView="visible"
                viewport={VIEWPORT_ONCE}
                variants={fadeUp}
                custom={index * 0.08}
                className="group"
              >
                <div className="overflow-hidden rounded-apple border border-line-1 bg-surface-1 transition-all duration-300 group-hover:border-line-2 group-hover:shadow-apple">
                  <div className="relative aspect-[4/3] overflow-hidden">
                    <img
                      src={step.image}
                      alt={step.alt}
                      loading="lazy"
                      className="h-full w-full object-cover object-top transition-transform duration-500 group-hover:scale-[1.03]"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
                    <span className="absolute bottom-4 left-5 text-5xl font-semibold tracking-tight text-white/90">
                      {step.n}
                    </span>
                  </div>
                  <div className="p-6">
                    <h3 className="text-xl font-semibold tracking-tight text-ink-primary">
                      {step.title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-ink-secondary">{step.desc}</p>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ==================== 能力 ==================== */}
      <section id="features" className="relative scroll-mt-20 px-6 py-20 md:py-28">
        <div className="container mx-auto">
          <SectionHeading
            eyebrow={t.features.eyebrow}
            title={t.features.title}
            desc={t.features.desc}
          />
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {t.features.items.map((item, index) => {
              const Icon = FEATURE_ICONS[index] ?? Zap
              return (
                <FeatureCard
                  key={item.title}
                  icon={<Icon className="h-6 w-6 text-brand-300" />}
                  title={item.title}
                  desc={item.desc}
                  delay={index * 0.05}
                />
              )
            })}
          </div>
        </div>
      </section>

      {/* ==================== 对比 ==================== */}
      <section className="relative px-6 py-20 md:py-28">
        <div className="container mx-auto">
          <SectionHeading eyebrow={t.compare.eyebrow} title={t.compare.title} desc={t.compare.desc} />

          <motion.div
            initial="hidden"
            whileInView="visible"
            viewport={VIEWPORT_ONCE}
            variants={fadeUp}
            className="mx-auto max-w-4xl overflow-hidden rounded-appleLg border border-line-1 bg-surface-1 backdrop-blur-sm"
          >
            <div className="hidden grid-cols-2 border-b border-line-1 bg-surface-2 md:grid">
              <div className="px-8 py-4 text-xs font-medium uppercase tracking-wider text-ink-tertiary">
                {t.compare.cloudLabel}
              </div>
              <div className="px-8 py-4 text-xs font-medium uppercase tracking-wider text-brand-300">
                {t.compare.voxrilLabel}
              </div>
            </div>
            {t.compare.rows.map((row, index) => (
              <div
                key={row.pain}
                className={cn(
                  'grid grid-cols-1 gap-4 px-6 py-6 md:grid-cols-2 md:gap-0 md:px-0',
                  index > 0 && 'border-t border-line-1',
                )}
              >
                <div className="flex items-start gap-3 px-2 md:px-8">
                  <X className="mt-0.5 h-4 w-4 flex-shrink-0 text-ink-tertiary" />
                  <p className="text-sm leading-relaxed text-ink-secondary">{row.pain}</p>
                </div>
                <div className="flex items-start gap-3 px-2 md:border-l md:border-line-1 md:px-8">
                  <Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-brand-400" />
                  <p className="text-sm leading-relaxed text-ink-primary">{row.answer}</p>
                </div>
              </div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* ==================== 硬件要求 ==================== */}
      <section className="relative px-6 py-20 md:py-28">
        <div className="container mx-auto">
          <SectionHeading eyebrow={t.hardware.eyebrow} title={t.hardware.title} desc={t.hardware.desc} />

          <motion.div
            initial="hidden"
            whileInView="visible"
            viewport={VIEWPORT_ONCE}
            variants={fadeUp}
            className="mx-auto max-w-4xl overflow-hidden rounded-appleLg border border-line-1 bg-surface-1 backdrop-blur-sm"
          >
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line-1 bg-surface-2">
                  <th className="px-5 py-3.5 text-xs font-medium uppercase tracking-wider text-ink-tertiary md:px-8">
                    {t.hardware.columns.item}
                  </th>
                  <th className="px-5 py-3.5 text-xs font-medium uppercase tracking-wider text-ink-tertiary md:px-8">
                    {t.hardware.columns.min}
                  </th>
                  <th className="px-5 py-3.5 text-xs font-medium uppercase tracking-wider text-ink-tertiary md:px-8">
                    {t.hardware.columns.rec}
                  </th>
                </tr>
              </thead>
              <tbody>
                {t.hardware.rows.map((row) => (
                  <tr key={row.label} className="border-b border-line-1 last:border-b-0">
                    <td className="whitespace-nowrap px-5 py-4 font-medium text-ink-primary md:px-8">
                      {row.label}
                    </td>
                    <td className="px-5 py-4 text-ink-secondary md:px-8">{row.min}</td>
                    <td className="px-5 py-4 text-ink-tertiary md:px-8">{row.rec}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </motion.div>
          <p className="mx-auto mt-6 max-w-2xl text-center text-xs leading-relaxed text-ink-tertiary">
            {t.hardware.note}
          </p>
        </div>
      </section>

      {/* ==================== FAQ ==================== */}
      <section id="faq" className="relative scroll-mt-20 px-6 py-20 md:py-28">
        <div className="container mx-auto">
          <SectionHeading eyebrow={t.faq.eyebrow} title={t.faq.title} desc={t.faq.desc} />

          <motion.div
            initial="hidden"
            whileInView="visible"
            viewport={VIEWPORT_ONCE}
            variants={fadeUp}
            className="mx-auto max-w-3xl divide-y divide-line-1 border-y border-line-1"
          >
            {t.faq.items.map((item) => (
              <details key={item.q} className="group">
                <summary className="flex items-center justify-between gap-6 py-5">
                  <span className="text-base font-medium text-ink-primary transition-colors group-hover:text-brand-300">
                    {item.q}
                  </span>
                  <ChevronDown className="faq-chevron h-4 w-4 flex-shrink-0 text-ink-tertiary transition-transform duration-300" />
                </summary>
                <p className="pb-5 pr-10 text-sm leading-relaxed text-ink-secondary">{item.a}</p>
              </details>
            ))}
          </motion.div>
        </div>
      </section>

      {/* ==================== 下载 ==================== */}
      <DownloadSection />

      {/* ==================== 收尾 ==================== */}
      <section className="relative px-6 pb-24">
        <motion.div
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_ONCE}
          variants={scaleIn}
          className="relative mx-auto max-w-4xl overflow-hidden rounded-appleLg border border-line-1 bg-gradient-to-b from-brand-600/15 via-gray-950 to-black p-10 text-center shadow-glow md:p-16"
        >
          <div className="pointer-events-none absolute left-1/2 top-[-40%] h-[400px] w-[600px] -translate-x-1/2 rounded-full bg-brand-600/20 blur-[100px]" />
          <div className="relative">
            <h2 className="text-balance text-3xl font-semibold tracking-tight text-ink-primary md:text-4xl">
              {t.closing.title}
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-base text-ink-secondary">{t.closing.desc}</p>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <a
                href="#download"
                className={cn(buttonVariants({ variant: 'gradient', size: 'xl' }), 'gap-2')}
              >
                <Download className="h-4 w-4" />
                {t.hero.primary}
              </a>
              <a
                href={`${REPO_URL}/stargazers`}
                target="_blank"
                rel="noreferrer"
                className={cn(buttonVariants({ variant: 'outline', size: 'xl' }), 'gap-2')}
              >
                <Github className="h-4 w-4" />
                {t.closing.star}
              </a>
            </div>
          </div>
        </motion.div>
      </section>
    </div>
  )
}
