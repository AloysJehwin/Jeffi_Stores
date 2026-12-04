import '@/styles/globals.css'
import type { ReactNode } from 'react'
import IntlProvider from '@/components/i18n/IntlProvider'
import { requestLocale } from '@/lib/i18n/server'

export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' }

// A Showcase is always the light scheme; its theme (fonts, colours, shape) is set on the page's wrapper.
export default async function RootLayout({ children }: { children: ReactNode }) {
  const { locale, dir } = await requestLocale()
  return (
    <html lang={locale} dir={dir} className="bg-surface">
      <body className="antialiased m-0 p-0 bg-surface text-foreground">
        <IntlProvider>
          <div data-app-root style={{ display: 'contents' }}>{children}</div>
        </IntlProvider>
      </body>
    </html>
  )
}
