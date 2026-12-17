'use client'

import { useLocale, useTranslations } from 'next-intl'
import { usePathname } from 'next/navigation'
import { Languages } from 'lucide-react'
import { LOCALES, LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, LOCALE_INFO, splitLocalePrefix, type Locale } from '@jeffi/i18n'
import { ecomHref, isEcomLocalizable } from '@/lib/i18n/ecom-paths'

function remember(locale: Locale) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax${secure}`
}

/** Plain links to the same page in each language, so crawlers follow them too. Only on the pages that have one. */
export default function EcomLanguage({ className = '', inline = false }: { className?: string; inline?: boolean }) {
  const t = useTranslations('common')
  const current = useLocale()
  const pathname = usePathname() || '/'
  const bare = splitLocalePrefix(pathname.replace(/^\/ecom(?=\/|$)/, '') || '/').pathname
  if (!isEcomLocalizable(bare)) return null
  return (
    <details className={`group relative ${className}`}>
      <summary
        aria-label={t('language')}
        className="inline-flex h-9 cursor-pointer list-none items-center gap-1.5 rounded-full px-2 text-foreground-secondary hover:text-foreground [&::-webkit-details-marker]:hidden"
      >
        <Languages className="h-4 w-4" aria-hidden />
        <span lang={current}>{LOCALE_INFO[current as Locale]?.label ?? current}</span>
      </summary>
      <ul className={`${inline ? '' : 'absolute right-0 z-50 w-44 shadow-lg shadow-black/[0.08]'} mt-1 rounded-2xl border border-border-default bg-surface-elevated p-1`}>
        {LOCALES.map(code => (
          <li key={code}>
            <a
              href={ecomHref(bare, code)}
              hrefLang={code}
              lang={code}
              aria-current={code === current ? 'true' : undefined}
              onClick={() => remember(code)}
              className={`flex min-h-10 items-center rounded-xl px-3 text-sm ecom-hover ${code === current ? 'font-semibold text-foreground' : 'text-foreground-secondary'}`}
            >
              {LOCALE_INFO[code].label}
            </a>
          </li>
        ))}
      </ul>
    </details>
  )
}
