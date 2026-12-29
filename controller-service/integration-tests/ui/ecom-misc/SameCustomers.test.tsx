import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

// Real kit cards, table and merge dialog with English texts; toast and the ActionButton are stubbed (no confirm step),
// fetch answers the list, the merge preview and the undo.
const toastError = vi.fn<(...a: any[]) => any>()
const toastSuccess = vi.fn<(...a: any[]) => any>()
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ error: toastError, success: toastSuccess }) }))
vi.mock('@/components/admin/kit/actions', () => ({
  ActionButton: ({ action }: { action: { label: string; disabled?: boolean; confirm?: { message: string }; onClick?: () => void } }) => (
    <button disabled={action.disabled} data-confirm={action.confirm?.message} onClick={() => action.onClick?.()}>{action.label}</button>
  ),
}))

import SameCustomers, { PastMerges } from '@controller/components/admin/ecom/SameCustomers'
import BusinessLinks from '@controller/components/admin/ecom/BusinessLinks'
import type { CustomerCard, MergeRecord, SameGroup } from '@controller/lib/customers/types'
import type { SameData } from '@controller/components/admin/ecom/SameCustomers'

const acme = { id: 't-1', slug: 'acme', name: 'Acme Tools', services: ['store', 'showcase'], status: 'active' }
const asha = (over: Partial<CustomerCard> = {}): CustomerCard => ({ id: 'o-1', email: 'asha@acme.test', name: 'Asha', phone: '+919800000001', createdAt: '2026-10-01T00:00:00Z', businesses: [acme], ...over })
const ashaToo = (over: Partial<CustomerCard> = {}): CustomerCard => ({ id: 'o-2', email: 'a.sha@acme.test', name: null, phone: null, createdAt: '2026-11-01T00:00:00Z', businesses: [], ...over })
const group = (over: Partial<SameGroup> = {}): SameGroup => ({ reasons: ['mail', 'phone'], customers: [asha(), ashaToo()], ...over })
const record = (over: Partial<MergeRecord> = {}): MergeRecord => ({
  id: 'm-1',
  main: { id: 'o-1', email: 'asha@acme.test', name: 'Asha' },
  merged: { id: 'o-3', email: 'old@acme.test', name: null },
  businesses: 2,
  mergedBy: 'ops@jeffi.test',
  createdAt: '2026-12-20T10:00:00Z',
  undoneAt: null,
  ...over,
})
const data = (over: Partial<SameData> = {}): SameData => ({ groups: [group()], total: 1, merges: [], mayMerge: true, ...over })

type Answer = { status: number; body: unknown } | 'down'
function stubFetch(list: Answer[], routes: Record<string, Answer> = {}) {
  const queue = [...list]
  const f = vi.fn(async (url: string) => {
    const route = Object.keys(routes).find(k => url.startsWith(k))
    const a = route ? routes[route] : queue.length > 1 ? queue.shift()! : queue[0]
    if (a === 'down') throw new Error('network down')
    return { ok: a.status < 300, status: a.status, json: async () => a.body }
  })
  vi.stubGlobal('fetch', f)
  return f
}
const listCalls = (f: ReturnType<typeof stubFetch>) => f.mock.calls.filter(c => c[0] === '/api/admin/ecom/customers/same').length

beforeEach(() => vi.clearAllMocks())

// A phone: the kit's useIsMobile reads this query.
const onPhone = () => vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} }))

describe('SameCustomers', () => {
  it('lists each group with its customers, their businesses and why they look alike', async () => {
    stubFetch([{ status: 200, body: data() }])
    render(<SameCustomers />)
    expect(await screen.findByText('asha@acme.test')).toBeInTheDocument()
    expect(screen.getByText('Customers that look alike')).toBeInTheDocument()
    expect(screen.getByText(/The same mailbox, phone or tax number/)).toBeInTheDocument()
    expect(screen.getByText('a.sha@acme.test')).toBeInTheDocument()
    expect(screen.getByText(/^Asha · \+919800000001 · since /)).toBeInTheDocument()
    expect(screen.getByText('Same mail')).toBeInTheDocument()
    expect(screen.getByText('Same phone')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Acme Tools/ })).toHaveAttribute('href', '/tenants/t-1')
    expect(screen.getByText('No business yet')).toBeInTheDocument()
    expect(screen.getByText('No merges yet.')).toBeInTheDocument()
  })

  it('says how many groups are left when only the newest are shown', async () => {
    stubFetch([{ status: 200, body: data({ total: 3 }) }])
    render(<SameCustomers />)
    expect(await screen.findByText('The newest 1 of 3 groups. Merge these to see the rest.')).toBeInTheDocument()
  })

  it('says so when no two customers look alike', async () => {
    stubFetch([{ status: 200, body: data({ groups: [], total: 0 }) }])
    render(<SameCustomers />)
    expect(await screen.findByText('No two customers look alike.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Merge' })).toBeNull()
  })

  it('offers a retry when the list does not load', async () => {
    const f = stubFetch([{ status: 500, body: {} }, { status: 200, body: data() }])
    render(<SameCustomers />)
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('asha@acme.test')).toBeInTheDocument()
    expect(listCalls(f)).toBe(2)
  })

  it('greys Merge and Undo with the reason for anyone who may not merge', async () => {
    stubFetch([{ status: 200, body: data({ mayMerge: false, merges: [record()] }) }])
    render(<SameCustomers />)
    expect(await screen.findByRole('button', { name: 'Merge' })).toBeDisabled()
    expect(screen.getByText('Merging and undoing a merge are for platform staff who may change customers.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show (1)' }))
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()
  })

  it('opens the merge dialog for a group, with the oldest customer kept by default', async () => {
    const f = stubFetch([{ status: 200, body: data() }], { '/api/admin/ecom/customers/merge?': { status: 500, body: {} } })
    render(<SameCustomers />)
    fireEvent.click(await screen.findByRole('button', { name: 'Merge' }))
    expect(await screen.findByText('Merge customers')).toBeInTheDocument()
    await waitFor(() => expect(f.mock.calls.some(c => c[0] === '/api/admin/ecom/customers/merge?main=o-1&other=o-2')).toBe(true))
  })
})

describe('SameCustomers on a phone', () => {
  it('shows each group as a card: its customers on top, why they look alike, then Merge in words', async () => {
    onPhone()
    stubFetch([{ status: 200, body: data() }])
    render(<SameCustomers />)
    await screen.findByText('asha@acme.test')
    expect(document.querySelector('table')).toBeNull()
    const [card] = Array.from(document.querySelectorAll<HTMLElement>('[data-list-card]'))
    expect(card.firstElementChild!.textContent).toMatch(/^asha@acme\.test.*a\.sha@acme\.test/)
    expect(Array.from(card.querySelectorAll('dt')).map(d => d.textContent)).toEqual(['Why'])
    expect(within(card.querySelector('dl')!.nextElementSibling as HTMLElement).getByRole('button', { name: 'Merge' })).toBeInTheDocument()
    vi.unstubAllGlobals()
  })

  it('shows the past merges as cards, Undo last', () => {
    onPhone()
    render(<PastMerges merges={[record()]} onChange={() => {}} mayMerge />)
    fireEvent.click(screen.getByRole('button', { name: 'Show (1)' }))
    expect(document.querySelector('table')).toBeNull()
    const [card] = Array.from(document.querySelectorAll<HTMLElement>('[data-list-card]'))
    expect(card.firstElementChild!.textContent).toBe('asha@acme.test')
    expect(Array.from(card.querySelectorAll('dt')).map(d => d.textContent)).toEqual(['Merged in', 'Businesses moved', 'When'])
    expect(within(card.querySelector('dl')!.nextElementSibling as HTMLElement).getByRole('button', { name: 'Undo' })).toBeInTheDocument()
    vi.unstubAllGlobals()
  })
})

describe('PastMerges', () => {
  it('is folded at first and opens to the list, with Undo only where not undone yet', () => {
    render(<PastMerges merges={[record(), record({ id: 'm-2', merged: { id: 'o-4', email: 'gone@acme.test', name: null }, undoneAt: '2026-12-21T00:00:00Z' })]} onChange={() => {}} mayMerge />)
    expect(screen.queryByText('old@acme.test')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show (2)' }))
    expect(screen.getByText('old@acme.test')).toBeInTheDocument()
    expect(screen.getByText('gone@acme.test')).toBeInTheDocument()
    expect(screen.getAllByText('by ops@jeffi.test')).toHaveLength(2)
    expect(screen.getByText('Undone')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Undo' })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }))
    expect(screen.queryByText('old@acme.test')).toBeNull()
  })

  it('undoes a merge and refreshes', async () => {
    const f = stubFetch([{ status: 200, body: { ok: true } }])
    const onChange = vi.fn()
    render(<PastMerges merges={[record()]} onChange={onChange} mayMerge />)
    fireEvent.click(screen.getByRole('button', { name: 'Show (1)' }))
    expect(screen.getByRole('button', { name: 'Undo' }).dataset.confirm).toMatch(/ Both are signed out and sign in again\.$/)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(onChange).toHaveBeenCalled())
    expect(f).toHaveBeenCalledWith('/api/admin/ecom/customers/merges/m-1/undo', { method: 'POST' })
    expect(toastSuccess).toHaveBeenCalledWith('Merge undone')
  })

  it('names why an undo was refused and refreshes; a failure only says so', async () => {
    stubFetch([{ status: 409, body: { ok: false, error: 'laterMerge' } }])
    const onChange = vi.fn()
    const { unmount } = render(<PastMerges merges={[record()]} onChange={onChange} mayMerge />)
    fireEvent.click(screen.getByRole('button', { name: 'Show (1)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('The kept customer was merged into another since. Undo that merge first.'))
    expect(onChange).toHaveBeenCalledTimes(1)
    unmount()

    stubFetch([{ status: 409, body: { ok: false, error: 'payout', store: 'Acme Tools' } }])
    const second = render(<PastMerges merges={[record()]} onChange={onChange} mayMerge />)
    fireEvent.click(screen.getByRole('button', { name: 'Show (1)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Undoing would send the takings of Acme Tools to another bank account. Nothing was changed.'))
    second.unmount()

    stubFetch(['down'])
    onChange.mockClear()
    render(<PastMerges merges={[record()]} onChange={onChange} mayMerge />)
    fireEvent.click(screen.getByRole('button', { name: 'Show (1)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't undo the merge."))
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('BusinessLinks', () => {
  it('links each business with what it runs, and keeps an unknown kind as it is', () => {
    render(<BusinessLinks list={[acme, { ...acme, id: 't-2', name: 'Asha Prints', services: ['messaging', 'fax'] }]} />)
    const links = screen.getAllByRole('link')
    expect(links.map(l => l.getAttribute('href'))).toEqual(['/tenants/t-1', '/tenants/t-2'])
    expect(within(links[0]).getByText('· Online store, Showcase site')).toBeInTheDocument()
    expect(within(links[1]).getByText('· Messaging API, fax')).toBeInTheDocument()
  })

  it('puts each business on a line of its own on a phone, a full tap high', () => {
    render(<BusinessLinks list={[acme, { ...acme, id: 't-2', name: 'Asha Prints' }]} />)
    const links = screen.getAllByRole('link')
    expect(links[0].parentElement!.className).toContain('max-md:flex-col')
    for (const l of links) expect(l.className).toContain('max-md:min-h-11')
  })

  it('shows the empty text, or nothing, without businesses', () => {
    const { container, rerender } = render(<BusinessLinks list={[]} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<BusinessLinks list={[]} empty="No business yet" />)
    expect(screen.getByText('No business yet')).toBeInTheDocument()
  })
})
