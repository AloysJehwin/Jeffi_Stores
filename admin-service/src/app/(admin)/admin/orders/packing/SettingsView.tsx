'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { PackingSettings } from '@/lib/packing/types'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import BoxCatalogue from './BoxCatalogue'
import UndoToast, { type ToastState } from './UndoToast'
import { call } from './packing-api'

// i18n-keys: admin.packing.settings.toggles.*

const TOGGLES = ['requireBox', 'requireWeight', 'requireSealedPhoto', 'scanEachUnit', 'autoBookOnSeal', 'autoPrintLabel'] as const

export default function SettingsView() {
  const t = useTranslations('admin.packing')
  const [s, setS] = useState<PackingSettings | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)
  const canWrite = useCanWrite('packing:write')

  useEffect(() => {
    call('/api/admin/packing/settings').then(r => r.ok && setS(r.data.settings))
  }, [])

  async function save(next: PackingSettings) {
    setS(next)
    const r = await call('/api/admin/packing/settings', { method: 'PUT', json: next })
    setToast({ id: Date.now(), title: r.ok ? t('settings.saved') : r.error ?? t('errors.generic'), tone: r.ok ? undefined : 'error' })
    if (r.ok) setS(r.data.settings)
  }

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border-default bg-surface-elevated p-4">
        <h2 className="text-sm font-semibold text-foreground">{t('settings.title')}</h2>
        {!s ? (
          <p className="mt-2 text-sm text-foreground-muted">{t('settings.loading')}</p>
        ) : (
          <div className="mt-3 space-y-3">
            {TOGGLES.map(k => (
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
      </section>
      {canWrite && <BoxCatalogue />}
      <UndoToast toast={toast} onClose={() => setToast(null)} />
    </div>
  )
}
