import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('from=2026-12-01&to=2026-12-07') }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import { ColumnsChart } from '@/components/admin/widgets/ColumnsChart'
import { GaugeView, HeatView, MapView, MultiView } from '@/components/admin/widgets/MoreViews'
import { buildQuery } from '@/components/admin/widgets/query'
import { OTHERS, shape } from '@/components/admin/widgets/shape'
import { TimeView } from '@/components/admin/widgets/WidgetViews'
import { fromDef, withType } from '@/components/admin/widgets/adjust/edit'
import { ChartOptions, ShowsField } from '@/components/admin/widgets/adjust/ShowsField'
import { TypePictures } from '@/components/admin/widgets/adjust/TypePictures'
import { tileOf } from '@/components/admin/widgets/india-tiles'
import { cardDef, numberDef } from '@/lib/dashboards/defs'
import type { CatalogMeta, ResultSeries, WidgetConfig, WidgetResult } from '@/lib/dashboards/types'
import { CATALOG, answer } from './catalog'

const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')
beforeAll(() => {
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => answer(url, init)))
  // jsdom lays nothing out: give the charts a width to draw in.
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 600 })
})
afterAll(() => {
  if (width) Object.defineProperty(HTMLElement.prototype, 'clientWidth', width)
})
afterEach(cleanup)
afterEach(() => {
  region = undefined
})

const res = (over: Partial<WidgetResult>): WidgetResult => ({ labels: [], kind: 'total', series: [], from: '2026-12-01', to: '2026-12-03', ...over })
const s = (over: Partial<ResultSeries> = {}): ResultSeries => ({ key: 's0', measure: 'orders.placed', label: '', format: 'count', better: 'up', total: 10, compareTotal: 8, values: [], ...over })
const card = (over: Partial<WidgetConfig>): WidgetConfig => ({ id: 'x', type: 'line', w: 2, h: 2, ...over })
const p = { from: '2026-12-01', to: '2026-12-07' }

describe('what a card works out before drawing', () => {
  const value = s({ measure: 'orders.value', format: 'money', total: 100, compareTotal: 80, values: [10, 20, 30] })
  const placed = s({ key: 's1', total: 4, compareTotal: 2, values: [1, 2, 0] })

  it('one value from two: per, share, minus, plus', () => {
    const per = shape(card({ derive: 'div' }), res({ kind: 'time', series: [value, placed] }), { derived: (d, a, b) => `${d} ${a.measure} ${b.measure}` }).series
    expect(per).toHaveLength(1)
    expect(per[0]).toMatchObject({ format: 'money', total: 25, compareTotal: 40, values: [10, 10, null], label: 'div orders.value orders.placed' })
    expect(shape(card({ derive: 'pct' }), res({ series: [placed, value] })).series[0]).toMatchObject({ format: 'pct', total: 0.04 })
    expect(shape(card({ derive: 'sub' }), res({ series: [value, value] })).series[0]).toMatchObject({ format: 'money', total: 0 })
    expect(shape(card({ derive: 'add' }), res({ series: [placed, placed] })).series[0].total).toBe(8)
    // One value has nothing to work out from.
    expect(shape(card({ derive: 'div' }), res({ series: [value] })).series[0]).toBe(value)
    // Split by a field, the lines are the groups of one value: nothing to work out.
    expect(shape(card({ derive: 'div', split: true, dim: 'status' }), res({ kind: 'time', series: [value, placed] })).series).toHaveLength(2)
  })

  it('the rest past the top ones, when the parts add up to the whole', () => {
    const r = res({ kind: 'dim', labels: ['TN', 'KA'], series: [s({ total: 100, values: [50, 30] })] })
    const out = shape(card({ type: 'donut', others: true }), r, { adds: () => true, others: 'Others' })
    expect(out.labels).toEqual(['TN', 'KA', OTHERS])
    expect(out.series[0].values).toEqual([50, 30, 20])
    expect(out.names?.[OTHERS]).toBe('Others')
    expect(shape(card({ type: 'donut', others: true }), r, { adds: () => false })).toBe(r)
    expect(shape(card({ type: 'donut', others: true }), res({ ...r, series: [s({ total: 80, values: [50, 30] })] }), { adds: () => true }).labels).toHaveLength(2)
  })

  it('each step as a running total, a recent average or a share', () => {
    const t = (values: (number | null)[], grain = 'day', more: ResultSeries[] = []) => res({ kind: 'time', grain: grain as WidgetResult['grain'], labels: values.map((_, i) => String(i)), series: [s({ values }), ...more] })
    const sums = { adds: () => true }
    expect(shape(card({ calc: 'cum' }), t([1, null, 2]), sums).series[0].values).toEqual([1, 1, 3])
    expect(shape(card({ calc: 'avg' }), t([2, 4, 6])).series[0].values).toEqual([2, 3, 4])
    expect(shape(card({ calc: 'avg' }), t([2, 4, 6, 8], 'month')).series[0].values).toEqual([2, 3, 4, 6])
    const two = shape(card({ calc: 'share' }), t([1, 3], 'day', [s({ key: 's1', values: [3, 1] })]), sums).series
    expect(two.map((x) => x.values)).toEqual([[0.25, 0.75], [0.75, 0.25]])
    expect(two[0].format).toBe('pct')
    expect(shape(card({ calc: 'share' }), t([1, 3]), sums).series[0].values).toEqual([0.25, 0.75])
    expect(shape(card({ type: 'hbar', calc: 'share' }), res({ kind: 'dim', labels: ['a', 'b'], series: [s({ total: 100, values: [50, 30] })] }), sums).series[0].values).toEqual([0.5, 0.3])
    // Split by a field: a share of each step's whole, the groups past the top ones too.
    expect(shape(card({ calc: 'share' }), { ...t([1, 3]), wholes: [4, 6] }, sums).series[0].values).toEqual([0.25, 0.5])
    // No running total or share of values that don't add up, nor of one worked out from two; a recent average stays.
    expect(shape(card({ calc: 'cum' }), t([1, null, 2])).series[0].values).toEqual([1, null, 2])
    expect(shape(card({ calc: 'cum', derive: 'div' }), t([1, 2], 'day', [s({ key: 's1', values: [1, 1] })]), sums).series[0].values).toEqual([1, 2])
    expect(shape(card({ calc: 'avg' }), t([2, 4])).series[0].values).toEqual([2, 3])
    const total = res({ series: [s()] })
    expect(shape(card({ type: 'tile', calc: 'cum' }), total)).toBe(total)
  })
})

describe('what the new kinds ask the server', () => {
  const one = [{ measure: 'orders.placed' }]
  it('a gauge a total, the heat map the hours of a week, a map up to 40 places, small charts their steps', () => {
    expect(buildQuery(card({ type: 'gauge', series: one }), { period: p })).toMatchObject({ compare: 'none' })
    expect(buildQuery(card({ type: 'gauge', series: one }), { period: p })!.grain).toBeUndefined()
    expect(buildQuery(card({ type: 'heat', series: one, compare: 'year' }), { period: p })).toMatchObject({ grain: 'weekday_hour', compare: 'none' })
    expect(buildQuery(card({ type: 'map', series: one, dim: 'state' }), { period: p })).toMatchObject({ dim: 'state', limit: 40 })
    // A number of groups kept from another type: a map still draws every state.
    expect(buildQuery(card({ type: 'map', series: one, dim: 'state', limit: 5 }), { period: p })!.limit).toBe(40)
    expect(buildQuery(card({ type: 'multi', series: one }), { period: p })).toMatchObject({ grain: 'auto' })
    expect(buildQuery(card({ type: 'combo', series: one }), { period: p })).toMatchObject({ grain: 'auto' })
  })
})

describe('the new pictures', () => {
  it('a gauge fills to its target, or asks for one', () => {
    render(<GaugeView cfg={card({ type: 'gauge', target: 20 })} result={res({ series: [s()] })} />)
    expect(screen.getByText('50% of 20')).toBeTruthy()
    cleanup()
    render(<GaugeView cfg={card({ type: 'gauge' })} result={res({ series: [s()] })} />)
    expect(screen.getByText('Set a target to track progress.')).toBeTruthy()
  })

  it('a week of hours, stronger where more happened, with its scale', () => {
    const { container } = render(<HeatView cfg={card({ type: 'heat' })} result={res({ kind: 'time', grain: 'weekday_hour', labels: ['1-9', '3-18'], series: [s({ values: [5, 10] })] })} />)
    const cells = container.querySelectorAll('[aria-label]')
    expect(cells).toHaveLength(168)
    expect(screen.getByLabelText('Monday 09:00 · 5')).toBeTruthy()
    expect(screen.getByLabelText('Wednesday 18:00 · 10').style.opacity).toBe('1')
    expect(Number(screen.getByLabelText('Monday 09:00 · 5').style.opacity)).toBeLessThan(1)
    expect(screen.getByText('Less')).toBeTruthy()
  })

  it("India's states in their places, and the names it could not place", () => {
    const r = res({ kind: 'dim', labels: ['tamil nadu', 'KA', 'Orissa', 'Atlantis'], series: [s({ values: [10, 5, 2, 1] })] })
    render(<MapView cfg={card({ type: 'map' })} result={r} dimLabel="state" />)
    expect(screen.getByLabelText('Tamil Nadu: 10')).toBeTruthy()
    expect(screen.getByLabelText('Odisha: 2')).toBeTruthy()
    expect(screen.getByText('Not on the map: Atlantis')).toBeTruthy()
    expect(tileOf('Pondicherry')?.code).toBe('PY')
  })

  it('abroad, the same places as ranked bars', () => {
    region = GERMANY
    render(<MapView cfg={card({ type: 'map' })} result={res({ kind: 'dim', labels: ['Bayern'], series: [s({ values: [3] })] })} />)
    expect(screen.queryByLabelText(/Bayern:/)).toBeNull()
    expect(screen.getByText('Bayern')).toBeTruthy()
  })

  it('one small chart per value on one scale', () => {
    const { container } = render(<MultiView cfg={card({ type: 'multi' })} result={res({ kind: 'time', grain: 'day', labels: ['a', 'b'], series: [s({ values: [1, 2] }), s({ key: 's1', values: [2, 1] })] })} />)
    expect(container.querySelectorAll('polyline')).toHaveLength(2)
  })
})

describe('bars and lines drawn by the card itself', () => {
  const labels = ['2026-12-01', '2026-12-02', '2026-12-03']
  const money = s({ measure: 'orders.value', format: 'money', values: [100, 300, 200] })
  const count = s({ key: 's1', values: [1, 3, 2] })

  it('bars with a line on its own scale, named in the key', () => {
    const { container } = render(<TimeView cfg={card({ type: 'combo' })} result={res({ kind: 'time', grain: 'day', labels, series: [money, count] })} />)
    expect(container.querySelectorAll('path[fill="none"]').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Orders placed').length).toBeGreaterThan(0)
    // The count's scale stands at the end side.
    expect(screen.getAllByText('3').length).toBeGreaterThan(0)
  })

  it('stacks the parts with a gap and reads a step with the keys', () => {
    render(
      <ColumnsChart
        labels={['a', 'b']}
        series={[
          { key: 'x', label: 'Online', color: '#2563eb', kind: 'bar', values: [2, 3], text: String },
          { key: 'y', label: 'Shop', color: '#ea580c', kind: 'bar', values: [2, 0], text: String },
        ]}
        stack
        marks
        height={200}
        step={(k) => k.toUpperCase()}
        ticks={[String, String]}
        ariaLabel="Orders"
      />
    )
    const group = screen.getByRole('group', { name: 'Orders' })
    expect(group.querySelectorAll('path')).toHaveLength(3)
    // The stack's total stands on its top.
    expect(screen.getByText('4', { selector: 'text.font-medium' })).toBeTruthy()
    fireEvent.keyDown(group, { key: 'ArrowRight' })
    expect(screen.getByRole('status').textContent).toContain('Online')
    expect(screen.getByRole('status').textContent).toContain('A')
  })
})

describe('choosing a kind', () => {
  const series = [{ measure: 'orders.placed' }]
  it('names the new kinds, and offers the map only in India', async () => {
    const dims = [...CATALOG.cubes[0].dims, { id: 'state', kind: 'text' as const, label: 'state', geo: 'state' as const }]
    render(<TypePictures cfg={card({ series })} ctx={{ period: p }} dims={dims} onPick={() => {}} />)
    for (const name of ['Bars and line', 'Small charts', 'Gauge', 'Week heat map', 'Map of states']) expect(screen.getByText(name)).toBeTruthy()
    cleanup()
    region = GERMANY
    render(<TypePictures cfg={card({ series })} ctx={{ period: p }} dims={dims} onPick={() => {}} />)
    expect(screen.queryByText('Map of states')).toBeNull()
  })

  it('a map groups by a place', () => {
    const dims = [{ id: 'status', kind: 'enum' as const, label: 'orderStatus' }, { id: 'state', kind: 'text' as const, label: 'state', geo: 'state' as const }]
    expect(withType(card({ dim: 'status', series }), 'map', dims, series).dim).toBe('state')
  })
})

describe("a page's own number, drawn from its definition", () => {
  it('becomes the same number of the catalog, with its filters and its list', () => {
    const own = fromDef({ id: 'paid', builtin: 'paid', type: 'tile', w: 1, h: 1, color: 'emerald', extras: [{ measure: 'orders.value' }] }, { m: 'orders.placed', f: [{ dim: 'status', op: 'is', values: ['shipped'] }], list: '/admin/orders?status=shipped' }, true)
    expect(own).toEqual({ id: 'paid', type: 'tile', w: 1, h: 1, color: 'emerald', series: [{ measure: 'orders.placed', filters: [{ dim: 'status', op: 'is', values: ['shipped'] }] }, { measure: 'orders.value' }], link: '/admin/orders?status=shipped' })
    expect(fromDef({ id: 'c', builtin: 'c', type: 'number', w: 2, h: 2, link: '/admin/x' }, { m: 'orders.value', list: '/admin/orders' }, false)).toMatchObject({ type: 'line', link: '/admin/x' })
  })

  it('is looked up by area and card, and nothing for a card it does not know', () => {
    expect(numberDef('no.such.area', 'i0')).toBeUndefined()
    expect(cardDef('no.such.area', 'i0')).toBeUndefined()
  })
})

describe('settings of what a card shows', () => {
  const meta: CatalogMeta = { ...CATALOG, measures: CATALOG.measures.map((m) => (m.id === 'traffic.sessions' ? m : { ...m, adds: true as const })) }
  it('offers worked-out values, steps and the rest where they make sense', () => {
    const onChange = vi.fn()
    const two = [{ measure: 'orders.value' }, { measure: 'orders.placed' }]
    render(<ShowsField cfg={card({ series: two })} onChange={onChange} catalog={meta} />)
    expect(screen.getByText('Worked out from the first two')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Running total' }))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ calc: 'cum' }))
    cleanup()
    render(<ShowsField cfg={card({ type: 'donut', dim: 'status', series: [{ measure: 'orders.placed' }] })} onChange={onChange} catalog={meta} />)
    expect(screen.queryByText('Worked out from the first two')).toBeNull()
    fireEvent.click(screen.getByRole('switch', { name: 'Add the rest as Others' }))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ others: true }))
    cleanup()
    const { container } = render(<ShowsField cfg={card({ type: 'tile', series: [{ measure: 'traffic.sessions' }] })} onChange={onChange} catalog={meta} />)
    expect(container.innerHTML).toBe('')
  })

  it('offers no running total, share or rest of values that do not add up', () => {
    const onChange = vi.fn()
    render(<ShowsField cfg={card({ series: [{ measure: 'traffic.sessions' }] })} onChange={onChange} catalog={meta} />)
    expect(screen.getByRole('button', { name: 'Recent average' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Running total' })).toBeNull()
    cleanup()
    // Worked out from two, a ratio: no share of it, no rest.
    render(<ShowsField cfg={card({ type: 'table', dim: 'status', series: [{ measure: 'orders.value' }, { measure: 'orders.placed' }], derive: 'div' })} onChange={onChange} catalog={meta} />)
    expect(screen.getByText('Worked out from the first two')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Share of the whole' })).toBeNull()
    expect(screen.queryByRole('switch', { name: 'Add the rest as Others' })).toBeNull()
  })

  it('stacks bars, writes numbers on the chart and hides the key', () => {
    const onChange = vi.fn()
    render(<ChartOptions cfg={card({ type: 'bar', series: [{ measure: 'orders.value' }, { measure: 'orders.placed' }] })} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Side by side' }))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ stack: 'group' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Colour key' }))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ legend: false }))
  })
})
