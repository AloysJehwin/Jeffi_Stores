import '@/styles/globals.css'
import type { ReactNode } from 'react'
import IntlProvider from '@/components/i18n/IntlProvider'
import FaultWatch from '@/components/shared/fault/FaultWatch'
import { isLocale, localeDir } from '@jeffi/i18n'
import { scriptFontCss } from '@/app-shell/script-fonts'
import { requestLocale } from '@/lib/i18n/server'
import { currentSite } from '@showcase/lib/site'
import { multilingualFor } from '@showcase/lib/multilingual'

export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' }

// A Showcase is always the light scheme; its theme (fonts, colours, shape) is set on the page's wrapper.
export default async function RootLayout({ children }: { children: ReactNode }) {
  const visitor = await requestLocale()
  // The page is written in the site's language (an Indic one for many leads), so its script font follows that, not the visitor's locale.
  const site = await currentSite().catch(() => null)
  // With the Multilingual add-on the page is in the language the visitor chose.
  const ml = site && site.status !== 'draft' ? await multilingualFor(site).catch(() => null) : null
  const lang = ml?.active ? ml.locale : site?.business.language
  const locale = isLocale(lang) ? lang : visitor.locale
  const dir = isLocale(lang) ? localeDir(lang) : visitor.dir
  const fontCss = scriptFontCss(locale)
  return (
    <html lang={locale} dir={dir} className="bg-surface">
      {fontCss && (
        <head>
          <style id="script-font" dangerouslySetInnerHTML={{ __html: fontCss }} />
        </head>
      )}
      <body className="antialiased m-0 p-0 bg-surface text-foreground">
        <IntlProvider>
          <FaultWatch />
          <div data-app-root style={{ display: 'contents' }}>{children}</div>
        </IntlProvider>
      </body>
    </html>
  )
}
