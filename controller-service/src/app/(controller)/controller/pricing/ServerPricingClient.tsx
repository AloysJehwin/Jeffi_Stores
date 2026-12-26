'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, btnPrimary, inputCls } from '@/components/admin/kit/core'
import { useActionToast } from '@/components/admin/kit/toast'
import { PRESETS, presetSpec, withDedicatedDb } from '@/lib/compute/presets'
import { monthlyTotal, quoteSpec } from '@controller/lib/compute/pricing'
import type { Translate } from '@controller/components/controller/infrastructure/format'
import type { Catalog, ComputeSpec, PresetKey, PriceRow, PricingSettings } from '@/lib/compute/spec'
import { PricingLoading, SETTINGS } from './PricingLoading'
import LiveUsdInr, { type FxRate } from './LiveUsdInr'
import Ltr from '@/components/ui/Ltr'

type PlanRow = {
  slug: string
  name: string
  tier: number
  monthlyPriceInr: number
  infraMargin: number
  rdsMargin: number | null
  minPreset: PresetKey | null
  defaultPreset: PresetKey | null
}
type PlanPrice = { infraInrMonth: number; totalInrMonth: number } | null

type View = {
  prices: PriceRow[]
  fx: FxRate
  settings: PricingSettings
  plans: PlanRow[]
  presets: { key: string; label: string; awsInrMonth: number | null; plans: Record<string, PlanPrice> }[]
}

const ctl = `${inputCls} h-control py-0`
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`

// i18n-keys: controller.console.pricing.server.sizes.*, controller.console.pricing.server.sizeKeys.*, controller.console.pricing.settings.*
const sizeText = (t: Translate, key: string, label: string) => (t.has(`pricing.server.sizes.${key}`) ? t(`pricing.server.sizes.${key}`) : label)

export default function ComputePricingClient() {
  const t = useTranslations('controller.console')
  const canWrite = useCanWrite('ecom_billing:write')
  const toast = useActionToast()
  const [view, setView] = useState<View | null>(null)
  const [settings, setSettings] = useState<Record<string, string>>({})

  const load = (v: View) => {
    setView(v)
    setSettings(Object.fromEntries(SETTINGS.map(s => [s.key, String(v.settings[s.key])])))
  }

  useEffect(() => {
    api<View>('/api/admin/ecom/compute-pricing').then(({ ok, data }) => ok && load(data))
  }, [])

  async function save(json: unknown) {
    const { ok, data } = await api<View & { error?: string }>('/api/admin/ecom/compute-pricing', { method: 'PATCH', json })
    if (!ok) return toast.result({ ok: false, text: data.error || t('pricing.server.saveFailed') })
    load(data)
    toast.result({ ok: true, text: t('pricing.server.saved') })
  }

  if (!view) return <PricingLoading />

  return (
    <div className="space-y-6 max-md:space-y-4">
      <MarginsSection view={view} editable={canWrite} save={save} />

      <section className="overflow-x-auto rounded-xl border border-border-default bg-surface-elevated">
        <table className="w-full min-w-[40rem] text-sm">
          <thead className="bg-surface-secondary text-foreground-muted">
            <tr>
              <th className="px-4 py-3 text-start font-medium">{t('pricing.server.size')}</th>
              <th className="px-4 py-3 text-end font-medium">{t('pricing.server.awsCostMonth')}</th>
              {view.plans.map(pl => (
                <th key={pl.slug} className="px-4 py-3 text-end font-medium">{t('pricing.server.planPerMonth', { plan: pl.name })}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border-default">
            {view.presets.map(p => (
              <tr key={p.key}>
                <td className="px-4 py-2.5 text-foreground">{sizeText(t, p.key, p.label)}</td>
                <td className="px-4 py-2.5 text-end tabular-nums">{p.awsInrMonth == null ? '—' : inr(p.awsInrMonth)}</td>
                {view.plans.map(pl => {
                  const price = p.plans[pl.slug]
                  return (
                    <td key={pl.slug} className="px-4 py-2.5 text-end tabular-nums">
                      {price ? (
                        <>
                          <span className="text-foreground">{inr(price.totalInrMonth)}</span>
                          <span className="block text-xs text-foreground-muted">{t('pricing.server.infraNote', { amount: inr(price.infraInrMonth) })}</span>
                        </>
                      ) : (
                        <span className="text-foreground-muted">—</span>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="overflow-x-auto rounded-xl border border-border-default bg-surface-elevated">
        <table className="w-full text-sm">
          <thead className="bg-surface-secondary text-foreground-muted">
            <tr>
              <th className="px-4 py-3 text-start font-medium">{t('pricing.server.plan')}</th>
              <th className="px-4 py-3 text-start font-medium">{t('pricing.server.minimumSize')}</th>
              <th className="px-4 py-3 text-end font-medium">{t('pricing.server.planFeeMonth')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-default">
            {view.plans.map(p => (
              <tr key={p.slug}>
                <td className="px-4 py-2.5 text-foreground">
                  {p.name}
                  <span className="block font-mono text-xs text-foreground-muted"><Ltr>{p.slug}</Ltr></span>
                </td>
                <td className="px-4 py-2.5 text-foreground-muted">{p.minPreset ? (t.has(`pricing.server.sizeKeys.${p.minPreset}`) ? t(`pricing.server.sizeKeys.${p.minPreset}`) : p.minPreset) : '—'}</td>
                <td className="px-4 py-2.5 text-end">
                  <FeeCell value={p.monthlyPriceInr} editable={canWrite} onSave={v => save({ plan: p.slug, monthlyPriceInr: v })} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section data-card="" className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <LiveUsdInr fx={view.fx} />
          {SETTINGS.map(s => (
            <label key={s.key} className="block">
              <span className="mb-1 block text-xs text-foreground-muted">{t(`pricing.settings.${s.key}`)}</span>
              <input
                className={ctl}
                type="number"
                step={s.step}
                disabled={!canWrite}
                value={settings[s.key] ?? ''}
                onChange={e => setSettings({ ...settings, [s.key]: e.target.value })}
              />
            </label>
          ))}
        </div>
        {canWrite && (
          <button
            type="button"
            className={`${btnPrimary} mt-4 h-control py-0`}
            onClick={() => save({ settings: Object.fromEntries(Object.entries(settings).map(([k, v]) => [k, Number(v)])) })}
          >
            {t('pricing.server.saveSettings')}
          </button>
        )}
      </section>

      <section className="overflow-x-auto rounded-xl border border-border-default bg-surface-elevated">
        <table className="w-full text-sm">
          <thead className="bg-surface-secondary text-foreground-muted">
            <tr>
              <th className="px-4 py-3 text-start font-medium">{t('pricing.server.resource')}</th>
              <th className="px-4 py-3 text-end font-medium">{t('pricing.server.usdHour')}</th>
              <th className="px-4 py-3 text-end font-medium">{t('pricing.server.multiAzHour')}</th>
              <th className="px-4 py-3 text-end font-medium">{t('pricing.server.usdGbMonth')}</th>
              <th className="px-4 py-3 text-end font-medium">{t('pricing.server.multiAzGbMonth')}</th>
              <th className="px-4 py-3 text-center font-medium">{t('pricing.server.offered')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-default">
            {view.prices.map(p => (
              <tr key={p.code} className={p.sellable ? '' : 'opacity-60'}>
                <td className="px-4 py-2.5 text-foreground">
                  {p.label}
                  <span className="block font-mono text-xs text-foreground-muted"><Ltr>{p.code}</Ltr></span>
                </td>
                {(['usdHourly', 'usdHourlyMultiAz', 'usdGbMonth', 'usdGbMonthMultiAz'] as const).map(f => (
                  <td key={f} className="px-4 py-2.5 text-end">
                    {p[f] == null ? (
                      <span className="text-foreground-muted">—</span>
                    ) : (
                      <UsdCell
                        value={p[f] as number}
                        editable={canWrite}
                        onSave={v => save({ code: p.code, [f.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`)]: v })}
                      />
                    )}
                  </td>
                ))}
                <td className="px-4 py-2.5 text-center">
                  <input type="checkbox" aria-label={t('pricing.server.offered')} checked={p.sellable} disabled={!canWrite} onChange={e => save({ code: p.code, sellable: e.target.checked })} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  )
}

function UsdCell({ value, editable, onSave }: { value: number; editable: boolean; onSave: (v: number) => void }) {
  const [v, setV] = useState(String(value))
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    setV(String(value))
  }
  if (!editable) return <span className="tabular-nums">${value}</span>
  const commit = () => {
    const n = Number(v)
    if (Number.isFinite(n) && n >= 0 && n !== value) onSave(n)
    else setV(String(value))
  }
  return (
    <input
      className={`${ctl} !w-28 text-end tabular-nums`}
      type="number"
      min="0"
      step="0.0001"
      value={v}
      onChange={e => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={e => e.key === 'Enter' && commit()}
    />
  )
}

function FeeCell({ value, editable, onSave }: { value: number; editable: boolean; onSave: (v: number) => void }) {
  const t = useTranslations('controller.console')
  const [v, setV] = useState(String(value))
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    setV(String(value))
  }
  if (!editable) return <span className="tabular-nums">{inr(value)}</span>
  const commit = () => {
    const n = Number(v)
    if (v.trim() !== '' && Number.isFinite(n) && n >= 0 && n !== value) onSave(n)
    else setV(String(value))
  }
  return (
    <input
      className={`${ctl} !w-28 text-end tabular-nums`}
      type="number"
      min="0"
      step="1"
      aria-label={t('pricing.server.planFeeLabel')}
      value={v}
      onChange={e => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={e => e.key === 'Enter' && commit()}
    />
  )
}

// Margins are fractions (0.2) in the API and percents (20) on screen.
const toPct = (m: number | null) => (m == null ? '' : String(Math.round(m * 1000) / 10))
const fromPct = (v: string) => (v.trim() === '' ? null : Number(v) / 100)

/**
 * The global default margin and each plan's two margins (own server, with RDS), each with the monthly price
 * of an example size at the typed (not yet saved) margin.
 */
function MarginsSection({ view, editable, save }: { view: View; editable: boolean; save: (json: unknown) => void }) {
  const t = useTranslations('controller.console')
  const draftsOf = (v: View) => Object.fromEntries(v.plans.map(p => [p.slug, { infra: toPct(p.infraMargin), rds: toPct(p.rdsMargin) }]))
  const [globalPct, setGlobalPct] = useState(toPct(view.settings.margin))
  const [drafts, setDrafts] = useState<Record<string, { infra: string; rds: string }>>(() => draftsOf(view))
  // Reset to a new view while rendering, not in an effect: an effect after mount overwrote an edit made before it ran.
  const [seen, setSeen] = useState(view)
  if (seen !== view) {
    setSeen(view)
    setGlobalPct(toPct(view.settings.margin))
    setDrafts(draftsOf(view))
  }

  const catalog: Catalog = { prices: view.prices, settings: { ...view.settings, margin: fromPct(globalPct) ?? view.settings.margin } }
  const priceOf = (spec: ComputeSpec, margins: { infraMargin?: number; rdsMargin?: number | null }, fee: number) => {
    try {
      return inr(monthlyTotal(quoteSpec(spec, catalog, margins), fee, catalog.settings.gstRate).total)
    } catch {
      return '—'
    }
  }
  const valid = (v: string, blankOk: boolean) => (v.trim() === '' ? blankOk : Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 300)
  const exampleOf = (p: PlanRow) => (p.minPreset ?? p.defaultPreset ?? 'small') as PresetKey
  const smallOnServer = presetSpec('small')

  return (
    <section data-card="" className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('pricing.server.margins')}</h2>
      <p className="mt-0.5 text-xs text-foreground-muted">
        {t('pricing.server.marginsHint')}
      </p>

      <div className="mt-4 grid grid-cols-1 gap-3 border-b border-border-default pb-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div className="min-w-0">
          <div className="text-sm text-foreground">{t('pricing.server.defaultMargin')}</div>
          <div className="text-xs text-foreground-muted">{t('pricing.server.defaultMarginHint')}</div>
        </div>
        <MarginField
          label={t('pricing.server.allPlans')}
          value={globalPct}
          editable={editable}
          invalid={!valid(globalPct, false)}
          onChange={setGlobalPct}
          onCommit={() => {
            const m = fromPct(globalPct)
            if (m == null || !valid(globalPct, false) || m > 3) return setGlobalPct(toPct(view.settings.margin))
            if (m !== view.settings.margin) save({ settings: { margin: m } })
          }}
          example={t('pricing.server.smallExample', { price: priceOf(smallOnServer, {}, 0) })}
        />
      </div>

      <div className="divide-y divide-border-default">
        {view.plans.map(p => {
          const d = drafts[p.slug] ?? { infra: toPct(p.infraMargin), rds: toPct(p.rdsMargin) }
          const set = (k: 'infra' | 'rds', v: string) => setDrafts({ ...drafts, [p.slug]: { ...d, [k]: v } })
          const margins = { infraMargin: fromPct(d.infra) ?? p.infraMargin, rdsMargin: valid(d.rds, true) ? fromPct(d.rds) : p.rdsMargin }
          const key = exampleOf(p)
          const label = sizeText(t, key, PRESETS[key]?.label ?? key)
          const onServer = presetSpec(key)
          const withRds = withDedicatedDb(presetSpec(key), key)
          return (
            <div key={p.slug} className="grid grid-cols-1 gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]">
              <div className="min-w-0">
                <div className="text-sm text-foreground">{p.name}</div>
                <div className="font-mono text-xs text-foreground-muted"><Ltr>{p.slug}</Ltr></div>
              </div>
              <MarginField
                label={t('pricing.server.ownServer')}
                value={d.infra}
                editable={editable}
                invalid={!valid(d.infra, false)}
                onChange={v => set('infra', v)}
                onCommit={() => {
                  const m = fromPct(d.infra)
                  if (m == null || !valid(d.infra, false)) return set('infra', toPct(p.infraMargin))
                  if (m !== p.infraMargin) save({ plan: p.slug, infraMargin: m })
                }}
                example={t('pricing.server.example', { label, price: priceOf(onServer, margins, p.monthlyPriceInr) })}
              />
              <MarginField
                label={t('pricing.server.withRds')}
                value={d.rds}
                placeholder={d.infra || '0'}
                editable={editable}
                invalid={!valid(d.rds, true)}
                onChange={v => set('rds', v)}
                onCommit={() => {
                  if (!valid(d.rds, true)) return set('rds', toPct(p.rdsMargin))
                  const m = fromPct(d.rds)
                  if (m !== p.rdsMargin) save({ plan: p.slug, rdsMargin: m })
                }}
                example={t('pricing.server.exampleRds', { label, price: priceOf(withRds, margins, p.monthlyPriceInr) })}
              />
            </div>
          )
        })}
      </div>
    </section>
  )
}

function MarginField(props: {
  label: string
  value: string
  placeholder?: string
  editable: boolean
  invalid: boolean
  example: string
  onChange: (v: string) => void
  onCommit: () => void
}) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-xs text-foreground-muted">{props.label}</span>
      <span className="flex items-center gap-2">
        {props.editable ? (
          <input
            className={`${ctl} !w-24 text-end tabular-nums ${props.invalid ? 'border-red-400' : ''}`}
            type="number"
            min="0"
            max="300"
            step="1"
            inputMode="decimal"
            placeholder={props.placeholder}
            aria-invalid={props.invalid}
            value={props.value}
            onChange={e => props.onChange(e.target.value)}
            onBlur={props.onCommit}
            onKeyDown={e => e.key === 'Enter' && props.onCommit()}
          />
        ) : (
          <span className="tabular-nums text-foreground">{props.value || props.placeholder || '0'}</span>
        )}
        <span className="text-sm text-foreground-muted">%</span>
      </span>
      <span className="mt-1 block break-words text-xs text-foreground-secondary">{props.example}</span>
    </label>
  )
}
