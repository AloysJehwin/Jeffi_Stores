'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { codeLabel } from '@/lib/i18n/code-label'
import { Check, Trash2 } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import IconButton from '@/components/ui/IconButton'
import { ap } from '@/lib/shared/admin-path'
import PreviewApply from '@/components/admin/channels/PreviewApply'
import { TrendChart, type SeriesDef } from '@/components/admin/kit/charts'
import { ErrorState } from '@/components/admin/kit/states'
import { useActionToast } from '@/components/admin/kit/toast'
import { ExportButton } from '@/components/admin/export/ExportButton'
import ChannelOrders from '@/components/admin/marketplace/ChannelOrders'
import { Badge, Empty, Kpi, Section, api, btnPrimary, count, inputCls, money, pct, when } from '@/components/admin/channels/ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import AdminSelect from '@/components/admin/AdminSelect'
import { AmazonOrdersLoading } from './skeletons'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import Ltr from '@/components/ui/Ltr'

const PRICE = '/api/admin/amazon/console/price'
const useCanPrice = () => useCanWrite('amazon_pricing')

type T = ReturnType<typeof useTranslations>

// i18n-keys: admin.marketing.amazon.runStatus.*
const runStatus = (t: T, s: string) => (t.has(`amazon.runStatus.${s}`) ? t(`amazon.runStatus.${s}`) : s)

export function OverviewView({ d }: { d: any }) {
  const t = useTranslations('admin.marketing')
  if (!d) return null
  const winRate = d.buybox.priced ? d.buybox.ours / d.buybox.priced : null
  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="amazon.kpis">
        <Kpi label={t('amazon.overview.listings')} value={count(d.listings.total)} sub={t('amazon.overview.buyable', { count: count(d.listings.approved) })} />
        <Kpi label={t('amazon.overview.suppressed')} value={count(d.listings.suppressed)} highlight={d.listings.suppressed > 0} />
        <Kpi label={t('amazon.overview.buyboxWon')} value={pct(winRate, 0)} sub={t('amazon.overview.pricedSkus', { won: count(d.buybox.ours), priced: count(d.buybox.priced) })} highlight />
        <Kpi label={t('amazon.overview.buyboxLost')} value={count(d.buybox.lost)} />
        <Kpi label={t('amazon.overview.avgMargin')} value={money(d.margin.average)} sub={t('amazon.overview.skusWithCost', { count: count(d.margin.known) })} />
        <Kpi label={t('amazon.overview.sellingAtLoss')} value={count(d.margin.negative)} highlight={d.margin.negative > 0} />
      </WidgetArea>
      <div className="grid grid-cols-1 gap-5 max-md:gap-4 md:grid-cols-2">
        <Section title={t('amazon.overview.lastPushTitle')}>
          {d.lastPush ? (
            <p className="text-sm">
              <Badge tone={d.lastPush.status === 'success' ? 'green' : d.lastPush.status === 'running' ? 'amber' : 'red'}>{runStatus(t, d.lastPush.status)}</Badge>{' '}
              <span className="text-foreground-muted text-xs">
                {t('amazon.overview.pushedAt', { count: count(d.lastPush.synced), time: when(d.lastPush.finished_at ?? d.lastPush.started_at) })}
              </span>
            </p>
          ) : (
            <Empty msg={t('amazon.overview.noPush')} />
          )}
        </Section>
        <Section title={t('amazon.overview.buyboxDataTitle')}>
          <p className="text-xs text-foreground-muted">{t('amazon.overview.refreshedNote', { time: when(d.buybox.refreshedAt) })}</p>
        </Section>
      </div>
    </div>
  )
}

export function SuppressedView({ d }: { d: any }) {
  const t = useTranslations('admin.marketing')
  return (
    <Section title={t('amazon.suppressed.title')}>
      <p className="text-xs text-foreground-muted mb-3">{t('amazon.suppressed.note')}</p>
      <Table
        rows={d?.rows ?? []}
        rowKey={(r: any) => r.sku}
        empty={t('amazon.suppressed.empty')}
        cols={[
          { key: 'sku', label: t('amazon.cols.sku'), render: (r: any) => <span className="font-mono text-xs"><Ltr>{r.sku}</Ltr></span> },
          { key: 'title', wrap: true, label: t('amazon.cols.title'), render: (r: any) => r.title ?? '-' },
          { key: 'state', label: t('amazon.cols.amazonState'), render: (r: any) => (r.statuses ?? []).join(', ') || t('amazon.suppressed.none') },
          {
            key: 'issues',
            label: t('amazon.cols.issues'),
            render: (r: any) => (
              <ul className="max-w-md space-y-0.5 whitespace-normal text-xs md:min-w-[16rem]">
                {(r.issues ?? []).slice(0, 4).map((i: any, n: number) => (
                  <li key={n}>
                    <Badge tone={String(i.severity).toUpperCase() === 'ERROR' ? 'red' : 'amber'}>{codeLabel(t, 'amazon.severity', i.severity)}</Badge> {i.message}
                  </li>
                ))}
              </ul>
            ),
          },
        ]}
      />
    </Section>
  )
}

export function BuyboxView({ d, onChanged }: { d: any; onChanged: () => void }) {
  const t = useTranslations('admin.marketing')
  const canPrice = useCanPrice()
  const [pending, setPending] = useState<Record<string, unknown> | null>(null)
  return (
    <Section title={t('amazon.buybox.title')}>
      <Table
        rows={d?.rows ?? []}
        rowKey={(r: any) => r.sku}
        empty={t('amazon.buybox.empty')}
        cols={[
          { key: 'title', wrap: true, label: t('amazon.cols.product'), render: (r: any) => r.title ?? r.sku },
          {
            key: 'bb',
            label: t('amazon.cols.buybox'),
            render: (r: any) => (r.buyboxIsOurs ? <Badge tone="green">{t('amazon.buybox.yours')}</Badge> : r.buyboxIsOurs === false ? <Badge tone="red">{t('amazon.buybox.lost')}</Badge> : <Badge>-</Badge>),
            sort: (r: any) => (r.buyboxIsOurs ? 1 : 0),
          },
          { key: 'ours', label: t('amazon.cols.yourPrice'), num: true, render: (r: any) => money(r.ourPrice, 2), sort: (r: any) => r.ourPrice ?? 0 },
          { key: 'bbp', label: t('amazon.cols.buyboxPrice'), num: true, render: (r: any) => money(r.buyboxPrice, 2), sort: (r: any) => r.buyboxPrice ?? 0 },
          { key: 'low', label: t('amazon.cols.lowest'), num: true, render: (r: any) => money(r.lowestPrice, 2) },
          { key: 'n', label: t('amazon.cols.offers'), num: true, render: (r: any) => r.offerCount, sort: (r: any) => r.offerCount },
          {
            key: 'margin',
            label: t('amazon.cols.marginNowAtBuybox'),
            num: true,
            render: (r: any) => (
              <span className={r.marginAtBuybox != null && r.marginAtBuybox < 0 ? 'text-red-500' : ''}>
                {money(r.marginNow)} / {money(r.marginAtBuybox)}
              </span>
            ),
          },
          ...(canPrice
            ? [
                {
                  key: 'act',
                  label: '',
                  render: (r: any) =>
                    r.buyboxIsOurs === false && r.buyboxPrice ? (
                      <button type="button" className="text-xs text-accent-500 underline" onClick={() => setPending({ sku: r.sku, price: r.buyboxPrice })}>
                        {t('amazon.buybox.match')}
                      </button>
                    ) : null,
                },
              ]
            : []),
        ]}
      />
      {pending && <PreviewApply writeScope="amazon_pricing:write" endpoint={PRICE} payload={pending} applyLabel={t('amazon.buybox.changePrice')} onClose={() => setPending(null)} onDone={onChanged} />}
    </Section>
  )
}

export function FeesView({ d }: { d: any }) {
  const t = useTranslations('admin.marketing')
  return (
    <Section title={t('amazon.fees.title')}>
      <p className="text-xs text-foreground-muted mb-3">{t('amazon.fees.note')}</p>
      <Table
        rows={d?.rows ?? []}
        rowKey={(r: any) => r.sku}
        empty={t('amazon.fees.empty')}
        cols={[
          { key: 'title', wrap: true, label: t('amazon.cols.product'), render: (r: any) => r.title ?? r.sku },
          { key: 'price', label: t('amazon.cols.price'), num: true, render: (r: any) => money(r.price, 2), sort: (r: any) => r.price },
          { key: 'ref', label: t('amazon.cols.referral'), num: true, render: (r: any) => money(r.referral, 2) },
          { key: 'close', label: t('amazon.cols.closing'), num: true, render: (r: any) => money(r.closing, 2) },
          { key: 'ful', label: t('amazon.cols.shippingFba'), num: true, render: (r: any) => money(r.fulfillment, 2) },
          { key: 'fees', label: t('amazon.cols.fees'), num: true, render: (r: any) => money(r.fees, 2), sort: (r: any) => r.fees },
          { key: 'gst', label: t('amazon.cols.gstOnFees'), num: true, render: (r: any) => money(r.gstOnFees, 2) },
          { key: 'cost', label: t('amazon.cols.cost'), num: true, render: (r: any) => money(r.cost, 2) },
          {
            key: 'margin',
            label: t('amazon.cols.margin'),
            num: true,
            render: (r: any) => (r.margin == null ? <span className="text-xs text-foreground-muted">{t('amazon.fees.noCost')}</span> : <span className={r.margin < 0 ? 'text-red-500 font-medium' : ''}>{money(r.margin, 2)} ({pct(r.marginPct, 0)})</span>),
            sort: (r: any) => r.margin ?? -1e9,
          },
        ]}
      />
    </Section>
  )
}

// i18n-keys: admin.marketing.amazon.strategy.*
const STRATEGY: Record<string, string> = { match_buybox: 'matchBuybox', beat_buybox: 'beatBuybox', hold: 'hold' }

export function RepricerView({ d, onChanged }: { d: any; onChanged: () => void }) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const strategyLabel = (s: string) => (STRATEGY[s] ? t(`amazon.strategy.${STRATEGY[s]}`) : s)
  const canPrice = useCanPrice()
  const [pending, setPending] = useState<Record<string, unknown> | null>(null)
  const [form, setForm] = useState({ sku: '', strategy: 'match_buybox', beatBy: '1', minPrice: '', maxPrice: '', minMarginPct: '5', autoApply: false })
  const toast = useActionToast()
  const confirm = useConfirm()
  const removeRule = async ({ id, sku }: { id: string; sku: string | null }) => {
    const message = sku ? t('amazon.repricer.removeSku', { sku }) : t('amazon.repricer.removeDefault')
    if (!(await confirm({ title: t('amazon.repricer.removeTitle'), message, confirmLabel: tc('actions.remove'), variant: 'danger' }))) return
    await api(`/api/admin/amazon/console/rules?id=${id}`, { method: 'DELETE' })
    onChanged()
  }
  const saveRule = async () => {
    const r = await api('/api/admin/amazon/console/rules', {
      method: 'PUT',
      json: {
        sku: form.sku.trim() || null,
        strategy: form.strategy,
        beatBy: Number(form.beatBy || 0),
        minPrice: form.minPrice ? Number(form.minPrice) : null,
        maxPrice: form.maxPrice ? Number(form.maxPrice) : null,
        minMarginPct: Number(form.minMarginPct || 0),
        autoApply: form.autoApply,
      },
    })
    if (r.ok) onChanged()
    else toast.error(r.data.problems?.[0] || r.data.error || t('amazon.repricer.saveFailed'))
  }
  return (
    <div className="space-y-5 max-md:space-y-4">
      <Section title={t('amazon.repricer.suggestedTitle')}>
        <p className="text-xs text-foreground-muted mb-3">{t('amazon.repricer.suggestedNote')}</p>
        <Table
          rows={d?.proposals ?? []}
          rowKey={(r: any) => r.sku}
          empty={t('amazon.repricer.suggestedEmpty')}
          cols={[
            { key: 'title', wrap: true, label: t('amazon.cols.product'), render: (r: any) => r.title ?? r.sku },
            { key: 'cur', label: t('amazon.cols.now'), num: true, render: (r: any) => money(r.current, 2) },
            { key: 'to', label: t('amazon.cols.suggested'), num: true, render: (r: any) => money(r.target, 2) },
            { key: 'floor', label: t('amazon.cols.floor'), num: true, render: (r: any) => money(r.floor, 2) },
            { key: 'why', wrap: true, label: t('amazon.cols.why'), render: (r: any) => <span className="text-xs">{r.reason}</span> },
            { key: 'auto', label: t('amazon.cols.auto'), render: (r: any) => (r.autoApply ? <Badge tone="blue">{t('amazon.repricer.autoBadge')}</Badge> : null) },
            ...(canPrice
              ? [
                  {
                    key: 'act',
                    label: '',
                    render: (r: any) => (
                      <IconButton size="sm" variant="accent" icon={Check} label={t('amazon.repricer.apply')} onClick={() => setPending({ sku: r.sku, price: r.target })} />
                    ),
                  },
                ]
              : []),
          ]}
        />
      </Section>
      <Section title={t('amazon.repricer.rulesTitle')}>
        <Table
          rows={d?.rules ?? []}
          rowKey={(r: any) => r.id}
          empty={t('amazon.repricer.rulesEmpty')}
          cols={[
            { key: 'sku', label: t('amazon.cols.sku'), render: (r: any) => r.sku ?? <Badge tone="blue">{t('amazon.repricer.allSkus')}</Badge> },
            { key: 'strategy', label: t('amazon.cols.strategy'), render: (r: any) => (r.strategy === 'beat_buybox' ? t('amazon.repricer.beatBuyboxBy', { amount: String(r.beatBy) }) : strategyLabel(r.strategy)) },
            { key: 'min', label: t('amazon.cols.min'), num: true, render: (r: any) => money(r.minPrice, 2) },
            { key: 'max', label: t('amazon.cols.max'), num: true, render: (r: any) => money(r.maxPrice, 2) },
            { key: 'margin', label: t('amazon.cols.minMargin'), num: true, render: (r: any) => `${r.minMarginPct}%` },
            { key: 'auto', label: t('amazon.cols.applies'), render: (r: any) => (r.autoApply ? t('amazon.repricer.appliesAuto') : t('amazon.repricer.appliesManual')) },
            ...(canPrice
              ? [
                  {
                    key: 'del',
                    label: '',
                    render: (r: any) => (
                      <span className="flex justify-end">
                        <IconButton
                          icon={Trash2}
                          label={t('amazon.repricer.removeRule')}
                          variant="danger"
                          size="sm"
                          onClick={() => removeRule(r)}
                        />
                      </span>
                    ),
                  },
                ]
              : []),
          ]}
        />
        {canPrice && (
          <div className="grid gap-2 grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-7 items-end mt-4 rounded-lg border border-border-default p-3">
            <label className="text-xs text-foreground-muted">
              <span className="block">{t('amazon.repricer.formSku')}</span>
              <input className={inputCls} value={form.sku} onChange={e => setForm(f => ({ ...f, sku: e.target.value }))} />
            </label>
            <label className="text-xs text-foreground-muted">
              <span className="block">{t('amazon.cols.strategy')}</span>
              <AdminSelect md
                className="w-full"
                value={form.strategy}
                onChange={v => setForm(f => ({ ...f, strategy: v }))}
                options={Object.keys(STRATEGY).map(k => ({ value: k, label: strategyLabel(k) }))}
                ariaLabel={t('amazon.cols.strategy')}
              />
            </label>
            <label className="text-xs text-foreground-muted">
              <span className="block">{t('amazon.repricer.formBeatBy')}</span>
              <input className={inputCls} type="number" min={0} value={form.beatBy} disabled={form.strategy !== 'beat_buybox'} onChange={e => setForm(f => ({ ...f, beatBy: e.target.value }))} />
            </label>
            <label className="text-xs text-foreground-muted">
              <span className="block">{t('amazon.repricer.formMinPrice')}</span>
              <input className={inputCls} type="number" min={0} value={form.minPrice} onChange={e => setForm(f => ({ ...f, minPrice: e.target.value }))} />
            </label>
            <label className="text-xs text-foreground-muted">
              <span className="block">{t('amazon.repricer.formMaxPrice')}</span>
              <input className={inputCls} type="number" min={0} value={form.maxPrice} onChange={e => setForm(f => ({ ...f, maxPrice: e.target.value }))} />
            </label>
            <label className="text-xs text-foreground-muted">
              <span className="block">{t('amazon.repricer.formMinMargin')}</span>
              <input className={inputCls} type="number" min={0} max={90} value={form.minMarginPct} onChange={e => setForm(f => ({ ...f, minMarginPct: e.target.value }))} />
            </label>
            <label className="flex h-control items-center gap-1 text-xs">
              <input type="checkbox" checked={form.autoApply} onChange={e => setForm(f => ({ ...f, autoApply: e.target.checked }))} /> {t('amazon.repricer.formAutoApply')}
            </label>
            <div className="col-span-full flex justify-end">
              <button type="button" className={btnPrimary} onClick={saveRule}>
                {t('amazon.repricer.saveRule')}
              </button>
            </div>
          </div>
        )}
      </Section>
      {pending && <PreviewApply writeScope="amazon_pricing:write" endpoint={PRICE} payload={pending} applyLabel={t('amazon.buybox.changePrice')} onClose={() => setPending(null)} onDone={onChanged} />}
    </div>
  )
}

const STOCK_TONE: Record<string, 'green' | 'amber' | 'red' | 'muted' | 'blue'> = { deducted: 'green', restored: 'blue', short: 'red', unmatched: 'amber', none: 'muted' }

export function OrdersStockView({ onChanged }: { onChanged: () => void }) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  // i18n-keys: admin.marketing.amazon.stockState.*
  const stockState = (s: string) => (t.has(`amazon.stockState.${s}`) ? t(`amazon.stockState.${s}`) : s)
  const canWrite = useCanWrite('amazon_orders')
  const [d, setD] = useState<any>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const toast = useActionToast()
  const [form, setForm] = useState<{ importOrders: boolean; pushStock: boolean; buffer: number } | null>(null)
  const load = async () => {
    const r = await api('/api/admin/amazon/orders')
    if (r.ok) {
      setD(r.data)
      setForm({ importOrders: r.data.orders.enabled, pushStock: r.data.stock.settings.enabled, buffer: r.data.stock.settings.buffer })
    } else setNotice(r.data.error || t('amazon.orders.loadFailed'))
  }
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const run = async (key: string, url: string, method = 'POST', json?: unknown) => {
    setBusy(key)
    const r = await api(url, { method, json })
    setBusy(null)
    const done = r.data.status ? t('amazon.orders.done', { status: runStatus(t, r.data.status) }) : t('amazon.orders.saved')
    toast.result({ ok: r.ok, text: r.ok ? done : r.data.error || r.data.problems?.[0] || tc('status.failed') })
    await load()
    onChanged()
  }
  if (!d || !form) return notice ? <ErrorState body={notice} /> : <AmazonOrdersLoading />
  const s = d.orders.summary ?? {}
  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="amazon.kpis_2">
        <Kpi label={t('amazon.orders.kpiOrders')} value={count(Number(s.orders_30d ?? 0))} />
        <Kpi label={t('amazon.orders.kpiSales')} value={money(Number(s.revenue_30d ?? 0))} highlight />
        <Kpi label={t('amazon.orders.kpiAttention')} value={count(Number(s.needs_attention ?? 0))} sub={t('amazon.orders.attentionSub')} />
      </WidgetArea>
      <Section title={t('amazon.orders.settingsTitle')}>
        <div className="space-y-2 text-sm">
          <label className="flex items-start gap-2">
            <input type="checkbox" disabled={!canWrite} checked={form.importOrders} onChange={e => setForm(f => ({ ...f!, importOrders: e.target.checked }))} />
            <span>{t('amazon.orders.importHelp')}</span>
          </label>
          <label className="flex items-start gap-2">
            <input type="checkbox" disabled={!canWrite} checked={form.pushStock} onChange={e => setForm(f => ({ ...f!, pushStock: e.target.checked }))} />
            <span>{t('amazon.orders.stockHelp')}</span>
          </label>
          <label className="block">
            <span className="block text-xs text-foreground-muted">{t('amazon.orders.buffer')}</span>
            <input className={`${inputCls} !w-24`} type="number" min={0} max={1000} disabled={!canWrite} value={form.buffer} onChange={e => setForm(f => ({ ...f!, buffer: Number(e.target.value) }))} />
            <span className="block text-xs text-foreground-muted">{t('amazon.orders.bufferHelp')}</span>
          </label>
          {d.stock.pushDisabled && <p className="text-xs text-amber-600">{t('amazon.orders.pushDisabled')}</p>}
          {canWrite && (
            <div className="flex flex-wrap gap-2 pt-2">
              <button type="button" className={btnPrimary} disabled={busy === 'save'} onClick={() => run('save', '/api/admin/amazon/orders-settings', 'PUT', form)}>
                {t('amazon.orders.saveSettings')}
              </button>
              <button type="button" className={btnPrimary} disabled={busy === 'import' || !d.orders.enabled} onClick={() => run('import', '/api/admin/amazon/orders/import')}>
                {t('amazon.orders.importNow')}
              </button>
              <button type="button" className={btnPrimary} disabled={busy === 'push' || !(d.stock.on ?? d.stock.settings.enabled)} onClick={() => run('push', '/api/admin/amazon/stock/push')}>
                {t('amazon.orders.pushNow')}
              </button>
            </div>
          )}
        </div>
      </Section>
      <Section title={t('amazon.orders.fulfilTitle')}>
        <ChannelOrders channel="amazon" base="/api/admin/orders/marketplace" />
      </Section>
      <Section title={t('amazon.orders.ordersTitle')} action={<ExportButton exportKey="amazon.orders" />}>
        <Table
          rows={d.orders.rows}
          rowKey={(r: any) => r.amazon_order_id}
          empty={t('amazon.orders.ordersEmpty')}
          cols={[
            { key: 'when', label: t('amazon.cols.placed'), render: (r: any) => <span className="whitespace-nowrap">{when(r.purchase_date)}</span>, sort: (r: any) => r.purchase_date ?? '' },
            { key: 'id', label: t('amazon.cols.amazonOrder'), render: (r: any) => <span className="font-mono text-xs">{r.amazon_order_id}</span> },
            { key: 'ours', label: t('amazon.cols.ourOrder'), render: (r: any) => (r.order_id ? <a className="text-xs underline" href={ap(`/admin/orders/${r.order_id}`)}><Ltr>{r.order_number}</Ltr></a> : '-') },
            { key: 'status', label: t('amazon.cols.amazonStatus'), render: (r: any) => r.status },
            {
              key: 'ch',
              label: t('amazon.cols.fulfilledBy'),
              // i18n-ignore
              render: (r: any) => (r.fulfillment_channel === 'AFN' ? <Badge tone="blue">Amazon</Badge> : <Badge>{t('amazon.orders.you')}</Badge>),
            },
            { key: 'total', label: t('amazon.cols.total'), num: true, render: (r: any) => money(Number(r.order_total ?? 0), 2) },
            {
              key: 'items',
              wrap: true,
              label: t('amazon.cols.items'),
              render: (r: any) => (
                <span className="text-xs">
                  {(r.items ?? []).map((i: any) => `${i.qty} x ${i.sku ?? i.title}${i.matched ? '' : ` ${t('amazon.orders.noMatch')}`}`).join(', ')}
                </span>
              ),
            },
            {
              key: 'stock',
              label: t('amazon.cols.stock'),
              render: (r: any) => (
                <span title={r.stock_note ?? undefined}>
                  <Badge tone={STOCK_TONE[r.stock_state] ?? 'muted'}>{stockState(r.stock_state)}</Badge>
                </span>
              ),
            },
          ]}
        />
      </Section>
      <Section title={t('amazon.orders.stockTitle')} action={<ExportButton exportKey="amazon.stock" />}>
        {d.stock.mode && (
          <p className="mb-3 text-xs text-foreground-muted">{d.stock.mode === 'own' ? t('channelProducts.stock.mode.ownInProducts', { channel: 'Amazon' }) : t('channelProducts.stock.mode.inventory')}</p>
        )}
        <Table
          rows={d.stock.rows}
          rowKey={(r: any) => r.sku}
          empty={t('amazon.orders.stockEmpty')}
          cols={[
            { key: 'title', wrap: true, label: t('amazon.cols.product'), render: (r: any) => r.title ?? r.sku },
            // Amazon's own numbers aren't made from our stock.
            ...(d.stock.mode === 'own'
              ? []
              : [
                  { key: 'ours', label: t('amazon.cols.yourStock'), num: true, render: (r: any) => (r.our_available == null ? '-' : Number(r.our_available)) },
                  { key: 'res', label: t('amazon.cols.heldForAmazon'), num: true, render: (r: any) => r.reserved },
                ]),
            { key: 'pushed', label: t('amazon.cols.sentToAmazon'), num: true, render: (r: any) => r.pushed_qty ?? '-' },
            { key: 'amz', label: t('amazon.cols.amazonShows'), num: true, render: (r: any) => r.amazon_quantity ?? '-' },
            { key: 'at', label: t('amazon.cols.sent'), render: (r: any) => when(r.pushed_at) },
            { key: 'err', wrap: true, label: '', render: (r: any) => (r.push_error ? <span className="text-xs text-red-500 [overflow-wrap:anywhere]">{r.push_error}</span> : null) },
          ]}
        />
      </Section>
    </div>
  )
}

const salesSeries = (t: T): SeriesDef[] => [
  { key: 'sales', label: t('amazon.sales.orderedSales'), color: 'rgb(16 185 129)', kind: 'line', axis: 'money', on: true },
  { key: 'sessions', label: t('amazon.cols.sessions'), color: 'rgb(59 130 246)', kind: 'bar', axis: 'count', on: true },
  { key: 'units', label: t('amazon.cols.units'), color: 'rgb(168 85 247)', kind: 'line', axis: 'count', on: false },
]

export function SalesView({ d }: { d: any }) {
  const t = useTranslations('admin.marketing')
  if (!d) return null
  const days = d.daily ?? []
  const sum = (k: string) => days.reduce((s: number, x: any) => s + Number(x[k] ?? 0), 0)
  const sessions = sum('sessions')
  const units = sum('units_ordered')
  const p = d.profit
  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="amazon.kpis_3">
        <Kpi label={t('amazon.sales.orderedSales')} value={money(sum('ordered_sales'))} sub={t('amazon.sales.last45')} highlight />
        <Kpi label={t('amazon.cols.units')} value={count(units)} />
        <Kpi label={t('amazon.cols.sessions')} value={count(sessions)} />
        <Kpi label={t('amazon.sales.conversion')} value={pct(sessions ? units / sessions : null)} sub={t('amazon.sales.unitsPerSession')} />
        <Kpi label={t('amazon.sales.estProfit')} value={money(p.profit)} sub={t('amazon.sales.profitSub', { revenue: money(p.revenue), cost: money(p.cost), fees: money(p.fees) })} />
        <Kpi label={t('amazon.sales.linesWithoutCost')} value={count(p.linesWithoutCost)} sub={t('amazon.sales.linesSub', { total: count(p.lines) })} />
      </WidgetArea>
      <WidgetArea area="amazon.sales.trend" kind="blocks" cols={1}>
      <Section title={t('amazon.sales.byDayTitle')}>
        {days.length ? (
          <TrendChart points={days.map((x: any) => ({ label: String(x.date).slice(0, 10), sales: Number(x.ordered_sales), sessions: Number(x.sessions), units: Number(x.units_ordered) }))} series={salesSeries(t)} ariaLabel={t('amazon.sales.chartLabel')} />
        ) : (
          <Empty msg={t('amazon.sales.noReport')} />
        )}
      </Section>
      </WidgetArea>
      <Section title={t('amazon.sales.byProductTitle')}>
        <Table
          rows={d.asins ?? []}
          rowKey={(r: any) => r.asin}
          empty={t('amazon.sales.noBreakdown')}
          cols={[
            { key: 'title', wrap: true, label: t('amazon.cols.product'), render: (r: any) => r.title ?? r.sku ?? r.asin },
            { key: 'sales', label: t('amazon.cols.sales'), num: true, render: (r: any) => money(Number(r.ordered_sales)), sort: (r: any) => Number(r.ordered_sales) },
            { key: 'units', label: t('amazon.cols.units'), num: true, render: (r: any) => count(r.units_ordered), sort: (r: any) => r.units_ordered },
            { key: 'sessions', label: t('amazon.cols.sessions'), num: true, render: (r: any) => count(r.sessions), sort: (r: any) => r.sessions },
            { key: 'conv', label: t('amazon.cols.unitSessionPct'), num: true, render: (r: any) => (r.unit_session_pct == null ? '-' : `${Number(r.unit_session_pct).toFixed(1)}%`) },
            { key: 'bb', label: t('amazon.cols.buyboxPct'), num: true, render: (r: any) => (r.buy_box_pct == null ? '-' : `${Number(r.buy_box_pct).toFixed(0)}%`) },
          ]}
        />
      </Section>
      <Section title={t('amazon.sales.settlementsTitle')}>
        <Table
          rows={d.settlements ?? []}
          rowKey={(r: any) => r.settlement_id}
          empty={t('amazon.sales.noSettlements')}
          cols={[
            { key: 'period', label: t('amazon.cols.period'), render: (r: any) => t('amazon.sales.periodRange', { start: String(r.start_date ?? '').slice(0, 10), end: String(r.end_date ?? '').slice(0, 10) }) },
            { key: 'deposit', label: t('amazon.cols.paid'), render: (r: any) => String(r.deposit_date ?? '-').slice(0, 10) },
            { key: 'sales', label: t('amazon.cols.sales'), num: true, render: (r: any) => money(Number(r.product_sales), 2) },
            { key: 'fees', label: t('amazon.cols.fees'), num: true, render: (r: any) => money(Number(r.fees), 2) },
            { key: 'refunds', label: t('amazon.cols.refunds'), num: true, render: (r: any) => money(Number(r.refunds), 2) },
            { key: 'tax', label: t('amazon.cols.tcsTds'), num: true, render: (r: any) => money(Number(r.tax_withheld), 2) },
            { key: 'total', label: t('amazon.cols.payout'), num: true, render: (r: any) => <strong>{money(Number(r.total_amount), 2)}</strong> },
          ]}
        />
      </Section>
    </div>
  )
}
