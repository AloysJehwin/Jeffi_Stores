'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, btnPrimary, inputCls } from '@/components/admin/kit/core'
import { useActionToast } from '@/components/admin/kit/toast'

export type MarginKind = 'ai' | 'shipping'

/** One platform margin (percent over cost), loaded and saved through the margins API. onChange reports the loaded/saved value. */
export default function MarginCard({ kind, onChange }: { kind: MarginKind; onChange?: (pct: number) => void }) {
  const t = useTranslations('controller.console')
  const canWrite = useCanWrite('ecom_billing:write')
  const toast = useActionToast()
  const [saved, setSaved] = useState<number | null>(null)
  const [value, setValue] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    api<Record<MarginKind, number>>('/api/admin/ecom/margins').then(({ ok, data }) => {
      if (!ok) return toast.error(data.error || t('pricing.margin.loadFailed'))
      setSaved(data[kind])
      setValue(String(data[kind]))
      onChange?.(data[kind])
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind])

  const n = value === '' ? NaN : Number(value)
  const valid = Number.isFinite(n) && n >= 0 && n <= 1000
  const shown = valid ? n : saved
  const dirty = valid && n !== saved

  async function save() {
    setSaving(true)
    const { ok, data } = await api<Record<MarginKind, number>>('/api/admin/ecom/margins', { method: 'PUT', json: { kind, marginPct: n } })
    setSaving(false)
    if (!ok) return toast.error(data.error || t('pricing.margin.saveFailed'))
    setSaved(data[kind])
    setValue(String(data[kind]))
    onChange?.(data[kind])
    toast.success(t(`pricing.margin.${kind}.saved`))
  }

  return (
    <div className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5 space-y-3 min-w-0">
      {/* i18n-keys: controller.console.pricing.margin.* */}
      <div>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t(`pricing.margin.${kind}.title`)}</h2>
        <p className="mt-1 text-xs text-foreground-muted">{t(`pricing.margin.${kind}.text`)}</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 min-w-0">
          <span className="block text-xs font-medium text-foreground-secondary">{t('pricing.margin.percent')}</span>
          <input
            className={`${inputCls} !w-32`}
            type="number"
            min={0}
            max={1000}
            step="1"
            value={value}
            disabled={!canWrite || saved == null}
            onChange={e => setValue(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && dirty && !saving && save()}
          />
        </label>
        <span className="flex h-control items-center text-sm font-medium text-foreground tabular-nums">{shown == null ? '' : t('pricing.margin.factor', { factor: String(Math.round((1 + shown / 100) * 100) / 100) })}</span>
        {canWrite && (
          <button type="button" className={btnPrimary} disabled={!dirty || saving} onClick={save}>
            {saving ? t('pricing.margin.saving') : t('pricing.margin.save')}
          </button>
        )}
      </div>
      {!valid && value !== '' && <p className="text-xs text-red-600">{t('pricing.margin.invalid')}</p>}
    </div>
  )
}
