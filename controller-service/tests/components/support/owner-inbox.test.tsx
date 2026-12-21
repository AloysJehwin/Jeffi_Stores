import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, waitFor, screen, fireEvent } from '@testing-library/react'
import OwnerInbox from '@controller/components/controller/support/OwnerInbox'
import SupportTabs from '@controller/components/controller/support/SupportTabs'
import type { OwnerConversation } from '@controller/lib/owner-support/types'
import { tenant360 } from './tenant360-fixtures'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

const conv = (o: Partial<OwnerConversation> = {}): OwnerConversation => ({
  id: 'c1',
  ownerId: 'o1',
  ownerName: 'Asha Rao',
  ownerEmail: 'asha@example.com',
  tenantId: 't1',
  tenantName: 'Asha Sarees',
  tenantSlug: 'asha',
  channel: 'whatsapp',
  subject: null,
  contactName: null,
  contactPhone: '+919900000001',
  contactEmail: null,
  status: 'open',
  assigneeId: null,
  assigneeName: null,
  waWindowOpen: true,
  unread: 2,
  lastMessageAt: new Date().toISOString(),
  lastMessage: { sender: 'owner', kind: 'message', text: 'My store is down', at: new Date().toISOString() },
  createdAt: new Date().toISOString(),
  ...o,
})

const list = [conv(), conv({ id: 'c2', ownerName: 'Bala K', tenantName: 'Bala Books', channel: 'email', unread: 0, lastMessage: { sender: 'admin', kind: 'note', text: 'checking logs', at: new Date().toISOString() } })]

const fetchMock = vi.fn<(...a: any[]) => any>()
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
let counts: Record<string, number>

beforeEach(() => {
  counts = { open: 2, unassigned: 0 }
  fetchMock.mockReset().mockImplementation(async (url: string) => {
    if (/\/tenants\/t1$/.test(url)) return json(tenant360())
    if (/\/conversations\/c\d/.test(url)) return json({ conversation: list[0], messages: [] })
    if (url.includes('/conversations?')) return json({ conversations: list, counts, nextCursor: null })
    if (url.includes('/canned')) return json({ replies: [] })
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState({}, '', '/')
})

describe('OwnerInbox', () => {
  it('renders rows with store, note prefix and unread badge, and view chips with counts', async () => {
    render(<OwnerInbox me="a1" meName="Me" />)
    expect(await screen.findByText('Asha Rao')).toBeTruthy()
    expect(screen.getByText('Asha Sarees')).toBeTruthy()
    expect(screen.getByText('Note: checking logs')).toBeTruthy()
    expect(screen.getByLabelText('2 unread')).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Open\s*2$/ })).toBeTruthy()
    expect(String(fetchMock.mock.calls[0][0])).toContain('view=open')
  })

  it('lands on Unassigned when it has items', async () => {
    counts = { open: 2, unassigned: 1 }
    render(<OwnerInbox me="a1" meName="Me" />)
    await waitFor(() => expect(fetchMock.mock.calls.some(c => String(c[0]).includes('view=unassigned'))).toBe(true))
  })

  it('searches with q after the debounce', async () => {
    render(<OwnerInbox me="a1" meName="Me" />)
    await screen.findByText('Asha Rao')
    fireEvent.change(screen.getByLabelText('Search conversations'), { target: { value: 'asha' } })
    await waitFor(() => expect(fetchMock.mock.calls.some(c => String(c[0]).includes('q=asha'))).toBe(true))
  })

  it('filters by channel', async () => {
    render(<OwnerInbox me="a1" meName="Me" />)
    await screen.findByText('Asha Rao')
    fireEvent.click(screen.getByRole('button', { name: 'Email' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => String(c[0]).includes('channel=email'))).toBe(true))
  })

  it('opens a conversation on pick and records it in the URL', async () => {
    render(<OwnerInbox me="a1" meName="Me" />)
    fireEvent.click(await screen.findByText('Asha Rao'))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => String(c[0]).endsWith('/conversations/c1?limit=50'))).toBe(true))
    expect(window.location.search).toContain('c=c1')
    expect(await screen.findByText('No messages yet.')).toBeTruthy()
    expect(screen.queryByLabelText('2 unread')).toBeNull()
  })
})

describe('OwnerInbox info pane', () => {
  it('toggles the store context beside the open thread', async () => {
    render(<OwnerInbox me="a1" meName="Me" />)
    fireEvent.click(await screen.findByText('Asha Rao'))
    fireEvent.click(await screen.findByRole('button', { name: 'Show store info' }))
    expect(await screen.findByRole('heading', { name: 'Health' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close store info' }))
    expect(screen.getByRole('button', { name: 'Show store info' })).toBeTruthy()
  })
})

describe('SupportTabs', () => {
  it('switches to canned replies and keeps ?tab= in the URL', async () => {
    render(<SupportTabs me="a1" meName="Me" />)
    await screen.findByText('Asha Rao')
    fireEvent.click(screen.getByRole('button', { name: 'Canned replies' }))
    expect(window.location.search).toContain('tab=canned')
    expect(await screen.findByText('No canned replies yet')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Inbox' }))
    expect(window.location.search).not.toContain('tab=')
  })
})
