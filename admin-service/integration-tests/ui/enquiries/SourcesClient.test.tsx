import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { EnquirySourceStatus, SourceTest } from '@/lib/enquiries/connection'
import { asMember } from '../_support'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => '/admin/enquiries/sources', useSearchParams: () => new URLSearchParams() }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
const showToast = vi.hoisted(() => vi.fn())
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => async () => true }))
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), identity: { ...actual.useStoreConfig().identity, name: 'Bolt & Co' } }) }
})

import SourcesClient from '@admin/app/(admin)/admin/enquiries/sources/SourcesClient'

const FIELDS: Record<string, EnquirySourceStatus['fields']> = {
  indiamart: [{ key: 'crm_key', secret: true, optional: true, set: false, value: null }],
  tradeindia: [
    { key: 'userid', secret: false, optional: false, set: false, value: null },
    { key: 'profile_id', secret: false, optional: false, set: false, value: null },
    { key: 'key', secret: true, optional: false, set: false, value: null },
  ],
  justdial: [],
}
const status = (id: EnquirySourceStatus['id'], over: Partial<EnquirySourceStatus> = {}): EnquirySourceStatus => ({
  id, connected: false, connectedAt: null, address: null, oldAddressUntil: null, fields: FIELDS[id], lastPushAt: null, lastReadAt: null, problem: null, pausedUntil: null, older: null,
  counts: { total: 0, fresh: 0, week: 0 }, ...over,
})
const read = (over: Partial<SourceTest> = {}): SourceTest => ({ state: 'read', read: 0, added: 0, problem: null, said: null, nextAt: null, ...over })

const fetchMock = vi.fn()
let reply: { ok: boolean; body: unknown }
const all = (...over: EnquirySourceStatus[]) => (['indiamart', 'tradeindia', 'justdial'] as const).map(id => over.find(o => o.id === id) ?? status(id))
const draw = (sources = all(), scopes = ['enquiries:read', 'enquiries:write']) => render(asMember(<SourcesClient initial={sources} switches={{ bell: true, mail: true }} focus={null} />, scopes))
const card = (id: string) => within(document.getElementById(`source-${id}`)!)
const calls = () => fetchMock.mock.calls.map(([url, init]) => [init?.method ?? 'GET', url, init?.body ? JSON.parse(init.body) : undefined])

describe('SourcesClient', () => {
  beforeEach(() => {
    showToast.mockReset()
    reply = { ok: true, body: {} }
    fetchMock.mockReset()
    fetchMock.mockImplementation(async () => ({ ok: reply.ok, status: reply.ok ? 200 : 400, json: async () => reply.body }))
    vi.stubGlobal('fetch', fetchMock)
  })

  it('makes the address with one press and shows it with a copy button and what to do next', async () => {
    const address = 'https://bolt.jeffistores.in/api/webhooks/enquiries/indiamart/long-random-part'
    reply.body = { status: status('indiamart', { connected: true, address }), test: null }
    draw()
    expect(card('indiamart').getByText('Not connected')).toBeInTheDocument()
    expect(card('indiamart').getByText('You need a paid IndiaMART plan with the Lead Manager API.')).toBeInTheDocument()
    fireEvent.click(card('indiamart').getByRole('button', { name: 'Connect' }))
    expect(await card('indiamart').findByText(address)).toBeInTheDocument()
    expect(calls()).toEqual([['PUT', '/api/admin/enquiries/sources/indiamart', { fields: {} }]])
    expect(card('indiamart').getByText('Waiting for the first enquiry')).toBeInTheDocument()
    expect(card('indiamart').getByText(/Push API/)).toBeInTheDocument()
    expect(card('indiamart').getByRole('link', { name: 'Open IndiaMART' })).toHaveAttribute('href', 'https://seller.indiamart.com/leadmanager/crmapi')
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await act(async () => void fireEvent.click(card('indiamart').getByRole('button', { name: 'Copy the address' })))
    expect(writeText).toHaveBeenCalledWith(address)
  })

  it('has the words for JustDial’s staff ready, with the address and the shop in them', () => {
    const address = 'https://bolt.jeffistores.in/api/webhooks/enquiries/justdial/long-random-part'
    draw(all(status('justdial', { connected: true, address })))
    const text = card('justdial').getByText(/please send the leads of our JustDial listing/)
    expect(text).toHaveTextContent(address)
    expect(text).toHaveTextContent('Bolt & Co')
    expect(card('justdial').queryByRole('button', { name: 'Test the key' })).toBeNull()
  })

  it('asks TradeIndia for all three, and says in words what is wrong with them', async () => {
    draw()
    const connect = card('tradeindia').getByRole('button', { name: 'Connect' })
    expect(connect).toBeDisabled()
    for (const [label, value] of [['User ID', '1'], ['Profile ID', '2'], ['Key', 'k-3']]) fireEvent.change(card('tradeindia').getByLabelText(label), { target: { value } })
    expect(connect).toBeEnabled()
    const saved = FIELDS.tradeindia.map(f => ({ ...f, set: true, value: f.secret ? null : '1' }))
    reply.body = {
      status: status('tradeindia', { connected: true, fields: saved, problem: { code: 'key', said: 'Invalid key', at: '2026-12-26T05:00:00Z' } }),
      test: read({ state: 'failed', problem: 'key', said: 'Invalid key' }),
    }
    fireEvent.click(connect)
    expect(await card('tradeindia').findByText(/TradeIndia refuses the key/)).toBeInTheDocument()
    expect(card('tradeindia').getByText('TradeIndia says: Invalid key')).toBeInTheDocument()
    expect(card('tradeindia').getByText('Needs attention')).toBeInTheDocument()
    expect(calls()).toEqual([['PUT', '/api/admin/enquiries/sources/tradeindia', { fields: { userid: '1', profile_id: '2', key: 'k-3' } }]])
    // The secret is not kept on the page.
    expect(card('tradeindia').getByLabelText('Key')).toHaveValue('')
    expect(card('tradeindia').getByText('Saved. Leave it empty to keep it.')).toBeInTheDocument()
  })

  it('tests a saved key on demand: an answer, or when it may be asked again', async () => {
    const connected = status('indiamart', { connected: true, address: 'https://x.test/a', fields: [{ ...FIELDS.indiamart[0], set: true }], lastReadAt: '2026-12-26T05:00:00Z', counts: { total: 12, fresh: 3, week: 5 } })
    draw(all(connected))
    expect(card('indiamart').getByText('Connected')).toBeInTheDocument()
    expect(card('indiamart').getByRole('link', { name: '12' })).toHaveAttribute('href', expect.stringMatching(/enquiries\?source=indiamart$/))
    expect(card('indiamart').getByRole('link', { name: '3' })).toHaveAttribute('href', expect.stringMatching(/source=indiamart&status=new$/))
    reply.body = { status: connected, test: read({ read: 4, added: 1 }) }
    fireEvent.click(card('indiamart').getByRole('button', { name: 'Test the key' }))
    expect(await card('indiamart').findByText('IndiaMART answered: 4 enquiries.')).toBeInTheDocument()
    expect(calls()).toEqual([['POST', '/api/admin/enquiries/sources/indiamart', { action: 'test' }]])
    reply.body = { status: connected, test: read({ state: 'waiting', nextAt: '2026-12-26T06:35:00Z' }) }
    fireEvent.click(card('indiamart').getByRole('button', { name: 'Test the key' }))
    expect(await card('indiamart').findByText(/can only be asked every few minutes/)).toBeInTheDocument()
  })

  it('stays "Connected" while a site is down, and says that it goes on by itself', () => {
    const problem = { code: 'down', said: null, at: '2026-12-26T05:00:00Z' }
    draw(all(status('tradeindia', { connected: true, lastReadAt: '2026-12-26T04:00:00Z', problem })))
    expect(card('tradeindia').getByText('Connected')).toBeInTheDocument()
    expect(card('tradeindia').getByText(/can't be reached right now.*nothing gets lost/)).toBeInTheDocument()
  })

  it('makes a new address and can stop the old one at once', async () => {
    const connected = status('justdial', { connected: true, address: 'https://x.test/old' })
    draw(all(connected))
    fireEvent.click(card('justdial').getByRole('button', { name: 'New address' }))
    const box = within(await screen.findByRole('dialog'))
    expect(box.getByText(/goes on working for 7 days/)).toBeInTheDocument()
    fireEvent.click(box.getByRole('switch', { name: 'Stop the old address at once' }))
    reply.body = { status: { ...connected, address: 'https://x.test/new' }, test: null }
    fireEvent.click(box.getByRole('button', { name: 'New address' }))
    expect(await card('justdial').findByText('https://x.test/new')).toBeInTheDocument()
    expect(calls()).toEqual([['POST', '/api/admin/enquiries/sources/justdial', { action: 'new-address', keepOld: false }]])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('disconnects after asking, and says so when it did not work', async () => {
    const connected = status('justdial', { connected: true, address: 'https://x.test/old' })
    draw(all(connected))
    reply = { ok: false, body: { error: 'Not now' } }
    fireEvent.click(card('justdial').getByRole('button', { name: 'Disconnect' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Not now', 'error'))
    reply = { ok: true, body: { status: status('justdial'), test: null } }
    fireEvent.click(card('justdial').getByRole('button', { name: 'Disconnect' }))
    expect(await card('justdial').findByText('Not connected')).toBeInTheDocument()
  })

  it('switches the bell and the mail, and puts the switch back when that fails', async () => {
    draw()
    reply.body = { notify: { bell: true, mail: false } }
    fireEvent.click(screen.getByRole('switch', { name: 'Email' }))
    await waitFor(() => expect(calls()).toEqual([['PATCH', '/api/admin/enquiries/sources', { mail: false }]]))
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Bell in the admin' })).toBeEnabled())
    expect(screen.getByRole('switch', { name: 'Email' })).toHaveAttribute('aria-checked', 'false')
    reply = { ok: false, body: {} }
    fireEvent.click(screen.getByRole('switch', { name: 'Bell in the admin' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Something went wrong.', 'error'))
    expect(screen.getByRole('switch', { name: 'Bell in the admin' })).toHaveAttribute('aria-checked', 'true')
  })

  it('lets somebody who may only read see how the sites are doing, without keys or buttons', () => {
    draw(all(status('indiamart', { connected: true, lastPushAt: '2026-12-26T05:00:00Z', counts: { total: 2, fresh: 0, week: 1 } })), ['enquiries:read'])
    expect(card('indiamart').getByText('Connected')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Connect|Disconnect|New address|Test the key/ })).toBeNull()
    expect(screen.queryByLabelText('Pull API key')).toBeNull()
    expect(screen.getByRole('switch', { name: 'Email' })).toBeDisabled()
  })
})
