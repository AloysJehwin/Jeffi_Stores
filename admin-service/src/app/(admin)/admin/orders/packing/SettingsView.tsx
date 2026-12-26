'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Card, useActionToast } from '@/components/admin/kit'
import { Sk } from '@/components/admin/kit/skeleton'
import type { PackingSettings } from '@/lib/packing/types'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { call } from './packing-api'

// i18n-keys: admin.packing.settings.toggles.*

const TOGGLES = ['requireBox', 'requireWeight', 'requireSealedPhoto', 'scanEachUnit', 'autoBookOnSeal', 'autoPrintLabel'] as const

export default function SettingsView() {
  const t = useTranslations('admin.packing')
  const [s, setS] = useState<PackingSettings | null>(null)
  const toast = useActionToast()
  const canWrite = useCanWrite('packing:write')
  // Abroad nothing is booked, so neither booking on seal nor the label it opens applies.
  const toggles = useStoreIsIndia() ? TOGGLES : TOGGLES.filter(k => k !== 'autoBookOnSeal' && k !== 'autoPrintLabel')

  useEffect(() => {
    call('/api/admin/packing/settings').then(r => r.ok && setS(r.data.settings))
  }, [])

  async function save(next: PackingSettings) {
    setS(next)
    const r = await call('/api/admin/packing/settings', { method: 'PUT', json: next })
    toast.result({ ok: r.ok, error: r.error ?? undefined }, { success: t('settings.saved'), error: r.error ?? t('errors.generic') })
    if (r.ok) setS(r.data.settings)
  }

  return (
    <div className="space-y-4">
      <Card title={t('settings.title')}>
        {!s ? (
          <div className="space-y-3" role="status" aria-busy="true" aria-label={t('settings.loading')}>
            {toggles.map(k => (
              <div key={k} className="flex items-start gap-3">
                <Sk className="mt-1 h-4 w-4" />
                <span className="min-w-0 flex-1 space-y-1.5">
                  <Sk className="h-3.5 w-40" />
                  <Sk className="h-3 w-2/3" />
                </span>
              </div>
            ))}
            <Sk className="h-control w-56 rounded-lg" />
          </div>
        ) : (
          <div className="space-y-3">
            {toggles.map(k => (
              <label key={k} className="flex items-start gap-3">
                <input type="checkbox" disabled={!canWrite} checked={s[k]} onChange={e => save({ ...s, [k]: e.target.checked })} className="mt-1 h-4 w-4 rounded border-border-default accent-accent-500" />
                <span>
                  <span className="block text-sm font-medium text-foreground">{t(`settings.toggles.${k}.label`)}</span>
                  <span className="block text-xs text-foreground-muted">{t(`settings.toggles.${k}.hint`)}</span>
                </span>
              </label>
            ))}
            <label className="flex items-center gap-3">
              <span className="text-sm font-medium text-foreground">{t('settings.tolerance')}</span>
              <input type="number" disabled={!canWrite} min={0} max={100} value={s.weightTolerancePct} onChange={e => setS({ ...s, weightTolerancePct: Number(e.target.value) })} onBlur={() => save(s)} className="h-control w-20 rounded-lg border border-border-default bg-surface px-2 text-sm text-foreground" />
              <span className="text-xs text-foreground-muted">%</span>
            </label>
          </div>
        )}
      </Card>
    </div>
  )
}
