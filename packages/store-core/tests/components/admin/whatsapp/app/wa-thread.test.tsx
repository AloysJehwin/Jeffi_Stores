import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const h = vi.hoisted(() => ({ canWrite: true, handlers: [] as Array<(e: any) => void> }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => h.canWrite }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }) }))
vi.mock('@/components/admin/whatsapp/app/events', () => ({ useWaEvents: (fn: (e: any) => void) => void h.handlers.push(fn) }))
vi.mock('@/components/admin/whatsapp/app/context', () => ({ useWaApp: () => ({ settings: { aiEnabled: true }, me: { adminId: 'a1', canWrite: true, isOwner: true }, connection: null, refresh: vi.fn() }) }))

import WaThread from '@/components/admin/whatsapp/app/thread/WaThread'
import { getQuoteDraft, setQuoteDraft } from '@/components/admin/whatsapp/app/quote-draft-store'
import type { SupportMessage, SupportSession } from '@/lib/support/types'

const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString()
const base = { original: null, lang: null, payloads: [] as SupportMessage['payloads'], attachments: [] as SupportMessage['attachments'], clientId: null, channel: 'whatsapp' as const, sessionId: 's1' }
const M1: SupportMessage = { ...base, id: 'm1', sender: 'customer', senderName: 'Asha', text: 'Need 2 kg nails', at: iso(24 * 3600_000), status: 'read', reactions: { customer: '👍' } }
const M2: SupportMessage = { ...base, id: 'm2', sender: 'admin', senderName: 'Ravi', text: 'Sure, sending a quote', at: iso(60_000), status: 'delivered', replyTo: { id: 'm1', sender: 'customer', senderName: 'Asha', text: 'Need 2 kg nails', kind: null } }
const M3: SupportMessage = { ...base, id: 'm3', sender: 'admin', senderName: 'You', text: 'Typed on phone', at: iso(30_000), status: 'sent', origin: 'phone' }
const chat = { id: 's1', status: 'open', channel: 'whatsapp', customer: { id: null, name: 'Asha Verma', email: null, phone: '+919876543210' }, waWindowExpiresAt: new Date(Date.now() + 5 * 3600_000).toISOString(), aiEnabled: true, aiTimer: null, unread: 0 } as unknown as SupportSession

const emit = (e: any) => h.handlers.slice().forEach(fn => fn(e))
const fetchMock = vi.fn()
const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }))
const calls = (frag: string, method: string) => fetchMock.mock.calls.filter(([u, i]) => String(u).includes(frag) && (i?.method ?? 'GET') === method)

beforeEach(() => {
  h.canWrite = true
  h.handlers.length = 0
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const m = init?.method ?? 'GET'
    if (url.includes('/messages?limit') && m === 'GET') return json({ messages: [M1, M2, M3], hasMore: false })
    if (url.endsWith('/ai') && m === 'GET') return json({ insights: [], summary: null })
    if (url.endsWith('/ai-timer') && m === 'PUT') return json({ chat: { ...chat, aiTimer: { minutes: 30, until: null, dueAt: null } } })
    if (url.endsWith('/reaction')) return json({ message: { ...M1, reactions: { customer: '👍', business: '❤️' } } })
    if (url.endsWith('/templates')) return json({ provider: 'meta', templates: [] })
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  setQuoteDraft(null)
})

const mount = (over: Partial<Parameters<typeof WaThread>[0]> = {}) => {
  const props = { chat, onBack: vi.fn(), onToggleInfo: vi.fn(), infoOpen: false, onChatChange: vi.fn(), ...over }
  render(<WaThread {...props} />)
  return props
}

describe('WaThread', () => {
  it('renders bubbles, a date separator, ticks, the quote block, the reaction and sender labels', async () => {
    mount()
    expect((await screen.findAllByText('Need 2 kg nails')).length).toBeGreaterThanOrEqual(1) // the bubble and its quote
    expect(screen.getByText('Yesterday')).toBeTruthy()
    expect(screen.getByText('Today')).toBeTruthy()
    expect(screen.getByText('WhatsApp app')).toBeTruthy()
    expect(screen.getByText('Ravi')).toBeTruthy()
    expect(screen.getByLabelText('Go to the quoted message')).toBeTruthy()
    expect(screen.getByLabelText('Customer reaction 👍')).toBeTruthy()
    expect(screen.getByLabelText('Sent')).toBeTruthy()
    expect(screen.getByLabelText('Delivered')).toBeTruthy()
    expect(screen.getByText(/Reply window open until/)).toBeTruthy()
  })

  it('reacts from the message menu with a POST', async () => {
    mount()
    await screen.findByText('Sure, sending a quote')
    fireEvent.click(screen.getAllByLabelText('Message actions')[0])
    fireEvent.click(screen.getByLabelText('React ❤️'))
    await waitFor(() => expect(calls('/messages/m1/reaction', 'POST')).toHaveLength(1))
    expect(JSON.parse(calls('/messages/m1/reaction', 'POST')[0][1].body)).toEqual({ emoji: '❤️' })
  })

  it('sets the AI timer with a PUT and reports the chat', async () => {
    const p = mount()
    fireEvent.click(await screen.findByText('AI timer'))
    fireEvent.click(screen.getByRole('radio', { name: '30 min' }))
    fireEvent.click(screen.getByText('Set timer'))
    await waitFor(() => expect(calls('/ai-timer', 'PUT')).toHaveLength(1))
    expect(JSON.parse(calls('/ai-timer', 'PUT')[0][1].body)).toEqual({ minutes: 30, until: null })
    await waitFor(() => expect(p.onChatChange).toHaveBeenCalled())
  })

  it('shows the countdown chip while an AI answer is pending and cancels it', async () => {
    mount({ chat: { ...chat, aiTimer: { minutes: 10, until: null, dueAt: new Date(Date.now() + 125_000).toISOString() } } as SupportSession })
    expect((await screen.findByTestId('timer-chip')).textContent).toMatch(/AI replies in 2:0\d/)
    fireEvent.click(screen.getByLabelText('Cancel the AI timer'))
    await waitFor(() => expect(calls('/ai-timer', 'PUT')).toHaveLength(1))
    expect(JSON.parse(calls('/ai-timer', 'PUT')[0][1].body)).toEqual({ minutes: null })
  })

  it('selects messages and opens the AI quotation draft (and the info pane)', async () => {
    const p = mount()
    await screen.findByText('Sure, sending a quote')
    fireEvent.click(screen.getAllByLabelText('Message actions')[0])
    fireEvent.click(screen.getByText('Select'))
    expect(screen.getByText('1 selected')).toBeTruthy()
    fireEvent.click(screen.getAllByLabelText('Select message')[1])
    fireEvent.click(screen.getByText('AI → Quotation'))
    expect(getQuoteDraft()).toEqual({ chatId: 's1', messageIds: ['m1', 'm2'] })
    expect(p.onToggleInfo).toHaveBeenCalled()
  })

  it('read-only: no composer, reactions, AI actions or timer', async () => {
    h.canWrite = false
    mount()
    await screen.findByText('Sure, sending a quote')
    expect(screen.queryByLabelText('Message')).toBeNull()
    expect(screen.queryByText('AI timer')).toBeNull()
    expect(screen.getByText(/read-only access/)).toBeTruthy()
    fireEvent.click(screen.getAllByLabelText('Message actions')[0])
    expect(screen.queryByLabelText('React ❤️')).toBeNull()
    expect(screen.queryByText('AI → Quotation')).toBeNull()
    expect(screen.getByText('Copy')).toBeTruthy()
    expect(calls('/read', 'POST')).toHaveLength(0)
  })

  it('marks the customer messages read for writers', async () => {
    mount()
    await waitFor(() => expect(calls('/read', 'POST')).toHaveLength(1))
  })

  it('applies live message events', async () => {
    mount()
    await screen.findByText('Sure, sending a quote')
    emit({ kind: 'message', sessionId: 's1', message: { ...M1, id: 'm9', text: 'A new one', at: iso(1000) } })
    expect(await screen.findByText('A new one')).toBeTruthy()
    emit({ kind: 'message_update', sessionId: 's1', id: 'm3', status: 'read' })
    await waitFor(() => expect(screen.getByLabelText('Seen')).toBeTruthy())
  })
})
