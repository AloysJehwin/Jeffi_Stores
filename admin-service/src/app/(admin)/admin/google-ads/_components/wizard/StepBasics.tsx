'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ExternalLink, Loader2, MapPin } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import Popover from '@/components/ui/Popover'
import type { WizardBootstrap } from '@/lib/google-ads/manage-data'
import { DAYS, INDIA, LANGUAGES, STRATEGIES_FOR, type BidStrategy, type CampaignType, usesLanguageCriteria } from '@/lib/google-ads/campaign-spec'
import { money } from '@/lib/google-ads/format'
import { postJson } from '../ManageContext'
import type { Draft } from './draft'
import { Chip, Field, inputCls } from '@/components/admin/google-ads/fields'

type Patch = (p: Partial<Draft>) => void

const TYPES: { id: CampaignType; key: string }[] = [
  { id: 'SEARCH', key: 'search' },
  { id: 'SHOPPING', key: 'shopping' },
  { id: 'PERFORMANCE_MAX', key: 'performanceMax' },
  { id: 'DEMAND_GEN', key: 'demandGen' },
  { id: 'DISPLAY', key: 'display' },
]

/** Google Ads opens the account picker when the account isn't the one in session. */
export const adsUiUrl = (path: string) => `https://ads.google.com/aw/${path}`

const STRATEGY_KEY: Record<BidStrategy, string> = {
  MAXIMIZE_CONVERSIONS: 'maximizeConversions',
  MAXIMIZE_CONVERSION_VALUE: 'maximizeConversionValue',
  MANUAL_CPC: 'manualCpc',
  MAXIMIZE_CLICKS: 'maximizeClicks',
}

export function StepCampaign({ d, set, b, demandGenMinimum }: { d: Draft; set: Patch; b: WizardBootstrap; demandGenMinimum?: number | null }) {
  const t = useTranslations('admin.marketing')
  const strategies = STRATEGIES_FOR[d.type]
  const today = new Date().toISOString().slice(0, 10)
  const amount = (v: number) => money(v, b.store.currency)
  const budgetHint = [
    b.budget.revenue30d > 0
      ? t('googleAds.wizard.basics.budgetHintRevenue', {
          revenue: amount(b.budget.revenue30d),
          orders: b.budget.orders30d,
          daily: amount(b.budget.dailyRevenue),
          suggested: amount(b.budget.suggestedDaily),
        })
      : t('googleAds.wizard.basics.budgetHintNoOrders', { suggested: amount(b.budget.suggestedDaily) }),
    d.type === 'DEMAND_GEN' && demandGenMinimum ? t('googleAds.wizard.basics.budgetHintDemandGen', { amount: amount(demandGenMinimum) }) : '',
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <div className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-3">
        {/* i18n-keys: admin.marketing.googleAds.wizard.basics.types.* */}
        {TYPES.map(c => (
          <button
            key={c.id}
            type="button"
            aria-pressed={d.type === c.id}
            onClick={() => set({ type: c.id, strategy: STRATEGIES_FOR[c.id].includes(d.strategy) ? d.strategy : STRATEGIES_FOR[c.id][0] })}
            className={`rounded-lg border p-3 text-left ${d.type === c.id ? 'border-accent-500 bg-accent-500/5' : 'border-border-default hover:bg-surface-secondary'}`}
          >
            <p className="text-sm font-medium text-foreground">{t(`googleAds.wizard.basics.types.${c.key}.label`)}</p>
            <p className="text-xs text-foreground-muted mt-1">{t(`googleAds.wizard.basics.types.${c.key}.hint`)}</p>
          </button>
        ))}
        <div className="rounded-lg border border-dashed border-border-default p-3 text-left">
          <p className="text-sm font-medium text-foreground">{t('googleAds.wizard.basics.video.title')}</p>
          <p className="text-xs text-foreground-muted mt-1">
            {t('googleAds.wizard.basics.video.hint')}
          </p>
          <a href={adsUiUrl('campaigns/new')} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-accent-600">
            {t('googleAds.wizard.basics.video.link')} <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>
      <Field label={t('googleAds.wizard.basics.campaignName')}>
        <input className={inputCls} value={d.name} onChange={e => set({ name: e.target.value })} placeholder={t('googleAds.wizard.basics.campaignNamePlaceholder')} />
      </Field>
      <Field label={t('googleAds.wizard.basics.dailyBudget')} hint={budgetHint}>
        <input className={inputCls} inputMode="decimal" value={d.dailyBudget} onChange={e => set({ dailyBudget: e.target.value })} />
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <AdminSelect
          label={t('googleAds.wizard.basics.bidStrategy')}
          value={d.strategy}
          // i18n-keys: admin.marketing.googleAds.wizard.basics.strategies.*
          options={strategies.map(s => ({ value: s, label: t(`googleAds.wizard.basics.strategies.${STRATEGY_KEY[s]}`) }))}
          onChange={v => set({ strategy: v as BidStrategy })}
        />
        {d.strategy === 'MAXIMIZE_CONVERSIONS' && (
          <Field label={t('googleAds.wizard.basics.targetCpa')} hint={t('googleAds.wizard.basics.targetCpaHint')}>
            <input className={inputCls} inputMode="decimal" value={d.targetCpa} onChange={e => set({ targetCpa: e.target.value })} />
          </Field>
        )}
        {d.strategy === 'MAXIMIZE_CONVERSION_VALUE' && (
          <Field label={t('googleAds.wizard.basics.targetRoas')} hint={t('googleAds.wizard.basics.targetRoasHint')}>
            <input className={inputCls} inputMode="decimal" value={d.targetRoas} onChange={e => set({ targetRoas: e.target.value })} />
          </Field>
        )}
        {d.strategy === 'MANUAL_CPC' && (
          <Field label={t('googleAds.wizard.basics.defaultCpc')} hint={t('googleAds.wizard.basics.defaultCpcHint')}>
            <input className={inputCls} inputMode="decimal" value={d.defaultCpc} onChange={e => set({ defaultCpc: e.target.value })} />
          </Field>
        )}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label={t('googleAds.wizard.basics.startDate')}>
          <DatePicker value={d.startDate} min={today} clearable onChange={v => set({ startDate: v })} placeholder={t('googleAds.wizard.basics.startPlaceholder')} />
        </Field>
        <Field label={t('googleAds.wizard.basics.endDate')}>
          <DatePicker value={d.endDate} min={d.startDate || today} clearable onChange={v => set({ endDate: v })} placeholder={t('googleAds.wizard.basics.endPlaceholder')} />
        </Field>
        <AdminSelect
          label={t('googleAds.wizard.basics.statusLabel')}
          value={d.status}
          options={[
            { value: 'PAUSED', label: t('googleAds.wizard.basics.statusPaused') },
            { value: 'ENABLED', label: t('googleAds.wizard.basics.statusEnabled') },
          ]}
          onChange={v => set({ status: v as Draft['status'] })}
        />
      </div>
    </div>
  )
}

interface GeoOption {
  id: string
  name: string
  type: string | null
  canonicalName: string | null
}

export function StepTargeting({ d, set, b }: { d: Draft; set: Patch; b: WizardBootstrap }) {
  const t = useTranslations('admin.marketing')
  const [q, setQ] = useState('')
  const geoBox = useRef<HTMLDivElement>(null)
  const [options, setOptions] = useState<GeoOption[]>([])
  const [searching, setSearching] = useState(false)
  const [shipTo, setShipTo] = useState<{ ids: GeoOption[]; unresolved: string[] } | null>(null)
  const [shipBusy, setShipBusy] = useState(false)
  const [geoError, setGeoError] = useState<string | null>(null)
  const loaded = useRef(false)

  async function loadShipTo(apply: boolean) {
    if (!b.shipTo.states.length) return
    setShipBusy(true)
    const { ok, data } = await postJson('/api/admin/google-ads/manage/geo', { names: b.shipTo.states })
    setShipBusy(false)
    if (!ok) return setGeoError(data.error || t('googleAds.wizard.targeting.statesFailed'))
    const res = { ids: data.resolved ?? [], unresolved: data.unresolved ?? [] }
    setShipTo(res)
    if (apply && res.ids.length) set({ locations: res.ids.map((o: GeoOption) => ({ id: o.id, name: o.name })) })
  }

  // Preset to the states we ship to, unless shipping covers all of India.
  useEffect(() => {
    if (loaded.current) return
    loaded.current = true
    if (!b.shipTo.allIndia && !d.locations.length) loadShipTo(true).then(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (q.trim().length < 2) return setOptions([])
    const timer = setTimeout(async () => {
      setSearching(true)
      const r = await fetch(`/api/admin/google-ads/manage/geo?q=${encodeURIComponent(q.trim())}`, { credentials: 'include' })
      const data = await r.json().catch(() => ({}))
      setSearching(false)
      if (!r.ok) return setGeoError(data.error || t('googleAds.wizard.targeting.searchFailed'))
      setOptions(data.options ?? [])
    }, 300)
    return () => clearTimeout(timer)
  }, [q, t])

  const add = (o: { id: string; name: string }) => {
    if (d.locations.some(l => l.id === o.id)) return
    set({ locations: [...d.locations.filter(l => l.id !== INDIA.id || o.id === INDIA.id), o] })
    setQ('')
    setOptions([])
  }

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-foreground-secondary">{t('googleAds.wizard.targeting.locations')}</span>
          <div className="flex gap-2">
            <button type="button" className="text-xs text-accent-600" onClick={() => set({ locations: [INDIA] })}>
              {t('googleAds.wizard.targeting.allIndia')}
            </button>
            {b.shipTo.states.length > 0 && (
              <button type="button" className="text-xs text-accent-600 inline-flex items-center gap-1" disabled={shipBusy} onClick={() => (shipTo ? set({ locations: shipTo.ids.map(o => ({ id: o.id, name: o.name })) }) : loadShipTo(true))}>
                {shipBusy && <Loader2 className="w-3 h-3 animate-spin" />} {t('googleAds.wizard.targeting.shipStates', { count: b.shipTo.states.length })}
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {d.locations.map(l => (
            <Chip key={l.id} label={l.name} onRemove={() => set({ locations: d.locations.filter(x => x.id !== l.id) })} />
          ))}
          {!d.locations.length && !shipBusy && <span className="text-xs text-red-500">{t('googleAds.wizard.targeting.chooseLocation')}</span>}
          {shipBusy && <span className="text-xs text-foreground-muted">{t('googleAds.wizard.targeting.lookingUp')}</span>}
        </div>
        {shipTo?.unresolved.length ? <p className="text-xs text-amber-600">{t('googleAds.wizard.targeting.notFound', { names: shipTo.unresolved.join(', ') })}</p> : null}
        <div ref={geoBox} className="relative">
          <MapPin className="absolute left-3 top-2.5 w-4 h-4 text-foreground-muted" />
          <input className={`${inputCls} pl-9`} value={q} onChange={e => setQ(e.target.value)} placeholder={t('googleAds.wizard.targeting.searchPlaceholder')} aria-label={t('googleAds.wizard.targeting.searchAria')} />
          <Popover as="ul" open={searching || options.length > 0} anchor={geoBox} placement="bottom-start" sameWidth className="rounded-lg border border-border-default bg-surface-elevated shadow-lg max-h-56 overflow-y-auto">
              {searching && <li className="px-3 py-2 text-xs text-foreground-muted">{t('googleAds.wizard.targeting.searching')}</li>}
              {options.map(o => (
                <li key={o.id}>
                  <button type="button" className="w-full text-left px-3 py-2 max-md:min-h-11 text-sm hover:bg-surface-secondary" onClick={() => add({ id: o.id, name: o.name })}>
                    {o.canonicalName || o.name} <span className="text-xs text-foreground-muted">{o.type}</span>
                  </button>
                </li>
              ))}
          </Popover>
        </div>
        {geoError && <p className="[overflow-wrap:anywhere] text-xs text-red-500">{geoError}</p>}
      </div>

      {d.type === 'SEARCH' && (
        <p className="text-xs text-foreground-secondary">{t('googleAds.wizard.targeting.searchLanguageNote')}</p>
      )}
      {usesLanguageCriteria(d.type) && (
        <div className="space-y-1">
          <span className="text-xs font-medium text-foreground-secondary">{t('googleAds.wizard.targeting.languages')}</span>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {/* i18n-keys: admin.marketing.googleAds.wizard.targeting.languageNames.* */}
            {LANGUAGES.map(l => (
              <label key={l.id} className="text-sm flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={d.languages.includes(l.id)}
                  onChange={e => set({ languages: e.target.checked ? [...d.languages, l.id] : d.languages.filter(x => x !== l.id) })}
                />
                {t.has(`googleAds.wizard.targeting.languageNames.${l.name.toLowerCase()}`)
                  ? t(`googleAds.wizard.targeting.languageNames.${l.name.toLowerCase()}`)
                  : l.name}
              </label>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-2">
        <label className="text-sm flex items-center gap-2">
          <input type="checkbox" checked={d.scheduleOn} onChange={e => set({ scheduleOn: e.target.checked })} />
          {t('googleAds.wizard.targeting.scheduleToggle')}
        </label>
        {d.scheduleOn && (
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex min-h-[2rem] flex-wrap content-center items-center gap-2">
              {/* i18n-keys: admin.marketing.googleAds.wizard.targeting.days.* */}
              {DAYS.map(day => (
                <label key={day} className="text-xs flex items-center gap-1">
                  <input type="checkbox" checked={d.days.includes(day)} onChange={e => set({ days: e.target.checked ? [...d.days, day] : d.days.filter(x => x !== day) })} />
                  {t(`googleAds.wizard.targeting.days.${day.toLowerCase()}`)}
                </label>
              ))}
            </div>
            <AdminSelect
              sm
              label={t('googleAds.wizard.targeting.from')}
              value={String(d.startHour)}
              options={Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${String(h).padStart(2, '0')}:00` }))}
              onChange={v => set({ startHour: Number(v) })}
            />
            <AdminSelect
              sm
              label={t('googleAds.wizard.targeting.until')}
              value={String(d.endHour)}
              options={Array.from({ length: 24 }, (_, h) => ({ value: String(h + 1), label: `${String(h + 1).padStart(2, '0')}:00` }))}
              onChange={v => set({ endHour: Number(v) })}
            />
          </div>
        )}
      </div>

      {(d.type === 'SEARCH' || d.type === 'SHOPPING') && (
        <div className="space-y-1">
          <span className="text-xs font-medium text-foreground-secondary">{t('googleAds.wizard.targeting.networks')}</span>
          <label className="text-sm flex items-center gap-2">
            <input type="checkbox" checked={d.searchPartners} onChange={e => set({ searchPartners: e.target.checked })} />
            {t('googleAds.wizard.targeting.searchPartners')}
          </label>
          {d.type === 'SEARCH' && (
            <label className="text-sm flex items-center gap-2">
              <input type="checkbox" checked={d.display} onChange={e => set({ display: e.target.checked })} />
              {t('googleAds.wizard.targeting.displayNetwork')}
            </label>
          )}
        </div>
      )}

      {d.type !== 'PERFORMANCE_MAX' && d.type !== 'DEMAND_GEN' && (
        <div className="space-y-1">
          <span className="text-xs font-medium text-foreground-secondary">{t('googleAds.wizard.targeting.deviceAdjustments')}</span>
          <div className="grid gap-2 grid-cols-3">
            {/* i18n-keys: admin.marketing.googleAds.wizard.targeting.devices.* */}
            {(['mobile', 'desktop', 'tablet'] as const).map(k => (
              <Field key={k} label={t(`googleAds.wizard.targeting.devices.${k}`)}>
                <input className={inputCls} inputMode="numeric" value={d.devices[k]} placeholder="0" onChange={e => set({ devices: { ...d.devices, [k]: e.target.value } })} />
              </Field>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
