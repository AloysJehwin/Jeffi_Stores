import { delta } from '@/lib/overview/period'
import { round2 } from './ecom-platform'
import type { TenantSpend } from './tenant-spend'
import { AI_CAPABILITIES, SPEND_CATEGORIES, type SpendCategory, type SpendItem, type TenantSpendRow } from './tenant-spend-types'

// Shapes the Spend loader's output for its pages: the list's filters and totals, and one store's view (all of it,
// or one category) with its series, splits and lines.

export const SPEND_TABS = ['overview', ...SPEND_CATEGORIES] as const
export type SpendTab = (typeof SPEND_TABS)[number]
export const isSpendTab = (v: unknown): v is SpendTab => typeof v === 'string' && (SPEND_TABS as readonly string[]).includes(v)
export const isSpendCategory = (v: unknown): v is SpendCategory => typeof v === 'string' && (SPEND_CATEGORIES as readonly string[]).includes(v)

export interface SpendSlice {
  key: string
  cur: number
  prev: number
  delta: number | null
  units: number
}

const slice = (key: string, xs: SpendItem[]): SpendSlice => {
  const cur = round2(xs.reduce((n, i) => n + i.cur, 0))
  const prev = round2(xs.reduce((n, i) => n + i.prev, 0))
  return { key, cur, prev, delta: delta(cur, prev), units: xs.reduce((n, i) => n + i.units, 0) }
}

const groupBy = (xs: SpendItem[], keyOf: (i: SpendItem) => string) => {
  const m = new Map<string, SpendItem[]>()
  for (const i of xs) m.set(keyOf(i), [...(m.get(keyOf(i)) ?? []), i])
  return [...m].map(([k, v]) => slice(k, v)).sort((a, b) => b.cur - a.cur || b.prev - a.prev || a.key.localeCompare(b.key))
}

export interface SpendFilters {
  status?: string
  category?: string
  q?: string
}

/** The list's rows for its filters: a status, stores with spend in a category (largest first), a name or slug. */
export function filterSpendRows(rows: TenantSpendRow[], f: SpendFilters): TenantSpendRow[] {
  const q = (f.q ?? '').trim().toLowerCase()
  const cat = isSpendCategory(f.category) ? f.category : null
  const out = rows.filter(r => (!f.status || r.status === f.status) && (!q || r.name.toLowerCase().includes(q) || r.slug.toLowerCase().includes(q)) && (!cat || r.by[cat] > 0))
  return cat ? [...out].sort((a, b) => b.by[cat] - a.by[cat]) : out
}

/** The list's headline: every store's spend, what no store explains, and the split by category and basis. */
export function spendTotals(s: TenantSpend) {
  const stores = slice('stores', s.items)
  const shared = slice('shared', s.shared)
  const all = [...s.items, ...s.shared]
  const sumAt = (list: SpendItem[], b: string) => round2(list.reduce((n, i) => n + (i.buckets[b] ?? 0), 0))
  const series = s.buckets.map(b => {
    const st = sumAt(s.items, b)
    const sh = sumAt(s.shared, b)
    return { bucket: b, total: round2(st + sh), stores: st, shared: sh }
  })
  return {
    bucket: s.bucket,
    series,
    total: slice('total', all),
    stores,
    shared,
    withSpend: s.tenants.filter(t => t.total.cur > 0).length,
    byCategory: SPEND_CATEGORIES.map(c => slice(c, s.items.filter(i => i.category === c))),
    basis: {
      billed: round2(all.filter(i => i.basis === 'billed').reduce((n, i) => n + i.cur, 0)),
      recorded: round2(all.filter(i => i.basis === 'recorded').reduce((n, i) => n + i.cur, 0)),
      estimated: round2(all.filter(i => i.basis === 'estimated').reduce((n, i) => n + i.cur, 0)),
    },
  }
}

/** One store's spend: all of it, or one category. Series are per bucket, by category (all) or by service (one). */
export function tenantSpendView(s: TenantSpend, id: string, category: SpendCategory | null = null) {
  const row = s.tenants.find(t => t.id === id) ?? null
  const mine = s.items.filter(i => i.tenant_id === id)
  const items = category ? mine.filter(i => i.category === category) : mine
  const byCategory = SPEND_CATEGORIES.map(c => slice(c, mine.filter(i => i.category === c)))
  const byService = groupBy(items, i => i.service)
  const byCapability = category === 'ai' ? groupBy(items, i => i.detail ?? 'text').sort((a, b) => b.cur - a.cur || AI_CAPABILITIES.indexOf(a.key as never) - AI_CAPABILITIES.indexOf(b.key as never)) : []
  const seriesOf = (i: SpendItem) => (category ? i.service : i.category)
  const seriesKeys = (category ? byService : byCategory).filter(x => x.cur > 0).map(x => x.key)
  const series = s.buckets.map(b => {
    const p: { bucket: string; total: number } & Record<string, number | string> = { bucket: b, total: 0 }
    for (const k of seriesKeys) p[k] = 0
    for (const i of items) {
      const v = i.buckets[b] ?? 0
      p.total = round2((p.total as number) + v)
      const k = seriesOf(i)
      if (k in p) p[k] = round2((p[k] as number) + v)
    }
    return p
  })
  const sum = (basis: SpendItem['basis']) => round2(items.filter(i => i.basis === basis).reduce((n, i) => n + i.cur, 0))
  return {
    row,
    category,
    bucket: s.bucket,
    range: s.range,
    total: slice(category ?? 'total', items),
    /** The store's whole spend, for a category's share. */
    all: slice('all', mine),
    items,
    byCategory,
    byService,
    byCapability,
    seriesKeys,
    series,
    features: !category || category === 'ai' ? s.ai_features.filter(f => f.tenant_id === id) : [],
    selfHosted: !category || category === 'ai' ? s.self_hosted.filter(x => x.tenant_id === id) : [],
    basis: { billed: sum('billed'), recorded: sum('recorded'), estimated: sum('estimated') },
    margins: s.margins,
    storeDbs: s.store_dbs,
  }
}

export type TenantSpendView = ReturnType<typeof tenantSpendView>
