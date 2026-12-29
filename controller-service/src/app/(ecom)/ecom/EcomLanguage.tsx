'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { usePathname } from 'next/navigation'
import { Languages } from 'lucide-react'
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, LOCALE_INFO, offeredLocales, splitLocalePrefix, type Locale } from '@jeffi/i18n'
import LanguageFilter, { SEARCH_FROM, matchLanguages } from '@/components/i18n/LanguageFilter'
import { ecomHref, isEcomLocalizable } from '@/lib/i18n/ecom-paths'

function remember(locale: Locale) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax${secure}`
}

/**
 * Plain links to the same page in each live language, so crawlers follow them too. Only on the pages that have one.
 * onBand: on the burgundy footer, opening upwards and into the page: from its start on phones, where the button sits on
 * a line of its own, from its end from sm up, where it ends the row (EcomFooter). Logical sides, so Arabic mirrors.
 */
export default function EcomLanguage({ className = '', inline = false, onBand = false }: { className?: string; inline?: boolean; onBand?: boolean }) {
  const t = useTranslations('common')
  const current = useLocale()
  const pathname = usePathname() || '/'
  const [query, setQuery] = useState('')
  const bare = splitLocalePrefix(pathname.replace(/^\/ecom(?=\/|$)/, '') || '/').pathname
  if (!isEcomLocalizable(bare)) return null
  // Beta and hidden pages stay reachable by address, but the switcher and the sitemap list only the live ones.
  const codes = offeredLocales()
  return (
    <details className={`group relative ${className}`}>
      <summary
        aria-label={t('language')}
        className={`inline-flex h-9 max-md:h-control cursor-pointer list-none items-center gap-1.5 rounded-full px-2 [&::-webkit-details-marker]:hidden ${onBand ? 'opacity-80 hover:opacity-100' : 'text-foreground-secondary hover:text-foreground'}`}
      >
        <Languages className="h-4 w-4" aria-hidden />
        <span lang={current}>{LOCALE_INFO[current as Locale]?.label ?? current}</span>
      </summary>
      <ul className={`${inline ? 'mt-1' : onBand ? 'absolute bottom-full start-0 sm:start-auto sm:end-0 z-50 mb-1 w-44 shadow-lg shadow-black/[0.08]' : 'absolute end-0 z-50 mt-1 w-44 shadow-lg shadow-black/[0.08]'} rounded-2xl border border-border-default bg-surface-elevated p-1`}>
        {codes.length >= SEARCH_FROM && (
          <li className="p-1">
            <LanguageFilter count={codes.length} value={query} onChange={setQuery} />
          </li>
        )}
        {matchLanguages(codes, query).map(code => (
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
