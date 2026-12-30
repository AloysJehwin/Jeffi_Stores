import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react'

const h = vi.hoisted(() => ({ canWrite: true, handlers: [] as Array<(e: any) => void> }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => h.canWrite }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }) }))
vi.mock('@/components/admin/whatsapp/app/events', () => ({ useWaEvents: (fn: (e: any) => void) => void h.handlers.push(fn) }))
vi.mock('@/components/admin/whatsapp/app/context', () => ({ useWaApp: () => ({ settings: { aiEnabled: true }, me: { adminId: 'a1', canWrite: true, isOwner: true }, connection: null, refresh: vi.fn() }) }))

import WaThread from '@/components/admin/whatsapp/app/thread/WaThread'
import CartCard from '@/components/admin/whatsapp/app/thread/CartCard'
import ProductRefCard from '@/components/admin/whatsapp/app/thread/ProductRefCard'
import { getQuoteDraft, setQuoteDraft } from '@/components/admin/whatsapp/app/quote-draft-store'
import { focusMessage, getFocus } from '@/components/admin/whatsapp/app/focus-store'
import type { CartPayload, ProductRefPayload, SupportMessage, SupportSession } from '@/lib/support/types'

const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString()
const base = { original: null, lang: null, payloads: [] as SupportMessage['payloads'], attachments: [] as SupportMessage['attachments'], clientId: null, channel: 'whatsapp' as const, sessionId: 's1' }
const msg = (id: string, text: string, ago: number, over: Partial<SupportMessage> = {}): SupportMessage => ({ ...base, id, sender: 'customer', senderName: 'Asha', text, at: iso(ago), status: 'read', ...over })
const chat = { id: 's1', status: 'open', channel: 'whatsapp', customer: { id: null, name: 'Asha Verma', email: null, phone: '+919876543210' }, waWindowExpiresAt: new Date(Date.now() + 5 * 3600_000).toISOString(), aiEnabled: true, aiTimer: null, unread: 0 } as unknown as SupportSession

const CART: CartPayload = {
  type: 'cart',
  catalogId: 'c1',
  note: 'Deliver on Friday',
  total: 700,
  currency: 'INR',
  items: [
    { retailerId: 'r1', quantity: 2, price: 250, currency: 'INR', productId: 'p1', variantId: null, name: 'Hex nails', sku: null, imageUrl: 'https://img/x.png' },
    { retailerId: 'r-unknown', quantity: 1, price: 200, currency: 'INR', productId: null, variantId: null, name: null, sku: null, imageUrl: null },
  ],
}
const REF: ProductRefPayload = { type: 'product_ref', catalogId: 'c1', retailerId: 'r1', productId: 'p1', variantId: null, name: 'Hex nails', imageUrl: null, price: 250, url: 'https://shop.example/p/hex' }

const emit = (e: any) => act(() => void h.handlers.slice().forEach(fn => fn(e)))
const fetchMock = vi.fn()
const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }))
const calls = (frag: string, method: string) => fetchMock.mock.calls.filter(([u, i]) => String(u).includes(frag) && (i?.method ?? 'GET') === method)
let pages: Record<string, { messages: SupportMessage[]; hasMore: boolean }>

beforeEach(() => {
  h.canWrite = true
  h.handlers.length = 0
  pages = { latest: { messages: [msg('m1', 'hello', 3600_000)], hasMore: false } }
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const m = init?.method ?? 'GET'
    const before = /before=([^&]+)/.exec(url)?.[1]
    if (url.includes('/messages?') && m === 'GET') return json(before ? pages[before] ?? { messages: [], hasMore: false } : pages.latest)
    if (url.endsWith('/ai') && m === 'GET') return json({ insights: [], summary: null })
    if (url.includes('/search?q=')) return json({ hits: [{ messageId: 'm1', sessionId: 's1', sender: 'customer', snippet: 'need nails today', at: iso(3600_000) }] })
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
  focusMessage(null)
})

const mount = (c: SupportSession = chat) => render(<WaThread chat={c} onBack={vi.fn()} onToggleInfo={vi.fn()} infoOpen={false} onChatChange={vi.fn()} />)

describe('CartCard', () => {
  it('shows matched and unmatched lines, the total and the note', () => {
    render(<CartCard chatId="s1" cart={CART} onQuote={vi.fn()} />)
    expect(screen.getByText('Hex nails')).toBeTruthy()
    expect(screen.getByText('r-unknown')).toBeTruthy()
    expect(screen.getAllByText('Not in your catalog')).toHaveLength(1)
    expect(screen.getByText('₹700')).toBeTruthy()
    expect(screen.getByText(/Deliver on Friday/)).toBeTruthy()
  })

  it('calls onQuote for Make quotation', () => {
    const onQuote = vi.fn()
    render(<CartCard chatId="s1" cart={CART} onQuote={onQuote} />)
    fireEvent.click(screen.getByText('Make quotation'))
    expect(onQuote).toHaveBeenCalled()
  })

  it('orders as many as the price in the catalog was for', async () => {
    fetchMock.mockImplementation(() => json({ lines: [], skipped: [], total: 0 }))
    const [nails] = CART.items
    render(<CartCard chatId="s1" cart={{ ...CART, items: [{ ...nails, each: 5 }] }} onQuote={vi.fn()} />)
    fireEvent.click(screen.getByText('Create order'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body)).items).toEqual([{ productId: 'p1', variantId: null, qty: 10, name: 'Hex nails' }])
  })

  it('previews with the matched lines, then confirms to create an unpaid order', async () => {
    fetchMock.mockImplementation((_u: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'))
      if (body.action === 'preview') return json({ lines: [{ productId: 'p1', variantId: null, name: 'Hex nails', qty: 2, unitPrice: 250, lineTotal: 500 }], skipped: [{ name: 'Gone', reason: 'out of stock' }], total: 500 })
      return json({ orderId: 'o1', orderNumber: 'ORD-9', total: 500 })
    })
    render(<CartCard chatId="s1" cart={CART} onQuote={vi.fn()} />)
    fireEvent.click(screen.getByText('Create order'))
    expect(await screen.findByText(/Gone: out of stock/)).toBeTruthy()
    const pre = JSON.parse(String(fetchMock.mock.calls[0][1].body))
    expect(pre).toEqual({ action: 'preview', items: [{ productId: 'p1', variantId: null, qty: 2, name: 'Hex nails' }] })
    fireEvent.click(screen.getByText('Confirm order'))
    expect(await screen.findByText(/ORD-9 created/)).toBeTruthy()
    const create = JSON.parse(String(fetchMock.mock.calls[1][1].body))
    expect(create).toMatchObject({ action: 'create', mode: 'unpaid', confirm: true, items: [{ productId: 'p1', variantId: null, qty: 2, name: 'Hex nails' }] })
  })

  it('shows the server error when the preview fails', async () => {
    fetchMock.mockImplementation(() => json({ error: 'No prices' }, 500))
    render(<CartCard chatId="s1" cart={CART} onQuote={vi.fn()} />)
    fireEvent.click(screen.getByText('Create order'))
    expect((await screen.findByRole('alert')).textContent).toBe('No prices')
  })

  it('hides the actions without write access', () => {
    h.canWrite = false
    render(<CartCard chatId="s1" cart={CART} onQuote={vi.fn()} />)
    expect(screen.queryByText('Make quotation')).toBeNull()
    expect(screen.queryByText('Create order')).toBeNull()
  })
})

describe('ProductRefCard', () => {
  it('links to the storefront and the admin product when matched', () => {
    render(<ProductRefCard p={REF} />)
    expect(screen.getByText('Hex nails')).toBeTruthy()
    expect(screen.getByText('Storefront').closest('a')?.getAttribute('href')).toBe('https://shop.example/p/hex')
    expect(screen.getByText('Admin product').closest('a')?.getAttribute('href')).toBe('/admin/products/p1')
  })
  it('says so when the product is not in the catalog', () => {
    render(<ProductRefCard p={{ ...REF, productId: null, name: null }} />)
    expect(screen.getByText('r1')).toBeTruthy()
    expect(screen.getByText('Not in your catalog')).toBeTruthy()
    expect(screen.queryByText('Admin product')).toBeNull()
  })
})

describe('WaThread parity', () => {
  it('renders cart and product reference cards in bubbles, and Make quotation opens the draft', async () => {
    pages.latest = { messages: [msg('c1', '', 5000, { payloads: [CART] }), msg('p1', 'About this', 4000, { payloads: [REF] })], hasMore: false }
    mount()
    fireEvent.click(await screen.findByText('Make quotation'))
    expect(getQuoteDraft()).toEqual({ chatId: 's1', messageIds: ['c1'] })
    expect(screen.getByText('Admin product')).toBeTruthy()
  })

  it('labels edited messages and replaces deleted ones without media, reactions or actions', async () => {
    pages.latest = {
      messages: [
        msg('e1', 'fixed text', 5000, { editedAt: iso(1000) }),
        msg('d1', '', 4000, { deletedAt: iso(500), reactions: { customer: '👍' }, attachments: [{ id: 'a', kind: 'image', mime: 'image/png', name: 'x.png', size: 1, width: 1, height: 1, duration: null, url: '/x.png', thumbUrl: null }] }),
      ],
      hasMore: false,
    }
    mount()
    expect(await screen.findByText('Edited')).toBeTruthy()
    expect(screen.getByText('This message was deleted')).toBeTruthy()
    expect(screen.getAllByLabelText('Message actions')).toHaveLength(1)
    expect(screen.queryByLabelText('Customer reaction 👍')).toBeNull()
    expect(document.querySelector('[data-mid="d1"] img')).toBeNull()
  })

  it('merges message_update text, editedAt and deletedAt', async () => {
    pages.latest = { messages: [msg('u1', 'old', 5000, { payloads: [REF] }), msg('u2', 'gone soon', 4000, { payloads: [REF], reactions: { customer: '👍' } })], hasMore: false }
    mount()
    await screen.findByText('old')
    emit({ kind: 'message_update', sessionId: 's1', id: 'u1', text: 'new words', editedAt: iso(0) })
    expect(await screen.findByText('new words')).toBeTruthy()
    expect(screen.getByText('Edited')).toBeTruthy()
    emit({ kind: 'message_update', sessionId: 's1', id: 'u2', text: '', deletedAt: iso(0) })
    expect(await screen.findByText('This message was deleted')).toBeTruthy()
    expect(document.querySelector('[data-mid="u2"] a')).toBeNull()
  })

  it('shows the closed-chat note above the composer, with Reopen', async () => {
    const list = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((url: string, init?: RequestInit) => (init?.method === 'PATCH' ? json({ chat: { ...chat, status: 'open' } }) : list(url, init)))
    const onChatChange = vi.fn()
    render(<WaThread chat={{ ...chat, status: 'closed' } as SupportSession} onBack={vi.fn()} onToggleInfo={vi.fn()} infoOpen={false} onChatChange={onChatChange} />)
    expect(await screen.findByText(/This chat is closed\. Sending a message reopens it\./)).toBeTruthy()
    expect(screen.getByLabelText('Message')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Reopen' }))
    await waitFor(() => expect(onChatChange).toHaveBeenCalledWith(expect.objectContaining({ status: 'open' })))
    expect(JSON.parse(calls('/chats/s1', 'PATCH')[0][1]!.body as string)).toEqual({ status: 'open' })
  })

  it('searches the chat (min 2 chars, debounced) and jumps to a loaded hit', async () => {
    mount()
    await screen.findByText('hello')
    fireEvent.click(screen.getByLabelText('Search in chat'))
    const input = screen.getByLabelText('Search in this chat')
    fireEvent.change(input, { target: { value: 'n' } })
    await new Promise(r => setTimeout(r, 400))
    expect(calls('/search?q=', 'GET')).toHaveLength(0)
    fireEvent.change(input, { target: { value: 'nails' } })
    const hit = await screen.findByText('nails', { selector: 'mark' })
    expect(hit).toBeTruthy()
    fireEvent.click(hit.closest('button')!)
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled())
    await waitFor(() => expect(document.querySelector('[data-mid="m1"]')?.className).toContain('bg-amber-100'))
  })

  it('pages older history in until the hit is loaded', async () => {
    pages.latest = { messages: [msg('m5', 'recent', 1000)], hasMore: true }
    pages.m5 = { messages: [msg('m3', 'middle', 2000)], hasMore: true }
    pages.m3 = { messages: [msg('m1', 'ancient', 3000)], hasMore: false }
    mount()
    await screen.findByText('recent')
    fireEvent.click(screen.getByLabelText('Search in chat'))
    fireEvent.change(screen.getByLabelText('Search in this chat'), { target: { value: 'ancient' } })
    fireEvent.click((await screen.findByRole('option')).querySelector('button')!)
    await waitFor(() => expect(document.querySelector('[data-mid="m1"]')).toBeTruthy())
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled())
    expect(calls('before=m5', 'GET')).toHaveLength(1)
    expect(calls('before=m3', 'GET')).toHaveLength(1)
  })

  it('jumps to a focused message from the list and clears the focus', async () => {
    pages.latest = { messages: [msg('m1', 'hello', 3600_000), msg('m2', 'second', 1000)], hasMore: false }
    mount()
    await screen.findByText('second')
    act(() => focusMessage({ chatId: 's1', messageId: 'm1' }))
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled())
    await waitFor(() => expect(getFocus()).toBeNull())
  })

  it('ignores a focus aimed at another chat', async () => {
    mount()
    await screen.findByText('hello')
    act(() => focusMessage({ chatId: 'other', messageId: 'm1' }))
    await new Promise(r => setTimeout(r, 50))
    expect(getFocus()).toEqual({ chatId: 'other', messageId: 'm1' })
  })
})
