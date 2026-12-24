import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))

import NewChatPanel, { normalizePhone } from '@/components/admin/support/NewChatPanel'
import { resetTemplateCache } from '@/components/admin/support/templates'

const TEMPLATES = [{ slug: 'hello/intro', name: 'Intro', body: 'Hi {{1}}, welcome.', variables: ['customer_name'], category: 'UTILITY', header: null, approved: true }]
const fetchMock = vi.fn()

beforeEach(() => {
  resetTemplateCache()
  fetchMock.mockImplementation((url: string, init?: RequestInit) =>
    Promise.resolve(new Response(JSON.stringify(init?.method === 'POST' ? { sessionId: 's-9' } : { provider: 'meta', templates: TEMPLATES }), { status: 200 }))
  )
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

describe('normalizePhone', () => {
  it('defaults to +91 and validates length', () => {
    expect(normalizePhone('98765 43210')).toBe('+919876543210')
    expect(normalizePhone('09876543210')).toBe('+919876543210')
    expect(normalizePhone('91 98765 43210')).toBe('+919876543210')
    expect(normalizePhone('+44 7700 900123')).toBe('+447700900123')
    expect(normalizePhone('12345')).toBeNull()
  })

  it('reads a national number of the store country abroad', () => {
    expect(normalizePhone('030 1234567', 'DE')).toBe('+49301234567')
    expect(normalizePhone('+44 7700 900123', 'DE')).toBe('+447700900123')
    expect(normalizePhone('98765 43210', 'IN')).toBe('+919876543210')
    expect(normalizePhone('12', 'DE')).toBeNull()
  })
})

describe('NewChatPanel', () => {
  it('asks for a number first, then flags an invalid one', async () => {
    render(<NewChatPanel onCreated={vi.fn()} onClose={vi.fn()} />)
    expect(await screen.findByText('Enter the customer’s number first')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '123' } })
    expect(await screen.findByText('Enter a valid mobile number')).toBeTruthy()
  })

  it('posts the normalized phone, name and template to new-chat', async () => {
    const onCreated = vi.fn()
    render(<NewChatPanel onCreated={onCreated} onClose={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '98765 43210' } })
    fireEvent.change(screen.getByLabelText('Customer name'), { target: { value: 'Asha Verma' } })
    fireEvent.focus(await screen.findByLabelText('Search templates'))
    fireEvent.click(await screen.findByText('Intro'))
    fireEvent.click((await screen.findByText('Send template')).closest('button') as HTMLButtonElement)
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('s-9'))
    const post = fetchMock.mock.calls.find(c => c[1]?.method === 'POST')!
    expect(post[0]).toBe('/api/admin/support/new-chat')
    expect(JSON.parse(post[1].body)).toEqual({ phone: '+919876543210', name: 'Asha Verma', slug: 'hello/intro', variables: { customer_name: 'Asha' } })
    expect(toast.success).toHaveBeenCalledWith('Template sent')
  })

  it('closes from the X button', () => {
    const onClose = vi.fn()
    render(<NewChatPanel onCreated={vi.fn()} onClose={onClose} />)
    fireEvent.click(screen.getByLabelText('Close new chat'))
    expect(onClose).toHaveBeenCalled()
  })
})
