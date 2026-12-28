import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const nav = vi.hoisted(() => ({ query: '', write: true }))
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.query),
  usePathname: () => '/workflows/shops',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => nav.write }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, onChange, options, ariaLabel }: { value?: string; onChange?: (v: string) => void; options: { value: string; label: string }[]; ariaLabel?: string }) => (
    <select aria-label={ariaLabel} value={value ?? ''} onChange={e => onChange?.(e.target.value)}>
      <option value="" />
      {options.filter(o => o.value).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import { ConfirmProvider } from '@/contexts/ConfirmContext'
import ShopsClient from '@controller/app/(controller)/controller/workflows/shops/ShopsClient'
import { CONTACT_RULES } from '@controller/lib/outreach/shops/contact-rules'
import { SHOPS_API, type ShopRow } from '@controller/lib/outreach/shops/model'

const shop = (o: Partial<ShopRow> = {}): ShopRow => ({
  id: 'b1', ref: 'node/1', name: 'Mala Silks', trade: 'clothes', country: 'IN', region: 'IN-TN', city: 'Madurai', address: '4 East Street, 625001', language: 'ta',
  phone: '+919876543210', email: null, website: null, social: null, way: 'call', listedAt: '2026-11-02T00:00:00.000Z', status: 'found', createdAt: '2026-12-28T00:00:00.000Z', ...o,
})
const empty = { chain: 0, unfit: 0, website: 0, noWay: 0, repeat: 0, known: 0 }

const calls: { method: string; url: string; body: unknown }[] = []
let rows: ShopRow[] = []
let answer: { status: number; body: unknown } = { status: 200, body: {} }

beforeEach(() => {
  calls.length = 0
  nav.query = ''
  nav.write = true
  rows = [shop()]
  answer = { status: 200, body: { changed: 1 } }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : null })
    const res = method === 'GET' ? { status: 200, body: { rows, total: rows.length, page: 1, pageSize: 25 } } : answer
    return { ok: res.status < 400, status: res.status, json: async () => res.body } as Response
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const show = () => render(<ConfirmProvider><ShopsClient /></ConfirmProvider>)
const sent = (method: string) => calls.filter(c => c.method === method)
const asked = () => new URL(sent('GET').at(-1)!.url, 'http://x').searchParams
const openSearch = async () => {
  show()
  await screen.findAllByText('Mala Silks')
  fireEvent.click(screen.getByRole('button', { name: 'Find shops' }))
  return within(await screen.findByRole('dialog'))
}

describe('ShopsClient', () => {
  it('shows what a shop sells, where it is and how it may be contacted, with the number masked', async () => {
    show()
    expect((await screen.findAllByText('Mala Silks')).length).toBeGreaterThan(0)
    for (const text of ['Clothes', 'Madurai, Tamil Nadu', '••••3210']) expect(screen.getAllByText(text).length).toBeGreaterThan(0)
    expect(document.body.textContent).not.toContain('9876543210')
    expect(screen.getAllByRole('link', { name: 'Open Mala Silks on the map' })[0].getAttribute('href')).toBe('https://www.openstreetmap.org/node/1')
    expect(screen.getByRole('link', { name: '© OpenStreetMap contributors' }).getAttribute('href')).toBe('https://www.openstreetmap.org/copyright')
    expect(asked().toString()).toBe('page=1')
  })

  it('links a site by its host, and only with rel noopener', async () => {
    rows = [shop({ website: 'https://www.malasilks.example/en?x=1' })]
    show()
    const link = (await screen.findAllByRole('link', { name: 'malasilks.example' }))[0]
    expect(link.getAttribute('rel')).toMatch(/noopener/)
  })

  it('asks the API for what the address filters by', async () => {
    nav.query = 'country=IN&region=IN-TN&trade=clothes&way=call&website=no&search=silk'
    show()
    await screen.findAllByText('Mala Silks')
    expect(Object.fromEntries(asked())).toEqual({ country: 'IN', region: 'IN-TN', trade: 'clothes', way: 'call', website: 'no', q: 'silk', page: '1' })
  })

  it('leaves out a state of the country chosen before', async () => {
    nav.query = 'country=US&region=IN-TN'
    show()
    await waitFor(() => expect(sent('GET').length).toBeGreaterThan(0))
    expect(Object.fromEntries(asked())).toEqual({ country: 'US', page: '1' })
  })

  it('takes a shop off the list, and puts it back in the other view', async () => {
    const view = show()
    fireEvent.click((await screen.findAllByRole('button', { name: 'Take off the list' }))[0])
    await waitFor(() => expect(sent('PATCH')[0]?.body).toEqual({ ids: ['b1'], status: 'dropped' }))
    await waitFor(() => expect(sent('GET').length).toBe(2))
    view.unmount()
    nav.query = 'status=dropped'
    rows = [shop({ status: 'dropped' })]
    show()
    fireEvent.click((await screen.findAllByRole('button', { name: 'Put back on the list' }))[0])
    await waitFor(() => expect(sent('PATCH')[1]?.body).toEqual({ ids: ['b1'], status: 'found' }))
  })

  it('only shows the list to somebody who may not write', async () => {
    nav.write = false
    show()
    await screen.findAllByText('Mala Silks')
    expect(screen.queryByRole('button', { name: 'Find shops' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Take off the list' })).toBeNull()
  })
})

describe('FindShops', () => {
  it('searches one state for every trade, shows what was left out and why, and reads the list again', async () => {
    answer = { status: 200, body: { found: 40, added: 12, updated: 1, left: { ...empty, chain: 20, noWay: 1 }, cut: true } }
    const dialog = await openSearch()
    const go = dialog.getByRole('button', { name: 'Find shops' }) as HTMLButtonElement
    expect(go.disabled).toBe(true)
    expect(dialog.getByText(/First contact in this country: a call\./)).toBeTruthy()
    expect(dialog.getByRole('link', { name: /Rule read on/ }).getAttribute('href')).toBe(CONTACT_RULES.IN.source)
    fireEvent.change(dialog.getByLabelText('State'), { target: { value: 'IN-TN' } })
    fireEvent.click(go)
    expect(await dialog.findByText('Tamil Nadu: 12 added, 1 brought up to date')).toBeTruthy()
    for (const text of ['20 belong to a chain', '1 has no contact this country allows', /The map has more than 3000 here/]) expect(dialog.getByText(text)).toBeTruthy()
    expect(dialog.queryByText(/on the map twice/)).toBeNull()
    const { method, url, body } = sent('POST')[0]
    expect([method, url]).toEqual(['POST', SHOPS_API])
    expect(body).toMatchObject({ region: 'IN-TN', withoutWebsite: true })
    expect((body as { trades: string[] }).trades).toHaveLength(17)
    await waitFor(() => expect(sent('GET').length).toBe(2))
  })

  it('offers the states and the rule of the country chosen, and keeps the trades picked', async () => {
    answer = { status: 200, body: { found: 0, added: 0, updated: 0, left: empty, cut: false } }
    const dialog = await openSearch()
    fireEvent.change(dialog.getByLabelText('Country'), { target: { value: 'AU' } })
    expect(dialog.queryByRole('option', { name: 'Tamil Nadu' })).toBeNull()
    expect(dialog.getByText(/once a person has seen the address/)).toBeTruthy()
    fireEvent.change(dialog.getByLabelText('State'), { target: { value: 'AU-VIC' } })
    fireEvent.click(dialog.getByRole('combobox', { name: 'Sells' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Books and stationery' }))
    fireEvent.click(dialog.getByRole('switch', { name: 'Only shops without their own website' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Find shops' }))
    expect(await dialog.findByText('Victoria: 0 added, 0 brought up to date')).toBeTruthy()
    expect(sent('POST')[0].body).toEqual({ region: 'AU-VIC', trades: ['books'], withoutWebsite: false })
    expect(sent('GET')).toHaveLength(1)
  })

  it('says in its own words why the map did not answer', async () => {
    const dialog = await openSearch()
    fireEvent.change(dialog.getByLabelText('State'), { target: { value: 'IN-TN' } })
    for (const [code, words] of [['busy', /The map is busy/], ['tooMany', /searches for this hour/], ['country', /not open for contact/]] as const) {
      answer = { status: 400, body: { error: 'x', code } }
      fireEvent.click(dialog.getByRole('button', { name: 'Find shops' }))
      await waitFor(() => expect(dialog.getByRole('alert').textContent).toMatch(words))
    }
    answer = { status: 403, body: { error: 'No access to this.' } }
    fireEvent.click(dialog.getByRole('button', { name: 'Find shops' }))
    await waitFor(() => expect(dialog.getByRole('alert').textContent).toBe('No access to this.'))
  })
})
