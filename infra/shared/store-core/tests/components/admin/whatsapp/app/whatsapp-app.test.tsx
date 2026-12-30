import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { BASE_CONNECTION, CONNECTED, chat, json } from './fixtures'
import { DEFAULT_INBOX_SETTINGS } from '@/lib/support/inbox-types'

vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))
vi.mock('@/components/admin/whatsapp/app/thread/WaThread', () => ({ default: ({ chat: c }: { chat: { id: string } }) => <div>thread {c.id}</div> }))
vi.mock('@/components/admin/whatsapp/app/info/WaInfoPane', () => ({ default: ({ chat: c }: { chat: { id: string } }) => <div>info {c.id}</div> }))

import WhatsAppApp from '@/components/admin/whatsapp/app/WhatsAppApp'
import WaAppSkeleton from '@/components/admin/whatsapp/app/WaAppSkeleton'

const me = { adminId: 'a-1', canWrite: true, isOwner: true }
const asha = chat({ id: 's-1', unread: 1, lastMessage: { sender: 'customer', text: 'Hi there', at: '2026-01-02T10:00:00Z' } })
const fetchMock = vi.fn()

class NoES {
  static CLOSED = 2
  readyState = 1
  onopen = null
  onmessage = null
  onerror = null
  close() {}
}

const serve = (connection: unknown) =>
  fetchMock.mockImplementation((url: string) => {
    if (url === '/api/admin/whatsapp') return json({ connection, settings: DEFAULT_INBOX_SETTINGS, me })
    if (url.includes('/chats?')) return json({ chats: [asha], counts: { all: 1, unread: 1, mine: 0, unassigned: 1, archived: 0 }, labels: [], nextCursor: null })
    if (url.endsWith('/chats/s-1')) return json({ chat: asha })
    return json({})
  })

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('EventSource', NoES)
  window.history.replaceState(null, '', '/')
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  vi.clearAllMocks()
})

describe('WhatsAppApp', () => {
  it('shows the link panel when no number is linked', async () => {
    serve(BASE_CONNECTION)
    render(<WhatsAppApp />)
    expect(await screen.findByText('Link your WhatsApp')).toBeTruthy()
    expect(screen.queryByLabelText('Search chats')).toBeNull()
  })

  it('shows the business header and the chat list when linked, and opens a chat', async () => {
    serve(CONNECTED)
    render(<WhatsAppApp />)
    expect(await screen.findByText('Jeffi Shop')).toBeTruthy()
    expect(await screen.findByText('Hi there')).toBeTruthy()
    fireEvent.click(screen.getByText('Asha Verma'))
    expect(await screen.findByText('thread s-1')).toBeTruthy()
    expect(new URL(window.location.href).searchParams.get('c')).toBe('s-1')
    await waitFor(() => expect(fetchMock.mock.calls.some(c => String(c[0]).endsWith('/chats/s-1/read'))).toBe(true))
  })

  it('opens the chat from the ?c= deep link', async () => {
    serve(CONNECTED)
    window.history.replaceState(null, '', '/?c=s-1')
    render(<WhatsAppApp />)
    expect(await screen.findByText('thread s-1')).toBeTruthy()
  })

  it('offers a retry when the bootstrap fails', async () => {
    fetchMock.mockImplementation(() => json({ error: 'Could not load WhatsApp' }, 500))
    render(<WhatsAppApp />)
    expect(await screen.findByText('Could not load WhatsApp')).toBeTruthy()
    expect(screen.getByText('Try again')).toBeTruthy()
  })
})

describe('WaAppSkeleton', () => {
  it('renders the loading shape', () => {
    render(<WaAppSkeleton />)
    expect(screen.getByLabelText('Loading WhatsApp')).toBeTruthy()
  })
})
