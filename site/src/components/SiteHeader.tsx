import { useEffect, useState } from 'react'
import { Download, Github, Languages } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n'
import { REPO_URL } from '@/lib/release'
import { VoxMark } from './VoxMark'
import { buttonVariants } from './buttonVariants'

export function SiteHeader() {
  const { lang, t, setLang } = useI18n()
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const links = [
    { href: '#demos', label: t.nav.demos },
    { href: '#features', label: t.nav.features },
    { href: '#flow', label: t.nav.flow },
    { href: '#faq', label: t.nav.faq },
  ]

  return (
    <header
      className={cn(
        'fixed top-0 z-50 w-full transition-all duration-300',
        scrolled ? 'border-b border-line-1 bg-black/60 backdrop-blur-xl shadow-apple' : 'bg-transparent',
      )}
    >
      <div className="container mx-auto flex h-16 items-center justify-between px-4">
        <a href="#top" className="flex items-center gap-2.5" aria-label="Voxril">
          <VoxMark size={28} />
          <span className="text-lg font-semibold tracking-tight text-ink-primary">Voxril</span>
        </a>

        <nav className="hidden items-center gap-1 md:flex" aria-label={t.a11y.mainNav}>
          {links.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className={cn(buttonVariants({ variant: 'ghost', size: 'md' }), 'text-ink-secondary')}
            >
              {link.label}
            </a>
          ))}
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
            className={cn(buttonVariants({ variant: 'ghost', size: 'md' }), 'gap-2 text-ink-secondary')}
          >
            <Github className="h-4 w-4" />
            {t.nav.github}
          </a>
        </nav>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}
            className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'gap-1.5')}
            aria-label={t.a11y.switchLang}
            title={t.a11y.switchLang}
          >
            <Languages className="h-4 w-4" />
            {lang === 'zh' ? 'EN' : '中文'}
          </button>
          <a
            href="#download"
            className={cn(buttonVariants({ variant: 'gradient', size: 'sm' }), 'gap-1.5')}
          >
            <Download className="h-4 w-4" />
            <span className="hidden sm:inline">{t.nav.download}</span>
          </a>
        </div>
      </div>
    </header>
  )
}
