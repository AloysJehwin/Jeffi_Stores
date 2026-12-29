import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }) }))

const ai = vi.hoisted(() => ({ agent: null as any, allowed: true, canWrite: true }))
vi.mock('@/contexts/AdminAgentContext', () => ({
  useAdminAgent: () => {
    if (!ai.agent) throw new Error('useAdminAgent must be used within an AdminAgentProvider')
    return ai.agent
  },
}))
vi.mock('@/contexts/AdminScopesContext', async orig => ({ ...(await orig<typeof import('@/contexts/AdminScopesContext')>()), useHasScope: (s: string) => s === 'agent:write' && ai.allowed, useCanWrite: () => ai.canWrite }))

import WaComposer, { fillName } from '@/components/admin/whatsapp/app/thread/WaComposer'
import { resetTemplateCache } from '@/components/admin/support/templates'
import type { SupportMessage, SupportSession } from '@/lib/support/types'

const chat = { id: 's1', status: 'open', channel: 'whatsapp', customer: { id: null, name: 'Asha Verma', email: null, phone: '+91' } } as unknown as SupportSession
const quoted = { id: 'm1', sessionId: 's1', sender: 'customer', senderName: 'Asha', text: 'Need nails', attachments: [], payloads: [] } as unknown as SupportMessage

const fetchMock = vi.fn()
const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }))
beforeEach(() => {
  ai.agent = null
  ai.allowed = true
  ai.canWrite = true
  vi.spyOn(console, 'error').mockImplementation(() => {})
  resetTemplateCache()
  localStorage.clear()
  fetchMock.mockImplementation((url: string) => (url.endsWith('/quick-replies') ? json({ replies: [{ id: 'q1', shortcut: 'thanks', body: 'Thank you {name}, let me check.', createdBy: null, updatedAt: '' }] }) : url.endsWith('/templates') ? json({ provider: 'meta', templates: [{ slug: 'hello', name: 'Hello', body: 'Hi {{1}}', variables: ['name'], category: 'UTILITY', header: null, approved: true }] }) : json({ note: { id: 'n1' } })))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.mocked(console.error).mockRestore()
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
    expect(onSend).toHaveBeenCalledWith({ text: 'Hello there', attachments: [], replyTo: null, customerText: null })
    expect((box as HTMLTextAreaElement).value).toBe('')
  })

  it('sends with the reply-to message and clears the reply bar', () => {
    const onSend = vi.fn()
    const onCancelReply = vi.fn()
    render(<WaComposer {...base} onSend={onSend} onCancelReply={onCancelReply} replyTo={quoted} />)
    expect(screen.getByText('Need nails')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'On it' } })
    fireEvent.click(screen.getByLabelText('Send message'))
    expect(onSend).toHaveBeenCalledWith({ text: 'On it', attachments: [], replyTo: quoted, customerText: null })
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
    const [url, init] = fetchMock.mock.calls.find(c => String(c[0]).endsWith('/notes'))!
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

  it('the quick panel lists the team replies and fills {name} from the chat', async () => {
    render(<WaComposer {...base} />)
    fireEvent.click(screen.getByLabelText('Quick replies'))
    fireEvent.click(await screen.findByText(/let me check/))
    expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe('Thank you Asha, let me check.')
    expect(fetchMock.mock.calls.some(c => String(c[0]) === '/api/admin/whatsapp/quick-replies')).toBe(true)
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

  describe('@AI goes to the assistant, never to the customer', () => {
    const withCustomer = { ...base, chat: { ...chat, customer: { ...chat.customer, id: 'c1' } } as unknown as SupportSession }
    const on = (openAgent = vi.fn()) => {
      ai.agent = { enabled: true, openAgent }
      return openAgent
    }

    it('opens the dock with the text after @AI and the matched customer, clears the box, and sends nothing', async () => {
      const openAgent = on()
      const onSend = vi.fn()
      render(<WaComposer {...withCustomer} onSend={onSend} />)
      const box = screen.getByLabelText('Message') as HTMLTextAreaElement
      fireEvent.change(box, { target: { value: '@ai what does she owe?' } })
      expect(await screen.findByText('Ask the assistant (not sent to the customer)')).toBeTruthy()
      fireEvent.keyDown(box, { key: 'Enter' })
      expect(openAgent).toHaveBeenCalledWith({ prompt: 'what does she owe?', context: { path: '/admin/whatsapp', section: 'whatsapp', entity: { kind: 'customer', id: 'c1' } } })
      expect(onSend).not.toHaveBeenCalled()
      expect(fetchMock).not.toHaveBeenCalled()
      expect(box.value).toBe('')
    })

    it('the send button asks too, and a chat with no matched customer has no entity', async () => {
      const openAgent = on()
      const onSend = vi.fn()
      render(<WaComposer {...base} onSend={onSend} />)
      fireEvent.change(screen.getByLabelText('Message'), { target: { value: '@AI summarise this chat' } })
      await screen.findByText('Ask the assistant (not sent to the customer)')
      fireEvent.click(screen.getByLabelText('Send message'))
      expect(openAgent).toHaveBeenCalledWith({ prompt: 'summarise this chat', context: { path: '/admin/whatsapp', section: 'whatsapp' } })
      expect(onSend).not.toHaveBeenCalled()
    })

    it('"@AI" with no question sends nothing anywhere', async () => {
      const openAgent = on()
      const onSend = vi.fn()
      render(<WaComposer {...base} onSend={onSend} />)
      const box = screen.getByLabelText('Message')
      fireEvent.change(box, { target: { value: '@AI ' } })
      await screen.findByText('Ask the assistant (not sent to the customer)')
      fireEvent.keyDown(box, { key: 'Enter' })
      expect(openAgent).not.toHaveBeenCalled()
      expect(onSend).not.toHaveBeenCalled()
    })

    it('a word that only starts with ai is a normal message', async () => {
      on()
      const onSend = vi.fn()
      render(<WaComposer {...base} onSend={onSend} />)
      const box = screen.getByLabelText('Message')
      fireEvent.change(box, { target: { value: '@AIR conditioner is here' } })
      fireEvent.keyDown(box, { key: 'Enter' })
      expect(onSend).toHaveBeenCalledWith(expect.objectContaining({ text: '@AIR conditioner is here' }))
    })

    it.each([
      ['there is no assistant provider', () => { ai.agent = null }],
      ['the assistant is off', () => { ai.agent = { enabled: false, openAgent: vi.fn() } }],
      ['the admin lacks agent:write', () => { on(); ai.allowed = false }],
    ])('is a normal message when %s', (_label, setup) => {
      setup()
      const onSend = vi.fn()
      render(<WaComposer {...base} onSend={onSend} />)
      const box = screen.getByLabelText('Message')
      fireEvent.change(box, { target: { value: '@AI hello' } })
      expect(screen.queryByText('Ask the assistant (not sent to the customer)')).toBeNull()
      fireEvent.keyDown(box, { key: 'Enter' })
      expect(onSend).toHaveBeenCalledWith(expect.objectContaining({ text: '@AI hello' }))
    })

    it('the attach menu has Ask AI only with the assistant, and it fills "@AI "', async () => {
      render(<WaComposer {...base} />)
      fireEvent.click(screen.getByLabelText('Attach'))
      expect(screen.queryByRole('menuitem', { name: /Ask AI/ })).toBeNull()
      cleanup()
      on()
      render(<WaComposer {...base} />)
      fireEvent.click(screen.getByLabelText('Attach'))
      fireEvent.click(await screen.findByRole('menuitem', { name: /Ask AI/ }))
      expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe('@AI ')
    })
  })

  it('the attach menu opens the Buttons panel inline', () => {
    render(<WaComposer {...base} />)
    fireEvent.click(screen.getByLabelText('Attach'))
    fireEvent.click(screen.getByRole('menuitem', { name: /Buttons/ }))
    expect(screen.getByRole('region', { name: 'Buttons' })).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Close buttons'))
    expect(screen.queryByRole('region', { name: 'Buttons' })).toBeNull()
  })
})
