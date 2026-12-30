'use client'

import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate } from '@jeffi/i18n'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import AdminSelect from '@/components/admin/AdminSelect'
import Toggle from '@/components/ui/Toggle'
import { Sk } from '@/components/admin/kit/skeleton'
import { SectionCard, FullSpan } from '@/components/admin/site-controls/controls'
import type { EddSettings, EddSource } from '@/lib/shipping/edd'

type Warehouse = { name: string; pin: string; city: string; state: string }
type Preview = {
  zoneLabel: string
  state: string | null
  originPin: string
  handlingDays: number
  transitDays: number
  totalDays: number
  edd: string
  source?: EddSource
}
type Carrier = { id: string; label: string }

// Label and hint: admin.core.siteControls.estimate.fields.<key>.
const DAY_FIELDS: Array<keyof EddSettings> = ['handlingDays', 'sameCityDays', 'sameRegionDays', 'metroDays', 'restDays', 'remoteDays']
// Abroad the date is the handling days plus the shipping zone's transit, or these rest-of-country days where a zone
// sets none (lib/shipping/edd-resolve): no PIN zones, carrier quotes or preview by PIN.
const ABROAD_DAY_FIELDS: Array<keyof EddSettings> = ['handlingDays', 'restDays']

const fmt = (d: string, locale: string) =>
  formatDate(d + 'T00:00:00Z', locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })

const inputCls =
  'w-full px-3 h-control text-sm border border-border-secondary rounded-lg bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500 disabled:opacity-60'

export default function DeliveryEstimateCard() {
  const { showToast } = useToast()
  const canWrite = useCanWrite('settings:write')
  const isIndia = useStoreIsIndia()
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const locale = useLocale()
  const abroadRest = (key: keyof EddSettings) => !isIndia && key === 'restDays'
  const [settings, setSettings] = useState<EddSettings | null>(null)
  const [defaults, setDefaults] = useState<EddSettings | null>(null)
  const [metroText, setMetroText] = useState('')
  const [carriers, setCarriers] = useState<Carrier[]>([])
  const [warehouses, setWarehouses] = useState<Warehouse[]>([])
  const [warehouse, setWarehouse] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [pin, setPin] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [previewError, setPreviewError] = useState('')

  useEffect(() => {
    fetch('/api/admin/edd-settings', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(t('siteControls.estimate.loadFailed')))))
      .then(d => {
        setSettings(d.settings)
        setDefaults(d.defaults)
        setMetroText(d.settings.metroPrefixes.join(', '))
        setCarriers(d.carriers ?? [])
        setWarehouses(d.warehouses ?? [])
        setWarehouse(d.defaultWarehouse ?? '')
      })
      .catch(e => setError(e.message))
  }, [t])

  const draft = (): EddSettings | null =>
    settings && {
      ...settings,
      metroPrefixes: metroText
        .split(/[\s,]+/)
        .map(s => s.trim())
        .filter(Boolean),
    }

  // Debounced live preview against the unsaved draft.
  useEffect(() => {
    const p = pin.replace(/\D/g, '')
    if (p.length !== 6 || !settings) {
      setPreview(null)
      setPreviewError('')
      return
    }
    const timer = setTimeout(async () => {
      const res = await fetch('/api/admin/edd-settings/preview', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: p, settings: draft(), defaultWarehouse: warehouse }),
      }).catch(() => null)
      const d = res ? await res.json().catch(() => null) : null
      if (res?.ok && d) {
        setPreview(d)
        setPreviewError('')
      } else {
        setPreview(null)
        setPreviewError(d?.error || t('siteControls.estimate.previewUnavailable'))
      }
    }, 300)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin, settings, metroText, warehouse])

  async function save() {
    const body = draft()
    if (!body) return
    setSaving(true)
    const res = await fetch('/api/admin/edd-settings', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settings: body, defaultWarehouse: warehouse }),
    }).catch(() => null)
    const d = res ? await res.json().catch(() => null) : null
    setSaving(false)
    if (res?.ok && d?.settings) {
      setSettings(d.settings)
      setMetroText(d.settings.metroPrefixes.join(', '))
      showToast(tc('status.saved'), 'success')
    } else {
      showToast(d?.error || t('siteControls.toast.saveFailed'), 'error')
    }
  }

  function reset() {
    if (!defaults) return
    setSettings(defaults)
    setMetroText(defaults.metroPrefixes.join(', '))
  }

  return (
    <SectionCard
      title={t('siteControls.estimate.title')}
      description={t('siteControls.estimate.description')}
      // Abroad there is no courier date to explain. India's text stays a literal prop: the admin search index reads it.
      {...(isIndia ? {} : { description: t('siteControls.estimate.abroad.description') })}
      columns
    >
      {error && (
        <FullSpan>
          <p className="text-sm text-red-500 [overflow-wrap:anywhere]">{error}</p>
        </FullSpan>
      )}
      {!settings && !error && (
        <FullSpan>
          <div className="space-y-4" role="status" aria-busy="true" aria-label={t('siteControls.estimate.title')}>
            <Sk className="h-control w-full rounded-lg" />
            <div className="grid gap-4 sm:grid-cols-2">
              <Sk className="h-control rounded-lg" />
              <Sk className="h-control rounded-lg" />
              <Sk className="h-control rounded-lg" />
              <Sk className="h-control rounded-lg" />
            </div>
          </div>
        </FullSpan>
      )}
      {settings && (
        <>
          {isIndia && (
          <FullSpan>
            <AdminSelect
              label={t('siteControls.estimate.warehouse')}
              hint={t('siteControls.estimate.warehouseHint')}
              value={warehouse}
              disabled={!canWrite || warehouses.length === 0}
              options={warehouses.map(w => ({
                value: w.name,
                label: `${w.name} — ${w.pin || t('siteControls.estimate.noPincode')}${w.city ? `, ${w.city}` : ''}`,
              }))}
              onChange={setWarehouse}
            />
          </FullSpan>
          )}
          {isIndia && (
          <FullSpan>
            <AdminSelect
              label={t('siteControls.estimate.source')}
              hint={t('siteControls.estimate.sourceHint')}
              value={settings.source}
              disabled={!canWrite}
              options={[
                { value: 'rules', label: t('siteControls.estimate.sourceRules') },
                ...carriers.map(c => ({ value: c.id, label: c.label })),
              ]}
              onChange={v => setSettings({ ...settings, source: v as EddSource })}
            />
          </FullSpan>
          )}
          {/* i18n-keys: admin.core.siteControls.estimate.fields.* */}
          {(isIndia ? DAY_FIELDS : ABROAD_DAY_FIELDS).map(key => (
            <div key={key}>
              <label className="flex items-baseline gap-2 max-md:flex-wrap max-md:gap-y-0 [@media(hover:none)]:flex-wrap [@media(hover:none)]:gap-y-0 mb-1 min-w-0">
                <span className="text-sm font-medium text-foreground shrink-0">{abroadRest(key) ? t('siteControls.estimate.abroad.restDays.label') : t(`siteControls.estimate.fields.${key}.label`)}</span>
                <span title={abroadRest(key) ? t('siteControls.estimate.abroad.restDays.hint') : t(`siteControls.estimate.fields.${key}.hint`)} className="text-xs text-foreground-muted truncate max-md:whitespace-normal [@media(hover:none)]:whitespace-normal">{abroadRest(key) ? t('siteControls.estimate.abroad.restDays.hint') : t(`siteControls.estimate.fields.${key}.hint`)}</span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={key === 'handlingDays' ? 30 : 60}
                  value={settings[key] as number}
                  disabled={!canWrite}
                  onChange={e =>
                    setSettings({ ...settings, [key]: Math.max(0, Math.round(Number(e.target.value) || 0)) })
                  }
                  className={inputCls}
                />
                <span className="text-sm text-foreground-muted">{t('siteControls.estimate.days')}</span>
              </div>
            </div>
          ))}
          {isIndia && (
          <FullSpan>
            <label className="flex items-baseline gap-2 max-md:flex-wrap max-md:gap-y-0 [@media(hover:none)]:flex-wrap [@media(hover:none)]:gap-y-0 mb-1 min-w-0">
              <span className="text-sm font-medium text-foreground shrink-0">{t('siteControls.estimate.metroPrefixes')}</span>
              <span title={t('siteControls.estimate.metroPrefixesHint')} className="text-xs text-foreground-muted truncate max-md:whitespace-normal [@media(hover:none)]:whitespace-normal">{t('siteControls.estimate.metroPrefixesHint')}</span>
            </label>
            <textarea
              rows={3}
              value={metroText}
              disabled={!canWrite}
              onChange={e => setMetroText(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-border-secondary rounded-lg bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500 disabled:opacity-60 resize-y"
            />
          </FullSpan>
          )}
          <FullSpan>
            <div className="flex items-center justify-between gap-4">
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">{t('siteControls.estimate.skipSundays')}</span>
                <span className="block text-xs text-foreground-muted">{t('siteControls.estimate.skipSundaysHint')}</span>
              </span>
              <Toggle
                checked={settings.skipSundays}
                onChange={v => setSettings({ ...settings, skipSundays: v })}
                disabled={!canWrite}
              />
            </div>
          </FullSpan>
          {isIndia && (
          <FullSpan>
            <div className="pt-3 border-t border-border-default">
              <p className="text-sm font-medium text-foreground mb-1">{t('siteControls.estimate.preview')}</p>
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <input
                  inputMode="numeric"
                  maxLength={6}
                  placeholder={t('siteControls.estimate.pincode')}
                  value={pin}
                  onChange={e => setPin(e.target.value.replace(/\D/g, ''))}
                  className={`${inputCls} sm:w-48`}
                />
                {preview && (
                  <p className="text-sm text-foreground">
                    {t.rich('siteControls.estimate.result', {
                      zone: preview.zoneLabel,
                      state: preview.state ? ` (${preview.state})` : '',
                      handling: preview.handlingDays,
                      transit: preview.transitDays,
                      total: preview.totalDays,
                      date: fmt(preview.edd, locale),
                      origin: preview.originPin,
                      b: chunks => <span className="font-semibold">{chunks}</span>,
                      muted: chunks => <span className="text-foreground-muted">{chunks}</span>,
                    })}
                  </p>
                )}
                {preview && settings.source !== 'rules' && (
                  <p className="text-xs text-foreground-muted">
                    {preview.source === 'rules' ? t('siteControls.estimate.sourceFallback') : t('siteControls.estimate.sourceUsed', { carrier: carriers.find(c => c.id === preview.source)?.label ?? '' })}
                  </p>
                )}
                {previewError && <p className="text-sm text-red-500 [overflow-wrap:anywhere]">{previewError}</p>}
              </div>
            </div>
          </FullSpan>
          )}
          {canWrite && (
            <FullSpan>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={save}
                  disabled={saving}
                  className="px-4 h-control whitespace-nowrap text-sm font-semibold rounded-lg bg-accent-500 hover:bg-accent-600 text-white disabled:opacity-50"
                >
                  {saving ? t('siteControls.estimate.saving') : tc('actions.save')}
                </button>
                <button
                  type="button"
                  onClick={reset}
                  className="px-4 h-control whitespace-nowrap text-sm font-semibold rounded-lg bg-surface-secondary hover:bg-surface-secondary/70 text-foreground"
                >
                  {t('siteControls.estimate.reset')}
                </button>
              </div>
            </FullSpan>
          )}
        </>
      )}
    </SectionCard>
  )
}
