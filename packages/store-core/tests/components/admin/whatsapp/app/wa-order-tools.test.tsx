import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const h = vi.hoisted(() => ({ can: {} as Record<string, boolean>, fill: vi.fn() }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: (s: string) => !!h.can[s] }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }) }))
vi.mock('@/components/admin/whatsapp/app/composer-bridge', () => ({ fillComposer: h.fill }))

import WaOrderTools from '@/components/admin/whatsapp/app/info/WaOrderTools'
import { actionsFor } from '@/components/admin/whatsapp/app/info/orders/OrderActions'

const choose = (label: string, option: RegExp) => { fireEvent.click(screen.getByLabelText(label)); fireEvent.click(screen.getByRole('option', { name: option })) }
const CHAT = { id: 's1' } as any
const CUSTOMER = { id: 'u1', name: 'Ravi', phone: '9876543210', email: null, business: false, gstin: null, since: null }
const CTX = {
  customer: CUSTOMER,
  orders: [{ id: 'o1', number: '1001', status: 'confirmed', paymentStatus: 'pending', total: 500, due: 500, placedAt: '2026-12-01', items: 'Hammer', invoiceNumber: null }],
  window: { open: true, expiresAt: null },
  capabilities: { paymentLink: true, upiQr: true, documentTemplates: true },
}
const REVIEW = { lines: [{ productId: 'p1', variantId: null, name: 'Hammer', qty: 2, unitPrice: 250, lineTotal: 500 }], skipped: [{ name: 'Nail', reason: 'out of stock' }], total: 500, orderNumber: '0999' }
const INFO = { id: 'o1', number: '1001', status: 'confirmed', paymentStatus: 'pending', source: 'online', total: 500, awb: null, trackingUrl: null, items: [{ id: 'i1', productId: 'p1', name: 'Hammer', variantName: null, qty: 2 }], addressRequest: null, returnRequest: null }

const fetchMock = vi.fn()
const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }))
let ctx: any
const calls = (method: string) => fetchMock.mock.calls.filter(([, i]) => (i?.method ?? 'GET') === method).map(([u, i]) => [u, i?.body ? JSON.parse(i.body) : undefined])
// The sell buttons stay disabled until the customer's context has loaded.
const ready = async (label: string) => {
  const b = (await screen.findByText(label)) as HTMLButtonElement
  await waitFor(() => expect(b.disabled).toBe(false))
  return b
}
const sellBodies = () => calls('POST').filter(([u]) => String(u).endsWith('/sell')).map(([, b]) => b)

beforeEach(() => {
  h.can = { whatsapp: true, orders: true, financial: false }
  ctx = CTX
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {}
    if (url.endsWith('/context')) return json(ctx)
    if (url.includes('/products?q=')) return json({ products: [{ productId: 'p1', variantId: null, name: 'Hammer', sku: null, price: 250, mrp: null, stockStatus: 'In Stock', stockQty: null, unit: null, imageUrl: null, url: null, score: 1 }] })
    if (url.endsWith('/sell') && init?.method === 'POST') {
      if (body.action === 'reorder_preview') return json(REVIEW)
      if (body.action === 'preview') return json({ ...REVIEW, skipped: [] })
      return json({ orderId: 'o9', orderNumber: 'OFF-9', invoiceNumber: 'INV-9', total: 500, posted: true, documents: { invoice: true, receipt: true } })
    }
    if (url.includes('/sell/order')) return json({ order: INFO })
    if (url.includes('/variant-change?')) return json({ variants: [{ id: 'v2', name: 'Large', effectivePrice: 1200 }], subVariants: [] })
    if (url.endsWith('/send')) return json({ message: { id: 'm1' } })
    return json({ success: true })
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  h.fill.mockReset()
})

describe('WaOrderTools', () => {
  it('shows nothing, and loads nothing, for a read-only viewer', () => {
    h.can = { whatsapp: false }
    const { container } = render(<WaOrderTools chat={CHAT} onChatChange={vi.fn()} />)
    expect(container.innerHTML).toBe('')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('asks to save the customer first when the chat has none', async () => {
    ctx = { ...CTX, customer: null }
    render(<WaOrderTools chat={CHAT} onChatChange={vi.fn()} />)
    expect(await screen.findByText(/Save the customer first/)).toBeTruthy()
    expect(screen.queryByText('Cash sale')).toBeNull()
  })

  it('reorder: previews at today’s prices, names what it left out, creates only after the confirm click, then sends the payment link', async () => {
    render(<WaOrderTools chat={CHAT} onChatChange={vi.fn()} />)
    fireEvent.click(await ready('Reorder last order'))
    expect(await screen.findByText(/Left out: Nail \(out of stock\)/)).toBeTruthy()
    expect(screen.getByText(/order #0999/)).toBeTruthy()
    expect(sellBodies().map(b => b.action)).toEqual(['reorder_preview'])
    fireEvent.click(screen.getByText(/Create unpaid order · ₹500/))
    expect(await screen.findByText(/Order #OFF-9 created/)).toBeTruthy()
    expect(sellBodies()[1]).toEqual({ action: 'create', items: [{ productId: 'p1', variantId: null, qty: 2 }], mode: 'unpaid', confirm: true })
    fireEvent.click(screen.getByText('Send payment link'))
    await waitFor(() => expect(calls('POST').some(([u, b]) => String(u).endsWith('/send') && b.kind === 'payment_link' && b.orderId === 'o9')).toBe(true))
  })

  it('cash sale: builds the cart from a search and cannot be recorded until "cash received" is ticked', async () => {
    render(<WaOrderTools chat={CHAT} onChatChange={vi.fn()} />)
    fireEvent.click(await ready('Cash sale'))
    fireEvent.change(screen.getByLabelText('Search products'), { target: { value: 'ham' } })
    fireEvent.click(await screen.findByText('Hammer'))
    fireEvent.click(screen.getByLabelText('More Hammer'))
    fireEvent.click(screen.getByText('Review order'))
    const record = (await screen.findByText(/Record cash sale/)) as HTMLButtonElement
    expect(sellBodies()[0]).toEqual({ action: 'preview', items: [{ productId: 'p1', variantId: null, qty: 2 }] })
    expect(record.closest('button')!.disabled).toBe(true)
    fireEvent.click(screen.getByLabelText(/Cash received/))
    expect(record.closest('button')!.disabled).toBe(false)
    fireEvent.click(record)
    expect(await screen.findByText('Invoice and receipt sent.')).toBeTruthy()
    expect(sellBodies()[1]).toMatchObject({ action: 'create', mode: 'cash', confirm: true, cashReceived: true })
  })

  it('QR-first sale needs the window open', async () => {
    ctx = { ...CTX, window: { open: false, expiresAt: null } }
    render(<WaOrderTools chat={CHAT} onChatChange={vi.fn()} />)
    fireEvent.click(await ready('QR-first sale'))
    expect(await screen.findByText(/needs the window open/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Search products'), { target: { value: 'ham' } })
    fireEvent.click(await screen.findByText('Hammer'))
    fireEvent.click(screen.getByText('Review order'))
    const send = (await screen.findByText(/Send UPI QR · ₹500/)).closest('button')!
    expect(send.disabled).toBe(true)
  })

  it('order actions: cancel asks for a confirm, calls the order endpoint, then offers "Tell the customer"', async () => {
    render(<WaOrderTools chat={CHAT} onChatChange={vi.fn()} />)
    fireEvent.click(await screen.findByText('Order actions'))
    await screen.findByLabelText('Order'); choose('Order', /^#1001/)
    fireEvent.click(await screen.findByText('Cancel order'))
    expect(calls('PATCH')).toEqual([])
    fireEvent.click(screen.getByText('Confirm cancel'))
    await waitFor(() => expect(calls('PATCH')).toEqual([['/api/orders/o1', { status: 'cancelled' }]]))
    fireEvent.click(await screen.findByText('Put it in the message box'))
    expect(h.fill).toHaveBeenCalledWith('s1', expect.stringContaining('#1001'))
  })

  it("order actions: a variant change asks for that line's own prices, then proposes the picked one", async () => {
    render(<WaOrderTools chat={CHAT} onChatChange={vi.fn()} />)
    fireEvent.click(await screen.findByText('Order actions'))
    await screen.findByLabelText('Order'); choose('Order', /^#1001/)
    fireEvent.click(await screen.findByText('Change a variant'))
    choose('Item', /Hammer/)
    await screen.findByLabelText('New variant')
    expect(calls('GET').map(([u]) => u)).toContain('/api/admin/orders/o1/variant-change?productId=p1&orderItemId=i1')
    choose('New variant', /Large/)
    fireEvent.click(screen.getByText('Propose change'))
    await waitFor(() => expect(calls('POST')).toContainEqual(['/api/admin/orders/o1/variant-change', { orderItemId: 'i1', newVariantId: 'v2', newSubVariantId: null, settlePayment: true }]))
  })

  it('order actions: ask-unavailable calls its own endpoint and sends no second message of ours', async () => {
    render(<WaOrderTools chat={CHAT} onChatChange={vi.fn()} />)
    fireEvent.click(await screen.findByText('Order actions'))
    await screen.findByLabelText('Order'); choose('Order', /^#1001/)
    fireEvent.click(await screen.findByText('Ask about an unavailable item'))
    choose('Item', /Hammer/)
    fireEvent.click(screen.getByText('Ask the customer'))
    await waitFor(() => expect(calls('POST').some(([u]) => u === '/api/admin/orders/o1/items/i1/ask-unavailable')).toBe(true))
    expect(screen.queryByText('Tell the customer')).toBeNull()
  })
})

describe('actionsFor', () => {
  const base: Record<string, unknown> = { status: 'confirmed', paymentStatus: 'pending', awb: null, source: 'online', addressRequest: null, returnRequest: null }
  const keys = (o: Record<string, unknown>, can = { orders: true, financial: true }) => actionsFor({ ...base, ...o } as any, can).map(a => a.key)

  it('shows only what the status allows', () => {
    expect(keys({})).toEqual(['cancel', 'variant', 'unavailable', 'ship'])
    expect(keys({ status: 'shipped', awb: 'A1' })).toEqual(['charge', 'track'])
    expect(keys({ status: 'cancel_requested' })).toEqual(['cancel_review'])
    expect(keys({ status: 'cancelled', paymentStatus: 'paid' })).toEqual(['refund'])
    expect(keys({ status: 'cancelled', paymentStatus: 'refunded' })).toEqual([])
    expect(keys({ status: 'return_approved', returnRequest: { id: 'r', status: 'approved', type: 'refund', rvpAwb: null } })).toEqual(['return', 'rvp'])
    expect(keys({ addressRequest: { id: 'a', text: 'x' } })).toContain('address')
  })

  it('hides what the viewer cannot do: no orders:write, no financial:write for refunds and delivery charge', () => {
    expect(keys({ status: 'cancelled', paymentStatus: 'paid' }, { orders: true, financial: false })).toEqual([])
    expect(keys({ status: 'shipped', awb: 'A1' }, { orders: true, financial: false })).toEqual(['track'])
    expect(keys({}, { orders: false, financial: false })).toEqual([])
  })
})
