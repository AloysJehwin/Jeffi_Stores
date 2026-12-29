'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import AdminSelect from '@/components/admin/AdminSelect'
import TimeSelect from '@/components/admin/TimeSelect'
import Toggle from '@/components/ui/Toggle'
import { Sk } from '@/components/admin/kit/skeleton'
import { FormButton, FormField, NumberInput, TextArea } from '@/components/admin/kit/form'
import { SectionCard, FullSpan } from '@/components/admin/site-controls/controls'
import { sameDayPrice, type SameDaySettings } from '@/lib/shipping/same-day-settings'

type Warehouse = { id: string; name: string; pincode: string | null; is_default: boolean; delhivery_synced: boolean }

const DEFAULT = '__default'
const EXAMPLE_RATE = 100

/** Faster delivery is booked with Delhivery to Indian PIN codes, so a store abroad has no card (and loads nothing). */
export default function SameDayDeliveryCard() {
  return useStoreIsIndia() ? <SameDayDeliveryForm /> : null
}

function SameDayDeliveryForm() {
  const { showToast } = useToast()
  const canWrite = useCanWrite('settings:write')
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const formatters = useStoreFormatters()
  const [settings, setSettings] = useState<SameDaySettings | null>(null)
  const [defaults, setDefaults] = useState<SameDaySettings | null>(null)
  const [warehouses, setWarehouses] = useState<Warehouse[]>([])
  const [connected, setConnected] = useState(true)
  const [pinText, setPinText] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    fetch('/api/admin/same-day-settings', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(t('siteControls.sameDay.loadFailed')))))
      .then(d => {
        setSettings(d.settings)
        setDefaults(d.defaults)
        setWarehouses(d.warehouses ?? [])
        setConnected(d.delhiveryConnected !== false)
        setPinText((d.settings.pincodes ?? []).join(', '))
      })
      .catch(e => setError(e.message))
  }, [t])

  const set = (patch: Partial<SameDaySettings>) => settings && setSettings({ ...settings, ...patch })
  const num = (v: string) => Math.max(0, Number(v) || 0)

  async function save() {
    if (!settings) return
    setSaving(true)
    const body = { ...settings, pincodes: pinText.split(/[\s,]+/).map(s => s.trim()).filter(Boolean) }
    const res = await fetch('/api/admin/same-day-settings', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settings: body }),
    }).catch(() => null)
    const d = res ? await res.json().catch(() => null) : null
    setSaving(false)
    if (res?.ok && d?.settings) {
      setSettings(d.settings)
      setPinText(d.settings.pincodes.join(', '))
      showToast(tc('status.saved'), 'success')
    } else {
      showToast(d?.error || t('siteControls.toast.saveFailed'), 'error')
    }
  }

  const warehouseLabel = (w: Warehouse) =>
    [w.name, w.pincode || t('siteControls.sameDay.noPincode'), w.delhivery_synced ? null : t('siteControls.sameDay.notSynced')].filter(Boolean).join(' · ')

  return (
    <SectionCard title={t('siteControls.sameDay.title')} description={t('siteControls.sameDay.description')} columns>
      {error && (
        <FullSpan>
          <p className="text-sm text-red-500 [overflow-wrap:anywhere]">{error}</p>
        </FullSpan>
      )}
      {!settings && !error && (
        <FullSpan>
          <div className="grid gap-4 sm:grid-cols-2" role="status" aria-busy="true" aria-label={t('siteControls.sameDay.title')}>
            <Sk className="h-control rounded-lg" />
            <Sk className="h-control rounded-lg" />
            <Sk className="h-control rounded-lg" />
            <Sk className="h-control rounded-lg" />
          </div>
        </FullSpan>
      )}
      {settings && (
        <>
          {!connected && (
            <FullSpan>
              <p className="text-sm text-amber-600 dark:text-amber-400">{t('siteControls.sameDay.notConnected')}</p>
            </FullSpan>
          )}
          <FullSpan>
            <div className="flex items-center justify-between gap-4">
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">{t('siteControls.sameDay.enable')}</span>
                <span className="block text-xs text-foreground-muted">{t('siteControls.sameDay.enableHint')}</span>
              </span>
              <Toggle checked={settings.enabled} onChange={v => set({ enabled: v })} disabled={!canWrite} />
            </div>
          </FullSpan>
          <FullSpan>
            <AdminSelect
              label={t('siteControls.sameDay.speed')}
              hint={settings.speed === 'same_day' ? t('siteControls.sameDay.speedSameDayHint') : t('siteControls.sameDay.speedNextDayHint')}
              value={settings.speed}
              disabled={!canWrite}
              options={[
                { value: 'next_day', label: t('siteControls.sameDay.speedNextDay') },
                { value: 'same_day', label: t('siteControls.sameDay.speedSameDay') },
              ]}
              onChange={v => set({ speed: v === 'same_day' ? 'same_day' : 'next_day' })}
            />
          </FullSpan>
          <FullSpan>
            <AdminSelect
              label={t('siteControls.sameDay.warehouse')}
              hint={t('siteControls.sameDay.warehouseHint')}
              value={settings.warehouseId ?? DEFAULT}
              disabled={!canWrite}
              options={[
                { value: DEFAULT, label: t('siteControls.sameDay.defaultWarehouse') },
                ...warehouses.map(w => ({ value: w.id, label: warehouseLabel(w) })),
              ]}
              onChange={v => set({ warehouseId: v === DEFAULT ? null : v })}
            />
          </FullSpan>
          <FormField label={t('siteControls.sameDay.cutoff')} hint={t('siteControls.sameDay.cutoffHint')} htmlFor="sd-cutoff">
            <TimeSelect id="sd-cutoff" step={15} value={settings.cutoff} disabled={!canWrite} onChange={v => set({ cutoff: v })} />
          </FormField>
          <FormField label={t('siteControls.sameDay.deliverBy')} hint={t('siteControls.sameDay.deliverByHint')} htmlFor="sd-by">
            <TimeSelect id="sd-by" step={15} value={settings.deliverBy} disabled={!canWrite} onChange={v => set({ deliverBy: v })} />
          </FormField>
          <FormField label={t('siteControls.sameDay.markupFlat')} hint={t('siteControls.sameDay.markupFlatHint')} htmlFor="sd-flat">
            <NumberInput id="sd-flat" min={0} step="1" value={settings.markupFlat} disabled={!canWrite} onChange={e => set({ markupFlat: num(e.target.value) })} />
          </FormField>
          <FormField label={t('siteControls.sameDay.markupPercent')} hint={t('siteControls.sameDay.markupPercentHint')} htmlFor="sd-pct">
            <NumberInput id="sd-pct" min={0} step="1" value={settings.markupPercent} disabled={!canWrite} onChange={e => set({ markupPercent: num(e.target.value) })} />
          </FormField>
          <FormField label={t('siteControls.sameDay.maxWeight')} hint={t('siteControls.sameDay.maxWeightHint')} htmlFor="sd-kg">
            <NumberInput id="sd-kg" min={0.1} step="0.5" value={settings.maxWeightKg} disabled={!canWrite} onChange={e => set({ maxWeightKg: Math.max(0.1, num(e.target.value)) })} />
          </FormField>
          <div className="flex items-center justify-between gap-4 self-end">
            <span className="min-w-0">
              <span className="block text-sm font-medium text-foreground">{t('siteControls.sameDay.allowCod')}</span>
              <span className="block text-xs text-foreground-muted">{t('siteControls.sameDay.allowCodHint')}</span>
            </span>
            <Toggle checked={settings.allowCod} onChange={v => set({ allowCod: v })} disabled={!canWrite} />
          </div>
          <FormField label={t('siteControls.sameDay.pincodes')} hint={t('siteControls.sameDay.pincodesHint')} htmlFor="sd-pins" span={2}>
            <TextArea id="sd-pins" rows={2} value={pinText} disabled={!canWrite} onChange={e => setPinText(e.target.value)} />
          </FormField>
          <FullSpan>
            <p className="text-xs text-foreground-muted">
              {t('siteControls.sameDay.example', {
                rate: formatters.money(EXAMPLE_RATE, { fractionDigits: 0 }),
                price: formatters.money(sameDayPrice(EXAMPLE_RATE, settings), { fractionDigits: 0 }),
              })}
            </p>
          </FullSpan>
          {canWrite && (
            <FullSpan>
              <div className="flex flex-wrap gap-2">
                <FormButton type="button" onClick={save} pending={saving} pendingLabel={t('siteControls.sameDay.saving')}>
                  {tc('actions.save')}
                </FormButton>
                <FormButton
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    if (!defaults) return
                    setSettings(defaults)
                    setPinText('')
                  }}
                >
                  {t('siteControls.sameDay.reset')}
                </FormButton>
              </div>
            </FullSpan>
          )}
        </>
      )}
    </SectionCard>
  )
}
