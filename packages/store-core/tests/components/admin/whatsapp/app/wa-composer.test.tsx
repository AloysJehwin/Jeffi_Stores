import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }) }))

import WaComposer, { fillName } from '@/components/admin/whatsapp/app/thread/WaComposer'
import { resetTemplateCache } from '@/components/admin/support/templates'
import type { SupportMessage, SupportSession } from '@/lib/support/types'

const chat = { id: 's1', status: 'open', channel: 'whatsapp', customer: { id: null, name: 'Asha Verma', email: null, phone: '+91' } } as unknown as SupportSession
const quoted = { id: 'm1', sessionId: 's1', sender: 'customer', senderName: 'Asha', text: 'Need nails', attachments: [], payloads: [] } as unknown as SupportMessage

const fetchMock = vi.fn()
const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }))
beforeEach(() => {
  resetTemplateCache()
  localStorage.clear()
  fetchMock.mockImplementation((url: string) => (url.endsWith('/templates') ? json({ provider: 'meta', templates: [{ slug: 'hello', name: 'Hello', body: 'Hi {{1}}', variables: ['name'], category: 'UTILITY', header: null, approved: true }] }) : json({ note: { id: 'n1' } })))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

const base = { chat, windowOpen: true, replyTo: null, onCancelReply: vi.fn(), onSend: vi.fn() }

describe('WaComposer', () => {
  it('Enter sends, Shift+Enter does not', () => {
    const onSend = vi.fn()
    render(<WaComposer {...base} onSend={onSend} />)
    const box = screen.getByLabelText('Message')
    fireEvent.change(box, { target: { value: 'Hello there' } })
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })
    expect(onSend).not.toHaveBeenCalled()
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSend).toHaveBeenCalledWith({ text: 'Hello there', attachments: [], replyTo: null })
    expect((box as HTMLTextAreaElement).value).toBe('')
  })

  it('sends with the reply-to message and clears the reply bar', () => {
    const onSend = vi.fn()
    const onCancelReply = vi.fn()
    render(<WaComposer {...base} onSend={onSend} onCancelReply={onCancelReply} replyTo={quoted} />)
    expect(screen.getByText('Need nails')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'On it' } })
    fireEvent.click(screen.getByLabelText('Send message'))
    expect(onSend).toHaveBeenCalledWith({ text: 'On it', attachments: [], replyTo: quoted })
    expect(onCancelReply).toHaveBeenCalled()
  })

  it('note mode saves an internal note instead of sending', async () => {
    const onSend = vi.fn()
    render(<WaComposer {...base} onSend={onSend} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Note' }))
    expect(screen.getByText('Only your team sees notes')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Call back at 5' } })
    fireEvent.click(screen.getByLabelText('Save note'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/admin/whatsapp/chats/s1/notes')
    expect(JSON.parse(init.body)).toEqual({ body: 'Call back at 5' })
    expect(onSend).not.toHaveBeenCalled()
  })

  it('the 24 h window closed turns the composer into the template picker', async () => {
    render(<WaComposer {...base} windowOpen={false} />)
    expect(await screen.findByLabelText('Search templates')).toBeTruthy()
    expect(screen.queryByLabelText('Message')).toBeNull()
    expect(screen.getByText(/24-hour window is closed/)).toBeTruthy()
  })

  it('quick replies fill {name} from the chat and can be edited', () => {
    render(<WaComposer {...base} />)
    fireEvent.click(screen.getByLabelText('Quick replies'))
    fireEvent.click(screen.getByText(/Thanks for reaching out/))
    expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe('Hello Asha! Thanks for reaching out. How can I help you today?')
    fireEvent.click(screen.getByLabelText('Quick replies'))
    fireEvent.click(screen.getByText('Edit'))
    fireEvent.change(screen.getByLabelText('New quick reply'), { target: { value: 'Bye {name}' } })
    fireEvent.click(screen.getByLabelText('Add quick reply'))
    expect(JSON.parse(localStorage.getItem(`jeffi:wa:quick-replies:${window.location.hostname}`)!)).toContain('Bye {name}')
  })

  it('fillName falls back when there is no name', () => {
    expect(fillName('Hi {name}', 'Asha Verma')).toBe('Hi Asha')
    expect(fillName('Hi {name}', '')).toBe('Hi there')
  })

  it('opens the emoji picker into the text and the products and documents panels', async () => {
    render(<WaComposer {...base} />)
    fireEvent.click(screen.getByLabelText('Emoji'))
    fireEvent.click(screen.getByLabelText('😀'))
    expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe('😀')
    fireEvent.click(screen.getByLabelText('Products'))
    expect(screen.getByRole('region', { name: 'Products' })).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Documents'))
    expect(screen.getByRole('region', { name: 'Documents' })).toBeTruthy()
  })
})
