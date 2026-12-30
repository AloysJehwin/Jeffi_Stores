import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { useState, type ComponentProps } from 'react'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'

const confirm = vi.hoisted(() => vi.fn())
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('from=2026-12-01&to=2026-12-07') }))

import { Kpi, Section } from '@/components/admin/kit/core'
import { AdjustDialog } from '@/components/admin/widgets/adjust/AdjustDialog'
import { ColorField } from '@/components/admin/widgets/adjust/ColorField'
import { DatesTab } from '@/components/admin/widgets/adjust/DatesTab'
import { groupsFor, similarTo, tidy, toOwn, toPage, withType } from '@/components/admin/widgets/adjust/edit'
import { FiltersTab } from '@/components/admin/widgets/adjust/FiltersTab'
import { GoalTab } from '@/components/admin/widgets/adjust/GoalTab'
import { Library } from '@/components/admin/widgets/adjust/Library'
import { LookTab } from '@/components/admin/widgets/adjust/LookTab'
import { NameTab } from '@/components/admin/widgets/adjust/NameTab'
import { NumbersField } from '@/components/admin/widgets/adjust/NumbersField'
import { Preview } from '@/components/admin/widgets/adjust/Preview'
import { SeriesRows } from '@/components/admin/widgets/adjust/SeriesRows'
import { Strip } from '@/components/admin/widgets/adjust/Strip'
import { TypePictures } from '@/components/admin/widgets/adjust/TypePictures'
import { ValuesTab } from '@/components/admin/widgets/adjust/ValuesTab'
import { useAdjustable } from '@/components/admin/widgets/Adjustable'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { WidgetHostContext } from '@/components/admin/widgets/stores'
import { AdminPagesContext } from '@/contexts/AdminPagesContext'
import { PICK_GRAINS, type WidgetConfig } from '@/lib/dashboards/types'
import { CATALOG, answer, json } from './catalog'

let layouts = { mine: {}, store: {}, canPublish: false }
const fetchMock = vi.fn((url: string, init?: RequestInit) => answer(url, init, layouts))
let phone = false
const media = (q: string) => ({ matches: phone && q.includes('max-width'), addEventListener: () => {}, removeEventListener: () => {} })
beforeAll(() => {
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('matchMedia', media)
})
beforeEach(() => {
  phone = false
  confirm.mockReset().mockResolvedValue(true)
})
afterEach(cleanup)

const kpis = [<Kpi key="a" label="Revenue" value="₹1,200" />, <Kpi key="b" label="Orders" value="3" />]
// The first is the pop-up; a list of colours opens another.
const dialog = () => within(screen.getAllByRole('dialog')[0])
const picture = () => within(document.querySelector<HTMLElement>('[data-part="preview"]')!)
const press = (name: string | RegExp) => fireEvent.click(dialog().getByRole('button', { name }))
const tab = (name: string) => fireEvent.click(dialog().getByRole('tab', { name }))
const type = (label: string, value: string) => fireEvent.change(dialog().getByLabelText(label, { selector: 'input, textarea' }), { target: { value } })
const choose = (list: string, option: string) => {
  fireEvent.click(dialog().getByRole('combobox', { name: list }))
  fireEvent.click(screen.getByRole('option', { name: option }))
}

/** Opens the settings of a card of a KPI row, and returns what Save sends. */
async function open(area: string, card: string, around = (row: JSX.Element) => row) {
  render(around(<WidgetArea area={area}>{kpis}</WidgetArea>))
  fireEvent.pointerOver(screen.getByText(card), { pointerType: 'mouse' })
  fireEvent.click(screen.getByRole('button', { name: `Adjust ${card}` }))
  await screen.findByRole('dialog')
  return async (): Promise<WidgetConfig[]> => {
    const from = fetchMock.mock.calls.length
    press('Save')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const put = fetchMock.mock.calls.slice(from).find(([, i]) => i?.method === 'PUT')!
    expect(JSON.parse(String(put[1]!.body)).area).toBe(area)
    return JSON.parse(String(put[1]!.body)).layout.widgets
  }
}

/** Opens the pop-up on cards built from the catalog, as a dashboard does. */
async function openOwn(widgets: WidgetConfig[], props: Partial<ComponentProps<typeof AdjustDialog>> = {}) {
  const save = vi.fn().mockResolvedValue(null)
  const close = vi.fn()
  render(<AdjustDialog area="dashboard" kind="blocks" follow="dashboard" widgets={widgets} lookFor={() => ({})} ctx={{ period: { from: '2026-12-01', to: '2026-12-07' } }} onSave={save} onClose={close} {...props} />)
  if (widgets.length) await dialog().findByRole('tab', { name: 'Filters' })
  const saved = async (): Promise<WidgetConfig[]> => {
    press('Save')
    await waitFor(() => expect(close).toHaveBeenCalled())
    return save.mock.lastCall![0]
  }
  return { save, close, saved }
}
const line: WidgetConfig = { id: 'w1', type: 'line', w: 2, h: 2, series: [{ measure: 'orders.placed' }, { measure: 'orders.value' }] }
const tile: WidgetConfig = { id: 'w2', type: 'tile', w: 1, h: 1, series: [{ measure: 'orders.value' }], title: 'Sales' }

describe('a page card', () => {
  it('shows every change live, and the page only once it is saved', async () => {
    const save = await open('adjust.name.kpis', 'Orders')
    const page = within(document.querySelector<HTMLElement>('[data-widget-area]')!)
    tab('Name and size')
    type('Title', 'Sales today')
    type('Line under the value', 'Paid only')
    expect(picture().getByText('Sales today')).toBeTruthy()
    expect(picture().getByText('Paid only')).toBeTruthy()
    expect(page.getByText('Orders')).toBeTruthy()
    expect((await save())[1]).toMatchObject({ builtin: 'b', title: 'Sales today', sub: 'Paid only' })
    expect(page.getByText('Sales today')).toBeTruthy()
  })

  it('takes further values under its own', async () => {
    const save = await open('adjust.more.kpis', 'Orders')
    fireEvent.click(await dialog().findByText('Add another metric'))
    expect(await picture().findByText('42')).toBeTruthy()
    expect(picture().getByText('3')).toBeTruthy()
    expect((await save())[1]).toMatchObject({ builtin: 'b', extras: [{ measure: 'orders.placed' }] })
  })

  it('gives its place to values of the catalog, the closest one first, and takes it back', async () => {
    const save = await open('adjust.swap.kpis', 'Orders')
    fireEvent.click(await dialog().findByRole('button', { name: 'Values I choose' }))
    expect(dialog().getByRole<HTMLInputElement>('combobox', { name: 'Metric' }).value).toBe('Orders placed')
    expect(await picture().findByText('42')).toBeTruthy()
    expect(dialog().getByRole('tab', { name: 'Target' })).toBeTruthy()
    press("The page's value")
    expect(picture().getByText('3')).toBeTruthy()
    expect(dialog().queryByRole('tab', { name: 'Target' })).toBeNull()
    press('Values I choose')
    const row = await save()
    expect(row[1]).toMatchObject({ id: 'b', type: 'tile', series: [{ measure: 'orders.placed' }] })
    expect(row[1].builtin).toBeUndefined()
  })

  it('takes a colour, a size, an icon and only the parts wanted', async () => {
    const save = await open('adjust.look.kpis', 'Orders')
    tab('Look')
    press('Blue')
    fireEvent.click(dialog().getByRole('switch', { name: 'Colour the background too' }))
    press('Large')
    press('Truck')
    fireEvent.click(dialog().getByRole('switch', { name: 'Change' }))
    expect(picture().getByText('3').className).toContain('text-2xl')
    expect((await save())[1]).toMatchObject({ color: 'blue', tint: true, size: 'l', icon: 'truck', show: { delta: false } })
  })

  it('opens a page of the admin when it is pressed', async () => {
    const entry = { kind: 'page', id: 'x', label: 'All orders', group: 'Sales', href: '/admin/orders' } as never
    const save = await open('adjust.link.kpis', 'Orders', (row) => <AdminPagesContext.Provider value={[entry]}>{row}</AdminPagesContext.Provider>)
    tab('Name and size')
    choose('Opens a page', 'All orders')
    expect((await save())[1].link).toBe('/admin/orders')
  })

  it('is hidden, listed, and comes back to its place', async () => {
    const save = await open('adjust.hide.kpis', 'Revenue')
    press('Hide this card')
    expect(screen.getByRole('dialog', { name: 'Adjust Orders' })).toBeTruthy()
    press('Show Revenue')
    expect((await save()).map((w) => w.id)).toEqual(['a', 'b'])
    fireEvent.pointerOver(screen.getByText('Orders'), { pointerType: 'mouse' })
    fireEvent.click(screen.getByRole('button', { name: 'Adjust Orders' }))
    await screen.findByRole('dialog')
    press('Hide this card')
    expect((await save()).map((w) => w.id)).toEqual(['a'])
    expect(screen.queryByText('Orders')).toBeNull()
  })

  it('goes back to how the page has it', async () => {
    const save = await open('adjust.reset.kpis', 'Orders')
    tab('Name and size')
    type('Title', 'Mine')
    press('Reset')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Reset this card' }))
    expect(picture().getByText('Orders')).toBeTruthy()
    expect((await save())[1].title).toBeUndefined()
  })

  it('draws an area inside it as a picture, without settings of its own', async () => {
    render(
      <WidgetArea area="adjust.outer.blocks" kind="blocks">
        <Section key="box" title="Box">
          <WidgetArea area="adjust.inner.kpis">
            <Kpi key="in" label="Inside" value="1" />
          </WidgetArea>
        </Section>
      </WidgetArea>
    )
    fireEvent.pointerOver(screen.getByText('Box'), { pointerType: 'mouse' })
    fireEvent.click(screen.getByRole('button', { name: 'Adjust Box' }))
    await screen.findByRole('dialog')
    expect(picture().getByText('Inside')).toBeTruthy()
    expect(picture().queryByText('Adjust the cards here')).toBeNull()
    expect(document.querySelectorAll('[data-widget-area]')).toHaveLength(2)
  })
})

describe('where there is no catalog of values', () => {
  it('changes name, look and place, and asks for no value', async () => {
    const save = await open('adjust.console.kpis', 'Orders', (row) => <WidgetHostContext.Provider value={{ layouts: '/api/admin/analytics/layouts', catalog: false }}>{row}</WidgetHostContext.Provider>)
    const from = fetchMock.mock.calls.length
    expect(dialog().getAllByRole('tab').map((b) => b.textContent)).toEqual(['Look', 'Name and size'])
    expect(dialog().queryByRole('button', { name: 'Add a card' })).toBeNull()
    press('Move earlier')
    tab('Name and size')
    expect(dialog().queryByRole('combobox')).toBeNull()
    type('Note', 'Without tax')
    expect(fetchMock.mock.calls).toHaveLength(from)
    const row = await save()
    expect(row.map((w) => w.id)).toEqual(['b', 'a'])
    expect(row[0].note).toBe('Without tax')
  })
})

describe('a card built from the catalog', () => {
  it('is drawn another way without losing its values', async () => {
    const { saved } = await openOwn([line])
    const draw = (name: string) => {
      tab('Look')
      fireEvent.click(within(dialog().getByRole('group', { name: 'Widget type' })).getByRole('button', { name }))
    }
    draw('Pie chart')
    tab('Filters')
    expect(dialog().getByRole('combobox', { name: 'Group by' }).textContent).toContain('Order status')
    draw('Line chart')
    expect((await saved())[0]).toMatchObject({ type: 'line', series: line.series })
  })

  it('forgets what a new type cannot show, so nothing stays out of sight', async () => {
    const { saved } = await openOwn([{ ...line, derive: 'div', calc: 'avg', limit: 5 }])
    for (const name of ['Pie chart', 'Line chart']) {
      tab('Look')
      fireEvent.click(within(dialog().getByRole('group', { name: 'Widget type' })).getByRole('button', { name }))
    }
    const [w] = await saved()
    expect(w).toMatchObject({ type: 'line', series: line.series })
    expect([w.derive, w.calc, w.limit]).toEqual([undefined, undefined, undefined])
  })

  it('holds the target of "first as % of second" as a share', async () => {
    const { saved } = await openOwn([{ ...tile, series: line.series, derive: 'pct' }])
    tab('Target')
    type('Target', '25')
    expect((await saved())[0].target).toBe(0.25)
  })

  it('covers its own dates and is compared with others', async () => {
    const { saved } = await openOwn([tile])
    tab('Dates')
    expect(dialog().getByRole('button', { name: /^Same as the dashboard/ }).getAttribute('aria-pressed')).toBe('true')
    press(/^Last 30 days/)
    press('Last year')
    press('Difference')
    expect((await saved())[0]).toMatchObject({ range: { kind: 'preset', preset: '30d' }, compare: 'year', deltaAs: 'abs' })
  })

  it('counts only some records, for all values or for one, and forgets a filter without a value', async () => {
    const { saved } = await openOwn([line])
    tab('Filters')
    press('Add filter')
    choose('Value', 'Shipped')
    press('Add filter')
    tab('Values')
    fireEvent.click(dialog().getAllByRole('button', { name: 'Count only some records' })[1])
    choose('Value', 'Pending')
    const [w] = await saved()
    expect(w.filters).toEqual([{ dim: 'status', op: 'is', values: ['shipped'] }])
    expect(w.series![1].filters).toEqual([{ dim: 'status', op: 'is', values: ['pending'] }])
  })

  it('names, colours, orders and takes out its values', async () => {
    const { saved } = await openOwn([line])
    fireEvent.change(dialog().getAllByLabelText('Name on the card')[1], { target: { value: 'Money in' } })
    press('Move up')
    fireEvent.click(dialog().getAllByRole('button', { name: 'Colour' })[0])
    fireEvent.click(screen.getByRole('button', { name: 'Teal' }))
    fireEvent.click(dialog().getAllByRole('button', { name: 'Remove metric' })[1])
    expect((await saved())[0].series).toEqual([{ measure: 'orders.value', label: 'Money in', color: 'teal' }])
  })

  it('has a target with its bar, and rules that colour the value', async () => {
    const { saved } = await openOwn([tile])
    tab('Target')
    type('Target', '84')
    expect((await picture().findByRole('progressbar')).getAttribute('aria-valuenow')).toBe('50')
    press('Add a rule')
    expect((await saved())[0]).toMatchObject({ target: 84, alerts: [{ op: 'lt', value: 84, tone: 'red' }] })
  })

  it('writes its numbers short and with the decimals asked for', async () => {
    const { saved } = await openOwn([tile])
    tab('Look')
    press('Shortened')
    press('2')
    expect((await saved())[0].num).toEqual({ short: true, decimals: 2 })
  })

  it('is copied, moved and taken out', async () => {
    const { saved } = await openOwn([line, tile], { start: 'w2' })
    press('Duplicate')
    press('Move earlier')
    press('Move earlier')
    const list = await saved()
    expect(list.map((w) => w.title)).toEqual(['Sales', undefined, 'Sales'])
    expect(new Set(list.map((w) => w.id)).size).toBe(3)
    cleanup()
    const one = await openOwn([line, tile], { start: 'w2' })
    press('Remove this card')
    expect((await one.saved()).map((w) => w.id)).toEqual(['w1'])
  })

  it('is picked from all values, found by a word, with what they come to now', async () => {
    const { saved } = await openOwn([])
    fireEvent.change(await dialog().findByRole('searchbox'), { target: { value: 'order value' } })
    const value = dialog().getByRole('button', { name: /Order value/ })
    expect(await within(value).findByText('42')).toBeTruthy()
    fireEvent.click(value)
    expect((await saved())[0]).toMatchObject({ type: 'line', w: 2, series: [{ measure: 'orders.value' }] })
  })
})

describe('leaving', () => {
  it('asks before it drops changes, and only then', async () => {
    const { close } = await openOwn([tile])
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1))
    expect(confirm).not.toHaveBeenCalled()
    tab('Name and size')
    type('Title', 'Other')
    confirm.mockResolvedValueOnce(false)
    press('Close')
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1))
    expect(close).toHaveBeenCalledTimes(1)
    press('Close')
    await waitFor(() => expect(close).toHaveBeenCalledTimes(2))
  })

  it('stays open and says why when it cannot be saved', async () => {
    const { save, close } = await openOwn([tile])
    save.mockResolvedValueOnce('Too many cards.')
    press('Save')
    expect((await dialog().findByRole('alert')).textContent).toBe('Too many cards.')
    expect(close).not.toHaveBeenCalled()
  })

  it('publishes for the team after asking, and takes that back', async () => {
    const publish = vi.fn().mockResolvedValue(null)
    const unpublish = vi.fn().mockResolvedValue(null)
    await openOwn([tile], { onPublish: publish, onUnpublish: unpublish })
    press('Publish for the team')
    await waitFor(() => expect(publish).toHaveBeenCalledWith([tidy(tile)]))
    press('Reset')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove team default' }))
    await waitFor(() => expect(unpublish).toHaveBeenCalled())
    expect(confirm).toHaveBeenCalledTimes(2)
  })
})

describe('on a phone', () => {
  it('keeps the other cards on a tab of their own, and the rare actions in one menu', async () => {
    phone = true
    const reset = vi.fn().mockResolvedValue(null)
    await openOwn([line, tile], { onReset: reset, onPublish: vi.fn() })
    expect(document.activeElement).toBe(dialog().getByRole('tabpanel', { name: 'Values' }))
    expect(dialog().queryByRole('button', { name: 'Sales' })).toBeNull()
    tab('All cards')
    expect(document.querySelector('[data-part="preview"]')).toBeNull()
    press('Sales')
    expect(document.querySelector('[data-part="preview"]')).toBeTruthy()
    expect(screen.getByRole('dialog', { name: 'Adjust Sales' })).toBeTruthy()
    expect(dialog().getByRole('tab', { name: 'Values' }).getAttribute('aria-selected')).toBe('true')
    // Save stands alone at the foot, in reach of the thumb; the rest is behind "…" at the top.
    const foot = document.querySelector<HTMLElement>('.dialog-footer')!
    expect(within(foot).getAllByRole('button').map((b) => b.textContent)).toEqual(['Save'])
    expect(foot.contains(dialog().getByRole('button', { name: 'More' }))).toBe(false)
    // "…" lists its entries in the sheet, in place of the settings: nothing opens over the sheet.
    press('More')
    const list = dialog().getByRole('list', { name: 'More' })
    expect(within(list).getAllByRole('button').map((b) => b.textContent)).toEqual(['Picture (PNG)', 'Table (CSV)', 'Publish for the team', 'Reset the whole section'])
    expect(dialog().queryByRole('tablist')).toBeNull()
    expect(screen.queryByRole('menu')).toBeNull()
    fireEvent.click(within(list).getByRole('button', { name: 'Reset the whole section' }))
    // The question takes the place of the foot; the list goes and the settings come back.
    const question = within(foot).getByRole('group', { name: 'Reset the whole section' })
    expect(question.textContent).toContain('Your own layout of this section is removed.')
    expect(document.activeElement).toBe(question)
    expect(within(foot).getAllByRole('button').map((b) => b.textContent)).toEqual(['Cancel', 'Reset'])
    expect(dialog().queryByRole('list', { name: 'More' })).toBeNull()
    expect(dialog().getByRole('tablist')).toBeTruthy()
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    fireEvent.click(within(foot).getByRole('button', { name: 'Reset' }))
    await waitFor(() => expect(reset).toHaveBeenCalled())
    expect(confirm).not.toHaveBeenCalled()
  })

  it('puts a question away with Cancel or by going back, and the list of "…" by going back', async () => {
    phone = true
    const reset = vi.fn().mockResolvedValue(null)
    const { close } = await openOwn([line], { onReset: reset })
    const foot = document.querySelector<HTMLElement>('.dialog-footer')!
    press('More')
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(dialog().queryByRole('list', { name: 'More' })).toBeNull()
    press('More')
    fireEvent.click(dialog().getByRole('button', { name: 'Reset the whole section' }))
    fireEvent.click(within(foot).getByRole('button', { name: 'Cancel' }))
    expect(within(foot).getAllByRole('button').map((b) => b.textContent)).toEqual(['Save'])
    press('More')
    fireEvent.click(dialog().getByRole('button', { name: 'Reset the whole section' }))
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(within(foot).queryByRole('group')).toBeNull()
    await waitFor(() => expect(within(foot).getByRole('button', { name: 'Save' })).toBeTruthy())
    expect(reset).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('asks in the sheet before it drops changes', async () => {
    phone = true
    const { close } = await openOwn([tile])
    tab('Name and size')
    type('Title', 'Other')
    press('Close')
    const foot = document.querySelector<HTMLElement>('.dialog-footer')!
    expect(within(foot).getByRole('group', { name: 'Discard your changes?' })).toBeTruthy()
    fireEvent.click(within(foot).getByRole('button', { name: 'Keep editing' }))
    expect(close).not.toHaveBeenCalled()
    press('Close')
    fireEvent.click(within(foot).getByRole('button', { name: 'Discard' }))
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1))
    expect(confirm).not.toHaveBeenCalled()
  })

  it('fades the edge of the tabs where more of them lie to the side', async () => {
    phone = true
    const sizes = ['clientWidth', 'scrollWidth'].map((k) => [k, Object.getOwnPropertyDescriptor(HTMLElement.prototype, k)] as const)
    const wide = (k: string, n: number) => Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get() { return this.getAttribute('role') === 'tablist' ? n : 0 } })
    wide('clientWidth', 300)
    wide('scrollWidth', 900)
    try {
      await openOwn([line])
      const list = dialog().getByRole('tablist')
      const edge = (side: string) => list.parentElement!.querySelector(`[data-edge="${side}"]`)
      expect(edge('end')).toBeTruthy()
      expect(edge('start')).toBeNull()
      Object.defineProperty(list, 'scrollLeft', { configurable: true, value: 600 })
      fireEvent.scroll(list)
      expect(edge('start')).toBeTruthy()
      expect(edge('end')).toBeNull()
    } finally {
      for (const [k, d] of sizes) if (d) Object.defineProperty(HTMLElement.prototype, k, d)
        else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[k]
    }
  })
})

describe('each part on its own', () => {
  const dims = CATALOG.cubes[0].dims
  const ctx = { period: { from: '2026-12-01', to: '2026-12-07' } }
  const live = { want: () => {}, of: () => undefined }
  const all = { catalog: CATALOG, groups: CATALOG.groups, similar: [], live }
  const change = vi.fn()
  const last = () => change.mock.lastCall![0]
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))

  it('dates: starts own dates with the last thirty days, and steps for a chart', () => {
    render(<DatesTab cfg={line} onChange={change} ctx={ctx} follow="page" />)
    click('Custom dates')
    const { from, to } = last().range
    expect((Date.parse(to) - Date.parse(from)) / 864e5).toBe(29)
    fireEvent.click(screen.getByRole('combobox', { name: 'Time step' }))
    fireEvent.click(screen.getByRole('option', { name: 'Week' }))
    expect(last().grain).toBe('week')
  })
  it('dates: offers the steps one can pick, and no hours of a value kept by the day', async () => {
    render(<DatesTab cfg={line} onChange={change} ctx={ctx} follow="page" />)
    fireEvent.click(screen.getByRole('combobox', { name: 'Time step' }))
    expect(screen.getAllByRole('option')).toHaveLength(PICK_GRAINS.length)
    expect(screen.queryByRole('option', { name: /weekday_hour/ })).toBeNull()
    cleanup()
    render(<DatesTab cfg={{ ...line, series: [{ measure: 'expenses.amount' }] }} onChange={change} ctx={ctx} follow="page" />)
    fireEvent.click(screen.getByRole('combobox', { name: 'Time step' }))
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(PICK_GRAINS.length - 2))
    expect(screen.queryByRole('option', { name: 'Hour' })).toBeNull()
  })
  it('dates: says when the page has no dates, and which days the card shows then', () => {
    render(<DatesTab cfg={line} onChange={change} ctx={{ period: null }} follow="page" />)
    expect(screen.getByText(/^No dates on this page: /)).toBeTruthy()
    cleanup()
    render(<DatesTab cfg={line} onChange={change} ctx={ctx} follow="page" />)
    expect(screen.queryByText(/No dates on this page/)).toBeNull()
  })
  it('filters: names the page filters the card does not follow', async () => {
    const page = { filters: [{ dim: 'status', op: 'is' as const, values: ['shipped'] }, { dim: 'device', op: 'is' as const, values: ['mobile'] }], unfiltered: ['Payment'] }
    render(<FiltersTab cfg={tile} onChange={change} dims={dims} ctx={page} />)
    expect(await screen.findByText('Not filtered by Payment and Device')).toBeTruthy()
  })
  it('filters: says when a value has no fields, and keeps the number of groups in bounds', () => {
    render(<FiltersTab cfg={tile} onChange={change} dims={[]} />)
    expect(screen.getByText("These values can't be filtered.")).toBeTruthy()
    cleanup()
    render(<FiltersTab cfg={{ ...tile, type: 'hbar', dim: 'city' }} onChange={change} dims={dims} />)
    fireEvent.change(screen.getByLabelText('How many to show'), { target: { value: '5000' } })
    expect(last().limit).toBeLessThan(5000)
    // A whole number: a phone shows its keypad of digits.
    expect(screen.getByLabelText('How many to show').getAttribute('inputmode')).toBe('numeric')
  })
  it('target: a share is typed as per cent', () => {
    render(<GoalTab cfg={{ ...tile, target: 0.25, alerts: [{ op: 'gt', value: 0.5, tone: 'green' }] }} onChange={change} format="pct" />)
    expect(screen.getByLabelText<HTMLInputElement>('Target').value).toBe('25')
    fireEvent.change(screen.getByLabelText('Target'), { target: { value: '40' } })
    expect(last().target).toBe(0.4)
    click('Remove this rule')
    expect(last().alerts).toBeUndefined()
  })
  it('library: shows one group of values at a time', () => {
    const add = vi.fn()
    render(<Library catalog={CATALOG} groups={CATALOG.groups} ctx={ctx} onAdd={add} />)
    expect(screen.queryByText('Order value')).toBeNull()
    click('Revenue')
    click(/Order value/)
    expect(add).toHaveBeenCalledWith('orders.value')
  })
  it('look: a chart of the page only takes a background and an icon, and drops both', () => {
    const box: WidgetConfig = { id: 'x', builtin: 'x', type: 'number', w: 2, h: 2, color: 'blue', tint: true, icon: 'truck' }
    render(<LookTab cfg={box} onChange={change} page={{ id: 'x', label: 'Trend', kpi: false, titled: true, w: 2 }} />)
    expect(screen.queryByText('Size of the value')).toBeNull()
    click('Usual colour')
    expect(last()).toMatchObject({ color: undefined, tint: undefined, icon: 'truck' })
    click('No icon')
    expect(last().icon).toBeUndefined()
  })
  it('name: a chart also has a width and a height', () => {
    render(<NameTab cfg={line} onChange={change} name="Orders placed" tiles={false} linked />)
    click('Two thirds')
    expect(last().w).toBe('t2')
    click('Tall')
    expect(last().h).toBe(3)
  })
  it('numbers: leaves nothing behind when all is as usual', () => {
    render(<NumbersField cfg={{ ...tile, num: { short: true } }} onChange={change} />)
    click('In full')
    expect(last().num).toBeUndefined()
  })
  it('preview: shows the card as wide as on a phone', () => {
    render(<Preview cfg={line} tile={false} pageWidth={1200} phoneOnly={false}>card</Preview>)
    const box = screen.getByText('card')
    expect(box.style.width).toBe('584px')
    expect(box.hasAttribute('inert')).toBe(true)
    click('Phone')
    expect(box.style.width).toBe('343px')
  })
  it('values: the next one is of the same kind, and there is room for only so many', () => {
    render(<SeriesRows {...all} rows={[{ measure: 'orders.placed' }]} max={2} onChange={change} />)
    click('Add another metric')
    expect(last()).toEqual([{ measure: 'orders.placed' }, { measure: 'orders.value' }])
    cleanup()
    render(<SeriesRows {...all} rows={last()} max={2} onChange={change} />)
    expect(screen.queryByText('Add another metric')).toBeNull()
  })
  it('values: a card of the page without a match in the catalog keeps its own', () => {
    render(<ValuesTab cfg={{ id: 'b', builtin: 'b', type: 'tile', w: 1, h: 2 }} onChange={change} page={{ id: 'b', label: 'Orders', kpi: true, titled: false, w: 1 }} catalog={{ groups: [], measures: [], cubes: [] }} groups={[]} similar={[]} ctx={ctx} />)
    expect(screen.queryByRole('button', { name: 'Values I choose' })).toBeNull()
  })
  it('strip: copies a page card that has a definition as that value of the catalog, under its name', async () => {
    render(
      <WidgetArea area="orders.overview.kpis">
        <Kpi label="Orders" value="3" />
        <Kpi label="Revenue" value="₹1,200" />
      </WidgetArea>
    )
    fireEvent.pointerOver(screen.getByText('Orders'), { pointerType: 'mouse' })
    fireEvent.click(screen.getByRole('button', { name: 'Adjust Orders' }))
    await dialog().findByRole('tab', { name: 'Filters' })
    press('Duplicate')
    const from = fetchMock.mock.calls.length
    press('Save')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const put = fetchMock.mock.calls.slice(from).find(([, i]) => i?.method === 'PUT')!
    const saved = JSON.parse(String(put[1]!.body)).layout.widgets as WidgetConfig[]
    expect(saved.map((w) => w.builtin ?? 'copy')).toEqual(['i0', 'copy', 'i1'])
    expect(saved[1]).toMatchObject({ type: 'tile', title: 'Orders', series: [{ measure: 'orders.placed' }], link: '/admin/orders?tab=list' })
  })

  it('strip: a chart is a copy of the one on the page, without its names', () => {
    const onPage = document.createElement('section')
    onPage.innerHTML = '<h3 id="t">Trend</h3><input name="n"><video></video>'
    onPage.dataset.widget = 'x'
    render(<Strip cards={[{ cfg: { ...line, builtin: 'w1' }, name: 'Trend card', onPage: () => onPage, tile: false, ofPage: true }]} current="w1" onChoose={() => {}} onMove={() => {}} dragging={false} onDrag={() => {}} onRemove={() => {}} hidden={[]} onShow={() => {}} />)
    const copy = screen.getByText('Trend').parentElement!
    expect(copy.querySelector('[id], [name], video')).toBeNull()
    expect(copy.dataset.widget).toBeUndefined()
    expect(onPage.querySelector('#t')).toBeTruthy()
  })
  it('types: no week heat map of a value kept by the day, and no number of groups on a map', async () => {
    render(<TypePictures cfg={{ ...line, series: [{ measure: 'expenses.amount' }] }} ctx={ctx} dims={dims} onPick={vi.fn()} />)
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Week heat map' }).disabled).toBe(true))
    cleanup()
    render(<FiltersTab cfg={{ ...tile, type: 'map', dim: 'city' }} onChange={change} dims={dims} />)
    expect(screen.queryByLabelText('How many to show')).toBeNull()
  })
  it('types: a pie needs a field to group by', () => {
    const pick = vi.fn()
    render(<TypePictures cfg={tile} ctx={ctx} dims={[]} onPick={pick} />)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Pie chart' }).disabled).toBe(true)
    click('Table')
    expect(pick).toHaveBeenCalledWith('table')
  })
})

describe('the rules behind it', () => {
  const dims = CATALOG.cubes[0].dims
  it('makes room for a chart, gives it back, and keeps what the type cannot show', () => {
    const pie = withType(line, 'pie', dims)
    expect(pie).toMatchObject({ type: 'pie', dim: 'status', series: [line.series![0]] })
    expect(withType(pie, 'line', dims, line.series).series).toEqual(line.series)
    expect(withType(tile, 'line', dims)).toMatchObject({ w: 2, h: 2 })
    expect(withType({ ...tile, type: 'line', w: 2, h: 2 }, 'tile', dims)).toMatchObject({ w: 1, h: 1 })
    expect(withType({ ...line, dim: 'status', split: true }, 'table', dims).split).toBeUndefined()
  })
  it('keeps the look when a page card changes to values of the catalog and back', () => {
    const page: WidgetConfig = { id: 'b', builtin: 'b', type: 'tile', w: 1, h: 2, color: 'blue', extras: [{ measure: 'orders.value' }] }
    const own = toOwn(page, 'orders.placed', true)
    expect(own).toEqual({ id: 'b', type: 'tile', w: 1, h: 1, color: 'blue', series: [{ measure: 'orders.placed' }, { measure: 'orders.value' }] })
    expect(toPage({ ...own, target: 5 }, { id: 'b', label: 'Orders', kpi: true, titled: false, w: 1 })).toMatchObject({ builtin: 'b', color: 'blue' })
    expect(toPage({ ...own, target: 5 }, { id: 'b', label: 'Orders', kpi: true, titled: false, w: 1 }).target).toBeUndefined()
  })
  it('offers what a page is about first', () => {
    expect(groupsFor('purchase_orders.overview.kpis', ['orders', 'purchasing', 'stock'])).toEqual(['purchasing', 'orders', 'stock'])
    expect(groupsFor('unknown.kpis', ['orders', 'stock'])).toEqual(['orders', 'stock'])
    const names = [{ id: 'a', name: 'Refunds paid' }, { id: 'b', name: 'New customers' }, { id: 'c', name: 'Refund rate' }]
    expect(similarTo('Refund rate', names)).toEqual(['c', 'a'])
    expect(similarTo('', names)).toEqual([])
  })
  it('takes a colour of one’s own, or none', () => {
    const change = vi.fn()
    render(<ColorField label="Colour" value="#123456" onChange={change} />)
    expect(screen.getByLabelText<HTMLInputElement>('Own colour').value).toBe('#123456')
    fireEvent.click(screen.getByRole('button', { name: 'Usual colour' }))
    expect(change).toHaveBeenCalledWith(undefined)
  })
})

describe('useAdjustable', () => {
  it('serves any element that names its cards', () => {
    const opened = vi.fn()
    function Board() {
      const root = { current: null as HTMLDivElement | null }
      const { handlers, ui } = useAdjustable({ root, nameOf: (id) => id.toUpperCase(), onOpen: opened })
      return (
        <div ref={(el) => void (root.current = el)} data-widget-area="board" {...handlers}>
          <p data-widget="x">Card</p>
          {ui}
        </div>
      )
    }
    render(<Board />)
    fireEvent.click(screen.getByRole('button', { name: 'Adjust the cards here' }))
    expect(opened).toHaveBeenLastCalledWith('')
    fireEvent.pointerOver(screen.getByText('Card'), { pointerType: 'mouse' })
    fireEvent.click(screen.getByRole('button', { name: 'Adjust X' }))
    expect(opened).toHaveBeenLastCalledWith('x')
  })
})

describe('the hint for touch screens', () => {
  afterEach(() => void vi.stubGlobal('matchMedia', media))

  it('stands before the first card, once per device', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(pointer: coarse)', addEventListener: () => {}, removeEventListener: () => {} }))
    localStorage.removeItem('jeffi.adjust-hint.v1')
    const first = render(<WidgetArea area="adjust.hint.kpis">{kpis}</WidgetArea>)
    const hint = screen.getByText('Press and hold a card to adjust it.')
    const card = first.container.querySelector('[data-widget]')!
    expect(hint.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    first.unmount()
    render(<WidgetArea area="adjust.hint.kpis">{kpis}</WidgetArea>)
    expect(screen.queryByText('Press and hold a card to adjust it.')).toBeNull()
  })

  it('is one line of text on a phone, 16 above the first card', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(pointer: coarse)' || q.includes('max-width'), addEventListener: () => {}, removeEventListener: () => {} }))
    localStorage.removeItem('jeffi.adjust-hint.v1')
    render(<WidgetArea area="adjust.hint.kpis">{kpis}</WidgetArea>)
    const hint = screen.getByText('Press and hold a card to adjust it.')
    expect(hint.style.marginBottom).toBe('16px')
    // No box around it, and its button (32 px, 44 to the finger) doesn't make the line higher.
    expect(hint.className).toMatch(/max-md:bg-transparent max-md:p-0/)
    expect(screen.getByRole('button', { name: 'Close' }).className).toMatch(/max-md:-my-2 max-md:h-control max-md:w-control max-md:hit-44/)
  })
})

describe('a board two people change', () => {
  it("goes on from the newer version with this person's changes on top", async () => {
    const other: WidgetConfig = { id: 'w9', type: 'tile', w: 1, h: 1, series: [{ measure: 'orders.placed' }], title: 'Theirs too' }
    let theirs = () => {}
    const save = vi.fn(async (_list: WidgetConfig[], since?: string) => {
      if (since !== 'v1') return null
      theirs()
      return { version: 'v2' }
    })
    function Shared() {
      const [board, setBoard] = useState({ cards: [line, tile], version: 'v1' })
      theirs = () => setBoard({ cards: [{ ...line, title: 'Theirs' }, tile, other], version: 'v2' })
      return <AdjustDialog area="dashboard" kind="blocks" follow="dashboard" widgets={board.cards} version={board.version} lookFor={() => ({})} ctx={{ period: { from: '2026-12-01', to: '2026-12-07' } }} onSave={save} onClose={() => {}} />
    }
    render(<Shared />)
    await dialog().findByRole('tab', { name: 'Filters' })
    press('Sales')
    tab('Name and size')
    type('Title', 'Mine')
    press('Save')
    expect(await dialog().findByText('Someone else saved these cards in the meantime. Load their version: your changes are kept.')).toBeTruthy()
    expect(dialog().queryByRole('button', { name: 'Save' })).toBeNull()
    press('Load the newer version')
    press('Save')
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2))
    const [list, since] = save.mock.lastCall!
    expect(since).toBe('v2')
    expect(list.map((w) => w.title)).toEqual(['Theirs', 'Mine', 'Theirs too'])
  })

  it('keeps the dialog and the change when the save is refused for a newer board with the same cards (a new name)', async () => {
    let renamed = () => {}
    let closed = false
    const save = vi.fn(async (_list: WidgetConfig[], since?: string) => {
      if (since !== 'v1') return null
      renamed()
      return { version: 'v2' }
    })
    function Renamed() {
      const [version, setVersion] = useState('v1')
      renamed = () => setVersion('v2')
      return <AdjustDialog area="dashboard" kind="blocks" follow="dashboard" widgets={[line, tile]} version={version} lookFor={() => ({})} ctx={{ period: { from: '2026-12-01', to: '2026-12-07' } }} onSave={save} onClose={() => (closed = true)} />
    }
    render(<Renamed />)
    await dialog().findByRole('tab', { name: 'Filters' })
    press('Sales')
    tab('Name and size')
    type('Title', 'Mine')
    press('Save')
    expect(await dialog().findByText('Someone else saved these cards in the meantime. Load their version: your changes are kept.')).toBeTruthy()
    expect(closed).toBe(false)
    press('Load the newer version')
    press('Save')
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2))
    expect(save.mock.lastCall![1]).toBe('v2')
    expect(save.mock.lastCall![0].map((w) => w.title)).toContain('Mine')
  })
})

describe('a layout of the team', () => {
  it('can be published by those who may', async () => {
    layouts = { mine: {}, store: {}, canPublish: true }
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => (url === '/api/team' ? json(init?.method ? { ok: true } : layouts) : answer(url, init)))
    render(
      <WidgetHostContext.Provider value={{ layouts: '/api/team', catalog: false }}>
        <WidgetArea area="adjust.team.kpis">{kpis}</WidgetArea>
      </WidgetHostContext.Provider>
    )
    fireEvent.click(screen.getByRole('button', { name: 'Adjust the cards here' }))
    fireEvent.click(await dialog().findByRole('button', { name: 'Publish for the team' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => u === '/api/team' && i?.method === 'PUT' && JSON.parse(String(i.body)).store === true)).toBe(true))
  })
})
