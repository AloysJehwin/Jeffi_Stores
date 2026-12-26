import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({
  postMessage: vi.fn(),
  joinChat: vi.fn(),
  getSessionRow: vi.fn(),
  loadMatch: vi.fn(),
  loadDocument: vi.fn(),
  inboxCapabilities: vi.fn(),
  startUpiPayment: vi.fn(),
}))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(), resolveRequestTenant: vi.fn() }))
vi.mock('@/lib/drive/files', () => ({ DriveError: class extends Error {}, signFile: vi.fn() }))
vi.mock('@/lib/shared/send-by-template', () => ({ sendByTemplate: vi.fn() }))
vi.mock('@/lib/shared/whatsapp', () => ({ normalizeWhatsAppPhone: vi.fn() }))
vi.mock('@/lib/payments/payment-link', () => ({ createOrderPaymentLink: vi.fn(), PaymentLinkError: class extends Error {} }))
vi.mock('@/lib/payments/upi/service', () => ({ startUpiPayment: m.startUpiPayment, upgPayPayload: vi.fn(), UpiUnavailableError: class extends Error {} }))
vi.mock('@/lib/payments/upi/intents', () => ({ getUpiIntent: vi.fn() }))
vi.mock('@/lib/catalog/site-controls', () => ({ getStoreIdentity: vi.fn() }))
vi.mock('@/lib/catalog/brand', () => ({ storeBaseUrlAsync: vi.fn().mockResolvedValue('https://shop.example') }))
vi.mock('@/lib/shared/customer-links', () => ({ orderUrlById: vi.fn() }))
vi.mock('@/lib/replies/context', () => ({ openReplyContextSafe: vi.fn(), recordContextSend: vi.fn() }))
vi.mock('@/lib/replies/scope', () => ({ withReplyContext: (_s: unknown, fn: () => unknown) => fn() }))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: vi.fn() }))
vi.mock('@/lib/support/sessions', () => ({ getSessionRow: m.getSessionRow }))
vi.mock('@/lib/support/messages', () => ({ postMessage: m.postMessage }))
vi.mock('@/lib/support/admin', () => ({ joinChat: m.joinChat }))
vi.mock('@/lib/support/inbox/files', () => ({ attachmentOf: vi.fn(), storeChatFile: vi.fn() }))
vi.mock('@/lib/support/inbox/context', () => ({ inboxCapabilities: m.inboxCapabilities }))
vi.mock('@/lib/support/inbox/documents', () => ({ loadDocument: m.loadDocument }))
vi.mock('@/lib/support/inbox/catalog', () => ({ loadMatch: m.loadMatch }))
const region = vi.hoisted(() => ({ getStoreRegion: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => region)

import { sendToChat, inWindow, recordScopes } from '@/lib/support/inbox/send'
import { queryOne } from '@/lib/shared/db'
import { defaultsForCountry, INDIA_REGION } from '@jeffi/i18n'

const future = () => new Date(Date.now() + 3600_000).toISOString()
const past = () => new Date(Date.now() - 3600_000).toISOString()
const session = (over: any = {}): any => ({ id: 's1', channel: 'whatsapp', handler: 'human', assigned_admin_id: 'a1', wa_window_expires_at: future(), contact_phone: '+919876543210', ...over })
const ctx = (s: any) => ({ session: s, admin: { adminId: 'a1', role: 'admin', scopes: [] }, agent: { adminId: 'a1', name: 'Agent', lang: 'en' } })
const product = { productId: 'p1', variantId: null, name: 'Drill bit', sku: 'DB1', price: 120, mrp: null, stockStatus: 'In Stock', stockQty: null, unit: null, imageUrl: null, url: 'https://shop.example/products/drill', score: 1 }

beforeEach(() => {
  Object.values(m).forEach(f => f.mockReset())
  m.loadMatch.mockResolvedValue(product)
  m.postMessage.mockResolvedValue({ id: 'm1' })
  region.getStoreRegion.mockResolvedValue(INDIA_REGION)
})

describe('the 24-hour window rule', () => {
  it('a WhatsApp chat is in window only until its expiry; other channels have no window', () => {
    expect(inWindow(session())).toBe(true)
    expect(inWindow(session({ wa_window_expires_at: past() }))).toBe(false)
    expect(inWindow(session({ wa_window_expires_at: null }))).toBe(false)
    expect(inWindow(session({ channel: 'web', wa_window_expires_at: null }))).toBe(true)
  })

  it('product and QR sends answer 409 window_closed once it closed', async () => {
    const closed = session({ wa_window_expires_at: past() })
    await expect(sendToChat(ctx(closed), { kind: 'product', productId: 'p1' })).rejects.toMatchObject({ status: 409, code: 'window_closed' })
    await expect(sendToChat(ctx(closed), { kind: 'upi_qr', orderId: 'o1' })).rejects.toMatchObject({ status: 409, code: 'window_closed' })
    expect(m.postMessage).not.toHaveBeenCalled()
    expect(m.startUpiPayment).not.toHaveBeenCalled()
  })

  it('sends a product inside the window with its catalog price and an entity', async () => {
    await sendToChat(ctx(session()), { kind: 'product', productId: 'p1' })
    expect(m.postMessage).toHaveBeenCalledWith(expect.objectContaining({ sender: 'admin', adminId: 'a1', text: 'Drill bit — ₹120\nhttps://shop.example/products/drill', entityType: 'product', entityId: 'p1' }))
    expect(m.joinChat).not.toHaveBeenCalled()
  })

  it("says a whole pack's price for a product sold only in packs", async () => {
    m.loadMatch.mockResolvedValue({ ...product, asked: { price: 1200, varies: false, pack: 'box' } })
    await sendToChat(ctx(session()), { kind: 'product', productId: 'p1' })
    expect(m.postMessage.mock.calls[0][0].text).toBe('Drill bit — ₹1,200 / box\nhttps://shop.example/products/drill')
  })

  it('takes the chat first when the assistant still had it', async () => {
    m.joinChat.mockResolvedValue(session())
    m.getSessionRow.mockResolvedValue(session())
    await sendToChat(ctx(session({ handler: 'ai', assigned_admin_id: null })), { kind: 'product', productId: 'p1' })
    expect(m.joinChat).toHaveBeenCalled()
  })

  it('an unknown product is a 404', async () => {
    m.loadMatch.mockResolvedValue(null)
    await expect(sendToChat(ctx(session()), { kind: 'product', productId: 'p1' })).rejects.toMatchObject({ status: 404 })
  })
})

describe('recordScopes', () => {
  it('asks for the record scope on top of the chat scope', () => {
    expect(recordScopes({ kind: 'product', productId: 'p' })).toEqual([])
    expect(recordScopes({ kind: 'document', doc: 'quotation', id: 'x' })).toEqual(['quotations:read'])
    expect(recordScopes({ kind: 'document', doc: 'invoice', id: 'x' })).toEqual(['invoices:read'])
    expect(recordScopes({ kind: 'payment_link', orderId: 'o' })).toEqual(['orders:read'])
    expect(recordScopes({ kind: 'upi_qr', orderId: 'o' })).toEqual(['orders:read', 'financial:read'])
  })
})

describe('amounts abroad', () => {
  it("prices a product in the store's own currency", async () => {
    region.getStoreRegion.mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })
    await sendToChat(ctx(session({ channel: 'web', wa_window_expires_at: null })), { kind: 'product', productId: 'p1' })
    expect(m.postMessage).toHaveBeenCalledWith(expect.objectContaining({ text: 'Drill bit — €120.00\nhttps://shop.example/products/drill' }))
  })
})

describe('the order status sent into a chat', () => {
  const shipped = {
    id: '11111111-1111-4111-8111-111111111111', order_number: '1042', total: 45, currency: 'EUR', status: 'shipped', payment_status: 'paid', user_id: 'u1',
    name: 'Erika', awb_number: '00340434', courier_name: 'DHL Paket', shipping_method: null, tracking_url: 'https://dhl.example/00340434', source: 'web',
  }
  const send = async (row: Record<string, unknown>) => {
    vi.mocked(queryOne).mockResolvedValueOnce(row as any)
    await sendToChat(ctx(session({ channel: 'web', wa_window_expires_at: null })), { kind: 'order_status', orderId: shipped.id })
    return m.postMessage.mock.calls[0][0].text
  }

  it("names the carrier and its tracking number abroad", async () => {
    region.getStoreRegion.mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })
    expect(await send(shipped)).toBe('Order #1042: Shipped\nPayment: Paid (€45.00)\nShipped with DHL Paket · Tracking number 00340434\nTrack it: https://dhl.example/00340434')
  })

  it("keeps India's shipping method and AWB", async () => {
    expect(await send({ ...shipped, currency: 'INR', courier_name: 'Delhivery', shipping_method: 'Express' })).toContain('Payment: Paid (₹45)\nShipped via Express · AWB 00340434')
  })
})
