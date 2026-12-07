import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'

vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/drafts',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('@/lib/shared/admin-path', () => ({ ap: (p: string) => p }))
const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast }), useToast: () => ({ showToast }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true, useHasScope: () => true }))
vi.mock('@/lib/client/draft-flush', () => ({ flushOpenDrafts: vi.fn().mockResolvedValue(undefined) }))

let pushFrame: (f: any) => void = () => {}
const unsubscribe = vi.fn()
vi.mock('@/lib/client/admin-events-client', () => ({
  subscribeAdminEvents: (h: any) => {
    pushFrame = h
    return unsubscribe
  },
}))

const tableScopes: string[] = []
const list = { rows: [] as any[], loading: false, infinite: undefined, refresh: vi.fn() }
vi.mock('@/hooks/useDraftsList', () => ({
  useDraftsList: (scope: string) => {
    tableScopes.push(scope)
    return list
  },
  useDraftCounts: () => ({ counts: null, refresh: vi.fn() }),
}))
vi.mock('@/hooks/useDraftLock', () => ({ useDraftLock: () => ({}) }))

import { flushOpenDrafts } from '@/lib/client/draft-flush'
import MyDrafts from '@/components/admin/drafts/MyDrafts'

const future = new Date(Date.now() + 5.5 * 3600e3).toISOString()
const req = (o: Record<string, any> = {}): any => ({
  id: 'r1', resourceType: 'product', resourceId: 'p1', requesterId: 'u2', requesterName: 'Asha', holderId: 'u1', holderName: 'Ravi',
  message: null, status: 'pending', response: null, createdAt: new Date().toISOString(), expiresAt: future, decidedAt: null,
  label: 'Drill 500W', typeLabel: 'Product', editHref: '/admin/products/p1/edit', ...o,
})

const fetchMock = vi.fn<(...a: any[]) => any>()
const state = { received: [] as any[], sent: [] as any[], fail: false, post: { ok: true, body: {} as any } }
const posts = () => fetchMock.mock.calls.filter(c => c[1]?.method === 'POST')
const gets = (box: string) => fetchMock.mock.calls.filter(c => !c[1]?.method && String(c[0]).includes(`box=${box}`))

beforeEach(() => {
  state.received = []
  state.sent = []
  state.fail = false
  state.post = { ok: true, body: {} }
  tableScopes.length = 0
  list.rows = []
  showToast.mockClear()
  vi.mocked(flushOpenDrafts).mockClear()
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (url: string, init?: any) => {
    if (init?.method === 'POST') return { ok: state.post.ok, json: async () => state.post.body }
    if (state.fail) return { ok: false, json: async () => ({}) }
    if (url.includes('box=received')) return { ok: true, json: async () => ({ items: state.received }) }
    if (url.includes('box=sent')) return { ok: true, json: async () => ({ items: state.sent }) }
    return { ok: true, json: async () => ({ items: [] }) }
  })
  vi.stubGlobal('fetch', fetchMock)
})

describe('MyDrafts', () => {
  it('loads pending received and all sent requests, and shows the empty states', async () => {
    render(<MyDrafts />)
    expect(await screen.findByText('No one is waiting on a draft you hold.')).toBeInTheDocument()
    expect(screen.getByText(/You have not asked for a draft/)).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/draft-locks/requests?box=received&state=pending', { cache: 'no-store' })
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/draft-locks/requests?box=sent&state=all', { cache: 'no-store' })
    expect(screen.getByText('Drafts you hold')).toBeInTheDocument()
    expect(tableScopes).toContain('mine')
    expect(screen.getByText('You are not editing any drafts.')).toBeInTheDocument()
  })

  it('lists a received request with the draft link, requester and note', async () => {
    state.received = [req({ message: 'Launch is at noon' })]
    render(<MyDrafts />)
    const link = await screen.findByRole('link', { name: /Drill 500W/ })
    expect(link).toHaveAttribute('href', '/admin/products/p1/edit')
    const row = link.closest('li')!
    expect(within(row).getByText('Asha')).toBeInTheDocument()
    expect(within(row).getByText(/expires in 5h/)).toBeInTheDocument()
    expect(within(row).getByText('“Launch is at noon”')).toBeInTheDocument()
  })

  it('Approve saves open editors, posts approve with the request id, toasts and reloads', async () => {
    state.received = [req()]
    render(<MyDrafts />)
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(flushOpenDrafts).toHaveBeenCalledTimes(1)
    const [url, init] = posts()[0]
    expect(url).toBe('/api/admin/draft-locks/product/p1')
    expect(JSON.parse(init.body)).toEqual({ action: 'approve', requestId: 'r1' })
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Draft handed to Asha', 'success'))
    state.received = []
    await waitFor(() => expect(gets('received').length).toBeGreaterThan(1))
  })

  it('Decline posts the trimmed reply', async () => {
    state.received = [req()]
    render(<MyDrafts />)
    const row = (await screen.findByRole('link', { name: /Drill 500W/ })).closest('li')!
    fireEvent.click(within(row).getByRole('button', { name: 'Decline' }))
    fireEvent.change(screen.getByPlaceholderText('Reply (optional)'), { target: { value: ' try tomorrow ' } })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Decline' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(flushOpenDrafts).not.toHaveBeenCalled()
    const [url, init] = posts()[0]
    expect(url).toBe('/api/admin/draft-locks/product/p1')
    expect(JSON.parse(init.body)).toEqual({ action: 'decline', requestId: 'r1', response: 'try tomorrow' })
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Request declined', 'success'))
  })

  it('a failed answer toasts the error and keeps the reply box open', async () => {
    state.received = [req()]
    state.post = { ok: false, body: { error: 'Already answered' } }
    render(<MyDrafts />)
    const row = (await screen.findByRole('link', { name: /Drill 500W/ })).closest('li')!
    fireEvent.click(within(row).getByRole('button', { name: 'Decline' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Decline' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Already answered', 'error'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('a sent pending request can be cancelled', async () => {
    state.sent = [req({ id: 's1', resourceId: 'p9', label: 'Mixer', message: 'need it', holderName: 'Meera' })]
    render(<MyDrafts />)
    const row = (await screen.findByRole('link', { name: /Mixer/ })).closest('li')!
    expect(within(row).getByText('Meera')).toBeInTheDocument()
    expect(within(row).getByText('Pending')).toBeInTheDocument()
    expect(within(row).getByText('You: “need it”')).toBeInTheDocument()
    fireEvent.click(within(row).getByRole('button', { name: 'Cancel request' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    const [url, init] = posts()[0]
    expect(url).toBe('/api/admin/draft-locks/product/p9')
    expect(JSON.parse(init.body)).toEqual({ action: 'cancel_request', requestId: 's1' })
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Request withdrawn', 'success'))
  })

  it('past requests show their status and the reply, without a Cancel button', async () => {
    const decided = new Date().toISOString()
    state.sent = [
      req({ id: 's1', label: 'Mixer', status: 'approved', response: 'Go ahead', decidedByName: 'Ravi', decidedAt: decided }),
      req({ id: 's2', label: 'Lamp', status: 'declined', response: 'Still editing', holderName: 'Meera', decidedByName: null, decidedAt: decided }),
      req({ id: 's3', label: 'Sofa', status: 'cancelled' }),
      req({ id: 's4', label: 'Desk', status: 'expired' }),
    ]
    render(<MyDrafts />)
    const mixer = (await screen.findByRole('link', { name: /Mixer/ })).closest('li')!
    expect(within(mixer).getByText('Approved')).toBeInTheDocument()
    expect(within(mixer).getByText('Ravi: “Go ahead”')).toBeInTheDocument()
    expect(within(mixer).getByText(/answered just now/)).toBeInTheDocument()
    const lamp = screen.getByRole('link', { name: /Lamp/ }).closest('li')!
    expect(within(lamp).getByText('Declined')).toBeInTheDocument()
    expect(within(lamp).getByText('Meera: “Still editing”')).toBeInTheDocument()
    expect(within(screen.getByRole('link', { name: /Sofa/ }).closest('li')!).getByText('Withdrawn')).toBeInTheDocument()
    expect(within(screen.getByRole('link', { name: /Desk/ }).closest('li')!).getByText('Expired')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel request' })).toBeNull()
  })

  it('puts pending requests ahead of past ones', async () => {
    state.sent = [req({ id: 's1', label: 'Old one', status: 'declined' }), req({ id: 's2', label: 'New one' })]
    render(<MyDrafts />)
    await screen.findByRole('link', { name: /New one/ })
    const links = screen.getAllByRole('link').map(a => a.textContent ?? '')
    expect(links.findIndex(t => t.includes('New one'))).toBeLessThan(links.findIndex(t => t.includes('Old one')))
  })

  it('shows an error when the requests cannot be loaded', async () => {
    state.fail = true
    render(<MyDrafts />)
    expect(await screen.findByText('Could not load requests')).toBeInTheDocument()
  })

  it('reloads after a lock event but not after a presence frame, and unsubscribes on unmount', async () => {
    const { unmount } = render(<MyDrafts />)
    await screen.findByText('No one is waiting on a draft you hold.')
    const before = gets('received').length
    act(() => pushFrame({ kind: 'lock', type: 'presence' }))
    act(() => pushFrame({ kind: 'notifications' }))
    await new Promise(r => setTimeout(r, 700))
    expect(gets('received')).toHaveLength(before)
    act(() => pushFrame({ kind: 'lock', type: 'handover' }))
    await waitFor(() => expect(gets('received').length).toBe(before + 1), { timeout: 3000 })
    unmount()
    expect(unsubscribe).toHaveBeenCalled()
  })
})
