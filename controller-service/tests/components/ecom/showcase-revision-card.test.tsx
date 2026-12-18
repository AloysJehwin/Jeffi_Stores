import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { RevisionView } from '@controller/lib/showcase-builder/revisions'

// The Showcase dashboard's new version from a call or chat: being made, ready to preview and publish or discard, or
// failed (discard only); nothing without one.

const m = vi.hoisted(() => ({ showToast: vi.fn(), confirm: vi.fn(), refresh: vi.fn() }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: m.showToast }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => m.confirm }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh }) }))

import RevisionCard from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/RevisionCard'

const rev = (o: Partial<RevisionView> = {}): RevisionView => ({
  id: 'r1',
  status: 'ready',
  source: 'call',
  asked: ['Sweets across Karnataka', 'simple and clear'],
  createdAt: '2026-12-09T10:00:00.000Z',
  readyAt: '2026-12-09T10:03:00.000Z',
  ...o,
})
const card = (initial: RevisionView | null) => render(<RevisionCard siteId="s1" tenantSlug="ecom" initial={initial} />)

beforeEach(() => {
  vi.clearAllMocks()
  m.confirm.mockResolvedValue(true)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('RevisionCard', () => {
  it('shows nothing without a new version', () => {
    const { container } = card(null)
    expect(container.innerHTML).toBe('')
  })

  it('a ready version says what it was made from, previews in a new tab, and offers publish and discard', () => {
    card(rev())
    expect(screen.getByText('A new version of your site is ready for you to review.')).toBeTruthy()
    expect(screen.getByText('From what you told us on the call.')).toBeTruthy()
    expect(screen.getByText('You asked for: Sweets across Karnataka · simple and clear')).toBeTruthy()
    expect(screen.getByText('Your live site stays as it is until you publish this version.')).toBeTruthy()
    const preview = screen.getByRole('link', { name: /Preview/ })
    expect(preview.getAttribute('href')).toBe('/dashboard/showcase/s1/revision?tenant=ecom')
    expect(preview.getAttribute('target')).toBe('_blank')
    expect(screen.getByRole('button', { name: 'Publish' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Discard' })).toBeTruthy()
  })

  it('publishes once the owner confirms, then refreshes the page', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: true, revision: null }) })
    vi.stubGlobal('fetch', fetchMock)
    const { container } = card(rev())
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    await waitFor(() => expect(m.showToast).toHaveBeenCalledWith('Your site now shows the new version.', 'success'))
    expect(m.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Publish the new version?' }))
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/ecom/showcase/s1/revision?tenant=ecom')
    expect(JSON.parse(init.body)).toEqual({ action: 'publish', id: 'r1' })
    expect(m.refresh).toHaveBeenCalled()
    expect(container.innerHTML).toBe('')
  })

  it('sends nothing when the owner backs out, and shows the error when it fails', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 409, json: async () => ({ error: 'That version was already published or discarded.', code: 'decided', revision: null }) })
    vi.stubGlobal('fetch', fetchMock)
    card(rev())
    m.confirm.mockResolvedValueOnce(false)
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    await waitFor(() => expect(m.confirm).toHaveBeenCalledWith(expect.objectContaining({ variant: 'danger' })))
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    await waitFor(() => expect(m.showToast).toHaveBeenCalledWith('This version was already published or discarded.', 'error'))
  })

  it('a version being made says so and has nothing to press', () => {
    card(rev({ status: 'building', readyAt: null, source: 'chat' }))
    expect(screen.getByText('A new version of your site is being made. It takes a few minutes.')).toBeTruthy()
    expect(screen.getByText('From what you told us on WhatsApp.')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('a failed version can only be discarded', () => {
    card(rev({ status: 'failed', readyAt: null, source: null, asked: [] }))
    expect(screen.getByText('The new version of your site could not be made.')).toBeTruthy()
    expect(screen.getByText('From what you told us.')).toBeTruthy()
    expect(screen.getByText(/Your site has not changed/)).toBeTruthy()
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Discard' })).toBeTruthy()
  })
})
