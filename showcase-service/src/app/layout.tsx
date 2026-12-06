import '@/styles/globals.css'
import type { ReactNode } from 'react'
import IntlProvider from '@/components/i18n/IntlProvider'
import LanguageSwitcher from '@/components/i18n/LanguageSwitcher'
import { isLocale, localeDir } from '@jeffi/i18n'
import { scriptFontCss } from '@/app-shell/script-fonts'
import { requestLocale } from '@/lib/i18n/server'
import { currentSite } from '@showcase/lib/site'

export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' }

// A Showcase is always the light scheme; its theme (fonts, colours, shape) is set on the page's wrapper.
export default async function RootLayout({ children }: { children: ReactNode }) {
  const visitor = await requestLocale()
  // The page is written in the site's language (an Indic one for many leads), so its script font follows that, not the visitor's locale.
  const lang = (await currentSite().catch(() => null))?.business.language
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
          <div data-app-root style={{ display: 'contents' }}>{children}</div>
          {/* Below the page: it translates the built-in words, not what the business wrote. */}
          <div className="flex justify-center px-4 py-3">
            <LanguageSwitcher />
          </div>
        </IntlProvider>
      </body>
    </html>
  )
}
