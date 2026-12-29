import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'
import { useRef } from 'react'
import { act, render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('from=2026-12-01&to=2026-12-07') }))

import { TrendChart } from '@/components/admin/kit/charts'
import { Dialog } from '@/components/admin/kit/dialog'
import { useKeyboardFit } from '@/components/admin/kit/keyboard-inset'
import { BoardRow } from '@/components/admin/widgets/BoardRow'
import { ColumnsChart, markWidth } from '@/components/admin/widgets/ColumnsChart'
import { deliver } from '@/components/admin/widgets/download'
import { HeatView, MapView } from '@/components/admin/widgets/MoreViews'
import { fitToPhone, PHONE_STEPS } from '@/components/admin/widgets/query'
import { DimView, NumberView, TableView, TileView } from '@/components/admin/widgets/WidgetViews'
import type { DashboardDoc, ResultSeries, WidgetConfig, WidgetQuery, WidgetResult } from '@/lib/dashboards/types'

// Everything here as on a phone (375 px), unless a test says otherwise.
let phone = true
let coarse = false
const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')
beforeAll(() => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: (phone && q.includes('max-width')) || (coarse && q.includes('pointer: coarse')), addEventListener: () => {}, removeEventListener: () => {} }))
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 600 })
})
afterAll(() => {
  if (width) Object.defineProperty(HTMLElement.prototype, 'clientWidth', width)
})
beforeEach(() => {
  phone = true
  coarse = false
})
afterEach(cleanup)

const res = (over: Partial<WidgetResult>): WidgetResult => ({ labels: [], kind: 'total', series: [], from: '2026-12-01', to: '2026-12-07', ...over })
const s = (over: Partial<ResultSeries> = {}): ResultSeries => ({ key: 's0', measure: 'orders.placed', label: '', format: 'count', better: 'up', total: 10, compareTotal: 8, values: [], ...over })
const card = (over: Partial<WidgetConfig>): WidgetConfig => ({ id: 'x', type: 'tile', w: 1, h: 1, ...over })

describe('charts read by a finger', () => {
  const bars = (labels: string[], values: number[]) => [
    { key: 'x', label: 'Online', color: '#2563eb', kind: 'bar' as const, values, text: (v: number | null) => (v ?? 0).toLocaleString('en-IN') },
    { key: 'y', label: 'Shop', color: '#ea580c', kind: 'bar' as const, values: labels.map(() => 1), text: (v: number | null) => String(v ?? 0) },
  ]
  const chart = (labels: string[], values: number[]) =>
    render(<ColumnsChart labels={labels} series={bars(labels, values)} stack marks height={200} step={(k) => k.toUpperCase()} ticks={[String, String]} ariaLabel="Orders" />)

  it('bars: a tap reads a step and keeps it when the finger lifts; a second tap on it puts it away', () => {
    chart(['a', 'b'], [2, 3])
    const svg = screen.getByRole('group', { name: 'Orders' }).querySelector('svg')!
    fireEvent.pointerDown(svg, { pointerType: 'touch', clientX: 450, clientY: 100 })
    expect(screen.getByRole('status').textContent).toContain('B')
    fireEvent.pointerUp(svg, { pointerType: 'touch' })
    fireEvent.pointerLeave(svg, { pointerType: 'touch' })
    expect(screen.getByRole('status').textContent).toContain('B')
    fireEvent.pointerDown(svg, { pointerType: 'touch', clientX: 450, clientY: 100 })
    expect(screen.queryByRole('status')).toBeNull()
    // A mouse reads where it is and lets go when it leaves.
    fireEvent.pointerMove(svg, { pointerType: 'mouse', clientX: 150, clientY: 100 })
    expect(screen.getByRole('status').textContent).toContain('A')
    fireEvent.pointerLeave(svg, { pointerType: 'mouse' })
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('lines: the point a finger read stays when the finger lifts', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 300, height: 200, right: 300, bottom: 200, x: 0, y: 0, toJSON: () => ({}) } as DOMRect)
    try {
      const points = [{ label: '2026-12-01', a: 1 }, { label: '2026-12-02', a: 2 }]
      const { container } = render(<TrendChart points={points} series={[{ key: 'a', label: 'Orders', color: '#2563eb', kind: 'line', axis: 'count' }]} ariaLabel="Orders" />)
      const canvas = container.querySelector<HTMLElement>('[role="img"]')!
      const guide = () => container.querySelector('line[stroke-dasharray="4 3"]')
      fireEvent.pointerDown(canvas, { pointerType: 'touch', clientX: 290, clientY: 50 })
      expect(guide()).toBeTruthy()
      fireEvent.pointerLeave(canvas, { pointerType: 'touch' })
      expect(guide()).toBeTruthy()
      fireEvent.pointerLeave(canvas, { pointerType: 'mouse' })
      expect(guide()).toBeNull()
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('bars: the key stands under the chart, and a number only on bars it fits', () => {
    const few = chart(['a', 'b'], [1234, 2345])
    expect(few.container.querySelector('[data-part="legend"]')!.className).toContain('max-md:order-last')
    expect(few.container.querySelectorAll('text.font-medium').length).toBe(2)
    cleanup()
    const days = Array.from({ length: 30 }, (_, i) => `d${i}`)
    const many = chart(days, days.map(() => 1234))
    expect(many.container.querySelectorAll('text.font-medium').length).toBe(0)
    expect(markWidth('1,234')).toBeGreaterThan(30)
  })

  it('a week of hours: three-hour blocks summed, short day names, and a line saying what the finger is on', () => {
    const r = res({ kind: 'time', grain: 'weekday_hour', labels: ['1-9', '1-10', '3-18'], series: [s({ values: [5, 7, 10] })] })
    const { container } = render(<HeatView cfg={card({ type: 'heat' })} result={r} adds />)
    expect(container.querySelectorAll('[data-at]')).toHaveLength(56)
    expect(screen.getByText('Mon')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe('Most: Monday 09–12 · 12')
    fireEvent.pointerDown(container.querySelector('[data-at="3-6"]')!, { pointerType: 'touch' })
    expect(screen.getByRole('status').textContent).toBe('Wednesday 18–21 · 10')
    cleanup()
    // Values that don't add up (an average) keep their hours.
    const own = render(<HeatView cfg={card({ type: 'heat' })} result={r} />)
    expect(own.container.querySelectorAll('[data-at]')).toHaveLength(168)
  })

  it('the map of states: at first the largest, then the state a finger taps', () => {
    const r = res({ kind: 'dim', labels: ['tamil nadu', 'KA'], series: [s({ values: [10, 5] })] })
    const { container } = render(<MapView cfg={card({ type: 'map' })} result={r} dimLabel="state" />)
    expect(screen.getByRole('status').textContent).toBe('Most: Tamil Nadu · 10')
    fireEvent.pointerDown(container.querySelector('[data-at="KA"]')!, { pointerType: 'touch' })
    expect(screen.getByRole('status').textContent).toBe('Karnataka · 5')
  })

  it('ranked bars wrap a long name rather than cutting it', () => {
    const long = 'Ready-made gifts and hampers for weddings and festivals'
    render(<DimView cfg={card({ type: 'hbar' })} result={res({ kind: 'dim', labels: [long, 'Toys'], series: [s({ values: [5, 3] })] })} />)
    expect(screen.getByText(long).className).toContain('max-md:whitespace-normal')
  })

  it('a long chart is asked for in fewer steps on a phone', () => {
    const q = (grain: WidgetQuery['grain'], from: string, to = '2026-12-31'): WidgetQuery => ({ series: [{ measure: 'orders.placed' }], grain, from, to })
    expect(fitToPhone(q('day', '2026-01-01'), 'line').grain).toBe('month')
    expect(fitToPhone(q('day', '2026-10-03'), 'bar').grain).toBe('week')
    const month = q('day', '2026-12-01')
    expect(fitToPhone(month, 'line')).toBe(month)
    expect(fitToPhone(q('auto', '2026-12-01'), 'area').grain).toBe('day')
    expect(fitToPhone(q('day', '2026-01-01'), 'tile').grain).toBe('day')
    phone = false
    expect(fitToPhone(q('day', '2026-01-01'), 'line').grain).toBe('day')
    expect(PHONE_STEPS).toBeLessThanOrEqual(60)
  })
})

describe('numbers told in words, not by colour alone', () => {
  const rules = [{ op: 'lt' as const, value: 20, tone: 'red' as const }]

  it('a limit the value has passed', () => {
    const { container } = render(<TileView cfg={card({ alerts: rules })} result={res({ series: [s()] })} />)
    expect(screen.getByText('Below 20')).toBeTruthy()
    expect(container.querySelector('[data-part="limit"]')).toBeTruthy()
    cleanup()
    render(<TileView cfg={card({ alerts: rules })} result={res({ series: [s({ total: 30 })] })} />)
    expect(screen.queryByText('Below 20')).toBeNull()
    cleanup()
    render(<NumberView cfg={card({ type: 'number', alerts: [{ op: 'gt', value: 5, tone: 'green' }] })} result={res({ series: [s()] })} />)
    expect(screen.getByText('Above 5')).toBeTruthy()
  })

  it('what a change is compared with', () => {
    render(<TileView cfg={card({})} result={res({ series: [s()] })} compare="year" />)
    expect(screen.getByText('vs last year')).toBeTruthy()
    cleanup()
    render(<TileView cfg={card({})} result={res({ series: [s()] })} />)
    expect(screen.queryByText('vs last year')).toBeNull()
    cleanup()
    render(<NumberView cfg={card({ type: 'number' })} result={res({ series: [s()] })} />)
    expect(screen.getByText('Compared with 8')).toBeTruthy()
  })

  it('a table of many values becomes a block of names and values per row', () => {
    const three = res({ kind: 'dim', labels: ['a', 'b'], series: [s({ values: [1, 2] }), s({ key: 's1', values: [3, 4] }), s({ key: 's2', values: [5, 6] })] })
    const { container } = render(<TableView result={three} dimName="City" />)
    expect(container.querySelector('[data-part="rows"]')!.querySelectorAll('li')).toHaveLength(2)
    expect(container.querySelector('table')).toBeNull()
    cleanup()
    phone = false
    expect(render(<TableView result={three} dimName="City" />).container.querySelector('table')).toBeTruthy()
  })
})

describe('boards on a phone', () => {
  const board = (id: string, name: string): DashboardDoc => ({
    id,
    name,
    description: '',
    layout: { v: 1, widgets: [] },
    settings: {} as DashboardDoc['settings'],
    templateKey: 'sales',
    teamAccess: 'none',
    ownerId: 'a1',
    ownerName: 'Asha',
    mine: true,
    canEdit: true,
    updatedAt: '2026-12-28T00:00:00Z',
    area: 'test.board.kpis',
  })

  it('chooses a board from a list, long names and all', () => {
    const choose = vi.fn()
    const long = 'Weekly numbers for the owner, the shop floor and the warehouse team'
    render(<BoardRow boards={{ on: true, list: [board('d1', 'Owner view'), board('d2', long)], active: null }} onChoose={choose} />)
    expect(screen.queryByRole('button', { name: 'Owner view' })).toBeNull()
    fireEvent.click(screen.getByRole('combobox', { name: 'Boards' }))
    fireEvent.click(screen.getByRole('option', { name: long }))
    expect(choose).toHaveBeenCalledWith('d2')
  })
})

describe('a card as a file on a touch screen', () => {
  const nav: { share?: unknown; canShare?: unknown } = window.navigator
  let files: string[] = []
  beforeEach(() => {
    files = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      files.push(this.download)
    })
    URL.createObjectURL = vi.fn(() => 'blob:card')
    URL.revokeObjectURL = vi.fn()
  })
  afterEach(() => {
    delete nav.share
    delete nav.canShare
    vi.restoreAllMocks()
  })
  const sharing = (share: () => Promise<void>, can = true) => {
    const spy = vi.fn(share)
    Object.defineProperty(nav, 'share', { configurable: true, value: spy })
    Object.defineProperty(nav, 'canShare', { configurable: true, value: () => can })
    return spy
  }

  it("hands it to the phone's share sheet, and downloads it where there is none", async () => {
    coarse = true
    const share = sharing(async () => {})
    await deliver('a,b', 'orders.csv')
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ title: 'orders.csv' }))
    expect((share.mock.calls[0] as unknown as [{ files: File[] }])[0].files[0].name).toBe('orders.csv')
    expect(files).toEqual([])
    coarse = false
    await deliver('a,b', 'orders.csv')
    expect(share).toHaveBeenCalledTimes(1)
    expect(files).toEqual(['orders.csv'])
  })

  it('keeps nothing when the sheet is put away, and downloads when the phone will not share', async () => {
    coarse = true
    sharing(() => Promise.reject(Object.assign(new Error('put away'), { name: 'AbortError' })))
    await deliver('a,b', 'orders.csv')
    expect(files).toEqual([])
    sharing(() => Promise.reject(Object.assign(new Error('too late'), { name: 'NotAllowedError' })))
    await deliver('a,b', 'orders.csv')
    expect(files).toEqual(['orders.csv'])
    sharing(async () => {}, false)
    await deliver(new Blob(['png']), 'card.png')
    expect(files).toEqual(['orders.csv', 'card.png'])
  })
})

describe('the keyboard of a phone', () => {
  const inner = Object.getOwnPropertyDescriptor(window, 'innerHeight')
  const viewport = Object.getOwnPropertyDescriptor(window, 'visualViewport')
  let vv: EventTarget & { height: number; offsetTop: number }
  beforeEach(() => {
    vv = Object.assign(new EventTarget(), { height: 450, offsetTop: 0 })
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
  })
  afterEach(() => {
    if (viewport) Object.defineProperty(window, 'visualViewport', viewport)
    else delete (window as unknown as Record<string, unknown>).visualViewport
    if (inner) Object.defineProperty(window, 'innerHeight', inner)
  })

  function Probe() {
    const box = useRef<HTMLDivElement>(null)
    const fit = useKeyboardFit(box, true)
    return (
      <div ref={box}>
        <input aria-label="Amount" />
        <input type="checkbox" aria-label="Notify" />
        <output>{fit ? `${fit.bottom}/${fit.height}` : 'none'}</output>
      </div>
    )
  }
  const typeIn = (el: HTMLElement) => {
    act(() => el.focus())
    fireEvent.focusIn(el)
  }

  it('says where it leaves room while a field is typed in, and nothing for a browser bar or a tick box', async () => {
    render(<Probe />)
    expect(screen.getByText('none')).toBeTruthy()
    typeIn(screen.getByLabelText('Amount'))
    expect(screen.getByText('350/450')).toBeTruthy()
    vv.height = 740
    fireEvent(vv as unknown as Element, new Event('resize'))
    expect(screen.getByText('none')).toBeTruthy()
    vv.height = 450
    typeIn(screen.getByLabelText('Notify'))
    expect(screen.getByText('none')).toBeTruthy()
    cleanup()
    phone = false
    render(<Probe />)
    typeIn(screen.getByLabelText('Amount'))
    expect(screen.getByText('none')).toBeTruthy()
  })

  it('a sheet stands above the keyboard, its main button in sight', async () => {
    render(
      <Dialog open onClose={() => {}} title="Card" footer={<button type="button">Save</button>}>
        <input aria-label="Name of the card" />
      </Dialog>
    )
    const field = screen.getByLabelText('Name of the card')
    typeIn(field)
    const sheet = screen.getByRole('dialog')
    expect(sheet.style.bottom).toBe('350px')
    expect(document.querySelector<HTMLElement>('.admin-dialog')!.style.maxHeight).toBe('442px')
    act(() => field.blur())
    fireEvent.focusOut(field)
    await waitFor(() => expect(sheet.style.bottom).toBe(''))
  })
})
