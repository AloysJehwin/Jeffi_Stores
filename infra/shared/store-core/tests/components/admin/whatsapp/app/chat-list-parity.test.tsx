import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react'
import { Wa, chat, json } from './fixtures'

vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))
const focusMessage = vi.hoisted(() => vi.fn())
vi.mock('@/components/admin/whatsapp/app/focus-store', () => ({ focusMessage }))

import ChatList from '@/components/admin/whatsapp/app/ChatList'
import { WaEventsProvider } from '@/components/admin/whatsapp/app/events'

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

const asha = chat({ id: 's-1' })
const ravi = chat({ id: 's-2', customer: { id: null, name: 'Ravi', email: null, phone: '+919800000002' }, blocked: true, markedUnread: true })
const fetchMock = vi.fn()
let counts = { all: 2, unread: 1, mine: 0, unassigned: 2, archived: 4 }
let chats: any[] = [asha, ravi]

beforeEach(() => {
  counts = { all: 2, unread: 1, mine: 0, unassigned: 2, archived: 4 }
  chats = [asha, ravi]
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') return json({ chat: { ...asha, ...(JSON.parse(String(init.body)).unread ? { markedUnread: true } : {}) } })
    if (url.includes('/chats?')) return json({ chats, counts, labels: [], nextCursor: null })
    return json({ chat: asha })
  })
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('EventSource', ES)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  vi.clearAllMocks()
})

const mount = (onSelect = vi.fn()) => render(<Wa><WaEventsProvider><ChatList selectedId={null} onSelect={onSelect} /></WaEventsProvider></Wa>)

describe('ChatList parity', () => {
  it('shows the Archived count, the Blocked tag and the marked-unread dot', async () => {
    mount()
    await screen.findByText('Ravi')
    expect(screen.getByRole('button', { name: /Archived/ }).textContent).toContain('4')
    expect(screen.getByText('Blocked')).toBeTruthy()
    expect(screen.getByLabelText('Marked unread')).toBeTruthy()
  })

  it('marks a chat as unread with PATCH { unread: true } and shows the dot', async () => {
    mount()
    await screen.findByText('Asha Verma')
    fireEvent.click(screen.getByLabelText('Actions for Asha Verma'))
    fireEvent.click(screen.getByRole('menuitem', { name: /Mark as unread/ }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[1]?.method === 'PATCH')).toBe(true))
    const call = fetchMock.mock.calls.find(c => c[1]?.method === 'PATCH')!
    expect(call[0]).toBe('/api/admin/whatsapp/chats/s-1')
    expect(JSON.parse(call[1].body)).toEqual({ unread: true })
    await waitFor(() => expect(screen.getAllByLabelText('Marked unread')).toHaveLength(2))
  })

  it('offers Mark read (not Mark as unread) on a marked-unread chat', async () => {
    mount()
    await screen.findByText('Ravi')
    fireEvent.click(screen.getByLabelText('Actions for Ravi'))
    expect(screen.getByRole('menuitem', { name: /Mark read/ })).toBeTruthy()
    expect(screen.queryByRole('menuitem', { name: /Mark as unread/ })).toBeNull()
  })

  it('shows the search hit snippet with the match highlighted and focuses the message on click', async () => {
    const hit = { messageId: 'm-9', sessionId: 's-1', sender: 'customer', snippet: 'I want the brass hook set', at: '2026-01-02T10:00:00Z' }
    chats = [{ ...asha, searchHit: hit }]
    const onSelect = vi.fn()
    mount(onSelect)
    await screen.findByText('Asha Verma')
    fireEvent.change(screen.getByLabelText('Search chats'), { target: { value: 'brass' } })
    const mark = await screen.findByText('brass', { selector: 'mark' })
    expect(mark.parentElement?.textContent).toBe('I want the brass hook set')
    fireEvent.click(mark)
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 's-1' }))
    expect(focusMessage).toHaveBeenCalledWith({ chatId: 's-1', messageId: 'm-9' })
  })

  it('does not focus a message when not searching', async () => {
    mount()
    fireEvent.click(await screen.findByText('Asha Verma'))
    expect(focusMessage).not.toHaveBeenCalled()
  })

  it('moves an unarchived chat out of the Archived view and into the main list', async () => {
    const archived = { ...asha, archivedAt: '2026-01-01T00:00:00Z' }
    chats = [archived]
    mount()
    await screen.findByText('Asha Verma')
    fireEvent.click(screen.getByRole('button', { name: /Archived/ }))
    await waitFor(() => expect(fetchMock.mock.calls.some(c => String(c[0]).includes('filter=archived'))).toBe(true))
    act(() => ES.last.onmessage?.({ data: JSON.stringify({ kind: 'session', sessionId: 's-1', session: { id: 's-1', archivedAt: null } }) }))
    await waitFor(() => expect(screen.queryByText('Asha Verma')).toBeNull())
  })

  it('pulls an unarchived chat that is not in the list into the main list', async () => {
    chats = [ravi]
    mount()
    await screen.findByText('Ravi')
    act(() => ES.last.onmessage?.({ data: JSON.stringify({ kind: 'session', sessionId: 's-1', session: { id: 's-1', archivedAt: null } }) }))
    expect(await screen.findByText('Asha Verma')).toBeTruthy()
  })
})
