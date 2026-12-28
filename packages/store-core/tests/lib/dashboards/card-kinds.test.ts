import { describe, expect, it } from 'vitest'
import { adds } from '@/lib/dashboards/catalog'
import { bucketExpr } from '@/lib/dashboards/compile'
import { checkLayout, checkWidget } from '@/lib/dashboards/layout'
import { bucketKeys, effectiveGrain } from '@/lib/dashboards/ranges'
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
