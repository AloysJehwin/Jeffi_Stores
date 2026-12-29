'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Languages } from 'lucide-react'
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, LOCALE_INFO, isLocale, localeStatus, localizeHref, type Locale } from '@jeffi/i18n'
import { saveLocaleAction } from '@/lib/i18n/set-locale-action'
import Select from '@/components/ui/Select'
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

// `bar` is a dark strip such as the storefront footer; `site` takes a Showcase's own theme (its colours, fonts and corners).
const TONES = {
  surface: { label: 'text-foreground-secondary', trigger: undefined },
  site: {
    label: 'text-foreground-secondary',
    trigger:
      'w-full h-9 max-md:h-control flex items-center justify-between border border-primary-300 bg-surface px-3 text-start text-sm text-foreground transition-colors hover:border-primary-500 focus:outline-none focus:ring-2 focus:ring-accent-500 disabled:opacity-60 cursor-pointer [border-radius:var(--radius-button)] [font-family:var(--font-body)]',
  },
  bar: {
    label: 'text-white/80',
    trigger:
      'w-full h-8 flex items-center justify-between rounded-lg border border-white/20 bg-transparent px-2.5 text-start text-xs sm:text-sm text-white transition-colors hover:border-white/40 focus:outline-none focus:ring-2 focus:ring-accent-400 disabled:opacity-60 cursor-pointer',
  },
}

// Up to 640 px a designed sign-in page shows behind the form, light or dark; above, the form has a surface of its own.
const GROUND = 'max-sm:mx-auto max-sm:w-fit max-sm:rounded-lg max-sm:bg-surface max-sm:px-3 max-sm:py-2'

/** The English name where it differs from the language's own, and a beta language's label. */
export function languageHint(code: Locale, betaLabel: string): string | undefined {
  const english = LOCALE_INFO[code].english !== LOCALE_INFO[code].label ? LOCALE_INFO[code].english : ''
  return [english, localeStatus(code) === 'beta' ? betaLabel : ''].filter(Boolean).join(' · ') || undefined
}

/** For visitors without an account: footers and sign-in pages, never headers. Hidden when there is only one language. */
export default function LanguageSwitcher({
  className = '',
  tone = 'surface',
  showLabel = false,
  onDesign = false,
}: {
  className?: string
  tone?: keyof typeof TONES
  showLabel?: boolean
  /** Straight on a design's page, whatever its colour: on phones the row brings the surface its own colours need. */
  onDesign?: boolean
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
    <div className={`items-center gap-1.5 text-sm ${TONES[tone].label} ${className || 'inline-flex'} ${onDesign ? GROUND : ''}`}>
      <span className="inline-flex items-center gap-1.5">
        <Languages className="h-4 w-4 shrink-0" aria-hidden="true" />
        {showLabel && <span className="font-medium">{t('language')}</span>}
      </span>
      <Select
        value={locale}
        disabled={busy}
        size="sm"
        aria-label={t('language')}
        className="min-w-[7.5rem] max-w-[12rem]"
        triggerClassName={TONES[tone].trigger}
        inheritColor={tone === 'bar'}
        onChange={next => void choose(next)}
        options={enabled.map(code => ({
          value: code,
          label: LOCALE_INFO[code].label,
          lang: code,
          hint: languageHint(code, t('languageBeta')),
        }))}
      />
    </div>
  )
}
