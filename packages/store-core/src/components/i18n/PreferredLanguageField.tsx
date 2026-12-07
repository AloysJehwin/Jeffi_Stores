'use client'

import { useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { LOCALE_INFO, isLocale } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import { useLocaleRouting } from './LocaleRouting'
import { switchLanguage } from './LanguageSwitcher'

/** The signed-in person's language, for account and settings screens. Lists what this app offers. `compact` fits a side rail. */
export default function PreferredLanguageField({ hint, className = '', compact = false }: { hint?: string; className?: string; compact?: boolean }) {
  const t = useTranslations('common')
  const { locale, defaultLocale, enabled, prefixed } = useLocaleRouting()
  const [busy, setBusy] = useState(false)
  const id = useId()
  const single = enabled.length < 2

  async function choose(next: string) {
    if (!isLocale(next) || next === locale) return
    setBusy(true)
    await switchLanguage(next, { defaultLocale, prefixed })
  }

  return (
    <div className={className}>
      <AdminSelect
        id={id}
        label={t('preferredLanguage.label')}
        value={locale}
        disabled={busy || single}
        sm={compact}
        onChange={value => void choose(value)}
        options={enabled.map(code => ({
          value: code,
          label: LOCALE_INFO[code].label,
          hint: LOCALE_INFO[code].english !== LOCALE_INFO[code].label ? LOCALE_INFO[code].english : undefined,
        }))}
      />
      {!compact && (
        <p className="mt-1.5 text-xs text-foreground-muted">
          {single ? t('preferredLanguage.single', { language: LOCALE_INFO[locale].label }) : (hint ?? t('preferredLanguage.hint'))}
        </p>
      )}
    </div>
  )
}
