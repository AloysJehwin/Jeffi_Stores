import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { Globe, MessageCircle } from 'lucide-react'

vi.mock('@/components/admin/support/SupportConversation', () => ({
  default: ({ sessionId, onBack, onToggleInfo, onSession }: any) => (
    <div data-testid="conversation">
      {sessionId}
      <button onClick={onBack}>close-conv</button>
      <button onClick={onToggleInfo}>toggle-info</button>
      <button onClick={() => onSession({ id: sessionId, customer: { id: 'c1', name: `Cust ${sessionId}`, phone: null, email: null }, channel: 'web', status: 'open', handler: 'ai', unread: 0 })}>report-session</button>
    </div>
  ),
  CHANNEL_ICON: { web: Globe, app: Globe, whatsapp: MessageCircle, email: Globe },
  CHANNEL_LABEL: { web: 'Website', app: 'App', whatsapp: 'WhatsApp', email: 'Email' },
}))
vi.mock('@/components/chat/PresenceBadge', () => ({ default: () => <i>presence</i> }))
let isIndia = true
vi.mock('@/hooks/useStoreIsIndia', () => ({ useStoreIsIndia: () => isIndia }))
vi.mock('@/components/admin/support/SupportInfoPane', () => ({ default: ({ session, onClose }: any) => <div data-testid="info">{session.customer.name}<button onClick={onClose}>close-info</button></div> }))

import SupportInbox from '@/components/admin/support/SupportInbox'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'

const session = (id: string, over: Record<string, unknown> = {}) => ({
  id, channel: 'web', status: 'open', handler: 'ai', assignedAdminId: null, adminName: null, unread: 0, approvals: 0,
  customer: { name: `Cust ${id}` }, createdAt: '2026-03-01T10:00:00Z', lastMessageAt: '2026-03-01T10:00:00Z',
  lastMessage: { sender: 'customer', text: `hello from ${id}`, at: '2026-03-01T10:00:00Z' }, ...over,
})
const list = (sessions: unknown[], counts: Record<string, number> = {}) => ({ ok: true, json: async () => ({ sessions, counts }) })

class FakeES {
  static last: FakeES
  onmessage: ((e: { data: string }) => void) | null = null
  close = vi.fn()
  constructor() { FakeES.last = this }
}

describe('SupportInbox', () => {
  let fetchMock: ReturnType<typeof vi.fn<(...a: any[]) => any>>
  beforeEach(() => {
    fetchMock = vi.fn<(...a: any[]) => any>()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('EventSource', FakeES)
    isIndia = true
  })

  it('shows a loading state, then conversations with status chips', async () => {
    fetchMock.mockResolvedValue(list([session('a'), session('b', { handler: 'human', assignedAdminId: null }), session('c', { approvals: 2 })], { open: 3, needs_human: 0, approval: 1 }))
    render(<SupportInbox me="admin1" initialFilter="open" />)
    expect(await screen.findByText('Cust a')).toBeInTheDocument()
    expect(screen.getByText('hello from a')).toBeInTheDocument()
    expect(screen.getAllByText('Needs a person').length).toBeGreaterThan(1)
    expect(screen.getAllByText('Needs approval').length).toBeGreaterThan(1)
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/support/sessions?filter=open')
  })

  it('links to the WhatsApp page from the list header when the store has a linked number and the admin can read it', async () => {
    fetchMock.mockImplementation((url: string) => (url === '/api/admin/whatsapp' ? Promise.resolve({ ok: true, json: async () => ({ connection: { connected: { number: '+91' } } }) }) : Promise.resolve(list([session('a')], { open: 1 }))))
    render(<AdminScopesProvider role="member" scopes={['whatsapp:read']}><SupportInbox me="admin1" initialFilter="open" /></AdminScopesProvider>)
    expect((await screen.findByRole('link', { name: /Open WhatsApp/ })).getAttribute('href')).toContain('/admin/whatsapp')
  })

  it('keeps New chat as the main action and puts the views and the channels on one line on phones', async () => {
    fetchMock.mockResolvedValue(list([session('a')], { open: 1 }))
    render(<AdminScopesProvider role="member" scopes={['customers:write']}><SupportInbox me="admin1" initialFilter="open" /></AdminScopesProvider>)
    await screen.findByText('Cust a')
    const corner = document.querySelector('.action-corner')!
    expect((corner.querySelector('[data-fold-primary]') as HTMLElement).querySelector('[data-tour="support.newChat"]')).toBeTruthy()
    const views = screen.getByRole('group', { name: 'Filter conversations' })
    const channels = screen.getByRole('group', { name: 'Filter by channel' })
    expect(views.parentElement).toBe(channels.parentElement)
    expect(views.parentElement!.className).toContain('max-md:overflow-x-auto')
    expect(channels.className).toContain('max-md:overflow-visible')
  })

  it('hides the WhatsApp link on 403', async () => {
    fetchMock.mockImplementation((url: string) => (url === '/api/admin/whatsapp' ? Promise.resolve({ ok: false, json: async () => ({}) }) : Promise.resolve(list([session('a')], { open: 1 }))))
    render(<AdminScopesProvider role="member" scopes={['whatsapp:read']}><SupportInbox me="admin1" initialFilter="open" /></AdminScopesProvider>)
    await screen.findByText('Cust a')
    expect(screen.queryByRole('link', { name: /Open WhatsApp/ })).not.toBeInTheDocument()
  })

  it('abroad, where WhatsApp is off, offers no WhatsApp link, new chat by number or WhatsApp channel', async () => {
    const scopes = ['whatsapp:read', 'customers:write']
    fetchMock.mockImplementation((url: string) => (url === '/api/admin/whatsapp' ? Promise.resolve({ ok: true, json: async () => ({ connection: { connected: { number: '+91' } } }) }) : Promise.resolve(list([session('a')], { open: 1 }))))
    const india = render(<AdminScopesProvider role="member" scopes={scopes}><SupportInbox me="admin1" initialFilter="open" /></AdminScopesProvider>)
    expect(await screen.findByRole('link', { name: /Open WhatsApp/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New WhatsApp chat' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'WhatsApp' })).toBeInTheDocument()
    india.unmount()

    isIndia = false
    render(<AdminScopesProvider role="member" scopes={scopes}><SupportInbox me="admin1" initialFilter="open" /></AdminScopesProvider>)
    await screen.findByText('Cust a')
    expect(screen.queryByRole('link', { name: /Open WhatsApp/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New WhatsApp chat' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'WhatsApp' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Email' })).toBeInTheDocument()
  })

  it('shows the empty state', async () => {
    fetchMock.mockResolvedValue(list([]))
    render(<SupportInbox me={null} initialFilter="open" />)
    expect(await screen.findByText('Nothing here right now.')).toBeInTheDocument()
    expect(screen.getByText(/Pick a conversation/)).toBeInTheDocument()
    expect(screen.getByText('Support')).toBeInTheDocument()
  })

  it('opens a conversation, writes it to the URL, and closes it', async () => {
    fetchMock.mockResolvedValue(list([session('a', { unread: 3 })], { open: 1 }))
    render(<SupportInbox me="admin1" initialFilter="open" />)
    fireEvent.click(await screen.findByText('Cust a'))
    expect(screen.getByTestId('conversation')).toHaveTextContent('a')
    expect(window.location.search).toContain('s=a')
    fireEvent.click(screen.getByText('close-conv'))
    expect(screen.queryByTestId('conversation')).not.toBeInTheDocument()
    expect(window.location.search).not.toContain('s=a')
  })

  it('shows the customer panel for the open conversation and lets the thread toggle it', async () => {
    fetchMock.mockResolvedValue(list([session('a')], { open: 1 }))
    render(<SupportInbox me="admin1" initialFilter="open" />)
    fireEvent.click(await screen.findByText('Cust a'))
    fireEvent.click(screen.getByText('report-session'))
    const info = screen.getByTestId('info')
    expect(info).toHaveTextContent('Cust a')
    expect(info.parentElement).toHaveClass('hidden')
    fireEvent.click(screen.getByText('toggle-info'))
    expect(info.parentElement).toHaveClass('flex')
    fireEvent.click(screen.getByText('close-info'))
    expect(info.parentElement).toHaveClass('hidden')
    fireEvent.click(screen.getByText('close-conv'))
    expect(screen.queryByTestId('info')).not.toBeInTheDocument()
  })

  it('refetches with the filter, channel and search', async () => {
    fetchMock.mockResolvedValue(list([session('a')], { open: 1 }))
    render(<SupportInbox me="admin1" initialFilter="open" />)
    await screen.findByText('Cust a')
    fireEvent.click(screen.getByRole('button', { name: 'Closed' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[0].includes('filter=closed'))).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'WhatsApp' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[0].includes('channel=whatsapp'))).toBe(true))
    fireEvent.change(screen.getByPlaceholderText(/Search name, phone/), { target: { value: 'priya' } })
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[0].includes('q=priya'))).toBe(true), { timeout: 2000 })
  })

  it('bumps the unread count from a live customer message', async () => {
    fetchMock.mockResolvedValue(list([session('a')], { open: 1 }))
    render(<SupportInbox me="admin1" initialFilter="open" />)
    await screen.findByText('Cust a')
    act(() => FakeES.last.onmessage!({ data: JSON.stringify({ kind: 'message', sessionId: 'a', message: { sender: 'customer', text: 'new!', at: '2026-03-01T11:00:00Z', kind: 'text' } }) }))
    expect(await screen.findByText('new!')).toBeInTheDocument()
    expect(screen.getByLabelText('1 unread')).toHaveTextContent('1')
  })
})
