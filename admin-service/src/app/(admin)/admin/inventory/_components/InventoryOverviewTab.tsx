'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { formatNumber, type Formatters } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { AlertTriangle, ArrowRight, CircleAlert, Info, RefreshCw } from 'lucide-react'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import InventoryOverviewSkeleton from './InventoryOverviewSkeleton'
import { ListFilters, useFilterQuery } from '@/components/admin/kit/list-filters'
import { PRODUCT_SEARCH, VALUATION_ALIASES, VALUATION_FIELDS } from '@/lib/filters/fields/inventory'
import {
  Badge,
  Banner,
  Kpi,
  Section,
  Table,
  api,
  change,
  type Col,
  type Tone,
} from '@/components/admin/channels/ui'
import {
  MovementTrendCard,
  PoValueTrendCard,
  StockValueDonutCard,
  TopStockValueCard,
  type DonutSegment,
  type RankedItem,
} from './InventoryOverviewCharts'
import {
  PRESETS,
  formatRange,
  storeToday,
  matchPreset,
  presetRange,
  rangeFromParams,
  type PresetId,
  type Range,
} from './inventoryOverviewPeriod'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreKpiFormats, type StoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import Ltr from '@/components/ui/Ltr'

const CATEGORY_PALETTE = [
  'rgb(59 130 246)',
  'rgb(16 185 129)',
  'rgb(168 85 247)',
  'rgb(234 179 8)',
  'rgb(236 72 153)',
  'rgb(14 165 233)',
  'rgb(249 115 22)',
]
const OTHER_COLOR = 'rgb(148 163 184)'

interface Leaf {
  product_id: string
  variant_id: string | null
  sub_variant_id: string | null
  name: string
  leaf_name: string | null
  sku: string | null
  qty: number
}
type ValueLeaf = Leaf & { value: number }
type ReorderRow = Leaf & {
  sold: number
  unit_cost: number
  supplier_id: string | null
  supplier_name: string | null
  avgDaily: number
  daysOfCover: number
  thresholdDays: number
  leadTimeDays: number | null
  suggestedQty: number
}
interface OverduePo {
  id: string
  po_number: string
  status: string
  expected_date: string
  total_amount: number
  days_late: number
  supplier_name: string | null
}
interface Batch {
  id: string
  product_id: string
  name: string
  leaf_name: string | null
  lot_number: string | null
  expiry_date: string
  qty: number
  days_left: number
  value: number
}
interface Movement {
  key: string
  created_at: string
  transaction_type: string
  quantity_change: number
  rows: number
  reference_type: string | null
  reference_label: string | null
  unit_label: string | null
  product_id: string
  name: string
  leaf_name: string | null
}
interface Overview {
  period: { from: string; to: string; prevFrom: string; prevTo: string; days: number; today: string }
  stock: {
    skus: number
    inStock: number
    low: number
    out: number
    negative: number
    units: number
    valueCost: number
    valueRetail: number
    valueEstimated: number
    noCost: number
    deadCount: number
    deadValue: number
  }
  sales: {
    units: number
    unitsPrev: number
    cogs: number
    cogsPrev: number
    turnover: number | null
    turnoverPrev: number | null
    annualTurnover: number | null
    daysOfCover: number | null
  }
  movements: {
    in: number
    out: number
    inPrev: number
    outPrev: number
    events: number
    eventsPrev: number
    byType: { type: string; in: number; out: number; rows: number }[]
    daily: { day: string; in: number; out: number }[]
  }
  po: {
    openCount: number
    openValue: number
    draftCount: number
    overdueCount: number
    overdueValue: number
    orderedValue: number
    orderedValuePrev: number
    orderedCount: number
    orderedCountPrev: number
    activeSuppliers: number
    overdue: OverduePo[]
    trend: { month: string; value: number }[]
  }
  byCategory: { label: string; value: number }[]
  topSkus: (ValueLeaf & { unit_cost: number; has_cost: boolean })[]
  reorder: ReorderRow[]
  sellingOut: (Leaf & { sold: number })[]
  negative: Leaf[]
  noCost: ValueLeaf[]
  dead: (ValueLeaf & { last_sale: string | null })[]
  expiring: Batch[]
  recent: Movement[]
}

const label = (r: { name: string; leaf_name: string | null }) => (r.leaf_name ? `${r.name} — ${r.leaf_name}` : r.name)
const qtyFmt = (v: number) => formatNumber(v, { maximumFractionDigits: 3 })
const dateFmt = (f: Formatters, d: string) =>
  f.date(`${d.slice(0, 10)}T00:00:00Z`, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
const when = (f: Formatters, v: string) =>
  f.date(v, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  })

// Inventory tabs read their state once on mount, so tab links use a full navigation.
const invHref = (q: string) => `${ap('/admin/inventory')}?${q}`
const poHref = (q: string) => `${ap('/admin/purchase-orders')}?${q}`
const valuationHref = (search?: string | null, stock?: string) =>
  invHref(
    new URLSearchParams({
      tab: 'valuation',
      ...(search ? { val_search: search } : {}),
      ...(stock ? { val_stock: stock } : {}),
    }).toString()
  )
const newPoHref = (r: { product_id: string; variant_id: string | null }) =>
  ap(`/admin/purchase-orders/new?product=${r.product_id}${r.variant_id ? `&variant=${r.variant_id}` : ''}`)

function buildCategorySegments(rows: { label: string; value: number }[], otherLabel: string): DonutSegment[] {
  const top = rows.slice(0, CATEGORY_PALETTE.length)
  const restTotal = rows.slice(CATEGORY_PALETTE.length).reduce((s, r) => s + r.value, 0)
  const segs: DonutSegment[] = top.map((r, i) => ({ label: r.label, value: r.value, color: CATEGORY_PALETTE[i] }))
  if (restTotal > 0) segs.push({ label: otherLabel, value: restTotal, color: OTHER_COLOR })
  return segs
}

function typeLabel(t: ReturnType<typeof useTranslations>, type: string): string {
  switch (type) {
    case 'purchase':
      return t('inventory.types.purchase')
    case 'sale':
      return t('inventory.types.sale')
    case 'return':
      return t('inventory.types.return')
    case 'adjustment':
      return t('inventory.types.adjustment')
    default:
      return type
  }
}
const TYPE_TONE: Record<string, Tone> = { purchase: 'green', sale: 'blue', return: 'amber', adjustment: 'muted' }

function PeriodPicker({ value, today, onChange }: { value: Range; today: string; onChange: (r: Range) => void }) {
  const t = useTranslations('admin.commerce')
  const kt = useTranslations('admin.kit')
  const locale = useLocale()
  const presetLabel: Record<PresetId, string> = {
    '7d': t('inventory.presets.d7'),
    '30d': t('inventory.presets.d30'),
    this_month: t('inventory.presets.thisMonth'),
    last_month: t('inventory.presets.lastMonth'),
    '90d': t('inventory.presets.d90'),
    fy: t('inventory.presets.fy'),
  }
  const fyStartMonth = useStoreConfig().region?.fyStartMonth
  const active = matchPreset(value, today, fyStartMonth)
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:justify-between">
      <div role="group" aria-label={kt('period.presetsLabel')} className="flex w-fit h-control gap-0.5 p-0.5 shrink-0 bg-surface-elevated border border-border-default rounded-lg overflow-x-auto max-w-full">
        {PRESETS.map(p => (
          <button
            key={p.id}
            type="button"
            onClick={() => onChange(presetRange(p.id, today, fyStartMonth))}
            aria-pressed={active === p.id}
            className={`px-2.5 text-xs font-medium rounded-md whitespace-nowrap ${
              active === p.id ? 'bg-accent-500 text-white' : 'text-foreground-muted hover:text-foreground'
            }`}
          >
            {presetLabel[p.id]}
          </button>
        ))}
      </div>
      <p className="text-xs text-foreground-secondary">{formatRange(value, locale)}</p>
    </div>
  )
}

interface AttentionItem {
  key: string
  tone: 'red' | 'amber' | 'muted'
  title: string
  detail?: string
  href: string
  external?: boolean
  cta: string
  items?: { key: string; text: string; href?: string; external?: boolean; meta?: string }[]
}

function AttentionList({ items }: { items: AttentionItem[] }) {
  const t = useTranslations('admin.commerce')
  if (!items.length) return <Banner ok>{t('inventory.overview.nothing')}</Banner>
  return (
    <ul className="divide-y divide-border-default/60">
      {items.map(it => {
        const Icon = it.tone === 'red' ? CircleAlert : it.tone === 'amber' ? AlertTriangle : Info
        const iconCls =
          it.tone === 'red'
            ? 'text-red-500'
            : it.tone === 'amber'
              ? 'text-amber-600 dark:text-amber-400'
              : 'text-foreground-muted'
        const cta = (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-accent-500 hover:underline whitespace-nowrap">
            {it.cta} <ArrowRight className="w-3 h-3" />
          </span>
        )
        return (
          <li key={it.key} className="py-3 first:pt-0 last:pb-0">
            <div className="flex items-start gap-3">
              <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${iconCls}`} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <p className="text-sm font-medium text-foreground">{it.title}</p>
                  {it.external ? <a href={it.href} className="max-md:relative max-md:hit-44">{cta}</a> : <Link href={it.href} className="max-md:relative max-md:hit-44">{cta}</Link>}
                </div>
                {it.detail && <p className="text-xs text-foreground-secondary mt-0.5">{it.detail}</p>}
                {it.items && it.items.length > 0 && (
                  <ul className="mt-1.5 space-y-0.5">
                    {it.items.map(x => (
                      <li key={x.key} className="text-xs text-foreground-secondary flex flex-wrap gap-x-2">
                        {x.href ? (
                          x.external ? (
                            <a href={x.href} title={x.text} className="hover:text-foreground hover:underline truncate max-w-full">
                              {x.text}
                            </a>
                          ) : (
                            <Link href={x.href} title={x.text} className="hover:text-foreground hover:underline truncate max-w-full">
                              {x.text}
                            </Link>
                          )
                        ) : (
                          <span className="truncate max-w-full" title={x.text}>{x.text}</span>
                        )}
                        {x.meta && <span className="text-foreground-muted">{x.meta}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

function buildAttention(d: Overview, t: ReturnType<typeof useTranslations>, money: StoreKpiFormats['money'], india: boolean): AttentionItem[] {
  const out: AttentionItem[] = []
  if (d.sellingOut.length)
    out.push({
      key: 'selling-out',
      tone: 'red',
      title: t('inventory.attention.sellingOut', { count: `${d.sellingOut.length}${d.sellingOut.length >= 20 ? '+' : ''}` }),
      detail: t('inventory.attention.sellingOutDetail'),
      href: valuationHref(null, 'out_of_stock'),
      external: true,
      cta: t('inventory.attention.outList'),
      items: d.sellingOut.slice(0, 5).map(r => ({
        key: `${r.product_id}:${r.variant_id}:${r.sub_variant_id}`,
        text: label(r),
        href: newPoHref(r),
        meta: t('inventory.attention.soldOnHand', { sold: qtyFmt(r.sold), qty: qtyFmt(r.qty) }),
      })),
    })
  if (d.po.overdueCount)
    out.push({
      key: 'overdue-po',
      tone: 'red',
      title: t('inventory.attention.overduePo', { count: String(d.po.overdueCount) }),
      detail: t('inventory.attention.overduePoDetail', { value: money(d.po.overdueValue) }),
      href: poHref('tab=orders'),
      external: true,
      cta: t('inventory.attention.purchaseOrders'),
      items: d.po.overdue.slice(0, 5).map(p => ({
        key: p.id,
        text: `${p.po_number}${p.supplier_name ? ` · ${p.supplier_name}` : ''}`,
        href: poHref(`tab=orders&po=${p.id}`),
        external: true,
        meta: t('inventory.attention.daysLate', { days: String(p.days_late), value: money(p.total_amount) }),
      })),
    })
  if (d.stock.negative)
    out.push({
      key: 'negative',
      tone: 'red',
      title: t('inventory.attention.negative', { count: String(d.stock.negative) }),
      detail: t('inventory.attention.negativeDetail'),
      href: invHref('tab=ledger'),
      external: true,
      cta: t('inventory.tabs.ledger'),
      items: d.negative.slice(0, 5).map(r => ({
        key: `${r.product_id}:${r.variant_id}:${r.sub_variant_id}`,
        text: label(r),
        href: valuationHref(r.sku || r.name),
        external: true,
        meta: t('inventory.attention.onHand', { qty: qtyFmt(r.qty) }),
      })),
    })
  if (d.stock.noCost)
    out.push({
      key: 'no-cost',
      tone: 'amber',
      title: t('inventory.attention.noCost', { count: String(d.stock.noCost) }),
      detail: t(india ? 'inventory.attention.noCostDetail' : 'inventory.abroad.noCostDetail', { value: money(d.stock.valueEstimated) }),
      href: valuationHref(),
      external: true,
      cta: t('inventory.tabs.valuation'),
      items: d.noCost.slice(0, 5).map(r => ({
        key: `${r.product_id}:${r.variant_id}:${r.sub_variant_id}`,
        text: label(r),
        href: ap(`/admin/products/${r.product_id}/edit`),
        meta: t('inventory.attention.onHand', { qty: qtyFmt(r.qty) }),
      })),
    })
  const expired = d.expiring.filter(b => b.days_left < 0)
  const soon = d.expiring.filter(b => b.days_left >= 0)
  if (d.expiring.length)
    out.push({
      key: 'expiring',
      tone: expired.length ? 'red' : 'amber',
      title: [
        expired.length && t('inventory.attention.batchesExpired', { count: String(expired.length) }),
        soon.length && t('inventory.attention.expireSoon', { count: String(soon.length) }),
      ]
        .filter(Boolean)
        .join(', '),
      detail: t('inventory.attention.expiringDetail', { value: money(d.expiring.reduce((s, b) => s + b.value, 0)) }),
      href: '#expiring',
      external: true,
      cta: t('inventory.attention.expiringBatches'),
    })
  if (d.reorder.length)
    out.push({
      key: 'reorder',
      tone: 'amber',
      title: t('inventory.attention.runOut', { count: String(d.reorder.length) }),
      detail: t('inventory.attention.runOutDetail'),
      href: '#reorder',
      external: true,
      cta: t('inventory.overview.reorder'),
    })
  if (d.po.draftCount)
    out.push({
      key: 'draft-po',
      tone: 'muted',
      title: t('inventory.attention.draftPos', { count: String(d.po.draftCount) }),
      href: poHref('tab=orders'),
      external: true,
      cta: t('inventory.attention.purchaseOrders'),
    })
  if (d.stock.deadCount)
    out.push({
      key: 'dead',
      tone: 'muted',
      title: t('inventory.attention.dead', { count: String(d.stock.deadCount) }),
      detail: t('inventory.attention.deadDetail', { value: money(d.stock.deadValue) }),
      href: '#dead-stock',
      external: true,
      cta: t('inventory.overview.deadStock'),
    })
  return out
}

export default function InventoryOverviewTab() {
  const { money, count } = useStoreKpiFormats()
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  const region = useStoreConfig().region
  const tz = region?.timeZone
  const india = region?.isIndia !== false
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const canWrite = useCanWrite('inventory')
  const today = useMemo(() => storeToday(tz), [tz])
  const range = useMemo(
    () => rangeFromParams(searchParams.get('from'), searchParams.get('to'), today),
    [searchParams, today]
  )
  // Stock, movement and expiry figures follow the valuation tab's product filters.
  const filters = useFilterQuery(VALUATION_FIELDS, { aliases: VALUATION_ALIASES })
  const [data, setData] = useState<Overview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const reqId = useRef(0)

  // Quiet (live refresh): no skeleton, and a failed answer keeps the figures shown.
  const load = useCallback(async (quiet = false) => {
    const id = ++reqId.current
    if (!quiet) {
      setLoading(true)
      setError(null)
    }
    try {
      const { ok, data: body } = await api<Overview>(
        `/api/admin/inventory/overview?from=${range.from}&to=${range.to}${filters ? `&${filters}` : ''}`
      )
      if (id !== reqId.current) return
      if (!ok) throw new Error(body?.error || t('inventory.overview.loadFailed'))
      setData(body)
      if (quiet) setError(null)
    } catch (e: any) {
      if (id === reqId.current && !quiet) setError(e?.message || t('inventory.overview.loadFailed'))
    } finally {
      if (id === reqId.current) setLoading(false)
    }
  }, [range.from, range.to, filters, t])

  useEffect(() => {
    load()
  }, [load])
  useLiveRefresh(() => {
    if (!loading) void load(true)
  })

  function setRange(r: Range) {
    const params = new URLSearchParams(searchParams.toString())
    params.set('tab', 'overview')
    params.set('from', r.from)
    params.set('to', r.to)
    router.replace(`${pathname}?${params.toString()}`, { scroll: false })
  }

  const attention = useMemo(() => (data ? buildAttention(data, t, money, india) : []), [data, t, money, india])
  const segments = useMemo(() => (data ? buildCategorySegments(data.byCategory, t('inventory.overview.other')) : []), [data, t])
  const topSkus: RankedItem[] = useMemo(
    () =>
      (data?.topSkus ?? []).map(r => ({
        name: label(r),
        value: r.value,
        sub: r.has_cost
          ? t('inventory.overview.valueOnHand', { value: money(r.value), qty: qtyFmt(r.qty) })
          : t('inventory.overview.valueOnHandNoCost', { value: money(r.value), qty: qtyFmt(r.qty) }),
      })),
    [data, t]
  )

  const reorderCols: Col<ReorderRow>[] = [
    {
      key: 'sku',
      label: 'SKU',
      wrap: true,
      render: r => (
        <div className="min-w-[10rem]">
          <p className="text-foreground">{label(r)}</p>
          {r.sku && <p className="text-xs text-foreground-muted"><Ltr>{r.sku}</Ltr></p>}
        </div>
      ),
      sort: r => r.name,
    },
    { key: 'qty', label: t('inventory.overview.onHand'), num: true, render: r => qtyFmt(r.qty), sort: r => r.qty },
    {
      key: 'daily',
      label: t('inventory.overview.soldPerDay'),
      num: true,
      render: r => r.avgDaily.toFixed(r.avgDaily < 10 ? 2 : 0),
      sort: r => r.avgDaily,
    },
    {
      key: 'cover',
      label: t('inventory.overview.daysOfCover'),
      num: true,
      render: r => (
        <Badge tone={r.daysOfCover < 7 ? 'red' : 'amber'}>
          {t('inventory.overview.nDays', { days: r.daysOfCover < 1 ? '< 1' : String(Math.floor(r.daysOfCover)) })}
        </Badge>
      ),
      sort: r => r.daysOfCover,
    },
    {
      key: 'lead',
      label: t('inventory.overview.leadTime'),
      num: true,
      render: r => (r.leadTimeDays == null ? '-' : t('inventory.overview.nDays', { days: String(r.leadTimeDays) })),
      sort: r => r.leadTimeDays ?? -1,
    },
    {
      key: 'suggest',
      label: t('inventory.overview.reorderQty'),
      num: true,
      render: r => <span className="font-semibold">{qtyFmt(r.suggestedQty)}</span>,
      sort: r => r.suggestedQty,
    },
    {
      key: 'cost',
      label: t('inventory.overview.estCost'),
      num: true,
      render: r => money(r.suggestedQty * r.unit_cost),
      sort: r => r.suggestedQty * r.unit_cost,
    },
    {
      key: 'supplier',
      wrap: true,
      label: t('inventory.overview.supplier'),
      render: r => r.supplier_name || <span className="text-foreground-muted">{t('inventory.overview.notSet')}</span>,
      sort: r => r.supplier_name || '',
    },
    ...(canWrite
      ? [
          {
            key: 'act',
            label: '',
            render: (r: ReorderRow) => (
              <Link
                href={newPoHref(r)}
                className="block text-end text-xs font-medium text-accent-500 hover:underline whitespace-nowrap"
              >
                {t('inventory.overview.createPo')}
              </Link>
            ),
          },
        ]
      : []),
  ]

  const deadCols: Col<Overview['dead'][number]>[] = [
    { key: 'sku', label: 'SKU', wrap: true, render: r => <span className="text-foreground">{label(r)}</span>, sort: r => r.name },
    { key: 'qty', label: t('inventory.overview.onHand'), num: true, render: r => qtyFmt(r.qty), sort: r => r.qty },
    { key: 'value', label: t('inventory.overview.valueAtCost'), num: true, render: r => money(r.value), sort: r => r.value },
    {
      key: 'last',
      label: t('inventory.overview.lastSale'),
      hideUnder: 'sm',
      render: r => (r.last_sale ? dateFmt(f, r.last_sale) : <span className="text-foreground-muted">{t('inventory.overview.over90')}</span>),
    },
  ]

  const batchCols: Col<Batch>[] = [
    {
      key: 'sku',
      label: t('inventory.overview.batch'),
      wrap: true,
      render: r => (
        <div>
          <p className="text-foreground">{label(r)}</p>
          {r.lot_number && <p className="text-xs text-foreground-muted">{t('inventory.overview.lot', { lot: r.lot_number })}</p>}
        </div>
      ),
      sort: r => r.name,
    },
    { key: 'qty', label: t('inventory.overview.qty'), num: true, render: r => qtyFmt(r.qty), sort: r => r.qty },
    {
      key: 'exp',
      label: t('inventory.overview.expiry'),
      render: r => (
        <span className="whitespace-nowrap">
          {dateFmt(f, r.expiry_date)}{' '}
          <Badge tone={r.days_left < 0 ? 'red' : r.days_left <= 7 ? 'amber' : 'muted'}>
            {r.days_left < 0 ? t('inventory.overview.expired') : t('inventory.overview.nDays', { days: String(r.days_left) })}
          </Badge>
        </span>
      ),
      sort: r => r.days_left,
    },
    { key: 'value', label: t('inventory.overview.value'), num: true, render: r => money(r.value), sort: r => r.value },
  ]

  const filterBar = (
    <ListFilters
      entity="inventory.valuation"
      fields={VALUATION_FIELDS}
      aliases={VALUATION_ALIASES}
      search={PRODUCT_SEARCH}
      noun={t('inventory.overview.productsNoun')}
      tab="overview"
      exportable
    />
  )

  if (loading && !data) {
    return (
      <div className="space-y-5 max-md:space-y-4">
        <PeriodPicker value={range} today={today} onChange={setRange} />
        {filterBar}
        <InventoryOverviewSkeleton />
      </div>
    )
  }

  if (!data) {
    return (
      <div className="space-y-5 max-md:space-y-4">
        <PeriodPicker value={range} today={today} onChange={setRange} />
        {filterBar}
        <Banner ok={false}>
          {error || t('inventory.overview.loadFailed')}{' '}
          <button type="button" onClick={() => load()} className="underline">
            {tc('actions.retry')}
          </button>
        </Banner>
      </div>
    )
  }

  const { stock, sales, movements: mv, po } = data
  const days = data.period.days

  return (
    <div className={`space-y-5 max-md:space-y-4 ${loading ? 'opacity-70 transition-opacity' : ''}`}>
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <PeriodPicker value={range} today={today} onChange={setRange} />
        </div>
        <button
          type="button"
          onClick={() => load()}
          disabled={loading}
          title={t('inventory.overview.refresh')}
          aria-label={t('inventory.overview.refresh')}
          className="control-md control-icon shrink-0 border border-border-default text-foreground-muted hover:text-foreground disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>
      {filterBar}
      {error && <Banner ok={false}>{error}</Banner>}

      <WidgetArea area="inventory.overview.attention" kind="blocks" cols={1}>
      <Section title={t('inventory.overview.needsAttention')}>
        <AttentionList items={attention} />
      </Section>
      </WidgetArea>

      <div className="space-y-3">
        <WidgetArea area="inventory.overview.kpis">
          <Kpi
            label={t('inventory.overview.stockAtCost')}
            value={money(stock.valueCost)}
            highlight
            sub={
              stock.noCost
                ? t('inventory.overview.estimatedNoCost', { value: money(stock.valueEstimated) })
                : t('inventory.overview.skusInStock', { count: count(stock.inStock) })
            }
          />
          <Kpi
            label={t('inventory.overview.atSellingPrice')}
            value={money(stock.valueRetail)}
            sub={
              stock.valueCost > 0
                ? t('inventory.overview.overCost', { percent: ((stock.valueRetail / stock.valueCost - 1) * 100).toFixed(0) })
                : undefined
            }
          />
          <Kpi label={t('inventory.overview.unitsOnHand')} value={qtyFmt(stock.units)} sub={t('inventory.overview.acrossSkus', { count: count(stock.inStock) })} />
          <Kpi
            label={t('inventory.overview.skusLowOut')}
            value={`${count(stock.low)} / ${count(stock.out)}`}
            sub={t('inventory.overview.inStockOf', { inStock: count(stock.inStock), total: count(stock.skus) })}
          />
          <Kpi label={t('inventory.overview.openPos')} value={count(po.openCount)} sub={t('inventory.overview.onOrder', { value: money(po.openValue) })} />
          <Kpi
            label={t('inventory.overview.overduePos')}
            value={count(po.overdueCount)}
            sub={po.overdueCount ? t('inventory.overview.late', { value: money(po.overdueValue) }) : t('inventory.overview.onSchedule')}
          />
        </WidgetArea>
        <WidgetArea area="inventory.overview.kpis_2">
          <Kpi
            label={t('inventory.overview.unitsSold')}
            value={qtyFmt(sales.units)}
            delta={change(sales.units, sales.unitsPrev)}
            sub={t('inventory.overview.netOfReturns')}
          />
          <Kpi label={t('inventory.overview.cogs')} value={money(sales.cogs)} delta={change(sales.cogs, sales.cogsPrev)} />
          <Kpi
            label={t('inventory.overview.turnover')}
            value={sales.turnover == null ? '-' : `${sales.turnover.toFixed(2)}x`}
            delta={
              sales.turnover != null && sales.turnoverPrev != null ? change(sales.turnover, sales.turnoverPrev) : null
            }
            sub={sales.annualTurnover == null ? undefined : t('inventory.overview.yearPace', { turns: sales.annualTurnover.toFixed(1) })}
          />
          <Kpi
            label={t('inventory.overview.daysOfCover')}
            value={sales.daysOfCover == null ? '-' : t('inventory.overview.nDays', { days: formatNumber(Math.round(sales.daysOfCover)) })}
            sub={sales.daysOfCover == null ? t('inventory.overview.noSales') : t('inventory.overview.coverFormula')}
          />
          <Kpi
            label={t('inventory.overview.unitsIn')}
            value={qtyFmt(mv.in)}
            delta={change(mv.in, mv.inPrev)}
            sub={t('inventory.overview.unitsInSub')}
          />
          <Kpi
            label={t('inventory.overview.unitsOut')}
            value={qtyFmt(mv.out)}
            delta={change(mv.out, mv.outPrev)}
            sub={t('inventory.overview.ledgerEntries', { count: count(mv.events) })}
          />
        </WidgetArea>
      </div>

      <div id="reorder" className="scroll-mt-20">
        <WidgetArea area="inventory.overview.reorder" kind="blocks" cols={1}>
        <Section
          title={t('inventory.overview.reorder')}
          action={
            <span className="text-xs text-foreground-muted">
              {t('inventory.overview.reorderHint', { days })}
            </span>
          }
        >
          <Table
            rows={data.reorder}
            cols={reorderCols}
            rowKey={r => `${r.product_id}:${r.variant_id}:${r.sub_variant_id}`}
            empty={t('inventory.overview.reorderEmpty')}
          />
        </Section>
        </WidgetArea>
      </div>

      <WidgetArea area="inventory.overview.charts" kind="blocks" cols={2} className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {segments.length ? (
          <StockValueDonutCard segments={segments} total={money(stock.valueCost)} />
        ) : (
          <Section title={t('inventory.charts.stockByCategory')}>
            <p className="text-sm text-foreground-muted text-center py-8">{t('inventory.overview.noStock')}</p>
          </Section>
        )}
        {topSkus.length ? (
          <TopStockValueCard items={topSkus} />
        ) : (
          <Section title={t('inventory.charts.topSkus')}>
            <p className="text-sm text-foreground-muted text-center py-8">{t('inventory.overview.noStock')}</p>
          </Section>
        )}
      </WidgetArea>

      <WidgetArea area="inventory.overview.trends" kind="blocks" cols={2} className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-3">
          <MovementTrendCard data={mv.daily} hint={t('inventory.overview.unitsPerDay')} />
          {mv.byType.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {mv.byType.map(row => (
                <span key={row.type} className="inline-flex items-center gap-1.5 text-xs text-foreground-secondary">
                  <Badge tone={TYPE_TONE[row.type] || 'muted'}>{typeLabel(t, row.type)}</Badge>
                  <Ltr>
                    {row.in ? `+${qtyFmt(row.in)}` : ''}
                    {row.in && row.out ? ' / ' : ''}
                    {row.out ? `-${qtyFmt(row.out)}` : ''}
                  </Ltr>
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="space-y-3">
          {po.trend.length ? (
            <PoValueTrendCard data={po.trend} />
          ) : (
            <Section title={t('inventory.charts.poTrend')}>
              <p className="text-sm text-foreground-muted text-center py-8">
                {t('inventory.overview.noPos')}
              </p>
            </Section>
          )}
          <p className="text-xs text-foreground-secondary">
            {po.orderedValuePrev
              ? t('inventory.overview.poSummaryPrevious', { orders: count(po.orderedCount), value: money(po.orderedValue), previous: money(po.orderedValuePrev), suppliers: count(po.activeSuppliers) })
              : t('inventory.overview.poSummary', { orders: count(po.orderedCount), value: money(po.orderedValue), suppliers: count(po.activeSuppliers) })}
          </p>
        </div>
      </WidgetArea>

      <WidgetArea area="inventory.overview.lists" kind="blocks" cols={2} className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div id="dead-stock" className="scroll-mt-20">
          <Section
            title={t('inventory.overview.deadStock')}
            action={
              stock.deadCount ? (
                <span className="text-xs text-foreground-muted">
                  {t('inventory.overview.tiedUp', { count: count(stock.deadCount), value: money(stock.deadValue) })}
                </span>
              ) : undefined
            }
          >
            <Table
              rows={data.dead}
              cols={deadCols}
              rowKey={r => `${r.product_id}:${r.variant_id}:${r.sub_variant_id}`}
              empty={t('inventory.overview.deadEmpty')}
            />
          </Section>
        </div>
        <div id="expiring" className="scroll-mt-20">
          <Section
            title={t('inventory.overview.expiringSoon')}
            action={<span className="text-xs text-foreground-muted">{t('inventory.overview.expiringHint')}</span>}
          >
            <Table
              rows={data.expiring}
              cols={batchCols}
              rowKey={r => r.id}
              empty={t('inventory.overview.expiringEmpty')}
            />
          </Section>
        </div>
      </WidgetArea>

      <WidgetArea area="inventory.overview.recent" kind="blocks" cols={1}>
      <Section
        title={t('inventory.overview.recent')}
        action={
          <a
            href={invHref('tab=ledger')}
            className="text-xs font-medium text-accent-500 hover:underline"
          >
            {t('inventory.overview.fullLedger')}
          </a>
        }
      >
        {data.recent.length ? (
          <ul className="divide-y divide-border-default/60">
            {data.recent.map(m => (
              <li key={m.key} className="py-2 flex items-center gap-3 text-sm">
                <Badge tone={TYPE_TONE[m.transaction_type] || 'muted'}>
                  {typeLabel(t, m.transaction_type)}
                </Badge>
                <div className="min-w-0 flex-1">
                  <p className="text-foreground truncate" title={label(m)}>{label(m)}</p>
                  <p className="text-xs text-foreground-muted [overflow-wrap:anywhere]">
                    {when(f, m.created_at)}
                    {m.reference_label ? ` · ${m.reference_label}` : ''}
                    {m.rows > 1 ? ` · ${t('inventory.overview.entries', { count: String(m.rows) })}` : ''}
                  </p>
                </div>
                <span
                  className={`tabular-nums font-medium whitespace-nowrap ${
                    m.quantity_change >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'
                  }`}
                >
                  <Ltr>
                    {m.quantity_change > 0 ? '+' : ''}
                    {qtyFmt(m.quantity_change)}
                    {m.unit_label ? ` ${m.unit_label}` : ''}
                  </Ltr>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-foreground-muted text-center py-8">{t('inventory.overview.noMovements')}</p>
        )}
      </Section>
      </WidgetArea>
    </div>
  )
}
