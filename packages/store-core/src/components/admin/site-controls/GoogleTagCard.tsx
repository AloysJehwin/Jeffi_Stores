'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { SectionCard, FullSpan } from './controls'
import { validateGoogleTagSetting, type GoogleTagSettingKey } from '@/lib/analytics/google-tag'

// Label and hint: admin.core.siteControls.googleTag.fields.<key>.
interface Field {
  key: GoogleTagSettingKey
  placeholder: string
}

const FIELDS: Field[] = [
  { key: 'google_tag_id', placeholder: 'G-XXXXXXXXXX' },
  { key: 'google_ads_conversion_id', placeholder: 'AW-123456789' },
  { key: 'google_ads_conversion_label', placeholder: 'AbC-D_efG-h12_34-567' },
  { key: 'google_tag_manager_id', placeholder: 'GTM-XXXXXXX' },
]

export type GoogleTagValues = Record<GoogleTagSettingKey, string>
type OnSaved = (key: GoogleTagSettingKey, value: string) => void

function TagField({ field, initial, onSaved }: { field: Field; initial: string; onSaved?: OnSaved }) {
  const { showToast } = useToast()
  const canWrite = useCanWrite('settings:write')
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const [value, setValue] = useState(initial)
  const [saved, setSaved] = useState(initial)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function save() {
    const check = validateGoogleTagSetting(field.key, value)
    if (!check.ok) {
      setError(check.error)
      return
    }
    setError('')
    if (check.value === saved) {
      setValue(check.value)
      return
    }
    setSaving(true)
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ key: field.key, value: check.value }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data?.error || t('siteControls.toast.saveFailed'))
        showToast(t('siteControls.toast.saveFailed'), 'error')
        return
      }
      setValue(check.value)
      setSaved(check.value)
      onSaved?.(field.key, check.value)
      showToast(tc('status.saved'), 'success')
    } finally {
      setSaving(false)
    }
  }

  // i18n-keys: admin.core.siteControls.googleTag.fields.*
  const hint = t(`siteControls.googleTag.fields.${field.key}.hint`)
  return (
    <div>
      <label className="flex items-baseline gap-2 max-md:flex-wrap max-md:gap-y-0 mb-1 min-w-0">
        <span className="text-sm font-medium text-foreground shrink-0">{t(`siteControls.googleTag.fields.${field.key}.label`)}</span>
        <span title={hint} className="text-xs text-foreground-muted truncate max-md:whitespace-normal">{hint}</span>
      </label>
      <input
        type="text"
        value={value}
        placeholder={field.placeholder}
        onChange={e => {
          setValue(e.target.value)
          if (error) setError('')
        }}
        onBlur={save}
        disabled={saving || !canWrite}
        aria-invalid={!!error}
        className={`w-full px-3 h-control text-sm border rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 disabled:opacity-60 ${error ? 'border-red-500' : 'border-border-secondary'}`}
      />
      {error && <p className="mt-1 text-xs text-red-500 [overflow-wrap:anywhere]">{error}</p>}
    </div>
  )
}

/** The tag fields as grid cells: two columns in the Site controls card, one in the Google Ads popup. */
export function GoogleTagFields({ initial, isTenant, onSaved }: { initial: GoogleTagValues; isTenant: boolean; onSaved?: OnSaved }) {
  const t = useTranslations('admin.core')
  return (
    <>
      <FullSpan>
        <TagField field={FIELDS[0]} initial={initial.google_tag_id} onSaved={onSaved} />
        <p className="mt-1 text-xs text-foreground-muted">
          {isTenant ? t('siteControls.googleTag.emptyTenant') : t('siteControls.googleTag.emptyPlatform')}
        </p>
      </FullSpan>
      <FullSpan>
        <TagField field={FIELDS[3]} initial={initial.google_tag_manager_id} onSaved={onSaved} />
      </FullSpan>
      <TagField field={FIELDS[1]} initial={initial.google_ads_conversion_id} onSaved={onSaved} />
      <TagField field={FIELDS[2]} initial={initial.google_ads_conversion_label} onSaved={onSaved} />
      <FullSpan>
        <p className="text-xs text-foreground-muted">
          {t('siteControls.googleTag.footer')}
        </p>
      </FullSpan>
    </>
  )
}

export default function GoogleTagCard({ initial, isTenant }: { initial: GoogleTagValues; isTenant: boolean }) {
  const t = useTranslations('admin.core')
  return (
    <SectionCard title={t('siteControls.googleTag.title')} description={t('siteControls.googleTag.description')} columns>
      <GoogleTagFields initial={initial} isTenant={isTenant} />
    </SectionCard>
  )
}
