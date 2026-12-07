'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Languages } from 'lucide-react'
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, LOCALE_INFO, isLocale, localizeHref, type Locale } from '@jeffi/i18n'
import { saveLocaleAction } from '@/lib/i18n/set-locale-action'
import { useLocaleRouting } from './LocaleRouting'

export function rememberLocale(locale: Locale) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax${secure}`
}

export function readLocaleCookie(): Locale | null {
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${LOCALE_COOKIE}=([^;]*)`))
  const value = match ? decodeURIComponent(match[1]) : null
  return isLocale(value) ? value : null
}

/** Cookie, the signed-in person's row, then a full load in the new language. */
export async function switchLanguage(next: Locale, { defaultLocale, prefixed }: { defaultLocale: Locale; prefixed: boolean }) {
  rememberLocale(next)
  // A failed save still leaves the cookie, so the page changes language either way.
  await saveLocaleAction(next).catch(() => null)
  const { pathname, search, hash } = window.location
  // A full load: <html lang dir> and every message change with the language.
  if (prefixed) {
    const path = localizeHref(pathname + search + hash, next, defaultLocale).replace(/^\/+/, '/')
    window.location.assign(`${window.location.origin}${path.startsWith('/') ? path : '/'}`)
  }
  else window.location.reload()
}

const SELECT = 'ui-input min-h-9 max-w-[12rem] truncate rounded-lg border px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-secondary-500 disabled:opacity-60'
// `bar` is a dark strip such as the storefront footer.
const TONES = {
  surface: { label: 'text-foreground-secondary', select: 'border-border-default bg-surface text-foreground' },
  bar: { label: 'text-white/80', select: 'border-white/20 bg-transparent text-white [&>option]:bg-surface [&>option]:text-foreground' },
}

/** For visitors without an account: footers and sign-in pages, never headers. Hidden when there is only one language. */
export default function LanguageSwitcher({
  className = '',
  tone = 'surface',
  showLabel = false,
}: {
  className?: string
  tone?: keyof typeof TONES
  showLabel?: boolean
}) {
  const t = useTranslations('common')
  const { locale, defaultLocale, enabled, prefixed } = useLocaleRouting()
  const [busy, setBusy] = useState(false)
  if (enabled.length < 2) return null

  async function choose(next: string) {
    if (!isLocale(next) || next === locale) return
    setBusy(true)
    await switchLanguage(next, { defaultLocale, prefixed })
  }

  return (
    <label className={`items-center gap-1.5 text-sm ${TONES[tone].label} ${className || 'inline-flex'}`}>
      <span className="inline-flex items-center gap-1.5">
        <Languages className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className={showLabel ? 'font-medium' : 'sr-only'}>{t('language')}</span>
      </span>
      <select value={locale} disabled={busy} onChange={e => void choose(e.target.value)} className={`${SELECT} ${TONES[tone].select}`}>
        {enabled.map(code => (
          <option key={code} value={code} lang={code}>
            {LOCALE_INFO[code].label}
          </option>
        ))}
      </select>
    </label>
  )
}
