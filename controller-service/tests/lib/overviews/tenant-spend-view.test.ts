import { describe, it, expect } from 'vitest'
import type { TenantSpend } from '@controller/lib/overviews/tenant-spend'
import type { SpendCategory, SpendItem, TenantSpendRow } from '@controller/lib/overviews/tenant-spend-types'
import { SPEND_CATEGORIES } from '@controller/lib/overviews/tenant-spend-types'
import { filterSpendRows, isSpendCategory, isSpendTab, spendTotals, tenantSpendView } from '@controller/lib/overviews/tenant-spend-view'

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const D1 = '2026-11-01'
const D2 = '2026-11-02'

const by = (o: Partial<Record<SpendCategory, number>>) => ({ ...Object.fromEntries(SPEND_CATEGORIES.map(c => [c, 0])), ...o }) as Record<SpendCategory, number>
const tenant = (id: string, name: string, slug: string, status: string, cur: number, b: Partial<Record<SpendCategory, number>>): TenantSpendRow => ({ id, name, slug, status, flagship: false, total: { cur, prev: 0, delta: null }, by: by(b) })
const it_ = (tenant_id: string | null, key: string, category: SpendCategory, service: string, basis: SpendItem['basis'], cur: number, prev: number, buckets: Record<string, number>, detail: string | null = null, units = 1): SpendItem => ({
  key,
  tenant_id,
  category,
  service,
  label: key,
  detail,
  basis,
  units,
  cur,
  prev,
  delta: null,
  buckets,
})

const spend = {
  range: { from: D1, to: D2 },
  previous_range: { from: '2026-10-30', to: '2026-10-31' },
  bucket: 'day',
  buckets: [D1, D2],
  tenants: [tenant(A, 'Alpha', 'alpha', 'active', 160, { ai: 150, sms: 10 }), tenant(B, 'Beta Shop', 'beta', 'suspended', 40, { cloud: 40 })],
  items: [
    it_(A, 'ai:anthropic:text', 'ai', 'anthropic', 'billed', 100, 50, { [D1]: 60, [D2]: 40 }, 'text', 10),
    it_(A, 'ai:google:image', 'ai', 'google', 'recorded', 50, 0, { [D1]: 0, [D2]: 50 }, 'image', 2),
    it_(A, 'messages:sms', 'sms', 'sms', 'estimated', 10, 10, { [D1]: 10, [D2]: 0 }, 'sms', 3),
    it_(B, 'servers', 'cloud', 'aws', 'estimated', 40, 20, { [D1]: 20, [D2]: 20 }),
  ],
  shared: [it_(null, 'bill:messaging:twilio:*', 'other', 'twilio', 'billed', 30, 0, { [D1]: 30, [D2]: 0 })],
  ai_features: [{ tenant_id: A, feature: 'chat', label: 'Chat', calls: 10, cost: 100, providers: ['Anthropic'] }],
  self_hosted: [{ tenant_id: A, provider: 'ollama', label: 'Ollama', calls: 5, cost: 1 }],
  store_dbs: { read: 0, shared: 0, failed: [] },
  margins: { messaging: 40, shipping: 40 },
} as unknown as TenantSpend

describe('tenant spend view', () => {
  it('knows its tabs and categories', () => {
    expect(isSpendTab('overview')).toBe(true)
    expect(isSpendTab('delivery')).toBe(true)
    expect(isSpendTab('nope')).toBe(false)
    expect(isSpendCategory('overview')).toBe(false)
    expect(isSpendCategory('whatsapp')).toBe(true)
  })

  it('filters rows by status, name or slug, and category (largest first)', () => {
    expect(filterSpendRows(spend.tenants, {}).map(r => r.id)).toEqual([A, B])
    expect(filterSpendRows(spend.tenants, { status: 'suspended' }).map(r => r.id)).toEqual([B])
    expect(filterSpendRows(spend.tenants, { q: 'SHOP' }).map(r => r.id)).toEqual([B])
    expect(filterSpendRows(spend.tenants, { q: 'alp' }).map(r => r.id)).toEqual([A])
    expect(filterSpendRows(spend.tenants, { category: 'cloud' }).map(r => r.id)).toEqual([B])
    expect(filterSpendRows(spend.tenants, { category: 'bogus' }).map(r => r.id)).toEqual([A, B])
  })

  it('totals stores, what no store explains, categories and basis', () => {
    const t = spendTotals(spend)
    expect(t.total.cur).toBe(230)
    expect(t.stores).toMatchObject({ cur: 200, prev: 80, delta: 1.5 })
    expect(t.shared.cur).toBe(30)
    expect(t.withSpend).toBe(2)
    expect(t.byCategory.find(c => c.key === 'ai')).toMatchObject({ cur: 150, prev: 50 })
    expect(t.basis).toEqual({ billed: 130, recorded: 50, estimated: 50 })
  })

  it('shows one store by category with a series per category', () => {
    const v = tenantSpendView(spend, A)
    expect(v.row?.name).toBe('Alpha')
    expect(v.total.cur).toBe(160)
    expect(v.seriesKeys).toEqual(['ai', 'sms'])
    expect(v.series).toEqual([
      { bucket: D1, total: 70, ai: 60, sms: 10 },
      { bucket: D2, total: 90, ai: 90, sms: 0 },
    ])
    expect(v.byService.map(s => [s.key, s.cur])).toEqual([
      ['anthropic', 100],
      ['google', 50],
      ['sms', 10],
    ])
    expect(v.features).toHaveLength(1)
    expect(v.selfHosted).toHaveLength(1)
    expect(v.basis).toEqual({ billed: 100, recorded: 50, estimated: 10 })
  })

  it('shows one category by service, with AI by capability and its share of the store', () => {
    const v = tenantSpendView(spend, A, 'ai')
    expect(v.items.map(i => i.key)).toEqual(['ai:anthropic:text', 'ai:google:image'])
    expect(v.seriesKeys).toEqual(['anthropic', 'google'])
    expect(v.series[1]).toEqual({ bucket: D2, total: 90, anthropic: 40, google: 50 })
    expect(v.byCapability.map(c => [c.key, c.cur, c.units])).toEqual([
      ['text', 100, 10],
      ['image', 50, 2],
    ])
    expect(v.all.cur).toBe(160)
  })

  it('has no AI extras on another category, and nothing for an unknown store', () => {
    const v = tenantSpendView(spend, A, 'sms')
    expect(v.features).toEqual([])
    expect(v.selfHosted).toEqual([])
    expect(v.byCapability).toEqual([])
    const none = tenantSpendView(spend, 'cccccccc-cccc-4ccc-8ccc-cccccccccccc')
    expect(none.row).toBeNull()
    expect(none.items).toEqual([])
    expect(none.total.cur).toBe(0)
  })
})
