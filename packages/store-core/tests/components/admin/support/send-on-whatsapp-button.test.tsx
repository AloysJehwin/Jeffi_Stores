import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})

import SendOnWhatsAppButton from '@/components/admin/whatsapp/SendOnWhatsAppButton'

const fetchMock = vi.fn()
beforeEach(() => {
  canWrite = true
  region = undefined
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('SendOnWhatsAppButton', () => {
  it('is not offered in a store abroad', () => {
    region = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
    const { container } = render(<SendOnWhatsAppButton doc="invoice" id="o-1" />)
    expect(container.innerHTML).toBe('')
  })

  it('posts the document and offers the chat on success', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ sessionId: 's-1', message: {} }), { status: 200 }))
    render(<SendOnWhatsAppButton doc="invoice" id="o-1" />)
    fireEvent.click(screen.getByText('Send on WhatsApp'))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Sent on WhatsApp'))
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ doc: 'invoice', id: 'o-1' })
    expect((screen.getByText('Open chat') as HTMLAnchorElement).getAttribute('href')).toContain('/admin/support?s=s-1')
  })

  it('opens the chat at the href the API returns', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ sessionId: 's-2', href: '/admin/whatsapp?c=s-2' }), { status: 200 }))
    render(<SendOnWhatsAppButton doc="invoice" id="o-1" />)
    fireEvent.click(screen.getByText('Send on WhatsApp'))
    await waitFor(() => expect(screen.getByText('Open chat')).toBeTruthy())
    expect((screen.getByText('Open chat') as HTMLAnchorElement).getAttribute('href')).toContain('/admin/whatsapp?c=s-2')
  })

  it('shows the API error readably', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: 'This customer has no phone number on record' }), { status: 400 }))
    render(<SendOnWhatsAppButton doc="quotation" id="q-1" />)
    fireEvent.click(screen.getByText('Send on WhatsApp'))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('This customer has no phone number on record'))
    expect(screen.queryByText('Open chat')).toBeNull()
  })

  it('renders nothing without write access', () => {
    canWrite = false
    const { container } = render(<SendOnWhatsAppButton doc="order" id="o-2" />)
    expect(container.innerHTML).toBe('')
  })
})
