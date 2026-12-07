'use client'

import { useState, useTransition } from 'react'
import { useTranslations } from 'next-intl'
import { LOCALE_INFO, isLocale, type Locale } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import { Card } from '@/components/admin/kit/layout'
import { FormButton } from '@/components/admin/kit/form'
import { useActionToast } from '@/components/admin/kit/toast'
import { saveContentLocale } from './languages-actions'

/** The language the store writes its product names, descriptions and page text in. */
export default function ContentLanguageCard({
  defaultLocale,
  enabled,
  contentLocale,
  canWrite,
}: {
  defaultLocale: Locale
  enabled: Locale[]
  /** The stored choice; null while content follows the default language. */
  contentLocale: Locale | null
  canWrite: boolean
}) {
  // i18n-keys: admin.core.languages.names.*
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const toast = useActionToast()
  const [value, setValue] = useState<string>(contentLocale ?? '')
  const [saved, setSaved] = useState<Locale | null>(contentLocale)
  const [saving, startSaving] = useTransition()
  const single = enabled.length < 2
  const name = (code: Locale) => t(`languages.names.${code}`)
  const option = (code: Locale) => (name(code) === LOCALE_INFO[code].label ? name(code) : `${LOCALE_INFO[code].label} (${name(code)})`)
  const current = saved ?? defaultLocale
  const dirty = (value || null) !== saved

  const save = () =>
    startSaving(async () => {
      const result = await saveContentLocale({ contentLocale: value }).catch(() => null)
      if (!result?.ok) return toast.error(t('languages.content.saveFailed'))
      setSaved(result.contentLocale)
      setValue(result.contentLocale ?? '')
      toast.success(t('languages.content.saved'))
    })

  return (
    <Card title={t('languages.content.title')} hint={t('languages.content.hint')}>
      <div className="space-y-4">
        <div>
          <AdminSelect
            label={t('languages.content.label')}
            value={value}
            disabled={!canWrite || single}
            onChange={next => (next === '' || isLocale(next)) && setValue(next)}
            options={[
              { value: '', label: t('languages.content.sameAsDefault', { language: name(defaultLocale) }) },
              ...enabled.filter(code => code !== defaultLocale).map(code => ({ value: code, label: option(code) })),
            ]}
          />
          <p className="mt-1 text-xs text-foreground-muted">{single ? t('languages.content.needsTwo') : t('languages.content.currentHint', { language: name(current) })}</p>
        </div>

        {dirty && !single && <p className="text-xs text-amber-700 dark:text-amber-400">{t('languages.content.changeWarning')}</p>}

        {canWrite ? (
          <FormButton type="button" onClick={save} pending={saving} pendingLabel={tc('status.saving')} disabled={!dirty || single}>
            {tc('actions.save')}
          </FormButton>
        ) : (
          <p className="text-sm text-foreground-muted">{t('languages.readOnly')}</p>
        )}
      </div>
    </Card>
  )
}
