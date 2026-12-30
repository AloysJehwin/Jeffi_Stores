import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'

let pushFrame: (f: any) => void = () => {}
let pushStatus: (s: string) => void = () => {}
const unsubscribe = vi.fn<(...a: any[]) => any>()
vi.mock('@/lib/client/admin-events-client', () => ({
  subscribeAdminEvents: (h: any, s: any) => {
    pushFrame = h
    pushStatus = s
    return unsubscribe
  },
}))
vi.mock('@/lib/client/draft-flush', () => ({ flushOpenDrafts: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/shared/admin-path', () => ({ ap: (p: string) => p }))

import { flushOpenDrafts } from '@/lib/client/draft-flush'
import NotificationBell from '@/components/admin/NotificationBell'

const n = (o: Record<string, any> = {}) => ({
  id: 'n1', type: 't', category: 'orders', title: 'New order', message: 'Order #12 placed', link: '/admin/orders/12',
  severity: 'info', is_read: false, created_at: new Date().toISOString(), ...o,
})
const fetchMock = vi.fn<(...a: any[]) => any>()
const feed = (items: any[], unreadCount: number) => ({ ok: true, json: async () => ({ items, unreadCount }) })

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockResolvedValue(feed([], 0))
})

describe('NotificationBell', () => {
  it('shows no badge when nothing is unread and an empty panel says caught up', async () => {
    render(<NotificationBell />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/admin/notifications'))
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }))
    expect(screen.getByText("You're all caught up.")).toBeInTheDocument()
    expect(screen.queryByText('Mark all read')).not.toBeInTheDocument()
  })

  it('shows the unread badge (capped at 99+) and lists notifications', async () => {
    fetchMock.mockResolvedValue(feed([n(), n({ id: 'n2', title: 'Low stock', message: null, link: null, severity: 'warning', is_read: true })], 120))
    render(<NotificationBell />)
    expect(await screen.findByText('99+')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }))
    expect(screen.getByText('New order')).toBeInTheDocument()
    expect(screen.getByText('Order #12 placed')).toBeInTheDocument()
    expect(screen.getAllByText('just now')).toHaveLength(2)
    expect(screen.getByText('New order').closest('a')).toHaveAttribute('href', '/admin/orders/12')
    expect(screen.getByText('Low stock').closest('button')).not.toBeNull()
  })

  it('marks a notification read optimistically when its row is clicked', async () => {
    fetchMock.mockResolvedValue(feed([n()], 1))
    render(<NotificationBell />)
    await screen.findByText('1')
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }))
    fireEvent.click(screen.getByText('New order'))
    await waitFor(() => expect(screen.queryByText('1')).not.toBeInTheDocument())
    const post = fetchMock.mock.calls.find(c => c[0] === '/api/admin/notifications/read')!
    expect(JSON.parse(post[1].body)).toEqual({ ids: ['n1'] })
    expect(screen.queryByText('Notifications', { selector: 'span' })).not.toBeInTheDocument()
  })

  it('marks everything read', async () => {
    fetchMock.mockResolvedValue(feed([n(), n({ id: 'n2' })], 2))
    render(<NotificationBell />)
    await screen.findByText('2')
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }))
    fireEvent.click(screen.getByRole('button', { name: 'Mark all read' }))
    await waitFor(() => expect(screen.queryByText('Mark all read')).not.toBeInTheDocument())
    const post = fetchMock.mock.calls.find(c => c[0] === '/api/admin/notifications/read')!
    expect(JSON.parse(post[1].body)).toEqual({ all: true })
  })

  it('applies pushed notification frames and refetches when the stream opens', async () => {
    render(<NotificationBell />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    act(() => pushFrame({ kind: 'notifications', items: [n({ title: 'Live one' })], unreadCount: 3 }))
    expect(await screen.findByText('3')).toBeInTheDocument()
    act(() => pushStatus('open'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  })

  it('closes on Escape and on outside click', async () => {
    render(<NotificationBell />)
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }))
    expect(screen.getByText("You're all caught up.")).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByText("You're all caught up.")).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }))
    fireEvent.pointerDown(document.body)
    expect(screen.queryByText("You're all caught up.")).not.toBeInTheDocument()
  })

  it('unsubscribes on unmount', () => {
    const { unmount } = render(<NotificationBell />)
    unmount()
    expect(unsubscribe).toHaveBeenCalled()
  })

  describe('draft requests', () => {
    beforeEach(() => {
      vi.mocked(flushOpenDrafts).mockClear()
    })
    const ask = (o: Record<string, any> = {}) =>
      n({ id: 'n9', type: 'draft_ask:req1', title: 'Asha asked for a draft', message: 'Drill 500W', link: '/admin/drafts', entity_type: 'product', entity_id: 'p1', ...o })
    const lockPosts = () => fetchMock.mock.calls.filter(c => String(c[0]).startsWith('/api/admin/draft-locks/'))
    const readPosts = () => fetchMock.mock.calls.filter(c => c[0] === '/api/admin/notifications/read')
    const route = (post: { ok: boolean; body: any } = { ok: true, body: {} }, items: any[] = [ask()]) =>
      fetchMock.mockImplementation(async (url: string) =>
        String(url).startsWith('/api/admin/draft-locks/') ? { ok: post.ok, json: async () => post.body } : feed(items, items.filter(i => !i.is_read).length)
      )
    const open = async () => {
      render(<NotificationBell />)
      await screen.findByText('1')
      fireEvent.click(screen.getByRole('button', { name: 'Notifications' }))
    }

    it('an unread draft_ask row shows Approve and Decline', async () => {
      route()
      await open()
      expect(screen.getByText('Asha asked for a draft')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Decline' })).toBeInTheDocument()
    })

    it('a draft_ask row without an entity, or already read, is a plain row', async () => {
      route(undefined, [ask({ entity_type: null }), ask({ id: 'n8', is_read: true })])
      render(<NotificationBell />)
      await waitFor(() => expect(fetchMock).toHaveBeenCalled())
      fireEvent.click(screen.getByRole('button', { name: 'Notifications' }))
      await screen.findAllByText('Asha asked for a draft')
      expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
    })

    it('Approve saves editors, posts to the draft with the request id, then marks the row read', async () => {
      route()
      await open()
      fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
      expect(await screen.findByText('Handed over')).toBeInTheDocument()
      expect(flushOpenDrafts).toHaveBeenCalled()
      const [url, init] = lockPosts()[0]
      expect(url).toBe('/api/admin/draft-locks/product/p1')
      expect(init.method).toBe('POST')
      expect(JSON.parse(init.body)).toEqual({ action: 'approve', requestId: 'req1' })
      await waitFor(() => expect(readPosts()).toHaveLength(1))
      expect(JSON.parse(readPosts()[0][1].body)).toEqual({ ids: ['n9'] })
      expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
      await waitFor(() => expect(screen.queryByText('1')).not.toBeInTheDocument())
    })

    it('Decline posts the reply and shows Declined', async () => {
      route()
      await open()
      fireEvent.click(screen.getByRole('button', { name: 'Decline' }))
      fireEvent.change(screen.getByPlaceholderText('Reply (optional)'), { target: { value: ' not now ' } })
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Decline' }))
      expect(await screen.findByText('Declined')).toBeInTheDocument()
      expect(flushOpenDrafts).not.toHaveBeenCalled()
      expect(JSON.parse(lockPosts()[0][1].body)).toEqual({ action: 'decline', requestId: 'req1', response: 'not now' })
      await waitFor(() => expect(readPosts()).toHaveLength(1))
    })

    it('a failed POST shows the error text and leaves the row unread', async () => {
      route({ ok: false, body: { error: 'Already answered' } })
      await open()
      fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
      expect(await screen.findByText('Already answered')).toBeInTheDocument()
      expect(readPosts()).toHaveLength(0)
      expect(screen.getByText('1')).toBeInTheDocument()
    })

    it('has a footer link to My drafts and requests', async () => {
      route()
      await open()
      expect(screen.getByRole('link', { name: 'My drafts and requests' })).toHaveAttribute('href', '/admin/drafts')
    })
  })
})
