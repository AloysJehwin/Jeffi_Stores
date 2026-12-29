import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const h = vi.hoisted(() => ({ canWrite: true }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => h.canWrite }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }) }))
vi.mock('@/components/admin/whatsapp/app/events', () => ({ useWaEvents: () => {} }))
vi.mock('@/components/admin/whatsapp/app/context', () => ({ useWaApp: () => ({ settings: { aiEnabled: false }, me: { adminId: 'a1', canWrite: true, isOwner: true }, connection: null, refresh: vi.fn() }) }))

import WaThread from '@/components/admin/whatsapp/app/thread/WaThread'
import { useChatControls } from '@/components/admin/whatsapp/app/chat-controls-store'
import type { SupportMessage, SupportSession } from '@/lib/support/types'

const base = { original: null, lang: null, payloads: [] as SupportMessage['payloads'], attachments: [] as SupportMessage['attachments'], clientId: null, channel: 'whatsapp' as const, sessionId: 's1', status: 'read' as const }
const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString()
const TAMIL: SupportMessage = { ...base, id: 'm1', sender: 'customer', senderName: 'Asha', text: 'எப்போது வரும்', at: iso(60_000) }
const TANGLISH: SupportMessage = { ...base, id: 'm2', sender: 'customer', senderName: 'Asha', text: 'enna ordar eppo varum', at: iso(50_000) }
const ENGLISH: SupportMessage = { ...base, id: 'm3', sender: 'customer', senderName: 'Asha', text: 'Where is my order please', at: iso(40_000) }
const MINE: SupportMessage = { ...base, id: 'm4', sender: 'admin', senderName: 'Ravi', text: 'It ships today', at: iso(30_000) }
const chat = { id: 's1', status: 'open', channel: 'whatsapp', customer: { id: null, name: 'Asha Verma', email: null, phone: '+91' }, waWindowExpiresAt: new Date(Date.now() + 5 * 3600_000).toISOString(), aiEnabled: false, aiTimer: null, unread: 0 } as unknown as SupportSession

const fetchMock = vi.fn()
const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }))
const calls = (frag: string, method: string) => fetchMock.mock.calls.filter(([u, i]) => String(u).includes(frag) && (i?.method ?? 'GET') === method)
let page: Record<string, unknown>
let batch: () => Promise<Response>

beforeEach(() => {
  h.canWrite = true
  page = { messages: [TAMIL, TANGLISH, ENGLISH, MINE], hasMore: false, lang: 'en', autoTranslate: true }
  batch = () => json({ translations: { m1: 'When will it come', m2: 'What, when will the order come' }, skipped: ['m3'], walletEmpty: false })
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const m = init?.method ?? 'GET'
    if (url.includes('/messages?limit') && m === 'GET') return json(page)
    if (url.endsWith('/translate') && m === 'POST') return batch()
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

// The switch sits in the contact panel, which reads the thread's controls from the shared store.
function PanelSwitch() {
  const c = useChatControls('s1')
  if (!c) return null
  return (
    <>
      <input type="checkbox" aria-label="Auto-translate" checked={c.autoTranslate} onChange={e => c.setAutoTranslate(e.target.checked)} />
      {c.autoPaused && <p>Auto-translate is paused</p>}
    </>
  )
}
const mount = () => render(<><WaThread chat={chat} onBack={vi.fn()} onToggleInfo={vi.fn()} infoOpen={false} onChatChange={vi.fn()} /><PanelSwitch /></>)

describe('WaThread auto-translate', () => {
  it('translates the customer messages the reader cannot read in one batch, never plain English or sent messages', async () => {
    mount()
    expect(await screen.findByText('When will it come')).toBeTruthy()
    expect(screen.getByText('What, when will the order come')).toBeTruthy()
    await waitFor(() => expect(calls('/chats/s1/translate', 'POST')).toHaveLength(1))
    expect(JSON.parse(calls('/chats/s1/translate', 'POST')[0][1].body)).toEqual({ lang: 'en', ids: ['m1', 'm2'] })
    expect(screen.getByText('Where is my order please')).toBeTruthy()
    expect(screen.getByText('It ships today')).toBeTruthy()
  })

  it('does not ask again for messages it already tried', async () => {
    mount()
    await screen.findByText('When will it come')
    fireEvent.click(screen.getAllByRole('button', { name: 'Show original' })[0])
    await new Promise(r => setTimeout(r, 400))
    expect(calls('/chats/s1/translate', 'POST')).toHaveLength(1)
  })

  it('is on by default, and turning it off saves the switch and translates nothing', async () => {
    page = { ...page, autoTranslate: false }
    mount()
    const sw = await screen.findByRole<HTMLInputElement>('checkbox', { name: 'Auto-translate' })
    await waitFor(() => expect(sw.checked).toBe(false))
    await screen.findByText('எப்போது வரும்')
    await new Promise(r => setTimeout(r, 400))
    expect(calls('/chats/s1/translate', 'POST')).toHaveLength(0)
    fireEvent.click(sw)
    await waitFor(() => expect(calls('/api/admin/support/preferences', 'PATCH')).toHaveLength(1))
    expect(JSON.parse(calls('/api/admin/support/preferences', 'PATCH')[0][1].body)).toEqual({ autoTranslate: true })
    expect(await screen.findByText('When will it come')).toBeTruthy()
  })

  it('pauses quietly when the AI wallet is empty, and shows the originals', async () => {
    batch = () => json({ translations: {}, skipped: [], walletEmpty: true })
    mount()
    expect(await screen.findByText(/Auto-translate is paused/)).toBeTruthy()
    expect(screen.getByText('எப்போது வரும்')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    await new Promise(r => setTimeout(r, 400))
    expect(calls('/chats/s1/translate', 'POST')).toHaveLength(1)
  })

  it('pauses on a 402 as well', async () => {
    batch = () => json({ error: 'wallet', walletEmpty: true }, 402)
    mount()
    expect(await screen.findByText(/Auto-translate is paused/)).toBeTruthy()
  })
})
