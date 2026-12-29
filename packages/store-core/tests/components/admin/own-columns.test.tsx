import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'

const push = vi.fn()
const nav = vi.hoisted(() => ({ search: '' }))
let spCache: { s: string; v: URLSearchParams } = { s: '', v: new URLSearchParams() }
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => (spCache.s === nav.search ? spCache.v : (spCache = { s: nav.search, v: new URLSearchParams(nav.search) }).v),
  usePathname: () => '/admin/orders',
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => () => Promise.resolve(true) }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))

import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import { ColumnsMenu } from '@/components/admin/kit/columns-menu'
import { ListColumnsProvider, OwnCardBody, OwnLines, useShownColumnKeys, type OwnColumnsInitial } from '@/components/admin/kit/own-columns'
import { ColumnCard } from '@/components/admin/kit/column-card'
import MobileListCard from '@/components/admin/mobile/MobileListCard'

type R = { id: string; name: string; qty: number }
const rows: R[] = [
  { id: 'o1', name: 'Bravo', qty: 5 },
  { id: 'o2', name: 'Alpha', qty: 20 },
]
const cols: DataCol<R>[] = [
  { key: 'name', label: 'Name', render: r => r.name },
  { key: 'qty', label: 'Qty', render: r => String(r.qty), num: true, sortParam: 'qty', exportKey: 'quantity' },
]
const CITY = { key: 'city', label: 'city', format: 'text' as const, sortable: true }
const SHIPPED = { key: 'shipped', label: 'shipped_at', format: 'datetime' as const, sortable: false }

let stored: string[] | null = null
const calls: { url: string; method: string; body: any }[] = []
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })

// A computer (wide) or a phone: the min-width queries match on one, the max-width ones on the other.
function media(wide: boolean) {
  window.matchMedia = ((q: string) => ({ matches: q.includes('max-width') ? !wide : wide, media: q, addEventListener() {}, removeEventListener() {} })) as any
}

beforeEach(() => {
  nav.search = ''
  push.mockClear()
  stored = null
  calls.length = 0
  media(true)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null
      calls.push({ url, method: init?.method ?? 'GET', body })
      if (url.startsWith('/api/admin/list-columns/values')) return json({ values: Object.fromEntries(body.ids.map((id: string) => [id, { city: id === 'o1' ? 'Pune' : null }])) })
      if (init?.method === 'PUT') {
        stored = body.columns
        return json({ columns: body.columns })
      }
      return json({ columns: stored, extra: [CITY, SHIPPED] })
    })
  )
})
afterEach(() => vi.unstubAllGlobals())

const ticked = (el: HTMLElement, name: string) => (within(el).getByRole('checkbox', { name }) as HTMLInputElement).checked
const heads = () => screen.getAllByRole('columnheader').map(h => h.textContent)
const table = (extra: Partial<Parameters<typeof DataTable<R>>[0]> = {}) => <DataTable rows={rows} cols={cols} rowKey={r => r.id} ownColumns={{ list: 'orders' }} {...extra} />
const withMenu = (initial?: OwnColumnsInitial, extra = {}) => (
  <ListColumnsProvider initial={initial}>
    <ColumnsMenu list="orders" />
    {table(extra)}
  </ListColumnsProvider>
)

describe('own columns on a list', () => {
  it('keeps the standard columns for anyone who never chose, and outside the admin layout', () => {
    const { unmount } = render(table())
    expect(heads()).toEqual(['Name', 'Qty'])
    expect(screen.queryByRole('button', { name: 'Choose columns' })).toBeNull()
    unmount()
    render(withMenu())
    expect(heads()).toEqual(['Name', 'Qty'])
    expect(screen.getByRole('button', { name: 'Choose columns' })).toBeTruthy()
    expect(calls).toHaveLength(0)
  })

  it('shows a saved choice: order, hidden and extra columns with their values, sorted by the server', async () => {
    render(withMenu({ choices: { orders: ['qty', '+city', '-name'] }, meta: { orders: [CITY, SHIPPED] } }, { mode: 'server', total: 2, page: 1 }))
    expect(heads()).toEqual(['Qty', 'City'])
    const city = () => screen.getAllByRole('row').slice(1).map(r => within(r).getAllByRole('cell')[1].textContent)
    await waitFor(() => expect(city()).toEqual(['Pune', '—']))
    expect(calls).toEqual([{ url: '/api/admin/list-columns/values', method: 'POST', body: { list: 'orders', keys: ['city'], ids: ['o1', 'o2'] } }])
    fireEvent.click(screen.getByRole('columnheader', { name: 'City' }))
    expect(push).toHaveBeenCalledWith('/admin/orders?sort=city&dir=asc', { scroll: false })
  })

  it('saves ticks and order from the menu for this person, and Standard brings the list’s own back', async () => {
    render(withMenu())
    fireEvent.click(screen.getByRole('button', { name: 'Choose columns' }))
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(within(dialog).getByRole('checkbox', { name: 'City' })).toBeTruthy())
    expect(calls[0]).toMatchObject({ url: '/api/admin/list-columns?list=orders', method: 'GET' })
    expect(ticked(dialog, 'Name')).toBe(true)
    expect(ticked(dialog, 'Shipped')).toBe(false)

    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Name' }))
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'City' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move City up' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(calls.find(c => c.method === 'PUT')?.body).toEqual({ list: 'orders', columns: ['-name', '+city', 'qty'] })
    expect(heads()).toEqual(['City', 'Qty'])

    fireEvent.click(screen.getByRole('button', { name: 'Choose columns' }))
    const again = await screen.findByRole('dialog')
    await waitFor(() => expect(calls.filter(c => c.method === 'GET')).toHaveLength(2))
    expect(ticked(again, 'Name')).toBe(false)
    fireEvent.click(within(again).getByRole('button', { name: 'Standard' }))
    expect(ticked(again, 'Name')).toBe(true)
    expect(ticked(again, 'City')).toBe(false)
    fireEvent.click(within(again).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(calls.filter(c => c.method === 'PUT').at(-1)?.body).toEqual({ list: 'orders', columns: null })
    expect(heads()).toEqual(['Name', 'Qty'])
  })

  it('shows a column the person chose at every width; without a choice it keeps hiding on narrow windows', () => {
    const narrow: DataCol<R>[] = [cols[0], { ...cols[1], hideBelow: 'lg' }]
    const head = () => screen.getByRole('columnheader', { name: 'Qty' })
    const { unmount } = render(<DataTable rows={rows} cols={narrow} rowKey={r => r.id} ownColumns={{ list: 'orders' }} />)
    expect(head().className).toContain('hidden lg:table-cell')
    unmount()
    render(
      <ListColumnsProvider initial={{ choices: { orders: ['qty', 'name'] }, meta: { orders: [] } }}>
        <DataTable rows={rows} cols={narrow} rowKey={r => r.id} ownColumns={{ list: 'orders' }} />
      </ListColumnsProvider>
    )
    expect(heads()).toEqual(['Qty', 'Name'])
    expect(head().className).not.toContain('hidden')
    expect(screen.getAllByRole('row')[1].querySelector('td')!.className).not.toContain('hidden')
  })

  it('never saves an empty table', async () => {
    render(withMenu())
    fireEvent.click(screen.getByRole('button', { name: 'Choose columns' }))
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(within(dialog).getByRole('checkbox', { name: 'City' })).toBeTruthy())
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Name' }))
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Qty' }))
    expect((within(dialog).getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('asks the extra values again, one request, when the list hands over new rows; the old ones stay until the answer', async () => {
    const gates: (() => void)[] = []
    let n = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body))
        calls.push({ url, method: 'POST', body })
        const city = ++n === 1 ? 'Pune' : 'Chennai'
        if (n > 1) await new Promise<void>(r => gates.push(r))
        return json({ values: Object.fromEntries(body.ids.map((id: string) => [id, { city }])) })
      })
    )
    const initial = { choices: { orders: ['name', 'qty', '+city'] }, meta: { orders: [CITY] } }
    const view = (list: R[]) => (
      <ListColumnsProvider initial={initial}>
        <DataTable rows={list} cols={cols} rowKey={r => r.id} ownColumns={{ list: 'orders' }} />
      </ListColumnsProvider>
    )
    const city = () => screen.getAllByRole('row').slice(1).map(r => within(r).getAllByRole('cell')[2].textContent)
    const { rerender } = render(view(rows))
    await waitFor(() => expect(city()).toEqual(['Pune', 'Pune']))
    rerender(view(rows))
    expect(calls).toHaveLength(1)

    const fresh = rows.map(r => ({ ...r }))
    rerender(view(fresh))
    await waitFor(() => expect(calls).toHaveLength(2))
    expect(calls[1].body).toEqual({ list: 'orders', keys: ['city'], ids: ['o1', 'o2'] })
    expect(city()).toEqual(['Pune', 'Pune'])
    gates.shift()!()
    await waitFor(() => expect(city()).toEqual(['Chennai', 'Chennai']))

    rerender(view([...fresh, { id: 'o3', name: 'Charlie', qty: 1 }]))
    await waitFor(() => expect(calls).toHaveLength(3))
    expect(calls[2].body.ids).toEqual(['o3'])
    gates.shift()!()
    await waitFor(() => expect(city()).toEqual(['Chennai', 'Chennai', 'Chennai']))
  })

  it('shows a try-again sign, not the dash of an empty value, where the values could not be read; it and the next refresh ask again', async () => {
    let fail = true
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body))
        calls.push({ url, method: 'POST', body })
        if (fail) return json({ error: 'down' }, 500)
        return json({ values: { o1: { city: 'Pune' }, o2: { city: null } } })
      })
    )
    const initial = { choices: { orders: ['name', 'qty', '+city'] }, meta: { orders: [CITY] } }
    const view = (list: R[]) => (
      <ListColumnsProvider initial={initial}>
        <DataTable rows={list} cols={cols} rowKey={r => r.id} ownColumns={{ list: 'orders' }} onRowClick={() => push('row')} />
      </ListColumnsProvider>
    )
    const city = () => screen.getAllByRole('row').slice(1).map(r => within(r).getAllByRole('cell')[2].textContent)
    const signs = () => screen.queryAllByRole('button', { name: "Couldn't load. Try again" })
    const { rerender } = render(view(rows))
    await waitFor(() => expect(signs()).toHaveLength(2))
    expect(city()).not.toContain('—')

    fail = false
    fireEvent.click(signs()[0])
    expect(push).not.toHaveBeenCalled()
    await waitFor(() => expect(city()).toEqual(['Pune', '—']))
    expect(calls).toHaveLength(2)
    expect(calls[1].body.ids).toEqual(['o1', 'o2'])

    fail = true
    rerender(view(rows.map(r => ({ ...r }))))
    await waitFor(() => expect(calls).toHaveLength(3))
    // The old values stay where the refresh failed; the ids are free for the next one.
    expect(city()).toEqual(['Pune', '—'])
    fail = false
    rerender(view(rows.map(r => ({ ...r }))))
    await waitFor(() => expect(calls).toHaveLength(4))
    expect(calls[3].body.ids).toEqual(['o1', 'o2'])
  })

  it('marks an extra value that could not be read on a phone card: a button on the chosen card, a sign inside a link', async () => {
    media(false)
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'down' }, 500)))
    const initial = { choices: { orders: ['+city'] }, meta: { orders: [CITY] } }
    const { unmount } = render(
      <ListColumnsProvider initial={initial}>
        {table({ mobile: (shown: R[]) => shown.map(r => <MobileListCard key={r.id} ownId={r.id} onTap={() => {}}>{r.name}</MobileListCard>) })}
      </ListColumnsProvider>
    )
    await waitFor(() => expect(screen.getAllByRole('button', { name: "Couldn't load. Try again" })).toHaveLength(2))
    unmount()
    render(
      <ListColumnsProvider initial={initial}>
        {table({ mobileCard: r => <a href={`/admin/orders/${r.id}`}>{r.name}<OwnLines id={r.id} /></a> })}
      </ListColumnsProvider>
    )
    await waitFor(() => expect(screen.getAllByTitle("Couldn't load")).toHaveLength(2))
    expect(screen.queryByRole('button', { name: "Couldn't load. Try again" })).toBeNull()
    expect(screen.getByRole('link', { name: /Bravo/ }).textContent).toBe('BravoCity')
  })

  it('sorts a table sorted here by an added column once every row has its value, 200 a request; until then the order stays and the heading shows it loads', async () => {
    let hold = false
    const gates: (() => void)[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body))
        calls.push({ url, method: 'POST', body })
        if (hold) await new Promise<void>(r => gates.push(r))
        // The cities run against the rows' order: sorted by city the last row comes first.
        return json({ values: Object.fromEntries(body.ids.map((id: string) => [id, { city: `c${999 - Number(id.slice(1))}` }])) })
      })
    )
    const many: R[] = Array.from({ length: 250 }, (_, i) => ({ id: `r${i}`, name: `N${i}`, qty: i }))
    const initial = { choices: { orders: ['name', '+city', '-qty'] }, meta: { orders: [CITY] } }
    const view = (extra = {}) => (
      <ListColumnsProvider initial={initial}>
        <DataTable rows={many} cols={cols} rowKey={r => r.id} ownColumns={{ list: 'orders' }} paged {...extra} />
      </ListColumnsProvider>
    )
    const names = () => screen.getAllByRole('row').slice(1).map(r => within(r).getAllByRole('cell')[0].textContent)
    const { rerender, unmount } = render(view())
    await waitFor(() => expect(screen.getAllByRole('row')[1].textContent).toContain('c999'))
    expect(calls.map(c => c.body.ids.length)).toEqual([10])

    hold = true
    fireEvent.click(screen.getByRole('columnheader', { name: 'City' }))
    expect(push).toHaveBeenCalledWith('/admin/orders?sort=%2Bcity&dir=asc', { scroll: false })
    nav.search = 'sort=%2Bcity&dir=asc'
    rerender(view())
    await waitFor(() => expect(calls).toHaveLength(3))
    expect(calls.slice(1).map(c => c.body.ids.length)).toEqual([200, 40])
    expect(new Set(calls.flatMap(c => c.body.ids)).size).toBe(250)
    const head = screen.getByRole('columnheader', { name: /City/ })
    expect(head.getAttribute('aria-busy')).toBe('true')
    expect(head.textContent).toContain('Loading the values of all rows for this sort…')
    expect(names().slice(0, 2)).toEqual(['N0', 'N1'])
    gates.splice(0).forEach(g => g())
    await waitFor(() => expect(names().slice(0, 2)).toEqual(['N249', 'N248']))
    expect(head.getAttribute('aria-busy')).toBeNull()
    expect(head.getAttribute('aria-sort')).toBe('ascending')
    unmount()

    media(false)
    calls.length = 0
    render(view({ autoCards: true }))
    await waitFor(() => expect(calls.map(c => c.body.ids.length)).toEqual([200, 50]))
    expect(screen.getAllByRole('status').map(s => s.textContent)).toContain('Loading the values of all rows for this sort…')
    gates.splice(0).forEach(g => g())
    await waitFor(() => expect(screen.getByText('N249')).toBeTruthy())
    expect(screen.queryAllByRole('status').map(s => s.textContent)).not.toContain('Loading the values of all rows for this sort…')
  })

  it('adds a line per extra column to a phone card', async () => {
    media(false)
    const initial = { choices: { orders: ['+city'] }, meta: { orders: [CITY] } }
    const { unmount } = render(
      <ListColumnsProvider initial={initial}>
        {table({ mobile: (shown: R[]) => shown.map(r => <MobileListCard key={r.id} ownId={r.id} onTap={() => {}}>{r.name}</MobileListCard>) })}
      </ListColumnsProvider>
    )
    await waitFor(() => expect(screen.getAllByText('Pune')).toHaveLength(1))
    expect(screen.getAllByText('City')).toHaveLength(2)
    unmount()
    render(
      <ListColumnsProvider initial={initial}>
        {table({ mobileCard: r => <a href={`/admin/orders/${r.id}`}>{r.name}<OwnLines id={r.id} /></a> })}
      </ListColumnsProvider>
    )
    await waitFor(() => expect(screen.getByRole('link', { name: /Bravo/ }).textContent).toBe('BravoCityPune'))
  })

  it('hands Export the shown columns by their export keys', () => {
    let keys: string[] | null = null
    function Probe() {
      keys = useShownColumnKeys('orders')
      return null
    }
    render(
      <ListColumnsProvider initial={{ choices: { orders: ['qty', '+city', '-name'] }, meta: { orders: [CITY] } }}>
        {table()}
        <Probe />
      </ListColumnsProvider>
    )
    expect(keys).toEqual(['quantity', 'city'])
  })
})

type P = { id: string; name: string; state: string; total: string; a: string; b: string; c: string; d: string; e: string; f: string }
const bolt: P = { id: 'p1', name: 'Bolt', state: 'Paid', total: '₹10', a: 'A1', b: 'B1', c: 'C1', d: 'D1', e: 'E1', f: 'F1' }
const pcols: DataCol<P>[] = (['name', 'state', 'total', 'a', 'b', 'c', 'd', 'e', 'f'] as const).map(k => ({ key: k, label: k.toUpperCase(), render: (r: P) => r[k] }))
const head = { title: 'name', status: 'state', amount: 'total' }
const fieldsOf = (card: Element) => [...card.querySelectorAll('[data-own-field]')].map(f => f.getAttribute('data-own-field'))
const CHOICE = ['f', 'e', 'total', 'name', 'd', 'c', 'b', '-a', '-state']

describe('phone cards from the chosen columns', () => {
  it("keeps the page's card for the standard columns; a choice shows what the row is, its state and amount, then four and more", () => {
    media(false)
    const onTap = vi.fn()
    const list = (initial?: OwnColumnsInitial) => (
      <ListColumnsProvider initial={initial}>
        <DataTable
          rows={[bolt]}
          cols={pcols}
          rowKey={r => r.id}
          ownColumns={{ list: 'products' }}
          cardHead={head}
          mobile={shown => shown.map(r => <MobileListCard key={r.id} ownId={r.id} onTap={onTap} ariaLabel={`Open ${r.name}`}>{r.name} as the page draws it</MobileListCard>)}
        />
      </ListColumnsProvider>
    )
    const { unmount } = render(list())
    expect(screen.getByText('Bolt as the page draws it')).toBeTruthy()
    expect(document.querySelector('[data-own-card]')).toBeNull()
    unmount()

    render(list({ choices: { products: CHOICE }, meta: {} }))
    expect(screen.queryByText('Bolt as the page draws it')).toBeNull()
    const card = document.querySelector('[data-own-card]')!
    // The state is hidden as a column but still leads the card; A stays hidden.
    expect(card.textContent).toMatch(/^BoltPaid₹10F/)
    expect(fieldsOf(card)).toEqual(['f', 'e', 'd', 'c'])
    fireEvent.click(within(card as HTMLElement).getByRole('button', { name: '+1 more' }))
    expect(fieldsOf(card)).toEqual(['f', 'e', 'd', 'c', 'b'])
    expect(card.textContent).not.toContain('A1')
    expect(onTap).not.toHaveBeenCalled()
    fireEvent.click(within(card as HTMLElement).getByRole('button', { name: 'Show less' }))
    expect(fieldsOf(card)).toEqual(['f', 'e', 'd', 'c'])
    fireEvent.click(screen.getByRole('button', { name: 'Open Bolt' }))
    expect(onTap).toHaveBeenCalledTimes(1)
  })

  it("does the same for a page's own card body and for the table's own cards", () => {
    media(false)
    const { unmount } = render(
      <ListColumnsProvider initial={{ choices: { products: CHOICE }, meta: {} }}>
        <DataTable rows={[bolt]} cols={pcols} rowKey={r => r.id} ownColumns={{ list: 'products' }} cardHead={head} mobileCard={r => <div><OwnCardBody id={r.id}>{r.name} drawn</OwnCardBody></div>} />
      </ListColumnsProvider>
    )
    expect(screen.queryByText('Bolt drawn')).toBeNull()
    expect(fieldsOf(document.querySelector('[data-own-card]')!)).toEqual(['f', 'e', 'd', 'c'])
    unmount()
    render(
      <ListColumnsProvider initial={{ choices: { products: CHOICE }, meta: {} }}>
        <DataTable rows={[bolt]} cols={pcols} rowKey={r => r.id} ownColumns={{ list: 'products' }} cardHead={head} autoCards />
      </ListColumnsProvider>
    )
    expect(document.querySelector('[data-list-card] [data-own-card]')?.textContent).toMatch(/^BoltPaid₹10F/)
  })

  it("keeps a linked card's link beside its own button", () => {
    media(false)
    render(
      <ListColumnsProvider initial={{ choices: { products: CHOICE }, meta: {} }}>
        <DataTable rows={[bolt]} cols={pcols} rowKey={r => r.id} ownColumns={{ list: 'products' }} cardHead={head} mobile={shown => shown.map(r => <MobileListCard key={r.id} ownId={r.id} href={`/admin/products/${r.id}`} ariaLabel={`Open ${r.name}`}>{r.name}</MobileListCard>)} />
      </ListColumnsProvider>
    )
    expect(screen.getByRole('link', { name: 'Open Bolt' }).getAttribute('href')).toBe('/admin/products/p1')
    expect(screen.getByRole('link', { name: 'Open Bolt' }).contains(screen.getByRole('button', { name: '+1 more' }))).toBe(false)
    expect(screen.queryByRole('button', { name: /More actions/ })).toBeNull()
  })

  it('without a head starts with the first titled column', () => {
    const icon: DataCol<P> = { key: 'pick', label: <span aria-hidden />, render: () => 'x' }
    render(<ColumnCard r={bolt} cols={[icon, ...pcols.slice(3, 6)]} all={pcols} />)
    const card = document.querySelector('[data-own-card]')!
    expect(card.textContent).toMatch(/^A1B/)
    expect(fieldsOf(card)).toEqual(['b', 'c'])
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('chooses the columns on a phone with a switch each and up / down, no dragging', async () => {
    media(false)
    render(withMenu())
    fireEvent.click(screen.getByRole('button', { name: 'Choose columns' }))
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(within(dialog).getByRole('switch', { name: 'City' })).toBeTruthy())
    expect(within(dialog).queryByRole('checkbox')).toBeNull()
    expect(within(dialog).queryByRole('button', { name: /^Drag/ })).toBeNull()
    expect(within(dialog).getByText(/put them in order with the arrows/)).toBeTruthy()
    expect(within(dialog).getByRole('switch', { name: 'Name' }).getAttribute('aria-checked')).toBe('true')

    fireEvent.click(within(dialog).getByRole('switch', { name: 'City' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move City up' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(calls.find(c => c.method === 'PUT')?.body).toEqual({ list: 'orders', columns: ['name', '+city', 'qty'] })
  })
})
