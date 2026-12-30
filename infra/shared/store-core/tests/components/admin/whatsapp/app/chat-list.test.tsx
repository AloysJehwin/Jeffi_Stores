import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react'
import { Wa, chat, json } from './fixtures'

let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))

import ChatList from '@/components/admin/whatsapp/app/ChatList'
import WaAvatar from '@/components/admin/whatsapp/app/avatar'
import { WaEventsProvider } from '@/components/admin/whatsapp/app/events'

const COUNTS = { all: 3, unread: 2, mine: 1, unassigned: 2, archived: 0 }
const asha = chat({ id: 's-1', unread: 2, lastMessage: { sender: 'customer', text: 'Do you have brass hooks?', at: '2026-01-02T10:00:00Z' } })
const ravi = chat({ id: 's-2', customer: { id: null, name: 'Ravi', email: null, phone: '+919800000002' }, lastMessageAt: '2026-01-01T10:00:00Z', lastMessage: { sender: 'admin', text: 'Sent the quote', at: '2026-01-01T10:00:00Z' }, labels: ['vip'], reminder: { at: '2020-01-01T00:00:00Z', note: null, adminId: null } })
const fetchMock = vi.fn()

beforeEach(() => {
  canWrite = true
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') return json({ chat: { ...(url.endsWith('/s-1') ? asha : ravi), ...JSON.parse(String(init.body)), pinnedAt: JSON.parse(String(init.body)).pinned ? '2026-01-03T00:00:00Z' : null } })
    if (url.includes('/chats?')) return json({ chats: [asha, ravi], counts: COUNTS, labels: ['vip'], nextCursor: null })
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  vi.clearAllMocks()
})

const mount = () => render(<Wa><ChatList selectedId={null} onSelect={vi.fn()} /></Wa>)

describe('ChatList', () => {
  it('renders rows with previews, unread badge, reminder bell and filter counts', async () => {
    mount()
    expect(await screen.findByText('Asha Verma')).toBeTruthy()
    expect(screen.getByText('Do you have brass hooks?')).toBeTruthy()
    expect(screen.getByText('You: Sent the quote')).toBeTruthy()
    expect(screen.getByLabelText('2 unread')).toBeTruthy()
    expect(screen.getByLabelText('Reminder due')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Unread/ }).textContent).toContain('2')
    expect(screen.getByRole('button', { name: /vip/ })).toBeTruthy()
  })

  it('refetches with the chosen filter and label', async () => {
    mount()
    await screen.findByText('Asha Verma')
    fireEvent.click(screen.getByRole('button', { name: /Unread/ }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => String(c[0]).includes('filter=unread'))).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: /vip/ }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => String(c[0]).includes('label=vip'))).toBe(true))
  })

  it('selects a chat on click', async () => {
    const onSelect = vi.fn()
    render(<Wa><ChatList selectedId={null} onSelect={onSelect} /></Wa>)
    fireEvent.click(await screen.findByText('Ravi'))
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 's-2' }))
  })

  it('pins and archives from the row menu with PATCH', async () => {
    mount()
    await screen.findByText('Asha Verma')
    fireEvent.click(screen.getByLabelText('Actions for Asha Verma'))
    fireEvent.click(screen.getByRole('menuitem', { name: /^Pin/ }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[1]?.method === 'PATCH')).toBe(true))
    let call = fetchMock.mock.calls.find(c => c[1]?.method === 'PATCH')!
    expect(call[0]).toBe('/api/admin/whatsapp/chats/s-1')
    expect(JSON.parse(call[1].body)).toEqual({ pinned: true })

    fireEvent.click(screen.getByLabelText('Actions for Ravi'))
    fireEvent.click(screen.getByRole('menuitem', { name: /Archive/ }))
    await waitFor(() => expect(fetchMock.mock.calls.filter(c => c[1]?.method === 'PATCH')).toHaveLength(2))
    call = fetchMock.mock.calls.filter(c => c[1]?.method === 'PATCH')[1]
    expect(call[0]).toBe('/api/admin/whatsapp/chats/s-2')
    expect(JSON.parse(call[1].body)).toEqual({ archived: true })
  })

  it('marks a chat read from the menu', async () => {
    mount()
    await screen.findByText('Asha Verma')
    fireEvent.click(screen.getByLabelText('Actions for Asha Verma'))
    fireEvent.click(screen.getByRole('menuitem', { name: /Mark read/ }))
    await waitFor(() => expect(screen.queryByLabelText('2 unread')).toBeNull())
    expect(fetchMock.mock.calls.find(c => String(c[0]).endsWith('/s-1/read'))![1].method).toBe('POST')
  })

  it('has no row menu or new-chat button without write access', async () => {
    canWrite = false
    mount()
    await screen.findByText('Asha Verma')
    expect(screen.queryByLabelText('Actions for Asha Verma')).toBeNull()
    expect(screen.queryByLabelText('New chat')).toBeNull()
  })

  it('opens the new chat panel inline', async () => {
    mount()
    await screen.findByText('Asha Verma')
    fireEvent.click(screen.getByLabelText('New chat'))
    expect(await screen.findByText('New WhatsApp chat')).toBeTruthy()
  })

  it('moves a chat to the top and bumps unread on a live message', async () => {
    class ES {
      static last: ES
      static CLOSED = 2
      readyState = 1
      onmessage: ((e: { data: string }) => void) | null = null
      onopen = null
      onerror = null
      constructor() {
        ES.last = this
      }
      close() {}
    }
    vi.stubGlobal('EventSource', ES)
    render(<Wa><WaEventsProvider><ChatList selectedId="s-1" onSelect={vi.fn()} /></WaEventsProvider></Wa>)
    await screen.findByText('Ravi')
    act(() => ES.last.onmessage?.({ data: JSON.stringify({ kind: 'message', sessionId: 's-2', message: { sender: 'customer', text: 'Hello again', at: '2026-01-05T10:00:00Z' } }) }))
    expect(await screen.findByText('Hello again')).toBeTruthy()
    const names = screen.getAllByRole('listitem').map(li => li.textContent ?? '')
    expect(names[0]).toContain('Ravi')
    expect(screen.getByLabelText('1 unread')).toBeTruthy()
  })
})

describe('WaAvatar', () => {
  it('shows initials without a picture', () => {
    render(<WaAvatar name="Asha Verma" colorKey="+91" />)
    expect(screen.getByText('AV')).toBeTruthy()
  })
})
