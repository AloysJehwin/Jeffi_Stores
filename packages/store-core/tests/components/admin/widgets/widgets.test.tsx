import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest'
import { cloneElement } from 'react'
import { act, render, screen, cleanup, fireEvent } from '@testing-library/react'

vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn().mockResolvedValue(true) }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('from=2026-12-01&to=2026-12-07') }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import { Kpi } from '@/components/admin/kit/core'
import { Section } from '@/components/admin/kit/core'
import { SplitRow } from '@/components/admin/kit/split-row'
import { WidgetArea, currentWidgets, pageContext } from '@/components/admin/widgets/WidgetArea'
import { WidgetHostContext } from '@/components/admin/widgets/stores'
import { HOLD_MS } from '@/components/admin/widgets/card-press'
import { WidgetGrid } from '@/components/admin/widgets/WidgetGrid'
import { CardBoundary } from '@/components/admin/widgets/CardBoundary'
import { BuiltinExtras, SmallLine, notFollowed } from '@/components/admin/widgets/CardParts'
import { CatalogWidget } from '@/components/admin/widgets/CatalogWidget'
import { buildQuery } from '@/components/admin/widgets/query'
import { sharedDims } from '@/components/admin/widgets/adjust/edit'
import { MetricPicker } from '@/components/admin/widgets/MetricPicker'
import { FiltersField } from '@/components/admin/widgets/FiltersField'
import { DimView, FunnelView, ProgressView, TableView, TileView, TimeView } from '@/components/admin/widgets/WidgetViews'
import type { WidgetConfig, WidgetResult } from '@/lib/dashboards/types'
import { CATALOG, answer, json } from './catalog'

const tileLayout = {
  v: 1,
  widgets: [
    { id: 'b', builtin: 'b', type: 'tile', w: 1, h: 1, title: 'Paid orders' },
    { id: 'w1', type: 'tile', w: 1, h: 1, series: [{ measure: 'orders.placed' }] },
  ],
}

const fetchMock = vi.fn((url: string, init?: RequestInit) => answer(url, init, { mine: { 'test.custom.kpis': tileLayout }, store: {}, canPublish: false }))

beforeAll(async () => {
  vi.stubGlobal('fetch', fetchMock)
  // The settings pop-up loads lazily: load it once here, not inside a test's one-second wait.
  await import('@/components/admin/widgets/adjust/AdjustDialog')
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
    expect([...container.querySelectorAll('[data-widget]')].map((el) => el.getAttribute('data-widget'))).toEqual(['a', 'b'])
    expect(screen.getByRole('button', { name: 'Adjust the cards here' })).toBeTruthy()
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
})

describe('the page a card is on', () => {
  it('follows the dates and filters the page keeps itself, and names the filters it cannot follow', async () => {
    fetchMock.mockClear()
    const filters = [{ dim: 'status', op: 'is' as const, values: ['shipped'] }, { dim: 'device', op: 'is' as const, values: ['mobile'] }]
    render(
      <WidgetArea area="test.custom.kpis" period={{ from: '2026-11-01', to: '2026-11-30' }} filters={filters} unfiltered={['Payment']}>
        {kpis.props.children}
      </WidgetArea>
    )
    expect(await screen.findByText('42')).toBeTruthy()
    const q = JSON.parse(String(fetchMock.mock.calls.find(([u]) => u === '/api/admin/analytics/query')![1]?.body))
    expect([q.from, q.to]).toEqual(['2026-11-01', '2026-11-30'])
    expect(q.filters).toEqual(filters)
    // Orders have no device: the card says so, with the page's filter that no card can follow.
    expect(await screen.findByText('Not filtered by Payment and Device')).toBeTruthy()
  })
  it('a page without dates gives none, so a card following it does not claim them', () => {
    expect(pageContext(null, null, '2026-12-29').period).toBeNull()
    expect(pageContext('2026-12-01', '2026-12-07', '2026-12-29', 'year')).toEqual({ period: { from: '2026-12-01', to: '2026-12-07' }, compare: 'year' })
  })
})

describe('a card that fails', () => {
  it('a split by weekday that found nothing says so instead of breaking', () => {
    const cfg: WidgetConfig = { id: 'w', type: 'line', w: 2, h: 2, series: [{ measure: 'orders.placed' }], dim: 'city', split: true, grain: 'weekday' }
    render(<TimeView cfg={cfg} result={{ kind: 'time', grain: 'weekday', labels: ['1', '2', '3', '4', '5', '6', '7'], series: [], from: '2026-12-01', to: '2026-12-07' } as WidgetResult} />)
    expect(screen.getByText('No data for these dates.')).toBeTruthy()
  })
  it('says so in its own place, and the cards around it stay', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const Broken = (): JSX.Element => {
      throw new Error('broken card')
    }
    const widgets: WidgetConfig[] = [
      { id: 'x', builtin: 'x', type: 'tile', w: 1, h: 1, title: 'Returns' },
      { id: 'w1', type: 'tile', w: 1, h: 1, series: [{ measure: 'orders.placed' }] },
    ]
    render(<WidgetGrid kind="kpis" widgets={widgets} builtin={() => <Broken />} ctx={{}} />)
    const failed = screen.getByRole('alert')
    expect(failed.textContent).toContain('Returns')
    expect(failed.textContent).toContain('This card could not be shown.')
    // Still the card's place: its settings open from it as before.
    expect(failed.getAttribute('data-widget')).toBe('x')
    expect(await screen.findByText('42')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(screen.getByRole('alert')).toBeTruthy()
    quiet.mockRestore()
  })
  it('draws the card again on Retry, and once its settings change', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    let broken = true
    const Flaky = () => {
      if (broken) throw new Error('broken card')
      return <p>Drawn</p>
    }
    const card = (version: string) => <CardBoundary id="w" version={version} title="Returns"><Flaky /></CardBoundary>
    const { rerender } = render(card('1'))
    expect(screen.getByRole('alert').textContent).toContain('Returns')
    broken = false
    rerender(card('1'))
    expect(screen.getByRole('alert')).toBeTruthy()
    rerender(card('2'))
    expect(screen.getByText('Drawn')).toBeTruthy()
    broken = true
    rerender(card('3'))
    expect(screen.getByRole('alert')).toBeTruthy()
    broken = false
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(screen.getByText('Drawn')).toBeTruthy()
    quiet.mockRestore()
  })
})

describe('every card on its own', () => {
  const touch = { pointerType: 'touch', isPrimary: true, clientX: 50, clientY: 50 }
  const paper = (el: Element) => el.closest<HTMLElement>('[data-widget]')!

  it('offers the card under the mouse, and opens that card', async () => {
    render(<WidgetArea area="test.hover.kpis">{kpis.props.children}</WidgetArea>)
    expect(screen.queryByRole('button', { name: /^Adjust (Revenue|Orders)$/ })).toBeNull()
    fireEvent.pointerOver(screen.getByText('Orders'), { pointerType: 'mouse' })
    fireEvent.click(screen.getByRole('button', { name: 'Adjust Orders' }))
    expect(await screen.findByRole('dialog', { name: 'Adjust Orders' })).toBeTruthy()
  })

  it('opens a card held on a touch screen, not one that is tapped or scrolled over', async () => {
    vi.useFakeTimers()
    try {
      const clicked = vi.fn()
      render(
        <WidgetArea area="test.hold.kpis">
          <Kpi key="a" label="Revenue" value="₹1,200" />
          <Kpi key="b" label="Orders" value={'3'} />
        </WidgetArea>
      )
      document.addEventListener('click', clicked)
      const card = paper(screen.getByText('Orders'))
      fireEvent.pointerDown(card, touch)
      fireEvent.pointerUp(card, touch)
      fireEvent.pointerDown(card, touch)
      fireEvent.pointerMove(card, { ...touch, clientY: 80 })
      vi.advanceTimersByTime(HOLD_MS * 2)
      fireEvent.pointerDown(card, { ...touch, pointerType: 'mouse' })
      act(() => void vi.advanceTimersByTime(HOLD_MS * 2))
      expect(screen.queryByRole('dialog')).toBeNull()

      fireEvent.pointerDown(card, touch)
      expect(card.hasAttribute('data-held')).toBe(true)
      await act(async () => void vi.advanceTimersByTime(HOLD_MS + 10))
      expect(screen.getByRole('dialog')).toBeTruthy()
      expect(card.hasAttribute('data-held')).toBe(false)
      // The click the lifted finger makes reaches nobody.
      fireEvent.pointerUp(card, touch)
      fireEvent.click(card)
      expect(clicked).not.toHaveBeenCalled()
      vi.advanceTimersByTime(400)
      fireEvent.click(card)
      expect(clicked).toHaveBeenCalledTimes(1)
      document.removeEventListener('click', clicked)
    } finally {
      vi.useRealTimers()
    }
  })

  it('takes the browser menu of a held link for the hold', async () => {
    vi.useFakeTimers()
    try {
      render(
        <WidgetArea area="test.menu.kpis">
          <Kpi key="a" label="Revenue" value="1" href="/admin/revenue" />
        </WidgetArea>
      )
      const card = paper(screen.getByText('Revenue'))
      expect(fireEvent.contextMenu(card)).toBe(true)
      fireEvent.pointerDown(card, touch)
      let open = true
      await act(async () => void (open = fireEvent.contextMenu(card)))
      expect(open).toBe(false)
      expect(screen.getByRole('dialog')).toBeTruthy()
      // Some phones send it only after the hold.
      expect(fireEvent.contextMenu(card)).toBe(false)
      fireEvent.pointerUp(card, touch)
      vi.advanceTimersByTime(400)
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaves a card inside another area to that area', async () => {
    render(
      <WidgetArea area="test.outer.blocks" kind="blocks">
        <Section key="box" title="Box">
          <WidgetArea area="test.inner.kpis">
            <Kpi key="in" label="Inside" value="1" />
          </WidgetArea>
        </Section>
      </WidgetArea>
    )
    fireEvent.pointerOver(screen.getByText('Inside'), { pointerType: 'mouse' })
    expect(screen.getByRole('button', { name: 'Adjust Inside' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Adjust Box' })).toBeNull()
  })

  it('takes a SplitRow as its two cards, also when a server page has written it out', () => {
    const wide = <Section title="Trend">w</Section>
    const narrow = <Section title="Share">n</Section>
    const ids = (c: HTMLElement) => [...c.querySelectorAll('[data-widget]')].map((el) => el.getAttribute('data-widget'))
    const asPart = render(<WidgetArea area="test.split.blocks" kind="blocks"><SplitRow key="top" wide={wide} narrow={narrow} narrowFirst /></WidgetArea>)
    expect(ids(asPart.container)).toEqual(['top_narrow', 'top_wide'])
    const written = render(<WidgetArea area="test.written.blocks" kind="blocks">{cloneElement(SplitRow({ wide, narrow, narrowFirst: true }), { key: 'top' })}</WidgetArea>)
    expect(ids(written.container)).toEqual(['top_narrow', 'top_wide'])
    expect(written.container.innerHTML.replace('test.written', 'test.split')).toBe(asPart.container.innerHTML)
  })

  it('takes a group of cards as its cards, each with its own name', () => {
    const ids = (c: HTMLElement) => [...c.querySelectorAll('[data-widget]')].map((el) => el.getAttribute('data-widget'))
    const { container } = render(<WidgetArea area="test.group.kpis">{kpis}</WidgetArea>)
    expect(ids(container)).toEqual(['a', 'b'])
    expect(container.querySelectorAll('.kpi-grid > div > *')).toHaveLength(2)
    fireEvent.pointerOver(screen.getByText('Orders'), { pointerType: 'mouse' })
    expect(screen.getByRole('button', { name: 'Adjust Orders' })).toBeTruthy()
    const plain = render(
      <WidgetArea area="test.group.blocks" kind="blocks" className="grid gap-4">
        <div><h3>Cities</h3></div>
        <>
          <div><h3>Buyers</h3></div>
          <div><h3>Sellers</h3></div>
        </>
      </WidgetArea>
    )
    expect(ids(plain.container)).toEqual(['i0', 'i1_0', 'i1_1'])
  })

  it('shows a layout saved when the group was one card with all its cards', async () => {
    const saved = { v: 1, widgets: [{ id: 'i0', builtin: 'i0', type: 'number', w: 1, h: 2 }, { id: 'w1', type: 'tile', w: 1, h: 1, title: 'Placed', series: [{ measure: 'orders.placed' }] }] }
    fetchMock.mockImplementationOnce(async () => json({ mine: { 'test.oldgroup.kpis': saved }, store: {}, canPublish: false }))
    render(
      <WidgetHostContext.Provider value={{ layouts: '/api/old-group', catalog: true }}>
        <WidgetArea area="test.oldgroup.kpis">{kpis}</WidgetArea>
      </WidgetHostContext.Provider>
    )
    expect(await screen.findByText('Placed')).toBeTruthy()
    expect(screen.getByText('Revenue')).toBeTruthy()
    expect(screen.getByText('Orders')).toBeTruthy()
  })

  it('names a card without a title by its heading, and marks it by its place', () => {
    render(
      <WidgetArea area="test.plain.blocks" kind="blocks" className="grid gap-4">
        <div><h3>Top cities</h3></div>
        <div><h3>Top buyers</h3></div>
      </WidgetArea>
    )
    fireEvent.pointerOver(screen.getByText('Top buyers'), { pointerType: 'mouse' })
    expect(screen.getByRole('button', { name: 'Adjust Top buyers' })).toBeTruthy()
  })

  it('dresses a page card as chosen and leaves the page as it is', async () => {
    const look = { a: { color: 'blue', tint: true, size: 'l', icon: 'cart', note: 'Without tax', link: '/admin/orders', show: { delta: false } } }
    const saved = { v: 1, widgets: ['a', 'b'].map((id) => ({ id, builtin: id, type: 'tile', w: 1, h: 2, ...(id === 'a' ? look.a : {}) })), seen: ['a', 'b'] }
    fetchMock.mockImplementationOnce(async () => json({ mine: { 'test.look.kpis': saved }, store: {}, canPublish: false }))
    const { container } = render(
      <WidgetHostContext.Provider value={{ layouts: '/api/look', catalog: false }}>
        <WidgetArea area="test.look.kpis">
          <Kpi key="a" label="Revenue" value="9" delta={0.5} />
          <Kpi key="b" label="Orders" value="3" delta={0.25} />
        </WidgetArea>
      </WidgetHostContext.Provider>
    )
    expect(await screen.findByRole('img', { name: 'Without tax' })).toBeTruthy()
    expect(fetchMock.mock.calls.at(-1)![0]).toBe('/api/look')
    // The list behind it opens over the page's dates.
    expect(container.querySelector('[data-widget="a"]')!.getAttribute('href')).toBe('/admin/orders?from=2026-12-01&to=2026-12-07')
    expect(screen.getByText('9').className).toContain('text-2xl')
    expect(screen.getByText('9').style.color).toBeTruthy()
    expect(screen.queryByText('50.0%')).toBeNull()
    expect(screen.getByText('25.0%')).toBeTruthy()
    expect(screen.getByText('3').className).toContain('text-lg')
  })

  it('shows a card the page got after the layout was saved, not one that was taken out', () => {
    const own = ['a', 'b', 'c'].map((id) => ({ id, builtin: id, type: 'tile' as const, w: 1 as const, h: 2 as const }))
    const kids = own.map((w) => ({ id: w.id, items: [{ id: w.id }] }))
    expect(currentWidgets({ v: 1, widgets: [own[1]], seen: ['a', 'b'] }, kids, own).map((w) => w.id)).toEqual(['b', 'c'])
    expect(currentWidgets({ v: 1, widgets: [own[1]] }, kids, own).map((w) => w.id)).toEqual(['b'])
  })

  it('keeps a layout saved while the page keyed its cards by their labels', () => {
    const own = ['total', 'pending', 'rejected'].map((id) => ({ id, builtin: id, type: 'tile' as const, w: 1 as const, h: 2 as const }))
    const kids = [
      { id: 'total', items: [{ id: 'total', label: 'Total' }] },
      { id: 'pending', items: [{ id: 'pending', label: 'In review' }] },
      { id: 'rejected', items: [{ id: 'rejected', label: 'Rejected' }] },
    ]
    // Stored before: 'In review' renamed and coloured, 'Total' hidden.
    const stored = { v: 1 as const, widgets: [{ id: 'In_review', builtin: 'In_review', type: 'tile' as const, w: 2 as const, h: 2 as const, title: 'Waiting' }, { id: 'Rejected', builtin: 'Rejected', type: 'tile' as const, w: 1 as const, h: 2 as const }], seen: ['Total', 'In_review', 'Rejected'] }
    expect(currentWidgets(stored, kids, own).map((w) => [w.builtin, w.title ?? null, w.w])).toEqual([['pending', 'Waiting', 2], ['rejected', null, 1]])
    // Two cards whose labels read alike: neither takes the saved one.
    const alike = [{ id: 'a', items: [{ id: 'a', label: 'कुल' }] }, { id: 'b', items: [{ id: 'b', label: 'नया' }] }]
    expect(currentWidgets({ v: 1, widgets: [{ id: '___', builtin: '___', type: 'tile', w: 1, h: 2 }] }, alike, own.slice(0, 2)).map((w) => w.builtin)).toEqual(['___'])
  })

  it('counts a row saved as one card as its two', () => {
    const own = [{ id: 'top_wide', builtin: 'top_wide', type: 'number' as const, w: 't2' as const, h: 2 as const }, { id: 'top_narrow', builtin: 'top_narrow', type: 'number' as const, w: 't1' as const, h: 2 as const }]
    const kids = [{ id: 'top', row: true, items: own.map((w) => ({ id: w.id })) }]
    expect(currentWidgets({ v: 1, widgets: [{ id: 'top', builtin: 'top', type: 'number', w: 2, h: 2 }] }, kids, own)).toEqual(own)
  })

  it('takes no room while an area opened from outside has no card', async () => {
    const opener = { current: null as (() => void) | null }
    const { container } = render(<WidgetArea area="test.empty.kpis" opener={opener} />)
    expect(container.innerHTML).toBe('')
    act(() => opener.current!())
    expect(await screen.findByRole('dialog')).toBeTruthy()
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
  it('asks a tile for steps only when it draws its small line', () => {
    const tile: WidgetConfig = { id: 'x', type: 'tile', w: 1, h: 1, series: [{ measure: 'orders.placed' }] }
    expect(buildQuery(tile, { period: p })!.grain).toBeUndefined()
    expect(buildQuery({ ...tile, show: { spark: true } }, { period: p })!.grain).toBe('auto')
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

describe('a tile with more on it', () => {
  const tile: WidgetConfig = { id: 't', type: 'tile', w: 1, h: 1, series: [{ measure: 'orders.placed' }, { measure: 'orders.value' }] }
  const two = res({ labels: ['2026-12-01', '2026-12-02'], kind: 'time', series: [series({ values: [4, 6] }), series({ key: 's1', measure: 'orders.value', format: 'money', total: 123456, compareTotal: null })] })

  it('stands the further values under the first, short if told so', () => {
    render(<TileView cfg={{ ...tile, num: { short: true } }} result={two} />)
    expect(screen.getByText('10')).toBeTruthy()
    expect(screen.getByText('₹1.2L')).toBeTruthy()
  })
  it('draws the small line and the goal', () => {
    const { container } = render(<TileView cfg={{ ...tile, target: 40, show: { spark: true } }} result={two} />)
    expect(container.querySelector('[data-part="line"]')).toBeTruthy()
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('25')
    expect(screen.getByText('25% of 40')).toBeTruthy()
  })
  it('colours the value by the first rule it meets', () => {
    const rules = [{ op: 'lt' as const, value: 5, tone: 'red' as const }, { op: 'lt' as const, value: 20, tone: 'amber' as const }]
    render(<TileView cfg={{ ...tile, color: 'blue', alerts: rules }} result={two} />)
    expect(screen.getByText('10').style.color).toBe('rgb(217 119 6)')
  })
  it('puts values of the catalog under a page card, and says when it cannot', async () => {
    const page: WidgetConfig = { id: 'a', builtin: 'a', type: 'tile', w: 1, h: 1, extras: [{ measure: 'orders.placed' }] }
    const { unmount } = render(<BuiltinExtras cfg={page} ctx={{ period: { from: '2026-11-01', to: '2026-11-07' } }} />)
    expect(await screen.findByText('42')).toBeTruthy()
    expect(screen.getByText('5.0%')).toBeTruthy()
    unmount()
    fetchMock.mockImplementationOnce(async () => json({ error: 'Could not load this widget.' }, 500))
    render(<BuiltinExtras cfg={page} ctx={{ period: { from: '2026-10-01', to: '2026-10-07' } }} />)
    expect(await screen.findByText('Could not load this widget.')).toBeTruthy()
  })
  it('draws no line through a single point', () => {
    expect(render(<SmallLine values={[3]} />).container.innerHTML).toBe('')
  })
  it('writes the change as an amount or as the earlier value', () => {
    const one = res({ series: [series()] })
    const { rerender } = render(<TileView cfg={{ ...tile, deltaAs: 'abs' }} result={one} />)
    expect(screen.getByText('+2')).toBeTruthy()
    rerender(<TileView cfg={{ ...tile, deltaAs: 'value' }} result={one} />)
    expect(screen.getByText('from 8')).toBeTruthy()
    rerender(<TileView cfg={tile} result={one} />)
    expect(screen.getByText('25.0%')).toBeTruthy()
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
    expect(sharedDims(CATALOG, [{ measure: 'orders.placed' }, { measure: 'orders.value' }]).map((d) => d.id)).toEqual(['status', 'city'])
    expect(sharedDims(CATALOG, [{ measure: 'orders.placed' }, { measure: 'traffic.sessions' }])).toEqual([])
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

describe('the money of an ads account', () => {
  it("stands in the account's currency, not the store's", async () => {
    const base = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url !== '/api/admin/analytics/query') return base(url, init)
      const spend = { key: 's0', measure: 'orders.value', label: '', format: 'money', better: 'down', total: 1250, compareTotal: null, values: [] }
      return json({ result: { labels: [], kind: 'total', currency: 'USD', from: '2026-12-01', to: '2026-12-28', series: [spend] } })
    })
    try {
      render(<CatalogWidget cfg={{ id: 'g', type: 'tile', w: 1, h: 1, series: [{ measure: 'orders.value' }] }} ctx={{}} />)
      expect(await screen.findByText(/\$1,250/)).toBeTruthy()
    } finally {
      fetchMock.mockImplementation(base)
    }
  })
})

describe("a list's filter on a card of other data", () => {
  it('is named as not followed', () => {
    const cfg: WidgetConfig = { id: 'x', type: 'tile', w: 1, h: 1, series: [{ measure: 'orders.placed' }] }
    const f = { dim: 'status', op: 'is' as const, values: ['requested'] }
    expect(notFollowed(cfg, { filters: [{ ...f, cube: 'returns' }] }, CATALOG as never, (l) => l)).toEqual(['orderStatus'])
    expect(notFollowed(cfg, { filters: [{ ...f, cube: 'orders' }] }, CATALOG as never, (l) => l)).toEqual([])
  })
})
