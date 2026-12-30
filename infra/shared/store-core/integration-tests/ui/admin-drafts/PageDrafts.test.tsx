import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

vi.mock('next/link', () => ({
  default: ({ href, children, ...r }: any) => (
    <a href={href} {...r}>
      {children}
    </a>
  ),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/products',
  useSearchParams: () => new URLSearchParams(),
}))
const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast }), useToast: () => ({ showToast }) }))
const confirmFn = vi.fn()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirmFn }))
let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite, useHasScope: () => true }))

const lock: Record<string, any> = {}
let lockOpts: any = null
vi.mock('@/hooks/useDraftLock', () => ({ useDraftLock: (o: any) => { lockOpts = o; return lock } }))
const list = { rows: [] as any[], loading: false, infinite: undefined, refresh: vi.fn() }
const counts = { value: { all: 2, mine: 1, unclaimed: 1, every: 3 } as any, refresh: vi.fn() }
const requestedScopes: string[] = []
vi.mock('@/hooks/useDraftsList', () => ({
  useDraftsList: (scope: string) => {
    requestedScopes.push(scope)
    return list
  },
  useDraftCounts: () => ({ counts: counts.value, refresh: counts.refresh }),
}))

import PageDrafts, { DraftsTabLabel } from '@/components/admin/drafts/PageDrafts'

const row = (over: Record<string, unknown> = {}) => ({
  resourceType: 'product', resourceId: 'p1', label: 'Drill 500W', editHref: '/admin/products/p1/edit?draft=d1', typeLabel: 'Product', writeScope: 'products', viewers: 2,
  lock: { ownerId: 'a1', ownerName: 'Asha', ownerCanEdit: true, startedAt: '2026-03-01T10:00:00Z', lastActiveAt: '2026-03-01T11:00:00Z', epoch: 1, mine: false },
  updatedAt: '2026-03-01T11:00:00Z', isMine: false, canEdit: true, canClaim: false, canTakeOver: false, canDiscard: true, ...over,
})

describe('PageDrafts', () => {
  beforeEach(() => {
    canWrite = true
    requestedScopes.length = 0
    Object.assign(lock, { isMine: false, claimable: false, closed: false, busy: false, canTakeOver: false, canDiscard: true, lock: { ownerId: 'a1', ownerName: 'Asha', ownerCanEdit: true }, claim: vi.fn().mockResolvedValue(true), release: vi.fn().mockResolvedValue(true), discard: vi.fn().mockResolvedValue(true), requestAccess: vi.fn().mockResolvedValue(true), cancelRequest: vi.fn().mockResolvedValue(true), approve: vi.fn().mockResolvedValue(true), decline: vi.fn().mockResolvedValue(true), requests: { incoming: [], mine: null }, handover: vi.fn(), takeover: vi.fn() })
    list.rows = [row()]
    list.loading = false
    list.refresh = vi.fn()
    counts.refresh = vi.fn()
  })

  it('shows the scope tabs with counts, the header actions and the draft rows, every draft first', () => {
    render(<PageDrafts type="product" actions={<button type="button">New draft</button>} />)
    expect(screen.getByText('Who is editing')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New draft' })).toBeInTheDocument()
    expect(requestedScopes[0]).toBe('every')
    expect(screen.getByRole('tab', { name: 'In progress (3)' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Mine (1)' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Unclaimed (1)' })).toBeInTheDocument()
    expect(screen.getAllByText('Drill 500W').length).toBeGreaterThan(0)
    expect(screen.getAllByRole('link', { name: 'Drill 500W' })[0].getAttribute('href')).toContain('/admin/products/p1/edit?draft=d1')
  })

  it('phones: the holder stands on a line of its own under the name, never squeezed beside it', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
    const { container } = render(<PageDrafts type="product" />)
    const card = container.querySelector('[data-list-card]')!
    const ago = within(card as HTMLElement).getByText(/ago$/)
    expect(ago.parentElement).toHaveClass('flex-wrap')
    expect(ago.parentElement!.children).toHaveLength(2)
    expect(card.querySelector('.justify-between')).toBeNull()
    vi.unstubAllGlobals()
  })

  it('requests the chosen scope when a tab is picked', async () => {
    render(<PageDrafts type="product" />)
    fireEvent.click(screen.getByRole('tab', { name: 'Mine (1)' }))
    await waitFor(() => expect(requestedScopes).toContain('mine'))
  })

  it('shows the empty message per scope', () => {
    list.rows = []
    render(<PageDrafts type="product" />)
    expect(screen.getByText('No drafts here.')).toBeInTheDocument()
  })

  it('shows the scoped empty message on Mine', async () => {
    list.rows = []
    render(<PageDrafts type="product" />)
    fireEvent.click(screen.getByRole('tab', { name: 'Mine (1)' }))
    expect(await screen.findByText('You are not editing any drafts.')).toBeInTheDocument()
  })

  it('deletes a draft after confirming and refreshes the list', async () => {
    confirmFn.mockResolvedValue(true)
    render(<PageDrafts type="product" />)
    fireEvent.click(screen.getAllByRole('button', { name: /Delete/ })[0])
    await waitFor(() => expect(confirmFn).toHaveBeenCalled())
    expect(confirmFn.mock.calls[0][0].message).toContain('Asha is editing this draft')
    await waitFor(() => expect(lock.discard).toHaveBeenCalled())
    await waitFor(() => expect(list.refresh).toHaveBeenCalled())
  })

  it('does not delete when the confirm is declined', async () => {
    confirmFn.mockResolvedValue(false)
    render(<PageDrafts type="product" />)
    fireEvent.click(screen.getAllByRole('button', { name: /Delete/ })[0])
    await waitFor(() => expect(confirmFn).toHaveBeenCalled())
    expect(lock.discard).not.toHaveBeenCalled()
  })

  it('offers Claim for an unowned draft and toasts on success', async () => {
    Object.assign(lock, { claimable: true, canDiscard: false })
    render(<PageDrafts type="product" />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Claim' })[0])
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('You now hold this draft', 'success'))
    expect(lock.claim).toHaveBeenCalled()
  })

  it('offers Hand over and Release for my own draft', async () => {
    Object.assign(lock, { isMine: true, canDiscard: false })
    render(<PageDrafts type="product" />)
    expect(screen.getAllByRole('button', { name: 'Hand over' }).length).toBeGreaterThan(0)
    fireEvent.click(screen.getAllByRole('button', { name: 'Release' })[0])
    await waitFor(() => expect(lock.release).toHaveBeenCalled())
  })

  it('offers Request access when it cannot be taken over, and sends the note', async () => {
    Object.assign(lock, { canDiscard: false, canTakeOver: false })
    render(<PageDrafts type="product" />)
    expect(screen.queryByRole('button', { name: 'Take over' })).toBeNull()
    fireEvent.click(screen.getAllByRole('button', { name: 'Request access' })[0])
    fireEvent.change(screen.getByPlaceholderText('Why you need it (optional)'), { target: { value: ' soon ' } })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send request' }))
    await waitFor(() => expect(lock.requestAccess).toHaveBeenCalledWith('soon'))
  })

  it('an owner sees both Request access and Take over on a draft held by someone else', () => {
    Object.assign(lock, { canDiscard: false, canTakeOver: true })
    render(<PageDrafts type="product" />)
    expect(screen.getAllByRole('button', { name: 'Request access' }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('button', { name: 'Take over' }).length).toBeGreaterThan(0)
  })

  it('shows my pending request with Cancel request instead of Request access', () => {
    Object.assign(lock, { canDiscard: false, requests: { incoming: [], mine: { id: 'r1', status: 'pending', message: null, createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 5.5 * 3600e3).toISOString() } } })
    render(<PageDrafts type="product" />)
    expect(screen.queryByRole('button', { name: 'Request access' })).toBeNull()
    expect(screen.getAllByText(/Requested just now/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getAllByRole('button', { name: 'Cancel request' })[0])
    expect(lock.cancelRequest).toHaveBeenCalled()
  })

  it('a holder row lists incoming requests and Approve hands over and refreshes the list', async () => {
    const incoming = [{ id: 'r1', requesterName: 'Meera', message: 'need it', status: 'pending', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 5.5 * 3600e3).toISOString() }]
    list.rows = [row({ isMine: true, requests: { incoming, mine: null } })]
    Object.assign(lock, { isMine: true, canDiscard: false, requests: { incoming, mine: null } })
    render(<PageDrafts type="product" />)
    expect(lockOpts.initialRequests).toEqual({ incoming, mine: null })
    expect(screen.getAllByText('Meera').length).toBeGreaterThan(0)
    expect(screen.getAllByText('“need it”').length).toBeGreaterThan(0)
    fireEvent.click(screen.getAllByRole('button', { name: 'Approve' })[0])
    await waitFor(() => expect(lock.approve).toHaveBeenCalledWith('r1'))
    await waitFor(() => expect(list.refresh).toHaveBeenCalled())
  })

  it('a holder can decline an incoming request with a reply', async () => {
    const incoming = [{ id: 'r1', requesterName: 'Meera', message: null, status: 'pending', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 5.5 * 3600e3).toISOString() }]
    Object.assign(lock, { isMine: true, canDiscard: false, requests: { incoming, mine: null } })
    render(<PageDrafts type="product" />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Decline' })[0])
    fireEvent.change(screen.getByPlaceholderText('Reply (optional)'), { target: { value: 'no' } })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Decline' }))
    await waitFor(() => expect(lock.decline).toHaveBeenCalledWith('r1', 'no'))
  })

  it('hides the row actions without write permission', () => {
    canWrite = false
    render(<PageDrafts type="product" />)
    expect(screen.queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Request access' })).not.toBeInTheDocument()
  })
})

describe('PageDrafts publish and discard on the row', () => {
  const fetchMock = vi.fn()
  const pub = (over: Record<string, unknown> = {}) =>
    row({ ref: 'p0', changes: 3, canPublish: true, publish: { path: '/api/admin/products/p0/publish?draft=p1', method: 'POST' }, lock: null, ...over })
  const reply = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) })
  const plainButton = (name: string) => screen.getAllByRole('button', { name }).find(b => !b.className.includes('bg-green'))!

  beforeEach(() => {
    canWrite = true
    showToast.mockReset()
    confirmFn.mockReset()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    Object.assign(lock, { isMine: false, claimable: false, closed: false, canTakeOver: false, canDiscard: false, lock: null, requests: { incoming: [], mine: null } })
    list.refresh = vi.fn()
    counts.refresh = vi.fn()
  })

  it('says what changed, publishes after confirming, toasts and refreshes', async () => {
    list.rows = [pub()]
    confirmFn.mockResolvedValue(true)
    fetchMock.mockReturnValue(reply(200, { ok: true }))
    render(<PageDrafts type="product" />)
    expect(screen.getAllByText('3 changes').length).toBeGreaterThan(0)
    fireEvent.click(screen.getAllByRole('button', { name: 'Publish' }).find(b => b.className.includes('bg-green'))!)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/admin/products/p0/publish?draft=p1', expect.objectContaining({ method: 'POST' })))
    expect(confirmFn.mock.calls[0][0].message).toBe('Publish the changes of "Drill 500W"? They go live at once.')
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('"Drill 500W" is published', 'success'))
    expect(list.refresh).toHaveBeenCalled()
    expect(counts.refresh).toHaveBeenCalled()
  })

  it('does not publish when the confirm is declined', async () => {
    list.rows = [pub()]
    confirmFn.mockResolvedValue(false)
    render(<PageDrafts type="product" />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Publish' }).find(b => b.className.includes('bg-green'))!)
    await waitFor(() => expect(confirmFn).toHaveBeenCalled())
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('a never-published entity is marked new and confirmed as such', async () => {
    list.rows = [pub({ ref: 'p1', changes: null })]
    confirmFn.mockResolvedValue(false)
    render(<PageDrafts type="product" />)
    expect(screen.getAllByText('New, never published').length).toBeGreaterThan(0)
    fireEvent.click(screen.getAllByRole('button', { name: 'Publish' }).find(b => b.className.includes('bg-green'))!)
    await waitFor(() => expect(confirmFn.mock.calls[0][0].message).toBe('Publish "Drill 500W"? It goes live at once.'))
  })

  it('opens the merge dialog when someone else changed the same fields', async () => {
    list.rows = [pub()]
    confirmFn.mockResolvedValue(true)
    fetchMock.mockReturnValue(reply(409, { code: 'DRAFT_CONFLICT', conflicts: [{ path: 'name', label: 'Name', base: 'a', theirs: 'b', mine: 'c' }] }))
    render(<PageDrafts type="product" />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Publish' }).find(b => b.className.includes('bg-green'))!)
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(showToast).not.toHaveBeenCalledWith(expect.stringContaining('is published'), 'success')
  })

  it('shows a refused publish under the row', async () => {
    list.rows = [pub()]
    confirmFn.mockResolvedValue(true)
    fetchMock.mockReturnValue(reply(422, { error: 'Add a price first' }))
    render(<PageDrafts type="product" />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Publish' }).find(b => b.className.includes('bg-green'))!)
    expect((await screen.findAllByRole('alert'))[0]).toHaveTextContent('Add a price first')
    expect(list.refresh).not.toHaveBeenCalled()
  })

  it('says why a row has no Publish: someone else holds it, or it is finished in its editor', () => {
    list.rows = [
      pub({ canPublish: false, lock: { ownerId: 'a1', ownerName: 'Asha', ownerCanEdit: true, startedAt: '2026-03-01T10:00:00Z', lastActiveAt: '2026-03-01T11:00:00Z', epoch: 1, mine: false } }),
      row({ resourceType: 'quotation', resourceId: 'q1', label: 'Q-12', canPublish: false, publish: null, lock: null }),
    ]
    render(<PageDrafts type="product,quotation" />)
    expect(screen.getAllByText('Asha is editing it: publish once they hand it over or release it.').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Sent to the customer from its editor.').length).toBeGreaterThan(0)
    expect(screen.queryAllByRole('button', { name: 'Publish' }).filter(b => b.className.includes('bg-green'))).toHaveLength(0)
  })

  it('shows the page’s own row action next to the others', () => {
    list.rows = [row({ lock: null, canPublish: false })]
    render(<PageDrafts type="invoice" rowExtra={r => <button type="button">Finalize {r.label}</button>} />)
    expect(screen.getAllByRole('button', { name: 'Finalize Drill 500W' }).length).toBeGreaterThan(0)
  })

  it('publishes the ticked drafts and reports those it could not', async () => {
    list.rows = [pub(), pub({ resourceId: 'p2', label: 'Saw', canPublish: false, publish: null, canDiscard: true })]
    confirmFn.mockResolvedValue(true)
    fetchMock.mockReturnValue(reply(200, { ok: true }))
    render(<PageDrafts type="product" />)
    const ticks = screen.getAllByRole('checkbox', { name: 'Select row' })
    fireEvent.click(ticks[0])
    fireEvent.click(ticks[1])
    fireEvent.click(plainButton('Publish'))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('1 draft published', 'success'))
    expect(showToast).toHaveBeenCalledWith('Not done for 1 draft: Saw', 'error')
    expect(confirmFn.mock.calls[0][0].message).toBe('Publish the ticked drafts? Their changes go live at once.')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('discards the ticked drafts, leaving out purchase orders and a colleague’s draft, and says so in the question', async () => {
    list.rows = [
      pub({ canDiscard: true }),
      row({ resourceType: 'purchase_order', resourceId: 'po1', label: 'PO-7', canDiscard: true, lock: null }),
      // An owner may discard it one by one (with the holder's name in that question), not in a batch.
      pub({ resourceId: 'p3', label: 'Saw', canDiscard: true, lock: { ownerId: 'a2', ownerName: 'Test Colleague', ownerCanEdit: true, epoch: 1, mine: false } }),
    ]
    confirmFn.mockResolvedValue(true)
    fetchMock.mockReturnValue(reply(200, { ok: true }))
    render(<PageDrafts type="product,purchase_order" />)
    const ticks = screen.getAllByRole('checkbox', { name: 'Select row' })
    fireEvent.click(ticks[0])
    fireEvent.click(ticks[1])
    fireEvent.click(ticks[2])
    fireEvent.click(plainButton('Discard'))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('1 draft discarded', 'success'))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/draft-locks/product/p1', expect.objectContaining({ method: 'DELETE' }))
    const asked = confirmFn.mock.calls[0][0]
    expect(asked.variant).toBe('danger')
    expect(asked.message).toContain('1 draft stays: somebody else is editing it.')
    expect(asked.message).toContain('1 purchase order stays')
    expect(JSON.stringify(showToast.mock.calls)).not.toContain('Not done')
  })

  it('an order waiting for its invoice says To finalize, with the page’s line and action and no lock actions', () => {
    Object.assign(lock, { claimable: false, canDiscard: false, lock: null })
    list.rows = [row({ resourceType: 'invoice', resourceId: 'o1', ref: 'finalise', label: 'Test Customer', editHref: '/admin/orders/o1/view', lock: null, canEdit: false, canDiscard: false, canPublish: false, publish: null })]
    render(<PageDrafts type="invoice" rowNote={r => <span>ORD-{r.resourceId}</span>} rowExtra={() => <button type="button">Finalize</button>} />)
    expect(screen.getAllByText('To finalize').length).toBeGreaterThan(0)
    expect(screen.queryByText('Unclaimed')).not.toBeInTheDocument()
    expect(screen.getAllByText('ORD-o1').length).toBeGreaterThan(0)
    expect(screen.getAllByRole('button', { name: 'Finalize' }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Claim' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
  })

  it('offers no ticks and no Publish to someone who may only read', () => {
    canWrite = false
    list.rows = [pub({ canPublish: false, canDiscard: false })]
    render(<PageDrafts type="product" />)
    expect(screen.queryByRole('checkbox', { name: 'Select row' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument()
    expect(screen.queryByText(/is editing it/)).not.toBeInTheDocument()
  })
})

describe('DraftsTabLabel', () => {
  it('shows a count badge from the live counts, or the supplied count', () => {
    counts.value = { all: 2, mine: 1, unclaimed: 1, every: 3 }
    const { rerender } = render(<DraftsTabLabel type="product" />)
    expect(screen.getByText('Drafts')).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
    rerender(<DraftsTabLabel type="product" label="Held bills" count={0} />)
    expect(screen.getByText('Held bills')).toBeInTheDocument()
    expect(screen.queryByText('3')).not.toBeInTheDocument()
  })
})
