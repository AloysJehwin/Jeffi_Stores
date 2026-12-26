'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { LOCALE_INFO, isOffered, localeStatus, storeLocaleChoices, type Locale } from '@jeffi/i18n'
import LanguageFilter, { matchLanguages } from '@/components/i18n/LanguageFilter'
import LanguagePicker from '@/components/i18n/LanguagePicker'
import { Card } from '@/components/admin/kit/layout'
import { FormButton } from '@/components/admin/kit/form'
import { useActionToast } from '@/components/admin/kit/toast'
import { saveStoreLanguages } from './languages-actions'

/** `country`: the store's, from its region; none reads as India. */
export default function StoreLanguagesClient({ defaultLocale, enabled, canWrite, country }: { defaultLocale: Locale; enabled: Locale[]; canWrite: boolean; country?: string }) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const toast = useActionToast()
  const router = useRouter()
  const [fallback, setFallback] = useState<Locale>(defaultLocale)
  const [offered, setOffered] = useState<Locale[]>(enabled)
  const [query, setQuery] = useState('')
  const [saving, startSaving] = useTransition()
  // An owner may offer a beta language, never a hidden one: India's languages in India, the others abroad (the country's
  // own first). One the store already offers stays listed, so it can be switched off.
  const regional = storeLocaleChoices(country)
  const choices = [...regional, ...enabled.filter(code => !regional.includes(code) && isOffered(code, { beta: true }))]
  const isBeta = (code: Locale) => localeStatus(code) === 'beta'
  const isChosen = (code: Locale) => code === fallback || offered.includes(code)

  const toggle = (code: Locale) => setOffered(list => (list.includes(code) ? list.filter(l => l !== code) : [...list, code]))

  const save = () =>
    startSaving(async () => {
      const result = await saveStoreLanguages({ defaultLocale: fallback, enabled: choices.filter(isChosen) }).catch(() => null)
      if (!result?.ok) return toast.error(t('languages.saveFailed'))
      setFallback(result.defaultLocale)
      setOffered(result.enabled)
      toast.success(t('languages.saved'))
      router.refresh()
    })

  // i18n-keys: admin.core.languages.names.*
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card title={t('languages.title')} hint={t('languages.hint')}>
        <div className="space-y-4">
          <div>
            <LanguagePicker
              label={t('languages.defaultLabel')}
              codes={choices}
              value={fallback}
              disabled={!canWrite}
              onChange={setFallback}
              hintOf={code => (isBeta(code) ? t('languages.betaBadge') : undefined)}
            />
            <p className="mt-1 text-xs text-foreground-muted">{t('languages.defaultHint')}</p>
          </div>

          <fieldset disabled={!canWrite}>
            <legend className="mb-1.5 text-xs font-medium text-foreground-secondary">{t('languages.offeredLabel')}</legend>
            <LanguageFilter count={choices.length} value={query} onChange={setQuery} className="mb-2" />
            {/* Columns by the card's own width: a half-width card beside an open panel has no room for two. */}
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-2">
              {matchLanguages(choices, query, { nameOf: code => t(`languages.names.${code}`) }).map(code => {
                const name = t(`languages.names.${code}`)
                return (
                  <li key={code}>
                    <label className="flex min-h-[44px] max-md:min-h-control items-center gap-3 rounded-lg border border-border-default bg-surface px-3 py-2 text-sm text-foreground">
                      <input type="checkbox" checked={isChosen(code)} disabled={code === fallback} onChange={() => toggle(code)} className="h-4 w-4 accent-accent-500" />
                      <span className="min-w-0 flex-1 break-words">
                        <span lang={code} className="font-medium">{LOCALE_INFO[code].label}</span>
                        {name !== LOCALE_INFO[code].label && <span className="ms-2 text-xs text-foreground-muted">{name}</span>}
                      </span>
                      {(isBeta(code) || code === fallback) && (
                        <span className="flex shrink-0 flex-col items-end gap-1">
                          {isBeta(code) && <span className="rounded bg-surface-secondary px-1.5 py-0.5 text-xs text-foreground-muted">{t('languages.betaBadge')}</span>}
                          {code === fallback && <span className="text-xs text-foreground-muted">{t('languages.defaultBadge')}</span>}
                        </span>
                      )}
                    </label>
                  </li>
                )
              })}
            </ul>
            {choices.some(isBeta) && <p className="mt-2 text-xs text-foreground-muted">{t('languages.betaNote')}</p>}
          </fieldset>

          {canWrite ? (
            <FormButton type="button" onClick={save} pending={saving} pendingLabel={tc('status.saving')}>
              {tc('actions.save')}
            </FormButton>
          ) : (
            <p className="text-sm text-foreground-muted">{t('languages.readOnly')}</p>
          )}
        </div>
      </Card>

      <Card title={t('languages.aboutTitle')}>
        <ul className="list-disc space-y-2 ps-4 text-sm text-foreground-secondary">
          <li>{t('languages.aboutSwitch')}</li>
          <li>{t('languages.aboutMessages')}</li>
          <li>{t('languages.aboutTemplates')}</li>
          <li>{t('languages.aboutContent')}</li>
        </ul>
      </Card>
    </div>
  )
}
