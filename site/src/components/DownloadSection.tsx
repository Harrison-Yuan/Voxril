import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { Apple, Download, ExternalLink, Monitor } from 'lucide-react'
import { useI18n } from '@/i18n'
import { fadeUp, VIEWPORT_ONCE } from '@/lib/motion'
import {
  LATEST_RELEASE_URL,
  RELEASES_URL,
  fetchLatestRelease,
  formatBytes,
  pickMacAsset,
  pickWindowsAsset,
  type LatestRelease,
  type ReleaseAsset,
} from '@/lib/release'
import { cn } from '@/lib/utils'
import { buttonVariants } from './buttonVariants'

type Phase = 'loading' | 'ready' | 'error'
type Platform = 'mac' | 'windows'

function detectPlatform(): Platform {
  return /Macintosh|Mac OS X/i.test(navigator.userAgent) ? 'mac' : 'windows'
}

function DownloadAction({
  label,
  asset,
  phase,
}: {
  label: string
  asset: ReleaseAsset | null
  phase: Phase
}) {
  const { t } = useI18n()
  const size = asset ? formatBytes(asset.size) : ''

  // 清单读不到时不给死链：退回 Releases 页面，至少能下载
  if (asset) {
    return (
      <div className="space-y-2.5">
        <a
          href={asset.url}
          target="_blank"
          rel="noreferrer"
          className={cn(buttonVariants({ variant: 'gradient', size: 'md' }), 'w-full gap-2')}
        >
          <Download className="h-4 w-4" />
          {size ? `${label} · ${size}` : label}
        </a>
        {/* 主链走 R2 镜像，GitHub 直链备用：镜像漏同步或桶挂掉时还有第二条路 */}
        <a
          href={asset.fallbackUrl}
          target="_blank"
          rel="noreferrer"
          className="block text-center text-xs text-ink-tertiary transition-colors hover:text-ink-secondary"
        >
          {t.download.mirror}
        </a>
      </div>
    )
  }

  if (phase === 'loading') {
    return (
      <span
        className={cn(
          buttonVariants({ variant: 'gradient', size: 'md' }),
          'w-full cursor-wait gap-2 opacity-60',
        )}
        aria-disabled="true"
      >
        <Download className="h-4 w-4" />
        {t.download.reading}
      </span>
    )
  }

  return (
    <a
      href={LATEST_RELEASE_URL}
      target="_blank"
      rel="noreferrer"
      className={cn(buttonVariants({ variant: 'outline', size: 'md' }), 'w-full gap-2')}
    >
      <ExternalLink className="h-4 w-4" />
      {t.download.fallback}
    </a>
  )
}

export function DownloadSection() {
  const { t } = useI18n()
  const [release, setRelease] = useState<LatestRelease | null>(null)
  const [phase, setPhase] = useState<Phase>('loading')
  const recommended = detectPlatform()

  useEffect(() => {
    let alive = true
    fetchLatestRelease().then((data) => {
      if (!alive) return
      setRelease(data)
      setPhase(data ? 'ready' : 'error')
    })
    return () => {
      alive = false
    }
  }, [])

  const macAsset = pickMacAsset(release)
  const winAsset = pickWindowsAsset(release)

  const platforms = [
    {
      key: 'mac' as Platform,
      icon: Apple,
      title: t.download.macTitle,
      req: t.download.macReq,
      note: t.download.macNote,
      label: t.download.downloadMac,
      asset: macAsset,
    },
    {
      key: 'windows' as Platform,
      icon: Monitor,
      title: t.download.winTitle,
      req: t.download.winReq,
      note: t.download.winNote,
      label: t.download.downloadWin,
      asset: winAsset,
    },
  ]

  return (
    <section id="download" className="relative scroll-mt-20 px-6 py-20 md:py-28">
      <div className="container mx-auto">
        <motion.div
          initial="hidden"
          whileInView="visible"
          viewport={VIEWPORT_ONCE}
          className="mx-auto max-w-2xl text-center"
        >
          <motion.h2
            variants={fadeUp}
            custom={0}
            className="bg-brand-gradient bg-clip-text text-3xl font-semibold tracking-tight text-transparent md:text-5xl"
          >
            {t.download.title}
          </motion.h2>
          <motion.p variants={fadeUp} custom={0.08} className="mt-5 text-lg text-ink-secondary">
            {t.download.desc}
          </motion.p>
        </motion.div>

        <div className="mx-auto mt-12 grid max-w-4xl grid-cols-1 gap-5 md:grid-cols-2">
          {platforms.map((platform, index) => (
            <motion.div
              key={platform.key}
              initial="hidden"
              whileInView="visible"
              viewport={VIEWPORT_ONCE}
              variants={fadeUp}
              custom={index * 0.08}
              className="group relative flex flex-col rounded-apple border border-line-1 bg-surface-1 p-8 backdrop-blur-sm transition-all duration-300 hover:border-line-2 hover:bg-surface-2 hover:shadow-apple"
            >
              {recommended === platform.key && (
                <span className="absolute right-6 top-6 rounded-full border border-brand-400/20 bg-brand-500/15 px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-brand-300">
                  {t.download.recommended}
                </span>
              )}
              <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl border border-brand-400/20 bg-brand-500/10 transition-transform duration-300 group-hover:scale-110">
                <platform.icon className="h-6 w-6 text-brand-300" />
              </div>
              <h3 className="text-cardTitle font-semibold tracking-tight text-ink-primary">
                {platform.title}
              </h3>
              <p className="mt-1.5 text-sm text-ink-secondary">{platform.req}</p>
              <p className="mt-1 text-xs text-ink-tertiary">{platform.note}</p>

              <div className="mt-8">
                <DownloadAction label={platform.label} asset={platform.asset} phase={phase} />
              </div>
            </motion.div>
          ))}
        </div>

        <div className="mx-auto mt-8 max-w-4xl space-y-2 text-center">
          <p className="text-xs text-ink-tertiary">
            {release ? (
              <>
                {t.download.versionLabel} v{release.version} ·{' '}
                <a
                  href={RELEASES_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="transition-colors hover:text-ink-secondary"
                >
                  {t.download.allFiles}
                </a>
              </>
            ) : (
              <a
                href={RELEASES_URL}
                target="_blank"
                rel="noreferrer"
                className="transition-colors hover:text-ink-secondary"
              >
                {phase === 'loading' ? t.download.reading : t.download.allFiles}
              </a>
            )}
          </p>
          <p className="mx-auto max-w-2xl text-xs leading-relaxed text-ink-tertiary">
            {t.download.installNote}
          </p>
          <p className="mx-auto max-w-2xl text-xs leading-relaxed text-ink-tertiary">
            {t.download.unsigned}
          </p>
        </div>
      </div>
    </section>
  )
}
