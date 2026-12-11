import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }) }))
vi.mock('@/contexts/AdminAgentContext', () => ({
  useAdminAgent: () => {
    throw new Error('useAdminAgent must be used within an AdminAgentProvider')
  },
}))
vi.mock('@/contexts/AdminScopesContext', async orig => ({ ...(await orig<typeof import('@/contexts/AdminScopesContext')>()), useHasScope: () => false, useCanWrite: () => true }))

import WaComposer from '@/components/admin/whatsapp/app/thread/WaComposer'
import { resetTemplateCache } from '@/components/admin/support/templates'
import type { SupportSession } from '@/lib/support/types'

const chat = { id: 's1', status: 'open', channel: 'whatsapp', customer: { id: null, name: 'Asha Verma', email: null, phone: '+91' } } as unknown as SupportSession
const base = { chat, windowOpen: true, replyTo: null, onCancelReply: vi.fn(), onSend: vi.fn() }

const fetchMock = vi.fn()
const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }))
const calls = (frag: string) => fetchMock.mock.calls.filter(([u]) => String(u).includes(frag))
let reply: () => Promise<Response>

beforeEach(() => {
  resetTemplateCache()
  localStorage.clear()
  reply = () => json({ lang: 'ta', same: false, text: 'நாளை வரும்' })
  fetchMock.mockImplementation((url: string) => (url.endsWith('/translate-reply') ? reply() : json({})))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

const type = (value: string) => fireEvent.change(screen.getByLabelText('Message'), { target: { value } })
const toggle = () => screen.getByRole('switch', { name: /Send in customer's language/ })

describe('WaComposer: send in the customer\'s language', () => {
  it('is off by default and sends the text as typed', () => {
    const onSend = vi.fn()
    render(<WaComposer {...base} onSend={onSend} />)
    expect(toggle().getAttribute('aria-checked')).toBe('false')
    type('It arrives tomorrow')
    fireEvent.keyDown(screen.getByLabelText('Message'), { key: 'Enter' })
    expect(onSend).toHaveBeenCalledWith({ text: 'It arrives tomorrow', attachments: [], replyTo: null, customerText: null })
    expect(calls('/translate-reply')).toHaveLength(0)
  })

  it('shows a preview first and sends the translation only after the member confirms', async () => {
    const onSend = vi.fn()
    render(<WaComposer {...base} onSend={onSend} />)
    fireEvent.click(toggle())
    type('It arrives tomorrow')
    fireEvent.click(screen.getByLabelText('Send message'))
    expect(await screen.findByText('நாளை வரும்')).toBeTruthy()
    expect(screen.getByText('Will be sent in Tamil')).toBeTruthy()
    expect(JSON.parse(calls('/translate-reply')[0][1].body)).toEqual({ text: 'It arrives tomorrow' })
    expect(onSend).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Send translated' }))
    expect(onSend).toHaveBeenCalledWith({ text: 'It arrives tomorrow', attachments: [], replyTo: null, customerText: { text: 'நாளை வரும்', lang: 'ta' } })
    expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe('')
    expect(screen.queryByText('நாளை வரும்')).toBeNull()
  })

  it('keeps the typed text when the member goes back to edit, and editing drops the preview', async () => {
    const onSend = vi.fn()
    render(<WaComposer {...base} onSend={onSend} />)
    fireEvent.click(toggle())
    type('It arrives tomorrow')
    fireEvent.click(screen.getByLabelText('Send message'))
    await screen.findByText('நாளை வரும்')
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    expect(screen.queryByText('நாளை வரும்')).toBeNull()
    expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe('It arrives tomorrow')
    fireEvent.click(screen.getByLabelText('Send message'))
    await screen.findByText('நாளை வரும்')
    type('It arrives today')
    expect(screen.queryByText('நாளை வரும்')).toBeNull()
    expect(onSend).not.toHaveBeenCalled()
  })

  it('sends at once when the customer writes the language the reply is in', async () => {
    reply = () => json({ lang: 'en', same: true, text: 'It arrives tomorrow' })
    const onSend = vi.fn()
    render(<WaComposer {...base} onSend={onSend} />)
    fireEvent.click(toggle())
    type('It arrives tomorrow')
    fireEvent.click(screen.getByLabelText('Send message'))
    await waitFor(() => expect(onSend).toHaveBeenCalledWith({ text: 'It arrives tomorrow', attachments: [], replyTo: null, customerText: null }))
  })

  it('sends nothing and says so when the translation fails or the AI wallet is empty', async () => {
    reply = () => json({ error: 'x' }, 502)
    const onSend = vi.fn()
    render(<WaComposer {...base} onSend={onSend} />)
    fireEvent.click(toggle())
    type('It arrives tomorrow')
    fireEvent.click(screen.getByLabelText('Send message'))
    expect(await screen.findByText(/Couldn.t translate your reply/)).toBeTruthy()
    reply = () => json({ error: 'wallet', walletEmpty: true }, 402)
    fireEvent.click(screen.getByLabelText('Send message'))
    expect(await screen.findByText(/Translation is paused/)).toBeTruthy()
    expect(onSend).not.toHaveBeenCalled()
    expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe('It arrives tomorrow')
  })

  it('is not offered for notes or for templates', () => {
    render(<WaComposer {...base} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Note' }))
    expect(screen.queryByRole('switch', { name: /Send in customer's language/ })).toBeNull()
    cleanup()
    render(<WaComposer {...base} windowOpen={false} />)
    expect(screen.queryByRole('switch', { name: /Send in customer's language/ })).toBeNull()
  })
})
