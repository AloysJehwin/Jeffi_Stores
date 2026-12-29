import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({
  queryOne: vi.fn(), queryMany: vi.fn(), loadMatch: vi.fn(), buildOpsContext: vi.fn(), createOfflineInvoice: vi.fn(), createQrIntent: vi.fn(),
  postMessage: vi.fn(), storeChatFile: vi.fn(), takeChat: vi.fn(), sendOrderPaidDocuments: vi.fn(), fetch: vi.fn(), getStoreRegion: vi.fn(),
}))
vi.mock('@/lib/shared/db', () => ({ queryOne: m.queryOne, queryMany: m.queryMany, query: vi.fn() }))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: m.getStoreRegion }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/catalog/site-controls', () => ({ getStoreIdentity: async () => ({ name: 'Metro Hardware' }) }))
vi.mock('@/lib/drive/files', () => ({ DriveError: class DriveError extends Error { status = 500 } }))
vi.mock('@/lib/orders/inventory-deduct', () => ({ InsufficientStockError: class InsufficientStockError extends Error {} }))
vi.mock('@/lib/orders/offline-invoice', () => ({
  OfflineInvoiceError: class OfflineInvoiceError extends Error { status = 400 },
  assignmentsOf: () => ({ batchAssignments: [], serialAssignments: [] }),
  createOfflineInvoice: m.createOfflineInvoice,
}))
vi.mock('@/lib/payments/qr-intents', () => ({ QrIntentError: class QrIntentError extends Error { status = 400 }, createQrIntent: m.createQrIntent }))
vi.mock('@/lib/admin/draft-locks', () => ({ actorOf: (a: any) => a }))
vi.mock('@/lib/support/messages', () => ({ postMessage: m.postMessage }))
vi.mock('@/lib/support/inbox/catalog', () => ({ loadMatch: m.loadMatch }))
vi.mock('@/lib/support/inbox/context', () => ({ buildOpsContext: m.buildOpsContext }))
vi.mock('@/lib/support/inbox/files', () => ({ storeChatFile: m.storeChatFile, attachmentOf: (f: any) => ({ driveFileId: f.id, kind: 'image', mime: 'image/png', name: f.name, size: 3 }) }))
vi.mock('@/lib/whatsapp/paid', () => ({ sendOrderPaidDocuments: m.sendOrderPaidDocuments }))
vi.mock('@/lib/whatsapp/documents', () => ({ takeChat: m.takeChat }))

import { createChatOrder, orderActionInfo, priceCart, qrFirstSale, reorderPreview } from '@/lib/whatsapp/orders'
import { invoiceLineSchema, priceInvoiceLines } from '@/lib/documents/invoice-line-items'

const P1 = '11111111-1111-4111-8111-111111111111'
const P2 = '22222222-2222-4222-8222-222222222222'
const OID = '33333333-3333-4333-8333-333333333333'
const agent = { adminId: 'a1', name: 'Asha', lang: 'en' }
const admin = { adminId: 'a1', role: 'admin', scopes: ['invoices:write'] } as any
const open = () => new Date(Date.now() + 3600_000).toISOString()
const session = (over: Record<string, unknown> = {}) => ({ id: 's1', channel: 'whatsapp', handler: 'human', assigned_admin_id: 'a1', ticket_number: 'SUP-1', contact_phone: '+919876543210', wa_window_expires_at: open(), ...over }) as any
const CUSTOMER = { id: 'u1', name: 'Ravi', phone: '9876543210', email: 'r@x.in', business: false, gstin: null, since: null }
const match = (id: string, over: Record<string, unknown> = {}) => ({ productId: id, variantId: null, name: `Item ${id.slice(0, 1)}`, price: 100, stockStatus: 'In Stock', ...over })

// Rows of product_units; none, unless a test sells in packs.
let units: Record<string, unknown>[] = []
const unit = (product_id: string, name: string, factor: number, over: Record<string, unknown> = {}) => ({
  product_id, variant_id: null, sub_variant_id: null, unit: name, display_label: null, factor: String(factor), dimension: 'count', is_base: false, min_qty: '1', max_qty: null, qty_step: '1', ...over,
})

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', m.fetch)
  m.buildOpsContext.mockResolvedValue({ customer: CUSTOMER, orders: [{ id: OID }] })
  m.loadMatch.mockImplementation(async (id: string) => match(id))
  m.takeChat.mockImplementation(async (s: any) => s)
  m.postMessage.mockImplementation(async (i: any) => ({ id: 'm1', text: i.text }))
  m.queryMany.mockImplementation(async (sql: string) => (sql.includes('FROM product_units') ? units : sql.includes('FROM products') ? [{ id: P1, name: 'Hammer', sku: 'H1', gst: 18, hsn_code: '8205' }, { id: P2, name: 'Nail', sku: 'N1', gst: 18, hsn_code: '7317' }] : []))
  units = []
  m.queryOne.mockResolvedValue(null)
  m.getStoreRegion.mockResolvedValue({ isIndia: true })
  m.createOfflineInvoice.mockResolvedValue({ orderId: OID, orderNumber: 'OFF-1', invoiceNumber: 'INV-1', saveAsDraft: false, insufficientItems: [], shortfalls: [], totalAmount: 300 })
})

describe('priceCart', () => {
  it('prices at the catalog, merges repeats, and names what it leaves out', async () => {
    m.loadMatch.mockImplementation(async (id: string) => (id === P1 ? match(P1, { price: 250 }) : id === P2 ? match(P2, { stockStatus: 'Out of Stock', name: 'Nail' }) : null))
    const r = await priceCart([{ productId: P1, qty: 1 }, { productId: P1, qty: 2 }, { productId: P2, qty: 1 }, { productId: 'gone', qty: 1, name: 'Old hook' }])
    expect(r.lines).toEqual([{ productId: P1, variantId: null, name: 'Item 1', qty: 3, unitPrice: 250, lineTotal: 750 }])
    expect(r.skipped).toEqual([{ name: 'Nail', reason: 'out of stock' }, { name: 'Old hook', reason: 'no longer in the catalogue' }])
    expect(r.total).toBe(750)
  })

  it('a product sold only in packs goes in as its pack, at least the least quantity', async () => {
    units = [unit(P1, 'box', 10, { is_base: true, display_label: 'Box of 10' }), unit(P2, 'pack', 4, { min_qty: '5', qty_step: '5' })]
    const r = await priceCart([{ productId: P1, qty: 2 }, { productId: P2, qty: 1 }])
    expect(r.lines).toMatchObject([
      { qty: 2, unitPrice: 1000, lineTotal: 2000, unit: { unit: 'box', display_label: 'Box of 10' } },
      { qty: 5, unitPrice: 400, lineTotal: 2000, unit: { unit: 'pack' } },
    ])
    expect(r.total).toBe(4000)
  })

  it('a product goes in by its default unit, unless another is named', async () => {
    units = [unit(P1, 'box', 10, { is_base: true }), unit(P1, 'pc', 1)]
    expect((await priceCart([{ productId: P1, qty: 2 }])).lines).toMatchObject([{ qty: 2, unitPrice: 1000, lineTotal: 2000, unit: { unit: 'box' } }])
    units = [unit(P1, 'pc', 1, { is_base: true }), unit(P1, 'box', 10)]
    const r = await priceCart([{ productId: P1, qty: 2 }, { productId: P1, qty: 1, unit: 'box' }])
    expect(r.lines).toEqual([
      { productId: P1, variantId: null, name: 'Item 1', qty: 2, unitPrice: 100, lineTotal: 200 },
      expect.objectContaining({ qty: 1, unitPrice: 1000, lineTotal: 1000 }),
    ])
  })
})

describe('reorderPreview', () => {
  it('needs a saved customer', async () => {
    m.buildOpsContext.mockResolvedValue({ customer: null, orders: [] })
    expect(await reorderPreview(session()).catch(e => e)).toMatchObject({ status: 409, message: 'Save the customer first' })
  })

  it('re-prices the last order’s lines at today’s prices and says which it left out', async () => {
    m.queryOne.mockResolvedValue({ id: 'old', order_number: '1001' })
    m.queryMany.mockImplementation(async (sql: string) => (sql.includes('FROM order_items') ? [{ product_id: P1, variant_id: null, quantity: '2', product_name: 'Hammer' }, { product_id: null, variant_id: null, quantity: '1', product_name: 'Custom job' }] : []))
    const r = await reorderPreview(session())
    expect(r.orderNumber).toBe('1001')
    expect(r.lines).toHaveLength(1)
    expect(r.lines[0]).toMatchObject({ qty: 2, unitPrice: 100, lineTotal: 200 })
    expect(r.skipped.map(s => s.name)).toEqual(['Custom job'])
  })

  it('repeats a box as a box', async () => {
    m.queryOne.mockResolvedValue({ id: 'old', order_number: '1001' })
    units = [unit(P1, 'pc', 1, { is_base: true }), unit(P1, 'box', 10)]
    m.queryMany.mockImplementation(async (sql: string) => (sql.includes('FROM order_items') ? [{ product_id: P1, variant_id: null, quantity: '2', buy_unit: 'box', product_name: 'Hammer' }] : units))
    expect((await reorderPreview(session())).lines).toMatchObject([{ qty: 2, unitPrice: 1000, lineTotal: 2000, unit: { unit: 'box' } }])
  })
})

describe('createChatOrder', () => {
  const ctx = (s = session()) => ({ session: s, admin, agent })

  it('refuses without a customer, and with something unavailable in the cart; nothing is created', async () => {
    m.buildOpsContext.mockResolvedValue({ customer: null, orders: [] })
    expect(await createChatOrder(ctx(), { items: [{ productId: P1, qty: 1 }], mode: 'unpaid' }).catch(e => e)).toMatchObject({ status: 409 })
    m.buildOpsContext.mockResolvedValue({ customer: CUSTOMER, orders: [] })
    m.loadMatch.mockResolvedValue(null)
    expect(await createChatOrder(ctx(), { items: [{ productId: P1, qty: 1, name: 'Hammer' }], mode: 'unpaid' }).catch(e => e)).toMatchObject({ status: 409 })
    expect(m.createOfflineInvoice).not.toHaveBeenCalled()
  })

  it('an unpaid order is an invoice on credit at catalog prices, dry-run first, linked to the customer, summary posted in the window', async () => {
    const r = await createChatOrder(ctx(), { items: [{ productId: P1, qty: 2 }, { productId: P2, qty: 1 }], mode: 'unpaid' })
    expect(m.createOfflineInvoice).toHaveBeenCalledTimes(2)
    expect(m.createOfflineInvoice.mock.calls[0][2]).toMatchObject({ dryRun: true })
    const data = m.createOfflineInvoice.mock.calls[1][0]
    expect(data).toMatchObject({ customerName: 'Ravi', customerPhone: '9876543210', paymentMode: 'credit' })
    expect(data.items[0]).toMatchObject({ product_id: P1, unit_price: 100, quantity: 2, hsn_code: '8205', gst_rate: 18 })
    expect(m.queryOne).toHaveBeenCalledWith(expect.stringContaining('UPDATE orders SET user_id'), ['u1', OID])
    expect(m.postMessage).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'order', entityId: OID, text: expect.stringContaining('Order #OFF-1') }))
    expect(r).toMatchObject({ orderId: OID, posted: true })
  })

  it('invoices a pack as a pack: what the preview said, with the pieces it holds', async () => {
    units = [unit(P1, 'box', 10, { is_base: true, display_label: 'Box of 10' }), unit(P2, 'sheet', 2.5, { dimension: 'area' })]
    await createChatOrder(ctx(), { items: [{ productId: P1, qty: 2 }, { productId: P2, qty: 1 }], mode: 'unpaid' })
    const { items } = m.createOfflineInvoice.mock.calls[1][0]
    expect(items).toMatchObject([
      { unit_price: 100, quantity: 2, buy_unit: 'box', sell_unit_factor: 10, sell_unit_dimension: 'count' },
      { unit_price: 250, quantity: 1, buy_unit: 'sheet', sell_unit_factor: 2.5, sell_unit_dimension: 'area' },
    ])
    const invoice = priceInvoiceLines(items.map((i: unknown) => invoiceLineSchema.parse(i)), { gstEnabled: true, orderIsIgst: false })
    expect(invoice.lines.map(l => [l.total_price, l.base_quantity])).toEqual([[2000, 20], [250, null]])
    expect(m.postMessage.mock.calls[0][0].text).toContain('Item 1 × 2 Box of 10')
  })

  it('with the window closed the order is created but nothing is posted', async () => {
    const r = await createChatOrder(ctx(session({ wa_window_expires_at: null })), { items: [{ productId: P1, qty: 1 }], mode: 'unpaid' })
    expect(r.posted).toBe(false)
    expect(m.postMessage).not.toHaveBeenCalled()
  })

  it('short stock is an error, not a draft order', async () => {
    m.createOfflineInvoice.mockResolvedValueOnce({ orderId: 'd', orderNumber: 'x', invoiceNumber: null, saveAsDraft: true, insufficientItems: ['Hammer (2 short)'], shortfalls: [], totalAmount: 0 })
    const err = await createChatOrder(ctx(), { items: [{ productId: P1, qty: 5 }], mode: 'unpaid' }).catch(e => e)
    expect(err).toMatchObject({ status: 409 })
    expect(err.message).toMatch(/Hammer \(2 short\)/)
    expect(m.createOfflineInvoice).toHaveBeenCalledTimes(1)
  })

  it("names the account's GSTIN where it is written as one; abroad its tax ID as it stands", async () => {
    for (const [isIndia, typed, named] of [[true, ' 29abcde1234f1z5 ', '29ABCDE1234F1Z5'], [true, 'Applied for', null], [false, 'DE 123456789', 'DE 123456789']] as const) {
      m.getStoreRegion.mockResolvedValue({ isIndia })
      m.buildOpsContext.mockResolvedValue({ customer: { ...CUSTOMER, business: true, gstin: typed }, orders: [] })
      await createChatOrder(ctx(), { items: [{ productId: P1, qty: 1 }], mode: 'unpaid' })
      expect(m.createOfflineInvoice.mock.lastCall![0].buyerGstin).toBe(named)
    }
  })

  it('a cash sale is paid at once and sends the invoice and receipt', async () => {
    m.sendOrderPaidDocuments.mockResolvedValue({ invoice: true, receipt: true })
    const r = await createChatOrder(ctx(), { items: [{ productId: P1, qty: 1 }], mode: 'cash' })
    expect(m.createOfflineInvoice.mock.calls[1][0].paymentMode).toBe('cash')
    expect(m.sendOrderPaidDocuments).toHaveBeenCalledWith({ session: expect.anything(), agent }, OID)
    expect(r.documents).toEqual({ invoice: true, receipt: true })
    expect(m.postMessage).not.toHaveBeenCalled()
  })
})

describe('qrFirstSale', () => {
  const ctx = (s = session()) => ({ session: s, admin, agent })
  const QR = { intentId: 'abcdef12-0000-4000-8000-000000000000', qrImageUrl: 'data:image/png;base64,AAAA', amount: 300, expiresAt: 'x' }

  it('needs the window open and creates no payment intent without it', async () => {
    expect(await qrFirstSale(ctx(session({ wa_window_expires_at: null })), { items: [{ productId: P1, qty: 1 }] }).catch(e => e)).toMatchObject({ code: 'window_closed' })
    expect(m.createQrIntent).not.toHaveBeenCalled()
  })

  it('makes a QR intent that remembers the chat, and posts the QR from the private Drive folder', async () => {
    m.createQrIntent.mockResolvedValue(QR)
    m.storeChatFile.mockResolvedValue({ id: 'f1', name: 'qr.png' })
    const r = await qrFirstSale(ctx(), { items: [{ productId: P1, qty: 3 }] })
    const arg = m.createQrIntent.mock.calls[0][0]
    expect(arg).toMatchObject({ kind: 'invoice', actor: { adminId: 'a1' } })
    expect(arg.payload).toMatchObject({ waChatId: 's1', paymentMode: 'upi_qr', customerName: 'Ravi', customerId: 'u1' })
    expect(m.storeChatFile).toHaveBeenCalledWith(expect.anything(), 'a1', expect.objectContaining({ mime: 'image/png', bytes: expect.any(Buffer) }))
    expect(m.postMessage).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'payment_intent', entityId: QR.intentId, text: expect.stringContaining('₹300') }))
    expect(r.intentId).toBe(QR.intentId)
  })
})

describe('orderActionInfo', () => {
  it('only for this customer’s orders', async () => {
    expect(await orderActionInfo(session(), '44444444-4444-4444-8444-444444444444').catch(e => e)).toMatchObject({ status: 404 })
    expect(await orderActionInfo(session(), 'nope').catch(e => e)).toMatchObject({ status: 404 })
  })

  it('returns the line ids, the AWB, a pending address request and an open return', async () => {
    m.queryOne.mockImplementation(async (sql: string) => {
      if (sql.includes('address_change_requests')) return { id: 'acr1', a: { address_line1: '12 Main Rd', city: 'Chennai', postal_code: '600001' } }
      if (sql.includes('return_requests')) return { id: 'rr1', status: 'approved', type: 'refund', rvp_awb_number: null }
      return { id: OID, order_number: '1001', status: 'return_approved', payment_status: 'paid', source: 'online', total: 500, awb_number: 'AWB1', tracking_url: null }
    })
    m.queryMany.mockResolvedValue([{ id: 'i1', product_id: P1, product_name: 'Hammer', variant_name: null, qty: 2 }])
    const o = await orderActionInfo(session(), OID)
    expect(o).toMatchObject({ number: '1001', awb: 'AWB1', items: [{ id: 'i1', name: 'Hammer', qty: 2 }], addressRequest: { id: 'acr1', text: '12 Main Rd, Chennai, 600001' }, returnRequest: { id: 'rr1', rvpAwb: null } })
  })
})
