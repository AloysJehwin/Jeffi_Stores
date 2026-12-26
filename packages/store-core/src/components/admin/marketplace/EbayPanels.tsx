'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { Kpi, Section, api } from '@/components/admin/channels/ui'
import { ConfirmDialog } from '@/components/admin/kit/dialog'
import { FormButton, FormField, MoneyInput, NumberInput } from '@/components/admin/kit/form'
import { useActionToast } from '@/components/admin/kit/toast'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

// eBay's own panels in the console: each site's price rule and typed rate (in the setup card), the price per option and
// site beside the rule's (listings), the refund with its question (returns), cancelling with a reason (orders) and the
// selling limit (overview). Changes need ebay:write.

const URL = '/api/admin/marketplaces/ebay/console'
const ENDINGS = ['none', '.00', '.95', '.99'] as const
const CANCEL = ['BUYER_REQUESTED', 'OUT_OF_STOCK', 'SHIPPING_ADDRESS_ISSUES', 'UNPAID_CONTRACT'] as const
const WITHHOLD = ['RETURNED_ITEM_DAMAGED', 'RETURNED_ITEM_USED', 'RETURNED_ITEM_MISSING_PARTS', 'OTHER'] as const
const num = (v: string) => (v.trim() === '' ? null : Number(v))

/** A sum grouped, with two decimals; its currency stands in the text beside it. */
function useFixed() {
  const f = useStoreFormatters()
  return (n: number) => f.number(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

interface SiteRow {
  site: string
  name: string
  currency: string
  rule: { percent: number; ending: (typeof ENDINGS)[number] }
  typedRate: { rate: number; on: string | null } | null
  rate: number | null
}

/** Per ticked site: the price rule and, for a currency other than the store's, the rate typed for days without one. */
export function EbaySitePricing() {
  const t = useTranslations('admin.marketing')
  const f = useStoreFormatters()
  const fixed = useFixed()
  const toast = useActionToast()
  const canWrite = useCanWrite('ebay')
  const [data, setData] = useState<{ storeCurrency: string; sites: SiteRow[] } | null>(null)
  const [draft, setDraft] = useState<Record<string, { percent: string; ending: string; rate: string }>>({})
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const r = await api<{ storeCurrency: string; sites: SiteRow[] }>(`${URL}?view=settings`)
    if (!r.ok) return
    setData(r.data)
    setDraft(Object.fromEntries(r.data.sites.map(s => [s.site, { percent: String(s.rule.percent), ending: s.rule.ending, rate: s.typedRate ? String(s.typedRate.rate) : '' }])))
  }, [])
  useEffect(() => {
    load()
  }, [load])

  const save = async (s: SiteRow) => {
    const d = draft[s.site]
    setBusy(s.site)
    const r = await api(URL, { method: 'POST', json: { action: 'site', site: s.site, percent: Number(d.percent) || 0, ending: d.ending, typedRate: s.currency === data?.storeCurrency ? undefined : num(d.rate) } })
    setBusy(null)
    if (!r.ok) return toast.error(r.data.error || t('marketplace.common.couldNotSave'))
    toast.success(t('marketplace.connect.ebay.pricing.saved'))
    load()
  }

  if (!data?.sites.length) return null
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium text-foreground">{t('marketplace.connect.ebay.pricing.title')}</p>
      <p className="text-xs text-foreground-muted">{t('marketplace.connect.ebay.pricing.hint')}</p>
      {data.sites.map(s => {
        const d = draft[s.site] ?? { percent: '0', ending: 'none', rate: '' }
        const foreign = s.currency !== data.storeCurrency
        return (
          <div key={s.site} className="space-y-2 rounded-lg border border-border-default p-3">
            <p className="text-xs font-medium text-foreground">
              {s.name} · {s.currency}
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <FormField label={t('marketplace.connect.ebay.pricing.percent')} htmlFor={`pct-${s.site}`}>
                <NumberInput id={`pct-${s.site}`} step="0.1" value={d.percent} disabled={!canWrite} onChange={e => setDraft(x => ({ ...x, [s.site]: { ...d, percent: e.target.value } }))} />
              </FormField>
              <AdminSelect
                label={t('marketplace.connect.ebay.pricing.ending')}
                value={d.ending}
                disabled={!canWrite}
                options={ENDINGS.map(e => ({ value: e, label: e === 'none' ? t('marketplace.connect.ebay.pricing.noRounding') : e }))}
                onChange={v => setDraft(x => ({ ...x, [s.site]: { ...d, ending: v } }))}
              />
              {foreign && (
                <FormField
                  label={t('marketplace.connect.ebay.pricing.typedRate', { currency: s.currency, store: data.storeCurrency })}
                  htmlFor={`rate-${s.site}`}
                  hint={s.typedRate?.on ? t('marketplace.connect.ebay.pricing.typedOn', { date: f.date(s.typedRate.on) }) : s.rate ? t('marketplace.connect.ebay.pricing.dailyRate', { rate: fixed(s.rate) }) : t('marketplace.connect.ebay.pricing.noRate')}
                >
                  <MoneyInput id={`rate-${s.site}`} value={d.rate} disabled={!canWrite} onChange={e => setDraft(x => ({ ...x, [s.site]: { ...d, rate: e.target.value } }))} />
                </FormField>
              )}
            </div>
            {canWrite && (
              <FormButton type="button" variant="secondary" pending={busy === s.site} onClick={() => save(s)}>
                {t('marketplace.connect.ebay.pricing.save')}
              </FormButton>
            )}
          </div>
        )
      })}
    </div>
  )
}

interface PriceRow {
  ourSku: string
  name: string
  rulePrice: number | null
  typedPrice: number | null
  why: string | null
}

/** Above the listings: each option's price on one site by its rule, beside a price typed for it. */
export function EbayListingPrices() {
  const t = useTranslations('admin.marketing')
  const fixed = useFixed()
  const toast = useActionToast()
  const canWrite = useCanWrite('ebay')
  const [sites, setSites] = useState<SiteRow[]>([])
  const [site, setSite] = useState('')
  const [data, setData] = useState<{ currency: string; rows: PriceRow[] } | null>(null)
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    api<{ sites: SiteRow[] }>(`${URL}?view=settings`).then(r => {
      if (!r.ok) return
      setSites(r.data.sites)
      setSite(s => s || r.data.sites[0]?.site || '')
    })
  }, [])
  const load = useCallback(async () => {
    if (!site) return
    const r = await api<{ currency: string; rows: PriceRow[] }>(`${URL}?view=prices&site=${encodeURIComponent(site)}`)
    if (!r.ok) return toast.error(r.data.error || t('marketplace.common.loadFailed'))
    setData(r.data)
    setTyped(Object.fromEntries(r.data.rows.map(x => [x.ourSku, x.typedPrice == null ? '' : String(x.typedPrice)])))
  }, [site, t, toast])
  useEffect(() => {
    load()
  }, [load])

  const save = async (row: PriceRow, price: number | null) => {
    setBusy(row.ourSku)
    const r = await api(URL, { method: 'POST', json: { action: 'price', site, ourSku: row.ourSku, price } })
    setBusy(null)
    if (!r.ok) return toast.error(r.data.error || t('marketplace.common.couldNotSave'))
    load()
  }

  if (!sites.length) return null
  return (
    <Section title={t('marketplace.connect.ebay.prices.title')}>
      <div className="space-y-3">
        <AdminSelect label={t('marketplace.connect.ebay.prices.site')} value={site} options={sites.map(s => ({ value: s.site, label: `${s.name} · ${s.currency}` }))} onChange={setSite} />
        {data && !data.rows.length && <p className="text-xs text-foreground-muted">{t('marketplace.connect.ebay.prices.none')}</p>}
        <ul className="divide-y divide-border-default">
          {data?.rows.map(row => (
            <li key={row.ourSku} className="grid grid-cols-1 items-end gap-2 py-2 sm:grid-cols-[1fr_auto_auto]">
              <div className="min-w-0 text-xs">
                <p className="truncate text-foreground">{row.name}</p>
                <p className="text-foreground-muted">
                  {row.rulePrice != null ? t('marketplace.connect.ebay.prices.byRule', { price: fixed(row.rulePrice), currency: data.currency }) : row.why}
                </p>
              </div>
              <FormField label={t('marketplace.connect.ebay.prices.typed', { currency: data.currency })} htmlFor={`typed-${row.ourSku}`}>
                <MoneyInput id={`typed-${row.ourSku}`} value={typed[row.ourSku] ?? ''} disabled={!canWrite} onChange={e => setTyped(x => ({ ...x, [row.ourSku]: e.target.value }))} />
              </FormField>
              {canWrite && (
                <div className="flex gap-2">
                  <FormButton type="button" variant="secondary" pending={busy === row.ourSku} onClick={() => save(row, num(typed[row.ourSku] ?? ''))}>
                    {t('marketplace.connect.ebay.prices.save')}
                  </FormButton>
                  {row.typedPrice != null && (
                    <FormButton type="button" variant="secondary" disabled={busy === row.ourSku} onClick={() => save(row, null)}>
                      {t('marketplace.connect.ebay.prices.useRule')}
                    </FormButton>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Section>
  )
}

interface Quote {
  quote: { currency: string; amount: number; withheld: number }
  store: { amount: number; currency: string } | null
}

/** Above the returns: a refund is sent only after the question that names its sum, in the buyer's currency and the store's. */
export function EbayRefunds() {
  const t = useTranslations('admin.marketing')
  const fixed = useFixed()
  const toast = useActionToast()
  const canWrite = useCanWrite('ebay_orders')
  const [rows, setRows] = useState<{ returnId: string; orderNumber: string | null; status: string }[] | null>(null)
  const [returnId, setReturnId] = useState('')
  const [withhold, setWithhold] = useState('0')
  const [reason, setReason] = useState<string>('OTHER')
  const [asked, setAsked] = useState<Quote | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api<{ rows: NonNullable<typeof rows> }>(`${URL}?view=returns`).then(r => setRows(r.ok ? r.data.rows : []))
  }, [])

  const pct = Math.min(100, Math.max(0, Math.round(Number(withhold) || 0)))
  const ask = async () => {
    setBusy(true)
    const r = await api<Quote>(`${URL}?view=refund&returnId=${encodeURIComponent(returnId)}&withhold=${pct}`)
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error || t('marketplace.common.requestFailed'))
    setAsked(r.data)
  }
  const send = async (yes: boolean) => {
    const q = asked
    setAsked(null)
    if (!yes || !q) return
    setBusy(true)
    const r = await api(URL, { method: 'POST', json: { action: 'refund', returnId, confirmedAmount: q.quote.amount, withholdPercent: pct, ...(pct > 0 ? { reason } : {}) } })
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error || t('marketplace.common.requestFailed'))
    toast.success(t('marketplace.connect.ebay.refund.sent'))
  }

  if (!canWrite || !rows?.length) return null
  return (
    <Section title={t('marketplace.connect.ebay.refund.title')}>
      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-3">
        <AdminSelect
          label={t('marketplace.connect.ebay.refund.return')}
          value={returnId}
          placeholder={t('marketplace.connect.ebay.refund.choose')}
          options={rows.map(r => ({ value: r.returnId, label: `${r.returnId}${r.orderNumber ? ` · ${r.orderNumber}` : ''}` }))}
          onChange={setReturnId}
        />
        <FormField label={t('marketplace.connect.ebay.refund.withhold')} htmlFor="ebay-withhold">
          <NumberInput id="ebay-withhold" min={0} max={100} step={1} value={withhold} onChange={e => setWithhold(e.target.value)} />
        </FormField>
        {pct > 0 && (
          <AdminSelect label={t('marketplace.connect.ebay.refund.why')} value={reason} options={WITHHOLD.map(w => ({ value: w, label: t(`marketplace.connect.ebay.refund.reasons.${w}`) }))} onChange={setReason} />
        )}
      </div>
      <div className="mt-3">
        <FormButton type="button" pending={busy} disabled={!returnId} onClick={ask}>
          {t('marketplace.connect.ebay.refund.ask')}
        </FormButton>
      </div>
      <ConfirmDialog
        open={!!asked}
        title={t('marketplace.connect.ebay.refund.confirmTitle')}
        message={
          asked
            ? asked.store
              ? t('marketplace.connect.ebay.refund.confirm', { amount: fixed(asked.quote.amount), currency: asked.quote.currency, store: fixed(asked.store.amount), storeCurrency: asked.store.currency })
              : t('marketplace.connect.ebay.refund.confirmNoRate', { amount: fixed(asked.quote.amount), currency: asked.quote.currency })
            : ''
        }
        confirmLabel={t('marketplace.connect.ebay.refund.send')}
        variant="danger"
        onClose={send}
      />
    </Section>
  )
}

/** Above the orders: an eBay order not yet sent is cancelled with eBay's reason, never rejected. */
export function EbayCancel() {
  const t = useTranslations('admin.marketing')
  const toast = useActionToast()
  const canWrite = useCanWrite('ebay_orders')
  const [rows, setRows] = useState<{ externalOrderId: string; orderNumber: string | null }[] | null>(null)
  const [order, setOrder] = useState('')
  const [reason, setReason] = useState('')
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => api<{ rows: NonNullable<typeof rows> }>(`${URL}?view=orders`).then(r => setRows(r.ok ? r.data.rows : [])), [])
  useEffect(() => {
    load()
  }, [load])

  const cancel = async (yes: boolean) => {
    setAsking(false)
    if (!yes) return
    setBusy(true)
    const r = await api(URL, { method: 'POST', json: { action: 'cancel', externalOrderId: order, reason } })
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error || t('marketplace.common.requestFailed'))
    toast.success(t('marketplace.connect.ebay.cancel.done'))
    setOrder('')
    load()
  }

  if (!canWrite || !rows?.length) return null
  return (
    <Section title={t('marketplace.connect.ebay.cancel.title')}>
      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-3">
        <AdminSelect
          label={t('marketplace.connect.ebay.cancel.order')}
          value={order}
          placeholder={t('marketplace.connect.ebay.cancel.choose')}
          options={rows.map(r => ({ value: r.externalOrderId, label: r.orderNumber ? `${r.orderNumber} · ${r.externalOrderId}` : r.externalOrderId }))}
          onChange={setOrder}
        />
        <AdminSelect
          label={t('marketplace.connect.ebay.cancel.reason')}
          value={reason}
          placeholder={t('marketplace.connect.ebay.cancel.chooseReason')}
          options={CANCEL.map(c => ({ value: c, label: t(`marketplace.connect.ebay.cancel.reasons.${c}`) }))}
          onChange={setReason}
        />
        <FormButton type="button" variant="secondary" pending={busy} disabled={!order || !reason} onClick={() => setAsking(true)}>
          {t('marketplace.connect.ebay.cancel.button')}
        </FormButton>
      </div>
      {reason === 'OUT_OF_STOCK' && <p className="mt-2 text-xs text-foreground-muted">{t('marketplace.connect.ebay.cancel.outOfStock')}</p>}
      <ConfirmDialog open={asking} message={t('marketplace.connect.ebay.cancel.confirm')} confirmLabel={t('marketplace.connect.ebay.cancel.button')} variant="danger" onClose={cancel} />
    </Section>
  )
}

interface LimitView {
  limit: { quantity: number | null; amount: number | null; currency: string | null } | null
  used: { quantity: number; amount: number } | null
  left: { quantity: number | null; amount: number | null; reached: boolean } | null
}

/** On the overview: eBay's monthly selling limit and what is left of it. */
export function EbayLimit() {
  const t = useTranslations('admin.marketing')
  const fixed = useFixed()
  const [v, setV] = useState<LimitView | null>(null)
  useEffect(() => {
    api<LimitView>(`${URL}?view=limit`).then(r => setV(r.ok ? r.data : null))
  }, [])
  if (!v) return null
  return (
    <Section title={t('marketplace.connect.ebay.limit.title')}>
      {!v.limit ? (
        <p className="text-xs text-foreground-muted">{t('marketplace.connect.ebay.limit.none')}</p>
      ) : (
        <WidgetArea area="marketplace.ebay.limit.kpis">
          {v.limit.quantity != null && (
            <Kpi label={t('marketplace.connect.ebay.limit.items')} value={String(v.left?.quantity ?? 0)} sub={t('marketplace.connect.ebay.limit.ofItems', { count: v.limit.quantity })} />
          )}
          {v.limit.amount != null && (
            <Kpi
              label={t('marketplace.connect.ebay.limit.value', { currency: v.limit.currency ?? '' })}
              value={fixed(v.left?.amount ?? 0)}
              sub={t('marketplace.connect.ebay.limit.ofValue', { amount: fixed(v.limit.amount), currency: v.limit.currency ?? '' })}
            />
          )}
        </WidgetArea>
      )}
      {v.left?.reached && <p className="mt-2 text-xs text-foreground-muted">{t('marketplace.connect.ebay.limit.reached')}</p>}
    </Section>
  )
}
