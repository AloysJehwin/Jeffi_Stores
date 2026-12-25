import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn().mockResolvedValue(true) }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('from=2026-12-01&to=2026-12-07') }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import { Kpi } from '@/components/admin/kit/core'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { WidgetGrid } from '@/components/admin/widgets/WidgetGrid'
import { CatalogWidget, buildQuery } from '@/components/admin/widgets/CatalogWidget'
import { WidgetEditor } from '@/components/admin/widgets/WidgetEditor'
import { WidgetForm, sharedDims } from '@/components/admin/widgets/WidgetForm'
import { MetricPicker } from '@/components/admin/widgets/MetricPicker'
import { FiltersField } from '@/components/admin/widgets/FiltersField'
import { DimView, FunnelView, ProgressView, TableView, TileView, TimeView } from '@/components/admin/widgets/WidgetViews'
import type { CatalogMeta, WidgetConfig, WidgetResult } from '@/lib/dashboards/types'

const CATALOG: CatalogMeta = {
  groups: ['orders', 'revenue'],
  measures: [
    { id: 'orders.placed', cube: 'orders', group: 'orders', format: 'count', better: 'up', snapshot: false },
    { id: 'orders.value', cube: 'orders', group: 'revenue', format: 'money', better: 'up', snapshot: false },
    { id: 'traffic.sessions', cube: 'traffic', group: 'traffic', format: 'count', better: 'up', snapshot: false },
  ],
  cubes: [
    { id: 'orders', dims: [{ id: 'status', kind: 'enum', label: 'orderStatus', values: ['pending', 'shipped'] }, { id: 'city', kind: 'text', label: 'city' }] },
    { id: 'traffic', dims: [{ id: 'device', kind: 'enum', label: 'device', values: ['mobile', 'desktop'] }] },
  ],
}

const tileLayout = {
  v: 1,
  widgets: [
    { id: 'b', builtin: 'b', type: 'tile', w: 1, h: 1, title: 'Paid orders' },
    { id: 'w1', type: 'tile', w: 1, h: 1, series: [{ measure: 'orders.placed' }] },
  ],
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  if (url.startsWith('/api/admin/analytics/layouts')) {
    if (!init?.method) return json({ mine: { 'test.custom.kpis': tileLayout }, store: {}, canPublish: false })
    return json({ ok: true })
  }
  if (url === '/api/admin/analytics/catalog') return json({ catalog: CATALOG, canShare: true, canPublish: false })
  if (url === '/api/admin/analytics/query') {
    const q = JSON.parse(String(init?.body))
    return json({ result: { labels: [], kind: 'total', series: [{ key: 's0', measure: q.series[0].measure, label: '', format: 'count', better: 'up', total: 42, compareTotal: 40, values: [] }], from: q.from, to: q.to } })
  }
  return json({}, 404)
})

beforeAll(() => {
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(cleanup)
afterEach(() => {
  region = undefined
})

const kpis = (
  <>
    <Kpi key="a" label="Revenue" value="₹1,200" />
    <Kpi key="b" label="Orders" value="3" />
  </>
)

describe('WidgetArea', () => {
  it('renders the page defaults untouched until someone customises it', () => {
    const { container } = render(<WidgetArea area="test.plain.kpis">{kpis.props.children}</WidgetArea>)
    expect(screen.getByText('Revenue')).toBeTruthy()
    expect(screen.getByText('₹1,200')).toBeTruthy()
    expect(container.querySelectorAll('.kpi-grid > div > *')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Customise' })).toBeTruthy()
  })

  it('shows a saved layout: renamed defaults, removed ones gone, catalog tiles queried', async () => {
    render(<WidgetArea area="test.custom.kpis">{kpis.props.children}</WidgetArea>)
    expect(await screen.findByText('Paid orders')).toBeTruthy()
    expect(screen.queryByText('Revenue')).toBeNull()
    expect(await screen.findByText('42')).toBeTruthy()
    const call = fetchMock.mock.calls.find(([u]) => u === '/api/admin/analytics/query')!
    const q = JSON.parse(String(call[1]?.body))
    expect(q.series).toEqual([{ measure: 'orders.placed' }])
    expect(q.compare).toBe('previous')
  })

  it('saves an edited layout for the admin', async () => {
    render(<WidgetArea area="test.edit.kpis">{kpis.props.children}</WidgetArea>)
    fireEvent.click(screen.getByRole('button', { name: 'Customise' }))
    expect(await screen.findByText('Customise this section')).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[1])
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => u === '/api/admin/analytics/layouts' && i?.method === 'PUT')).toBe(true))
    const put = fetchMock.mock.calls.find(([u, i]) => u === '/api/admin/analytics/layouts' && i?.method === 'PUT')!
    const body = JSON.parse(String(put[1]?.body))
    expect(body.area).toBe('test.edit.kpis')
    expect(body.layout.widgets.map((w: WidgetConfig) => w.builtin)).toEqual(['a'])
    expect(await screen.findByText('Revenue')).toBeTruthy()
    expect(screen.queryByText('Orders')).toBeNull()
  })
})

describe('buildQuery', () => {
  const p = { from: '2026-12-01', to: '2026-12-07' }
  it('asks a time chart for buckets and a tile for a comparison', () => {
    expect(buildQuery({ id: 'x', type: 'line', w: 2, h: 2, series: [{ measure: 'orders.placed' }] }, { period: p })).toMatchObject({ grain: 'auto', compare: 'none', from: p.from, to: p.to })
    expect(buildQuery({ id: 'x', type: 'tile', w: 1, h: 1, series: [{ measure: 'orders.placed' }] }, { period: p })).toMatchObject({ compare: 'previous' })
    expect(buildQuery({ id: 'x', type: 'tile', w: 1, h: 1, series: [] }, { period: p })).toBeNull()
  })
  it('groups dimension charts with a limit and merges page filters', () => {
    const q = buildQuery({ id: 'x', type: 'hbar', w: 2, h: 2, dim: 'status', series: [{ measure: 'orders.placed' }], filters: [{ dim: 'city', op: 'is', values: ['Chennai'] }] }, { period: p, filters: [{ dim: 'status', op: 'is', values: ['shipped'] }] })!
    expect(q).toMatchObject({ dim: 'status', limit: 10 })
    expect(q.grain).toBeUndefined()
    expect(q.filters).toHaveLength(2)
  })
  it('splits a time chart by a dimension without a comparison', () => {
    expect(buildQuery({ id: 'x', type: 'bar', w: 2, h: 2, dim: 'status', split: true, compare: 'year', series: [{ measure: 'orders.placed' }] }, { period: p })).toMatchObject({ split: true, dim: 'status', compare: 'none' })
  })
})

const res = (over: Partial<WidgetResult>): WidgetResult => ({ labels: [], kind: 'total', series: [], from: '2026-12-01', to: '2026-12-03', ...over })
const series = (over = {}) => ({ key: 's0', measure: 'orders.placed', label: '', format: 'count' as const, better: 'up' as const, total: 10, compareTotal: 8, values: [], ...over })

describe('widget views', () => {
  it('draws ranked bars and tables by dimension value', () => {
    const r = res({ kind: 'dim', labels: ['shipped', 'pending'], series: [series({ values: [7, 3] })] })
    render(<DimView cfg={{ id: 'x', type: 'hbar', w: 2, h: 2 }} result={r} dimLabel="orderStatus" />)
    expect(screen.getByText('Shipped')).toBeTruthy()
    cleanup()
    render(<TableView result={r} dimLabel="orderStatus" dimName="Order status" />)
    expect(screen.getByText('Order status')).toBeTruthy()
    expect(screen.getByText('7')).toBeTruthy()
  })
  it('draws a pie, a funnel and progress to a target', () => {
    const r = res({ kind: 'dim', labels: ['mobile', 'desktop'], series: [series({ values: [6, 4] })] })
    const { container } = render(<DimView cfg={{ id: 'x', type: 'pie', w: 2, h: 2 }} result={r} dimLabel="device" />)
    expect(container.querySelectorAll('circle').length).toBeGreaterThan(1)
    cleanup()
    render(<FunnelView result={res({ series: [series({ total: 100 }), series({ key: 's1', measure: 'orders.value', total: 25 })] })} />)
    expect(screen.getByText('25%')).toBeTruthy()
    cleanup()
    render(<ProgressView cfg={{ id: 'x', type: 'progress', w: 1, h: 1, target: 20 }} result={res({ series: [series()] })} />)
    expect(screen.getByText('50% of 20')).toBeTruthy()
  })
  it('draws a time chart, weekday buckets as named days', () => {
    const r = res({ kind: 'time', grain: 'day', labels: ['2026-12-01', '2026-12-02'], series: [series({ values: [1, 2], compareValues: [0, 1] })] })
    render(<TimeView cfg={{ id: 'x', type: 'line', w: 2, h: 2 }} result={r} />)
    expect(screen.getAllByText('Orders placed').length).toBeGreaterThan(0)
    cleanup()
    render(<TimeView cfg={{ id: 'x', type: 'bar', w: 2, h: 2 }} result={res({ kind: 'time', grain: 'weekday', labels: ['1', '2'], series: [series({ values: [4, 5] })] })} />)
    expect(screen.getByText('Monday')).toBeTruthy()
  })
  it("prints what Jeffi charges in rupees in every country, off the axis of the store's own money abroad", () => {
    const spend = series({ measure: 'ai.spend', format: 'charge', total: 1250, values: [500, 750] })
    const tile = () => render(<TileView cfg={{ id: 'x', type: 'tile', w: 1, h: 1 }} result={res({ series: [spend] })} />)
    const chart = () => render(<TimeView cfg={{ id: 'x', type: 'line', w: 2, h: 2 }} result={res({ kind: 'time', grain: 'day', labels: ['2026-12-01', '2026-12-02'], series: [spend] })} />)
    tile()
    expect(screen.getByText('₹1,250')).toBeTruthy()
    cleanup()
    chart()
    expect(screen.getAllByText('AI spend').length).toBeGreaterThan(0)
    cleanup()
    region = GERMANY
    tile()
    expect(screen.getByText('₹1,250')).toBeTruthy()
    cleanup()
    chart()
    expect(screen.getAllByText('AI spend (₹)').length).toBeGreaterThan(0)
  })
})

describe('editor parts', () => {
  it('finds a metric by typing and picks it with Enter', () => {
    const pick = vi.fn()
    render(<MetricPicker catalog={CATALOG} value={undefined} onChange={pick} />)
    const box = screen.getByRole('combobox')
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: 'order value' } })
    expect(screen.getAllByRole('option')).toHaveLength(1)
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(pick).toHaveBeenCalledWith('orders.value')
  })

  it('adds and removes filter rows', () => {
    const change = vi.fn()
    const dims = CATALOG.cubes[0].dims
    render(<FiltersField dims={dims} value={[]} onChange={change} />)
    fireEvent.click(screen.getByText('Add filter'))
    expect(change).toHaveBeenCalledWith([{ dim: 'status', op: 'is', values: [] }])
    cleanup()
    render(<FiltersField dims={dims} value={[{ dim: 'city', op: 'contains', values: ['Che'] }]} onChange={change} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove filter' }))
    expect(change).toHaveBeenLastCalledWith([])
  })

  it('only offers dimensions every series shares', () => {
    expect(sharedDims(CATALOG, { id: 'x', type: 'line', w: 2, h: 2, series: [{ measure: 'orders.placed' }, { measure: 'orders.value' }] }).map((d) => d.id)).toEqual(['status', 'city'])
    expect(sharedDims(CATALOG, { id: 'x', type: 'line', w: 2, h: 2, series: [{ measure: 'orders.placed' }, { measure: 'traffic.sessions' }] })).toEqual([])
  })

  it('edits a catalog widget and swaps a page default for a metric', () => {
    const change = vi.fn()
    const cfg: WidgetConfig = { id: 'x', type: 'line', w: 2, h: 2, series: [{ measure: 'orders.placed' }] }
    render(<WidgetForm cfg={cfg} onChange={change} catalog={CATALOG} kind="blocks" pageRange="page" />)
    expect(screen.getByText('Split by')).toBeTruthy()
    fireEvent.click(screen.getByText('Add another metric'))
    expect(change.mock.calls[0][0].series).toHaveLength(2)
    cleanup()
    render(<WidgetForm cfg={{ id: 'b', builtin: 'b', type: 'tile', w: 1, h: 1 }} onChange={change} catalog={CATALOG} kind="kpis" builtin={{ id: 'b', label: 'Orders', kpi: true, titled: false }} pageRange="page" />)
    fireEvent.click(screen.getByText('Use a metric of my choice instead'))
    expect(change.mock.lastCall![0]).toMatchObject({ id: 'b', type: 'tile', series: [] })
    expect(change.mock.lastCall![0].builtin).toBeUndefined()
  })

  it('lists, reorders and saves widgets in the editor', async () => {
    const save = vi.fn().mockResolvedValue(null)
    const widgets: WidgetConfig[] = [
      { id: 'w1', type: 'line', w: 2, h: 2, series: [{ measure: 'orders.placed' }] },
      { id: 'w2', type: 'tile', w: 1, h: 1, series: [{ measure: 'orders.value' }], title: 'Sales' },
    ]
    render(<WidgetEditor open onClose={() => {}} title="Edit" kind="blocks" widgets={widgets} onSave={save} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Move up' })[1])
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(save).toHaveBeenCalled())
    expect(save.mock.calls[0][0].map((w: WidgetConfig) => w.id)).toEqual(['w2', 'w1'])
  })
})

describe('WidgetGrid', () => {
  it('keeps tiles in the KPI grid and puts charts under it', async () => {
    const widgets: WidgetConfig[] = [
      { id: 'k', builtin: 'k', type: 'tile', w: 1, h: 1 },
      { id: 'n', type: 'number', w: 2, h: 1, series: [{ measure: 'orders.placed' }], title: 'Big' },
    ]
    const { container } = render(<WidgetGrid kind="kpis" widgets={widgets} builtin={() => <Kpi label="Built in" value="1" />} ctx={{}} />)
    expect(container.querySelectorAll('.kpi-grid > div > *')).toHaveLength(1)
    expect(screen.getByText('Big')).toBeTruthy()
    expect(await screen.findByText('42')).toBeTruthy()
    cleanup()
    render(<CatalogWidget cfg={{ id: 'e', type: 'line', w: 2, h: 2, series: [] }} ctx={{}} />)
    expect(screen.getByText('Pick a metric.')).toBeTruthy()
  })
})
