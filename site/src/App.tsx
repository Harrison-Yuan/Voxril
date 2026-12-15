import { I18nProvider } from '@/i18n'
import { SiteHeader } from '@/components/SiteHeader'
import { SiteFooter } from '@/components/SiteFooter'
import Home from '@/pages/Home'

export default function App() {
  return (
    <I18nProvider>
      <SiteHeader />
      <main>
        <Home />
      </main>
      <SiteFooter />
    </I18nProvider>
  )
}
