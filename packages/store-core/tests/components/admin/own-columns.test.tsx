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
import { ListColumnsProvider, OwnLines, useShownColumnKeys, type OwnColumnsInitial } from '@/components/admin/kit/own-columns'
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

function media(matches: boolean) {
  window.matchMedia = ((q: string) => ({ matches, media: q, addEventListener() {}, removeEventListener() {} })) as any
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

  it('never saves an empty table', async () => {
    render(withMenu())
    fireEvent.click(screen.getByRole('button', { name: 'Choose columns' }))
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(within(dialog).getByRole('checkbox', { name: 'City' })).toBeTruthy())
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Name' }))
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Qty' }))
    expect((within(dialog).getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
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
