'use client'

import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { BadgeCheck, FilePlus2, History, Pencil, Trash2 } from 'lucide-react'
import { formatMoney } from '@jeffi/i18n'
import { localMonthly, ownPlanPrice, providerFor, type PlatformProvider, type ProposedSet } from '@jeffi/pricing'
import RowActions from '@/components/admin/RowActions'
import { Badge, TabAction, api, type Col } from '@/components/admin/kit/core'
import { CardTable } from '@/components/admin/kit/card-table'
import { ConfirmDialog } from '@/components/admin/kit/dialog'
import { useActionToast } from '@/components/admin/kit/toast'
import ClosableNote from '@/components/ui/ClosableNote'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { PLATFORM_CURRENCY, usePlatformMoney } from '@/hooks/usePlatformMoney'
import CountryBillingSettings, { type BillingSettingsView } from './CountryBillingSettings'
import CountryDraftDialog, { type DraftValues, type ItemTotals, type PlanTotals } from './CountryDraftDialog'

/** One version of a country's prices, as GET /api/admin/ecom/country-prices gives it. */
export type Version = DraftValues & { id: string; createdAt: string; updatedAt: string; confirmedAt: string | null; confirmedBy: string | null }
export type CountryPricesView = BillingSettingsView & {
  enabled: boolean
  providers: PlatformProvider[]
  countries: string[]
  proposal: { asOf: string; sets: ProposedSet[] }
  sets: Version[]
  stores: Record<string, number>
  plans: PlanTotals[]
  items: ItemTotals[]
}
type Row = { code: string; live: Version | null; draft: Version | null; older: Version[] }

const BASE = '/api/admin/ecom/country-prices'
const WRITE = 'ecom_billing:write'
const STALE_MS = 14 * 86_400_000

/** Console → Pricing → Countries: each country's prices in its own currency, the founder's confirmation, the history. */
export default function CountryPricesClient() {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  const toast = useActionToast()
  const rupees = usePlatformMoney()
  const canWrite = useCanWrite(WRITE)
  const [filling, setFilling] = useState(false)
  const [view, setView] = useState<CountryPricesView | null>(null)
  const [editing, setEditing] = useState<DraftValues | null>(null)
  const [confirming, setConfirming] = useState<Version | null>(null)
  const [typed, setTyped] = useState('')
  const [history, setHistory] = useState<string | null>(null)

  const load = () => api<CountryPricesView>(BASE).then(({ ok, data }) => ok && setView(data))
  useEffect(() => {
    load()
  }, [])

  if (!view) return <div className="h-40 animate-pulse rounded-lg bg-surface-secondary" aria-busy="true" />

  const name = (code: string) => new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code
  // A rate's date is a calendar day (noon UTC keeps it in every zone); a confirmation is a moment.
  const day = (iso: string) => new Date(iso.length > 10 ? iso : `${iso}T12:00:00Z`).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })
  const rows: Row[] = view.countries.map(code => {
    const mine = view.sets.filter(s => s.country === code)
    const confirmed = mine.filter(s => s.confirmedAt)
    return { code, live: confirmed[0] ?? null, draft: mine.find(s => !s.confirmedAt) ?? null, older: confirmed.slice(1) }
  })
  const missing = rows.filter(r => !r.live && !r.draft).length

  const describe = (v: Version) => (
    <span className="tabular-nums">
      {t('pricing.countries.version', { currency: v.currency, rate: String(v.rate), date: day(v.rateAsOf), factor: String(v.factor) })}
      <span className="text-foreground-muted"> · {t(`pricing.countries.rounding.${v.rounding}`)}</span>
      {Object.keys({ ...v.planPrices, ...v.itemPrices }).length > 0 && <span className="text-foreground-muted"> · {t('pricing.countries.ownPrices')}</span>}
    </span>
  )
  // An edit names the open draft it starts from (a draft saved since refuses it); from the prices in force, none.
  const startFrom = (r: Row): DraftValues => {
    const base = r.draft ?? r.live
    if (base) return { ...base, country: r.code, updatedAt: r.draft?.updatedAt ?? null }
    const p = view.proposal.sets.find(s => s.country === r.code)
    return p
      ? { ...p, rateAsOf: view.proposal.asOf, planPrices: {}, rateSource: null, note: null, updatedAt: null }
      : { country: r.code, currency: '', rate: 0, rateAsOf: '', factor: 1, rounding: 'whole', planPrices: {}, itemPrices: {}, rateSource: null, note: null, updatedAt: null }
  }
  // What the founder puts in force: the rate and factor, the own prices and one plan's price a month.
  const details = (v: Version) => {
    const money = (n: number) => formatMoney(n, { currency: v.currency, locale, fractionDigits: Number.isInteger(n) ? 0 : 2 })
    const planName = (slug: string) => view.plans.find(p => p.slug === slug)?.name ?? slug
    const own = [
      ...Object.entries(v.planPrices).flatMap(([slug, sizes]) => Object.entries(sizes).map(([size, n]) => `${planName(slug)} · ${size} ${money(n)}`)),
      ...Object.entries(v.itemPrices ?? {}).map(([id, n]) => `${t.has(`pricing.countries.item.${id}`) ? t(`pricing.countries.item.${id}`) : id} ${money(n)}`),
    ]
    const plan = view.plans.find(p => p.sizes.length)
    const size = plan?.sizes[0]
    return [
      t('pricing.countries.version', { currency: v.currency, rate: String(v.rate), date: day(v.rateAsOf), factor: String(v.factor) }),
      own.length ? t('pricing.countries.confirmOwn', { prices: own.join(', ') }) : t('pricing.countries.confirmNoOwn'),
      ...(plan && size
        ? [t('pricing.countries.confirmExample', { plan: `${plan.name} · ${size.size}`, india: rupees(size.monthInr), price: money(ownPlanPrice(v, plan.slug, size.size) ?? localMonthly(v, size.monthInr)) })]
        : []),
    ].join('\n')
  }
  const changed = () => {
    toast.error(t('pricing.countries.error.changed'))
    load()
  }
  const fill = async () => {
    setFilling(true)
    const { ok, data } = await api<{ made: number }>(`${BASE}/proposal`, { method: 'POST' })
    setFilling(false)
    if (!ok) return toast.error(t('pricing.countries.error.generic'))
    toast.success(t('pricing.countries.filled', { count: data.made }))
    load()
  }
  const discard = async (v: Version) => {
    const { ok } = await api(`${BASE}/${v.id}`, { method: 'DELETE' })
    if (!ok) return toast.error(t('pricing.countries.error.generic'))
    toast.success(t('pricing.countries.discarded'))
    load()
  }
  const confirm = async (yes: boolean) => {
    const v = confirming
    setConfirming(null)
    if (!yes || !v) return
    const { ok, data } = await api<{ error?: string }>(`${BASE}/${v.id}/confirm`, { method: 'POST', json: { confirm: typed, updatedAt: v.updatedAt } })
    if (!ok) {
      const code = data?.error ?? 'generic'
      if (code === 'changed') return changed()
      return toast.error(t.has(`pricing.countries.error.${code}`) ? t(`pricing.countries.error.${code}`) : t('pricing.countries.error.generic'))
    }
    toast.success(t('pricing.countries.confirmed', { country: name(v.country) }))
    load()
  }

  const cols: Col<Row>[] = [
    { key: 'country', label: t('pricing.countries.col.country'), render: r => <span className="font-medium">{name(r.code)}</span> },
    {
      key: 'live',
      label: t('pricing.countries.col.inForce'),
      wrap: true,
      render: r =>
        r.live ? (
          <span>
            {describe(r.live)}
            <span className="block text-xs text-foreground-muted">
              {t('pricing.countries.since', { date: day(r.live.confirmedAt!) })} · {t('pricing.countries.stores', { count: view.stores[r.live.id] ?? 0 })}
            </span>
          </span>
        ) : (
          <span className="text-foreground-muted">{t('pricing.countries.rupees')}</span>
        ),
    },
    {
      key: 'draft',
      label: t('pricing.countries.col.draft'),
      wrap: true,
      render: r =>
        r.draft ? (
          <span>
            {describe(r.draft)}
            {Date.now() - Date.parse(`${r.draft.rateAsOf}T00:00:00Z`) > STALE_MS && (
              <span className="block text-xs text-amber-600 dark:text-amber-400">{t('pricing.countries.stale')}</span>
            )}
          </span>
        ) : (
          <span className="text-foreground-muted">–</span>
        ),
    },
    {
      key: 'provider',
      label: t('pricing.countries.col.provider'),
      hideUnder: 'lg',
      render: r => {
        const currency = (r.draft ?? r.live)?.currency
        const p = currency ? providerFor(currency) : null
        return p ? t(`pricing.countries.provider.${p.id}`) : <span className="text-foreground-muted">{t('pricing.countries.provider.none')}</span>
      },
    },
    {
      key: 'actions',
      label: '',
      render: r => (
        <RowActions
          actions={[
            { key: 'edit', label: r.draft ? t('pricing.countries.editDraft') : t('pricing.countries.newDraft'), icon: Pencil, scope: WRITE, onSelect: () => setEditing(startFrom(r)) },
            { key: 'confirm', label: t('pricing.countries.confirm'), icon: BadgeCheck, variant: 'accent', scope: WRITE, hidden: !r.draft || !view.canDecide, onSelect: () => (setTyped(''), setConfirming(r.draft)) },
            {
              key: 'discard', label: t('pricing.countries.discard'), icon: Trash2, danger: true, scope: WRITE, hidden: !r.draft,
              confirm: { title: t('pricing.countries.discardTitle', { country: name(r.code) }), message: t('pricing.countries.discardMessage'), confirmLabel: t('pricing.countries.discard'), variant: 'danger' },
              onSelect: () => discard(r.draft!),
            },
            { key: 'history', label: t('pricing.countries.history'), icon: History, hidden: !r.older.length, onSelect: () => setHistory(history === r.code ? null : r.code) },
          ]}
        />
      ),
    },
  ]
  const shown = rows.find(r => r.code === history)

  return (
    <div className="space-y-4">
      {canWrite && missing > 0 && <TabAction onClick={fill} disabled={filling} icon={<FilePlus2 className="h-4 w-4" />} label={t('pricing.countries.fill')} />}
      <ClosableNote id="country-prices-intro" tone="muted" className="max-w-3xl">
        {t('pricing.countries.intro')}
      </ClosableNote>
      <div className="flex flex-wrap gap-2">
        <Badge tone={view.enabled ? 'green' : 'muted'}>{view.enabled ? t('pricing.countries.switchOn') : t('pricing.countries.switchOff')}</Badge>
        <Badge tone="muted">{t('pricing.countries.billed', { currencies: view.billed.join(', ') })}</Badge>
      </div>
      {view.billed.every(c => c === PLATFORM_CURRENCY) && <p className="text-xs text-foreground-muted">{t('pricing.countries.rupeesNote')}</p>}
      <CountryBillingSettings key={`${view.billed.join()}:${view.lut?.number ?? ''}:${Object.entries(view.luts ?? {}).join()}`} view={view} onSaved={load} />
      {/* A card per country on a phone. */}
      <CardTable rows={rows} cols={cols} rowKey={r => r.code} pageSize={20} />
      {shown && (
        <div className="rounded-lg border border-border-default p-3" data-testid="cp-history">
          <p className="mb-2 text-sm font-medium">{t('pricing.countries.historyOf', { country: name(shown.code) })}</p>
          <ul className="space-y-1 text-sm">
            {shown.older.map(v => (
              <li key={v.id}>
                {describe(v)}
                <span className="text-xs text-foreground-muted">
                  {' '}· {t('pricing.countries.since', { date: day(v.confirmedAt!) })} · {t('pricing.countries.stores', { count: view.stores[v.id] ?? 0 })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <CountryDraftDialog
        start={editing}
        plans={view.plans}
        items={view.items}
        onClose={() => setEditing(null)}
        onSaved={() => (setEditing(null), load())}
        onChanged={() => (setEditing(null), changed())}
      />
      <ConfirmDialog
        open={!!confirming}
        title={confirming ? t('pricing.countries.confirmTitle', { country: name(confirming.country) }) : ''}
        message={
          confirming
            ? `${details(confirming)}\n\n${t('pricing.countries.confirmMessage', { country: name(confirming.country), currency: confirming.currency, code: confirming.country })}`
            : ''
        }
        confirmLabel={t('pricing.countries.confirm')}
        input={{ value: typed, placeholder: confirming?.country, onChange: setTyped }}
        onClose={confirm}
      />
    </div>
  )
}
