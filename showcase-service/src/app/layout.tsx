import '@/styles/globals.css'
import type { ReactNode } from 'react'
import IntlProvider from '@/components/i18n/IntlProvider'
import LanguageSwitcher from '@/components/i18n/LanguageSwitcher'
import { scriptFontCss } from '@/app-shell/script-fonts'
import { requestLocale } from '@/lib/i18n/server'

export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' }

// A Showcase is always the light scheme; its theme (fonts, colours, shape) is set on the page's wrapper.
export default async function RootLayout({ children }: { children: ReactNode }) {
  const { locale, dir } = await requestLocale()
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
