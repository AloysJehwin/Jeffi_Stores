import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const nav = vi.hoisted(() => ({ query: '', write: true, refresh: vi.fn(), push: vi.fn() }))
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.query),
  usePathname: () => '/workflows/shops',
  useRouter: () => ({ push: nav.push, replace: vi.fn(), refresh: nav.refresh }),
}))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => nav.write }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ id, value, onChange, options, ariaLabel }: { id?: string; value?: string; onChange?: (v: string) => void; options: { value: string; label: string }[]; ariaLabel?: string }) => (
    <select id={id} aria-label={ariaLabel} value={value ?? ''} onChange={e => onChange?.(e.target.value)}>
      <option value="" />
      {options.filter(o => o.value).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import { ConfirmProvider } from '@/contexts/ConfirmContext'
import { ToastProvider } from '@/contexts/ToastContext'
import { stateChoices } from '@controller/app/(controller)/controller/workflows/shops/shop-text'
import ShopsClient from '@controller/app/(controller)/controller/workflows/shops/ShopsClient'
import { CONTACT_RULES } from '@controller/lib/outreach/shops/contact-rules'
import { MAIL_WORKFLOWS_API } from '@controller/lib/outreach/mail/model'
import { SHOPS_API, type ShopRow } from '@controller/lib/outreach/shops/model'
import { takeStartValues } from '@controller/lib/outreach/shops/start-form'

const shop = (o: Partial<ShopRow> = {}): ShopRow => ({
  id: 'b1', ref: 'node/1', name: 'Mala Silks', trade: 'clothes', country: 'IN', region: 'IN-TN', city: 'Madurai', address: '4 East Street, 625001', language: 'ta',
  phone: '+919876543210', email: null, website: null, social: null, hours: null, way: 'call', listedAt: '2026-11-02T00:00:00.000Z', status: 'found', createdAt: '2026-12-28T00:00:00.000Z', seen: null, mail: null, ...o,
})
const empty = { chain: 0, unfit: 0, website: 0, noWay: 0, repeat: 0, known: 0 }

const calls: { method: string; url: string; body: unknown }[] = []
let rows: ShopRow[] = []
let answer: { status: number; body: unknown } = { status: 200, body: {} }

beforeEach(() => {
  calls.length = 0
  nav.query = ''
  nav.write = true
  nav.refresh.mockReset()
  nav.push.mockReset()
  sessionStorage.clear()
  rows = [shop()]
  answer = { status: 200, body: { changed: 1 } }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : null })
    const read = url === MAIL_WORKFLOWS_API ? { workflows: [{ id: 'w1', name: 'Store preview by email' }] } : { rows, total: rows.length, page: 1, pageSize: 25 }
    const res = method === 'GET' ? { status: 200, body: read } : answer
    return { ok: res.status < 400, status: res.status, json: async () => res.body } as Response
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const show = (states = ['IN-TN']) => render(<ToastProvider><ConfirmProvider><ShopsClient states={states} /></ConfirmProvider></ToastProvider>)
const onPhone = () => vi.spyOn(window, 'matchMedia').mockImplementation(query => ({ matches: query.includes('max-width'), media: query, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList)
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

  it('says when a shop is open, and shows the map’s own text where it can’t be read', async () => {
    rows = [shop({ hours: 'Mo-Sa 10:00-20:00; Su off' }), shop({ id: 'b2', name: 'Ravi Books', hours: 'Mo-Fr by appointment' })]
    show()
    for (const text of [/^Mon–Sat: 10:00\s?am–8:00\s?pm$/, 'Sun: closed', 'Mo-Fr by appointment']) expect(await screen.findByText(text), String(text)).toBeTruthy()
  })

  it('hands a shop to the start form of a call, and starts nothing', async () => {
    rows = [shop({ hours: '24/7' }), shop({ id: 'b2', name: 'Ravi Books', phone: null, email: 'ravi@books.example', way: 'mail' })]
    show()
    // Only the shop that may be called has the button.
    fireEvent.click(await screen.findByRole('button', { name: 'Start a call' }))
    expect(nav.push).toHaveBeenCalledWith('/workflows?tab=executions')
    expect(sent('POST')).toEqual([])
    expect(takeStartValues()).toEqual({
      business_name: 'Mala Silks', phone: '+919876543210', category: 'clothes shop', city: 'Madurai', address: '4 East Street, 625001', language: 'ta',
      hours: 'Mon–Sun: open 24 hours', source: 'open_map',
    })
  })

  it('asks the API for what the address filters by, several states and trades at once', async () => {
    nav.query = 'country=IN&region=IN-TN%7CIN-KL&trade=clothes%7Cbooks&way=call&website=no&q=silk'
    show()
    await screen.findAllByText('Mala Silks')
    expect(Object.fromEntries(asked())).toEqual({ country: 'IN', region: 'IN-TN|IN-KL', trade: 'clothes|books', way: 'call', website: 'no', q: 'silk', page: '1' })
    expect(screen.getByText('State: Tamil Nadu, Kerala')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Remove Sells filter' })).toBeTruthy()
  })

  it('offers only states that have shops, with their country once there are several', async () => {
    const names = (codes: string[]) => stateChoices(codes, 'en').map(o => o.label)
    expect(names(['IN-TN'])).toEqual(['Tamil Nadu'])
    expect(names(['US-TX', 'IN-TN', 'IN-XX'])).toEqual(['Tamil Nadu (India)', 'Texas (United States)'])
    show(['IN-TN'])
    await screen.findAllByText('Mala Silks')
    expect(screen.queryAllByText(/^State: /)).not.toHaveLength(0)
    cleanup()
    show([])
    await screen.findAllByText('Mala Silks')
    expect(screen.queryAllByText(/^State: /)).toHaveLength(0)
  })

  it('takes a shop off the list, undoes it, and puts one back in the other view', async () => {
    const view = show()
    fireEvent.click((await screen.findAllByRole('button', { name: 'Take off the list' }))[0])
    await waitFor(() => expect(sent('PATCH')[0]?.body).toEqual({ ids: ['b1'], status: 'dropped' }))
    await waitFor(() => expect(sent('GET').length).toBe(2))
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(sent('PATCH')[1]?.body).toEqual({ ids: ['b1'], status: 'found' }))
    view.unmount()
    nav.query = 'dropped=true'
    rows = [shop({ status: 'dropped' })]
    show()
    fireEvent.click((await screen.findAllByRole('button', { name: 'Put back on the list' }))[0])
    await waitFor(() => expect(sent('PATCH')[2]?.body).toEqual({ ids: ['b1'], status: 'found' }))
    expect(asked().get('dropped')).toBe('true')
    // A shop off the list gets no preview and no call.
    for (const name of ['Make a preview', 'Start a call']) expect(screen.queryByRole('button', { name }), name).toBeNull()
  })

  it('makes a preview for a listed shop, with what the list knows already typed', async () => {
    answer = { status: 201, body: { id: 'p1', url: 'https://ecom.example/store-preview/x', filling: false, expiresAt: '2027-01-28T00:00:00.000Z' } }
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'Make a preview' }))
    const dialog = within(await screen.findByRole('dialog'))
    expect((dialog.getByLabelText(/Shop's name/) as HTMLInputElement).value).toBe('Mala Silks')
    fireEvent.click(dialog.getByRole('button', { name: 'New preview' }))
    await waitFor(() => expect(sent('POST')[0]?.body).toMatchObject({ shop: 'b1', name: 'Mala Silks', trade: 'clothes', city: 'Madurai', country: 'IN', language: 'ta' }))
    expect(await screen.findByText('https://ecom.example/store-preview/x')).toBeTruthy()
  })

  it('has an email written only for a shop that may get one and has none yet', async () => {
    const mailed = { phone: null, way: 'mail' as const, country: 'US', region: 'US-NY' }
    rows = [
      shop(), shop({ ...mailed, id: 'b2', name: 'Ravi Books', email: 'ravi@books.example' }), shop({ ...mailed, id: 'b3', name: 'Paper Lane', email: 'hi@paperlane.example', mail: 'sent' }),
      shop({ ...mailed, id: 'b4', name: 'Atlas Maps', email: 'hi@atlas.example', way: 'mail_check', country: 'AU', region: 'AU-VIC', seen: { note: 'Contact page', by: 'x', at: '2026-12-29T00:00:00.000Z' } }),
    ]
    show()
    const row = (name: string) => within(screen.getAllByText(name).map(e => e.closest('tr')).find(Boolean)!)
    await screen.findAllByText('Mala Silks')
    for (const [name, may] of [['Mala Silks', false], ['Ravi Books', true], ['Paper Lane', false], ['Atlas Maps', true]] as const) expect(!!row(name).queryByRole('button', { name: 'Write an email' }), name).toBe(may)
    expect(row('Paper Lane').getByText('Waiting for an answer')).toBeTruthy()
    expect(row('Atlas Maps').getByText('Email, page seen')).toBeTruthy()
    // Of the ticked ones only those that may get one.
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    fireEvent.click(await screen.findByRole('button', { name: 'Write emails' }))
    expect(within(await screen.findByRole('dialog')).getByText('2 shops')).toBeTruthy()
    expect(sent('POST')).toEqual([])
  })

  it('only shows the list to somebody who may not write', async () => {
    nav.write = false
    show()
    await screen.findAllByText('Mala Silks')
    for (const name of ['Find shops', 'Take off the list', 'Make a preview', 'Start a call', 'Write an email']) expect(screen.queryByRole('button', { name }), name).toBeNull()
  })
})

describe('ShopsClient on a phone', () => {
  const card = (name: string) => screen.getByText(name).closest('[data-list-card]') as HTMLElement
  beforeEach(() => {
    onPhone()
    rows = [shop(), shop({ id: 'b2', ref: 'node/2', name: 'Ravi Books', trade: 'books', city: 'Salem', phone: null, email: 'ravi@books.example', way: 'mail', website: 'https://ravi.example' })]
  })

  it('is a card per shop with its trade, town, language and way of contact, and opens the rest', async () => {
    show()
    const own = within(await waitFor(() => card('Mala Silks')))
    for (const text of ['Clothes · Madurai, Tamil Nadu', 'Tamil', 'Call']) expect(own.getByText(text), text).toBeTruthy()
    fireEvent.click(own.getByRole('button'))
    const sheet = within(await screen.findByRole('dialog'))
    for (const text of ['••••3210', '4 East Street, 625001', 'None']) expect(sheet.getByText(text), text).toBeTruthy()
    expect(sheet.getByRole('link', { name: 'Open Mala Silks on the map' }).getAttribute('href')).toBe('https://www.openstreetmap.org/node/1')
    expect(document.body.textContent).not.toContain('9876543210')
  })

  it('starts a call from the details of a shop that may be called', async () => {
    rows = [shop({ hours: 'Mo-Sa 10:00-20:00' }), rows[1]]
    show()
    fireEvent.click(within(await waitFor(() => card('Ravi Books'))).getByRole('button'))
    expect(within(await screen.findByRole('dialog')).queryByRole('button', { name: 'Start a call' })).toBeNull()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(within(card('Mala Silks')).getByRole('button'))
    const sheet = within(await screen.findByRole('dialog'))
    expect(sheet.getByText(/^Mon–Sat: /)).toBeTruthy()
    fireEvent.click(sheet.getByRole('button', { name: 'Start a call' }))
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/workflows?tab=executions'))
    expect(takeStartValues()).toMatchObject({ business_name: 'Mala Silks', source: 'open_map' })
  })

  it('opens the writing of an email from the details, one window at a time, and says what was seen on their page', async () => {
    rows = [shop({ phone: null, email: 'mala@silks.example', way: 'mail_check', country: 'AU', region: 'AU-VIC', city: 'Melbourne', seen: { note: 'Contact page: orders here', by: 'x', at: '2026-12-29T00:00:00.000Z' } })]
    show()
    fireEvent.click(within(await waitFor(() => card('Mala Silks'))).getByRole('button'))
    const sheet = within(await screen.findByRole('dialog'))
    expect(sheet.getByText('Contact page: orders here')).toBeTruthy()
    fireEvent.click(sheet.getByRole('button', { name: 'Write an email' }))
    await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1))
    // Their page was looked at already, so nothing is asked again.
    expect(((await screen.findByRole('button', { name: 'Write drafts' })) as HTMLButtonElement).disabled).toBe(false)
    expect(screen.queryByLabelText(/What you saw there/)).toBeNull()
  })

  it('takes one off from its details, or several ticked cards at once', async () => {
    show()
    fireEvent.click(within(await waitFor(() => card('Mala Silks'))).getByRole('button'))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Take off the list' }))
    await waitFor(() => expect(sent('PATCH')[0]?.body).toEqual({ ids: ['b1'], status: 'dropped' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    for (const name of ['Mala Silks', 'Ravi Books']) fireEvent.click(within(card(name)).getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Take off the list' }))
    await waitFor(() => expect(sent('PATCH')[1]?.body).toEqual({ ids: ['b1', 'b2'], status: 'dropped' }))
    await waitFor(() => expect((within(card('Mala Silks')).getByRole('checkbox') as HTMLInputElement).checked).toBe(false))
  })

  it('closes the details before the preview opens, and keeps what was typed', async () => {
    show()
    const open = async () => {
      fireEvent.click(within(await waitFor(() => card('Ravi Books'))).getByRole('button'))
      fireEvent.click(await screen.findByRole('button', { name: 'Make a preview' }))
      await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1))
      return within(screen.getByRole('dialog'))
    }
    let dialog = await open()
    fireEvent.change(dialog.getByLabelText('Its products'), { target: { value: 'Atlas, 350' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    dialog = await open()
    expect((dialog.getByLabelText('Its products') as HTMLTextAreaElement).value).toBe('Atlas, 350')
  })

  it('offers no ticks and no actions to somebody who may only read', async () => {
    nav.write = false
    show()
    const own = within(await waitFor(() => card('Mala Silks')))
    expect(own.queryByRole('checkbox')).toBeNull()
    fireEvent.click(own.getByRole('button'))
    expect(within(await screen.findByRole('dialog')).queryByRole('button', { name: 'Take off the list' })).toBeNull()
  })
})

describe('FindShops', () => {
  it('searches one state for every trade, says in one line what was left out and on a tap why, and reads the list again', async () => {
    answer = { status: 200, body: { found: 40, added: 12, updated: 1, left: { ...empty, chain: 20, noWay: 1 }, cut: true } }
    const dialog = await openSearch()
    const go = dialog.getByRole('button', { name: 'Find shops' }) as HTMLButtonElement
    expect(go.disabled).toBe(true)
    expect(dialog.getByText(/First contact in this country: a call\./)).toBeTruthy()
    expect(dialog.getByRole('link', { name: /Rule read on/ }).getAttribute('href')).toBe(CONTACT_RULES.IN.source)
    fireEvent.change(dialog.getByLabelText('State'), { target: { value: 'IN-TN' } })
    fireEvent.click(go)
    expect(await dialog.findByText('Tamil Nadu: 12 added, 1 brought up to date')).toBeTruthy()
    expect(dialog.getByText(/The map has more than 3000 here/)).toBeTruthy()
    const why = dialog.getByText('21 shops left out').closest('details')!
    expect(why.open).toBe(false)
    for (const text of ['20 belong to a chain', '1 has no contact this country allows']) expect(within(why).getByText(text)).toBeTruthy()
    expect(dialog.queryByText(/on the map twice/)).toBeNull()
    const { method, url, body } = sent('POST')[0]
    expect([method, url]).toEqual(['POST', SHOPS_API])
    expect(body).toMatchObject({ region: 'IN-TN', withoutWebsite: true })
    expect((body as { trades: string[] }).trades).toHaveLength(17)
    await waitFor(() => expect(sent('GET').length).toBe(2))
    expect(nav.refresh).toHaveBeenCalled()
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
    expect(dialog.queryByText(/left out/)).toBeNull()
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
