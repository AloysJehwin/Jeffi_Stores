import { describe, expect, it, vi } from 'vitest'
import { INDIA_REGION } from '@/lib/region/store-region'

vi.mock('@/lib/shared/db', () => ({ withTransaction: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn(async () => INDIA_REGION) }))

import { CATALOG, adds } from '@/lib/dashboards/catalog'
import { bucketExpr, compileGroup } from '@/lib/dashboards/compile'
import { checkLayout, checkWidget } from '@/lib/dashboards/layout'
import { bucketKeys, effectiveGrain } from '@/lib/dashboards/ranges'
import { ownCurrency, runQuery } from '@/lib/dashboards/run'
import { shape } from '@/lib/dashboards/shape'
import { GRAINS, PICK_GRAINS, WIDGET_TYPES, isDimChart, isTimeChart } from '@/lib/dashboards/types'

const p = { from: '2026-12-01', to: '2026-12-28' }

describe('what a card may now be told', () => {
  const card = { id: 'w1', type: 'bar', w: 2, h: 2, series: [{ measure: 'orders.placed' }, { measure: 'orders.value' }] }

  it('keeps bars stacked or side by side, a worked-out value, the rest, steps as totals, numbers and the key', () => {
    const told = { ...card, stack: 'group', calc: 'cum', others: true, derive: 'div', labels: true, legend: false }
    expect(checkWidget(told)).toEqual(told)
    expect(checkWidget({ ...card, alerts: [{ op: 'lt', value: 5, tone: 'red', notify: true }] })!.alerts).toEqual([{ op: 'lt', value: 5, tone: 'red', notify: true }])
  })

  it('drops what it does not know', () => {
    const w = checkWidget({ ...card, stack: 'pile', calc: 'median', others: 'yes', derive: 'mul', labels: 1, legend: true, alerts: [{ op: 'gt', value: 1, tone: 'green', notify: 'yes' }] })
    expect(w).toEqual({ ...card, alerts: [{ op: 'gt', value: 1, tone: 'green' }] })
  })

  it('takes every new kind', () => {
    for (const type of ['gauge', 'combo', 'multi', 'heat', 'map']) expect(checkWidget({ ...card, type })!.type).toBe(type)
    expect(WIDGET_TYPES).toHaveLength(new Set(WIDGET_TYPES).size)
    expect(isTimeChart('combo') && isTimeChart('multi') && isDimChart('map')).toBe(true)
    expect(isTimeChart('heat') || isDimChart('heat') || isTimeChart('gauge')).toBe(false)
  })

  it('remembers the page a layout belongs to, when it is an admin page', () => {
    expect(checkLayout({ widgets: [], page: '/admin/orders' })).toEqual({ v: 1, widgets: [], page: '/admin/orders' })
    expect(checkLayout({ widgets: [], page: 'https://example.com' })).toEqual({ v: 1, widgets: [] })
  })
})

// Layouts as stores saved them before this kit: each must read back the same.
const STORED = [
  { v: 1, widgets: [{ id: 'paid', builtin: 'paid', type: 'tile', w: 1, h: 1, title: 'Paid orders' }] },
  {
    v: 1,
    widgets: [
      { id: 'i0', builtin: 'i0', type: 'tile', w: 1, h: 1, color: 'emerald', tint: true, icon: 'cart', extras: [{ measure: 'orders.placed' }] },
      { id: 'w1', type: 'line', w: 2, h: 2, series: [{ measure: 'orders.value' }, { measure: 'orders.placed', color: 'blue' }], grain: 'week', compare: 'year' },
      { id: 'w2', type: 'donut', w: 2, h: 2, series: [{ measure: 'orders.value' }], dim: 'source', limit: 6 },
      { id: 'w3', type: 'progress', w: 1, h: 1, series: [{ measure: 'orders.placed' }], target: 100, alerts: [{ op: 'lt', value: 10, tone: 'red' }] },
      { id: 'w4', type: 'table', w: 4, h: 3, series: [{ measure: 'orders.placed' }], dim: 'state', range: { kind: 'preset', preset: '90d' } },
    ],
    seen: ['i0', 'i1'],
  },
  { v: 1, widgets: [{ id: 'w5', type: 'bar', w: 't2', h: 2, series: [{ measure: 'orders.placed' }], dim: 'status', split: true, num: { short: true } }] },
]

describe('layouts saved before', () => {
  it('read back unchanged', () => {
    for (const l of STORED) expect(checkLayout(l)).toEqual(l)
  })
})

describe('the week by hour', () => {
  it('has 168 steps, Monday midnight first, and keeps its grain', () => {
    const keys = bucketKeys(p, 'weekday_hour')
    expect(keys).toHaveLength(168)
    expect([keys[0], keys[23], keys[24], keys[167]]).toEqual(['1-0', '1-23', '2-0', '7-23'])
    expect(effectiveGrain('weekday_hour', p)).toBe('weekday_hour')
    expect(GRAINS).toContain('weekday_hour')
    expect(PICK_GRAINS).not.toContain('weekday_hour')
  })

  it('buckets a time by weekday and hour, and a day without a time not at all', () => {
    expect(bucketExpr({ sql: 'o.created_at', type: 'ts' }, 'weekday_hour')).toMatch(/ISODOW .*'-'.*HOUR/)
    expect(bucketExpr({ sql: 'e.day', type: 'date' }, 'weekday_hour')).toBeNull()
  })
})

describe('parts that add up to the whole', () => {
  it('are sums and plain counts, not distinct counts, averages or ratios', () => {
    expect(adds('COUNT(*)')).toBe(true)
    expect(adds('COALESCE(SUM(o.total), 0)')).toBe(true)
    expect(adds('COUNT(DISTINCT o.user_id)')).toBe(false)
    expect(adds('AVG(o.total)')).toBe(false)
    expect(adds('SUM(o.total) / NULLIF(COUNT(*), 0)')).toBe(false)
  })
})

describe('the whole a part is of', () => {
  const placed = [CATALOG.measures['orders.placed']]

  it('keeps the total of every group when a second value follows the first one\'s top groups', () => {
    const sql = compileGroup({ cube: CATALOG.cubes.orders, measures: placed, time: 'created', period: p, filters: [], dim: 'status', keys: ['shipped'] })
    expect(sql.text).toMatch(/HAVING GROUPING\(\(o\.status\)::text\) = 1 OR \(o\.status\)::text = ANY/)
    expect(sql.text.split('GROUP BY')[0]).not.toMatch(/= ANY/)
  })

  it('gives a chart split by a field the whole of each step, the groups past the top ones too', async () => {
    const range = { from: '2026-12-01', to: '2026-12-02' }
    const [d1, d2] = bucketKeys(range, 'day')
    const answers = [
      [{ g: 1, m0: 12 }, { g: 0, k: 'shipped', m0: 6 }, { g: 0, k: 'pending', m0: 3 }],
      [{ g: 1, m0: 9 }, { g: 0, k: d1, s: 'shipped', m0: 4 }, { g: 0, k: d1, s: 'pending', m0: 1 }, { g: 0, k: d2, s: 'shipped', m0: 2 }, { g: 0, k: d2, s: 'pending', m0: 2 }],
      [{ g: 1, m0: 12 }, { g: 0, k: d1, m0: 8 }, { g: 0, k: d2, m0: 4 }],
    ]
    const exec = vi.fn(async () => answers.shift() ?? [])
    const r = await runQuery({ series: [{ measure: 'orders.placed' }], dim: 'status', grain: 'day', split: true, limit: 10, ...range }, exec)
    expect(r.wholes).toEqual([8, 4])
    const share = shape({ id: 'x', type: 'line', w: 2, h: 2, calc: 'share', split: true, dim: 'status', series: [{ measure: 'orders.placed' }] }, r, { adds: () => true })
    expect(share.series.map((x) => x.values)).toEqual([[0.5, 0.5], [0.125, 0.5]])
  })
})

describe('the money of an ads account', () => {
  it("is in the account's currency, unless the card puts the store's own money beside it", async () => {
    const exec = vi.fn(async (_text: string, _values: unknown[]) => [{ currency_code: 'USD' }] as Record<string, unknown>[])
    const q = (...measures: string[]) => ({ series: measures.map((measure) => ({ measure })), from: p.from, to: p.to }) as never
    expect(await ownCurrency(q('google_ads.spend', 'google_ads.clicks'), exec)).toBe('USD')
    expect(exec).toHaveBeenCalledWith('SELECT currency_code FROM ads_account WHERE id = 1', [])
    expect(await ownCurrency(q('google_ads.spend', 'orders.value'), exec)).toBeUndefined()
    expect(await ownCurrency(q('google_ads.clicks'), exec)).toBeUndefined()
    exec.mockResolvedValueOnce([])
    expect(await ownCurrency(q('meta_ads.spend'), exec)).toBeUndefined()
    expect(CATALOG.cubes.amazon_ads.currency).toBe('SELECT currency_code FROM aads_profile WHERE id = 1')
  })
})

describe("a list's filter", () => {
  it("applies to its own cube's data only", async () => {
    const values = async (cube: string) => {
      const exec = vi.fn(async (_text: string, _values: unknown[]) => [{ g: 1, m0: 3 }] as Record<string, unknown>[])
      await runQuery({ series: [{ measure: 'orders.placed' }], from: p.from, to: p.to, compare: 'none', filters: [{ dim: 'status', op: 'is', values: ['shipped'], cube }] } as never, exec)
      return exec.mock.calls.flatMap((c) => c[1] as unknown[]).flat()
    }
    expect(await values('returns')).not.toContain('shipped')
    expect(await values('orders')).toContain('shipped')
    expect(checkLayout({ v: 1, widgets: [{ id: 'w', type: 'tile', w: 1, h: 1, series: [{ measure: 'orders.placed' }], filters: [{ dim: 'status', op: 'is', values: ['x'], cube: 'returns' }] }] })!.widgets[0].filters![0].cube).toBe('returns')
  })
})
