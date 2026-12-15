import { useI18n } from '@/i18n'
import { REPO_URL } from '@/lib/release'
import { VoxMark } from './VoxMark'

export function SiteFooter() {
  const { t } = useI18n()

  return (
    <footer className="relative border-t border-line-1 px-6 py-14">
      <div className="container mx-auto">
        <div className="flex flex-col gap-12 md:flex-row md:justify-between">
          <div className="max-w-xs">
            <div className="flex items-center gap-2.5">
              <VoxMark size={26} />
              <span className="text-lg font-semibold tracking-tight text-ink-primary">Voxril</span>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-ink-secondary">{t.footer.tagline}</p>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="mt-4 inline-block text-sm text-ink-tertiary transition-colors hover:text-brand-300"
            >
              github.com/Harrison-Yuan/Voxril
            </a>
          </div>

          <div className="grid grid-cols-2 gap-10 sm:grid-cols-3 md:gap-16">
            {t.footer.groups.map((group) => (
              <div key={group.title}>
                <div className="text-xs font-medium uppercase tracking-wider text-ink-tertiary">
                  {group.title}
                </div>
                <ul className="mt-4 space-y-2.5">
                  {group.links.map((link) => (
                    <li key={link.label}>
                      <a
                        href={link.href}
                        target={link.href.startsWith('#') ? undefined : '_blank'}
                        rel={link.href.startsWith('#') ? undefined : 'noreferrer'}
                        className="text-sm text-ink-secondary transition-colors hover:text-ink-primary"
                      >
                        {link.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-12 border-t border-line-1 pt-6 text-xs leading-relaxed text-ink-tertiary">
          {t.footer.copyright}
        </div>
      </div>
    </footer>
  )
}
