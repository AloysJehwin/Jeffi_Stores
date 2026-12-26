'use client'

import { useEffect, useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { LOCALE_INFO, isOffered, type Locale } from '@jeffi/i18n'
import { ownLocaleAction } from '@/lib/i18n/set-locale-action'
import LanguagePicker from './LanguagePicker'
import { useLocaleRouting } from './LocaleRouting'
import { languageHint, switchLanguage } from './LanguageSwitcher'

/** The signed-in person's language, for account and settings screens. Lists what this app offers: on the storefront
 *  the store's own list, where a beta language is the owner's choice; elsewhere the live ones. `compact` fits a side rail. */
export default function PreferredLanguageField({ hint, className = '', compact = false }: { hint?: string; className?: string; compact?: boolean }) {
  const t = useTranslations('common')
  const { locale, defaultLocale, enabled, prefixed } = useLocaleRouting()
  const [busy, setBusy] = useState(false)
  // Their messages follow the saved one; this page may be in another.
  const [saved, setSaved] = useState<Locale | null>(null)
  const id = useId()
  const offered = enabled.filter(code => isOffered(code, { beta: prefixed }))
  const single = offered.length < 2

  useEffect(() => {
    let open = true
    void (async () => {
      try {
        const own = await ownLocaleAction()
        if (open && own) setSaved(own)
      } catch {}
    })()
    return () => {
      open = false
    }
  }, [])

  async function choose(next: Locale) {
    if (next === locale && next === saved) return
    setBusy(true)
    await switchLanguage(next, { defaultLocale, prefixed })
  }

  return (
    <div className={className}>
      <LanguagePicker
        id={id}
        label={t('preferredLanguage.label')}
        codes={offered}
        value={saved && offered.includes(saved) ? saved : locale}
        disabled={busy || single}
        sm={compact}
        hintOf={code => languageHint(code, t('languageBeta'))}
        onChange={next => void choose(next)}
      />
      {!compact && (
        <p className="mt-1.5 text-xs text-foreground-muted">
          {single ? t('preferredLanguage.single', { language: LOCALE_INFO[locale].label }) : (hint ?? t('preferredLanguage.hint'))}
        </p>
      )}
    </div>
  )
}
