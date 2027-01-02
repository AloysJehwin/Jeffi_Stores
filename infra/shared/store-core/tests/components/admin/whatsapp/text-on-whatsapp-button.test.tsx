import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: (scope: string) => canWrite && scope === 'customers', useHasScope: () => true }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))
const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})

import TextOnWhatsAppButton from '@/components/admin/whatsapp/TextOnWhatsAppButton'
import WhatsAppTextDialog from '@/components/admin/whatsapp/WhatsAppTextDialog'
import { resetTemplateCache } from '@/components/admin/support/templates'

const TEMPLATES = [
  { slug: 'chat/start', name: 'Inbox: start a chat', body: 'Hi {{1}}, we have an update for you about {{2}}. Reply to this message to continue the conversation.', variables: ['1', '2'], category: 'UTILITY', header: null, approved: true },
  { slug: 'chat/invoice', name: 'Inbox: about an invoice', body: 'Hi {{1}}, we are writing about your invoice {{2}} for {{3}}.', variables: ['1', '2', '3'], category: 'UTILITY', header: null, approved: true },
  { slug: 'otp/verify', name: 'Something else', body: 'Your code is {{1}}', variables: ['1'], category: 'UTILITY', header: null, approved: true },
]
const info = (over: Record<string, unknown> = {}) => ({
  state: 'ready',
  setupHref: null,
  kind: 'order',
  record: { number: 'JS-1', total: 1299, itemCount: 4, items: [{ name: 'Mug', qty: 2 }, { name: 'Plate', qty: 1 }], link: 'https://shop.example/account/orders/o-1' },
  customer: { name: 'Asha Verma', phone: '+91 90000 00000' },
  chat: { id: 's-1', href: '/admin/support?s=s-1', windowOpen: true, expiresAt: null },
  templates: ['chat/start', 'chat/followup'],
  template: { slug: 'chat/start', approved: true, body: TEMPLATES[0].body },
  ...over,
})

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }))
const fetchMock = vi.fn()
let current: ReturnType<typeof info>
let posted: { body: unknown; status: number }

beforeEach(() => {
  canWrite = true
  region = undefined
  current = info()
  posted = { body: { sessionId: 's-1', href: '/admin/support?s=s-1', sent: 'text' }, status: 200 }
  resetTemplateCache()
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    if (url.startsWith('/api/admin/support/templates')) return json({ provider: 'twilio', templates: TEMPLATES })
    if (init?.method === 'POST') return json(posted.body, posted.status)
    return json(current)
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const openPanel = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Text on WhatsApp' }))
  return (await screen.findByLabelText('Message')) as HTMLTextAreaElement
}
const postBody = () => JSON.parse(fetchMock.mock.calls.find(c => c[1]?.method === 'POST')![1].body)

describe('TextOnWhatsAppButton', () => {
  it('is not offered in a store abroad', () => {
    region = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
    const { container } = render(<TextOnWhatsAppButton kind="order" id="o-1" />)
    expect(container.innerHTML).toBe('')
  })

  it('drafts the order summary and sends the edited text into the open chat, then opens it', async () => {
    render(<TextOnWhatsAppButton kind="order" id="o-1" />)
    const box = await openPanel()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/support/text/order/o-1')
    expect(box.value).toContain('Hi Asha,')
    expect(box.value).toContain('#JS-1')
    expect(box.value).toContain('Mug × 2, Plate × 1 and 2 more items')
    expect(box.value).toContain('https://shop.example/account/orders/o-1')
    expect(screen.getByText('+91 90000 00000')).toBeTruthy()
    fireEvent.change(box, { target: { value: 'Your order ships today.' } })
    fireEvent.click(screen.getByText('Send'))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Sent on WhatsApp'))
    expect(postBody()).toEqual({ text: 'Your order ships today.' })
    expect(push).toHaveBeenCalledWith('/admin/support?s=s-1')
  })

  it('outside the 24 h window opens the conversation with the approved template and keeps the text', async () => {
    current = info({ chat: null })
    posted = { body: { sessionId: 's-2', href: '/admin/support?s=s-2', sent: 'template' }, status: 200 }
    render(<TextOnWhatsAppButton kind="order" id="o-1" />)
    await openPanel()
    expect(screen.getByTestId('order-chat-window').textContent).toContain('approved template')
    expect(screen.queryByText('Send')).toBeNull()
    await waitFor(() => expect(screen.getByTestId('template-preview').textContent).toContain('Hi Asha, we have an update for you about your order #JS-1.'))
    fireEvent.click(screen.getByText('Send template'))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Conversation opened on WhatsApp'))
    const body = postBody()
    expect(body.template).toEqual({ slug: 'chat/start', variables: { '1': 'Asha', '2': 'your order #JS-1' } })
    expect(body.text).toContain('#JS-1')
    expect(push).toHaveBeenCalledWith('/admin/support?s=s-2')
  })

  it('switches to the template path when the window closed meanwhile', async () => {
    posted = { body: { error: 'closed', code: 'window_closed' }, status: 409 }
    render(<TextOnWhatsAppButton kind="order" id="o-1" />)
    await openPanel()
    fireEvent.click(screen.getByText('Send'))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('The 24-hour window just closed. Open the conversation with a template.'))
    expect(await screen.findByText('Open the conversation with an approved template')).toBeTruthy()
    expect(push).not.toHaveBeenCalled()
  })

  it('on an invoice offers the templates that fit it, filled with its number and total', async () => {
    current = info({ kind: 'invoice', record: { number: 'INV-7', total: 1299, itemCount: 0, items: [], link: null }, chat: null, templates: ['chat/invoice', 'chat/start'], template: { slug: 'chat/invoice', approved: true, body: TEMPLATES[1].body } })
    render(<TextOnWhatsAppButton kind="invoice" id="o-1" />)
    const box = await openPanel()
    expect(box.value).toContain('This is about your invoice INV-7 (₹1,299')
    await waitFor(() => expect(screen.getByTestId('template-preview').textContent).toContain('Hi Asha, we are writing about your invoice INV-7 for ₹1,299'))
    fireEvent.focus(screen.getByRole('combobox'))
    expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual([expect.stringContaining('about an invoice'), expect.stringContaining('start a chat')])
    fireEvent.click(screen.getByText('Inbox: start a chat'))
    expect(screen.getByTestId('template-preview').textContent).toContain('an update for you about your invoice INV-7')
  })

  it('writes to a supplier with nothing but the greeting filled in', async () => {
    current = info({ kind: 'supplier', record: { number: null, total: null, itemCount: 0, items: [], link: null }, customer: { name: 'Ravi Traders', phone: '+91 90000 00001' } })
    render(<TextOnWhatsAppButton kind="supplier" id="s-9" />)
    expect((await openPanel()).value).toBe('Hi Ravi,')
  })

  it('explains that the store has no sending number yet and links to Settings', async () => {
    current = info({ state: 'no_number', setupHref: '/admin/settings?tab=numbers', chat: null })
    render(<TextOnWhatsAppButton kind="order" id="o-1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Text on WhatsApp' }))
    const link = (await screen.findByText('Open Settings › Numbers')) as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe('/admin/settings?tab=numbers')
    expect(screen.getByText(/WhatsApp isn't set up for this store yet/)).toBeTruthy()
    expect(screen.queryByLabelText('Message')).toBeNull()
  })

  it('points to Site controls when WhatsApp is switched off', async () => {
    current = info({ state: 'off', setupHref: '/admin/settings/site-controls', chat: null })
    render(<TextOnWhatsAppButton kind="order" id="o-1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Text on WhatsApp' }))
    expect(((await screen.findByText('Open Site controls')) as HTMLAnchorElement).getAttribute('href')).toBe('/admin/settings/site-controls')
  })

  it('renders nothing without write access to customers', () => {
    canWrite = false
    const { container } = render(<TextOnWhatsAppButton kind="order" id="o-1" />)
    expect(container.innerHTML).toBe('')
  })
})

describe('WhatsAppTextDialog', () => {
  const words = { loadFailed: 'No chat for this enquiry', messageHint: 'Edit it', noteHint: 'Kept as a note', noPhone: 'This enquiry has no phone number.' }
  const draw = () =>
    render(<WhatsAppTextDialog open onClose={() => {}} url="/api/admin/enquiries/e-1/whatsapp" title="Text the buyer" describe={() => 'IndiaMART'} draft={i => `Hi ${i.customer.name}`} topic={() => 'your enquiry'} words={words} />)

  it('sends to the address it is given, in the words of its page', async () => {
    draw()
    const box = (await screen.findByLabelText('Message')) as HTMLTextAreaElement
    expect(box.value).toBe('Hi Asha Verma')
    expect(screen.getByText('Edit it')).toBeTruthy()
    fireEvent.click(screen.getByText('Send'))
    await waitFor(() => expect(postBody()).toEqual({ text: 'Hi Asha Verma' }))
    expect(fetchMock.mock.calls.every(c => c[0] === '/api/admin/enquiries/e-1/whatsapp')).toBe(true)
  })

  it('says that the record has no number, or that the chat did not load', async () => {
    current = info({ state: 'no_phone' })
    const { unmount } = draw()
    expect(await screen.findByText('This enquiry has no phone number.')).toBeTruthy()
    unmount()
    fetchMock.mockImplementation(() => json({}, 502))
    draw()
    expect(await screen.findByText('No chat for this enquiry')).toBeTruthy()
  })
})
