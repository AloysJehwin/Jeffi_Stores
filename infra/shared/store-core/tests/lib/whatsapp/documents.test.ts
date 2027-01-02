import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({
  queryOne: vi.fn(), queryMany: vi.fn(), hasScope: vi.fn(), buildOpsContext: vi.fn(), postMessage: vi.fn(), storeChatFile: vi.fn(), joinChat: vi.fn(),
  getSessionRow: vi.fn(), loadDocument: vi.fn(), docServiceFetch: vi.fn(), buildOrderDocuments: vi.fn(), generateReceiptPDF: vi.fn(),
  getStoreRegion: vi.fn(),
}))
vi.mock('@/lib/shared/db', () => ({ queryOne: m.queryOne, queryMany: m.queryMany, query: vi.fn() }))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: m.hasScope }))
vi.mock('@/lib/drive/files', () => ({ DriveError: class DriveError extends Error { status = 500 } }))
vi.mock('@/lib/catalog/product-label', () => ({ productLabel: (i: any) => i.product_name }))
vi.mock('@/lib/documents/proxy', () => ({ docServiceFetch: m.docServiceFetch }))
vi.mock('@/lib/documents/order-documents', () => ({ buildOrderDocuments: m.buildOrderDocuments }))
vi.mock('@/lib/documents/receipt-pdf', () => ({ generateReceiptPDF: m.generateReceiptPDF }))
vi.mock('@/lib/messaging/recipient-locale', () => ({ recipientLocale: vi.fn(async () => 'en') }))
vi.mock('@/lib/support/admin', () => ({ joinChat: m.joinChat }))
vi.mock('@/lib/support/messages', () => ({ postMessage: m.postMessage }))
vi.mock('@/lib/support/sessions', () => ({ getSessionRow: m.getSessionRow }))
vi.mock('@/lib/support/inbox/context', () => ({ buildOpsContext: m.buildOpsContext }))
vi.mock('@/lib/support/inbox/documents', () => ({ loadDocument: m.loadDocument }))
vi.mock('@/lib/support/inbox/files', () => ({ storeChatFile: m.storeChatFile, attachmentOf: (f: any) => ({ driveFileId: f.id, kind: 'document', mime: 'application/pdf', name: f.name, size: 3 }) }))
vi.mock('@/lib/region/store-region-server', async importOriginal => ({ ...(await importOriginal<any>()), getStoreRegion: m.getStoreRegion }))

import { buildReceiptPdf, listChatDocuments, sendChatDocument, sendReceiptToChat } from '@/lib/whatsapp/documents'

const OID = '33333333-3333-4333-8333-333333333333'
const agent = { adminId: 'a1', name: 'Asha', lang: 'en' }
const admin = { adminId: 'a1', role: 'admin', scopes: [] } as any
const open = () => new Date(Date.now() + 3600_000).toISOString()
const session = (over: Record<string, unknown> = {}) => ({ id: 's1', channel: 'whatsapp', handler: 'human', assigned_admin_id: 'a1', ticket_number: 'SUP-1', contact_phone: '+919876543210', wa_window_expires_at: open(), ...over }) as any
const INDIA = { country: 'IN', currency: 'INR', timeZone: 'Asia/Kolkata', taxRegime: 'in_gst', fyStartMonth: 4, isIndia: true }
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
const ORDERS = [
  { id: OID, number: '1001', status: 'delivered', paymentStatus: 'paid', total: 500, due: 0, placedAt: '', items: null, invoiceNumber: 'INV-1' },
  { id: 'o2', number: '1002', status: 'pending', paymentStatus: 'pending', total: 90, due: 90, placedAt: '', items: null, invoiceNumber: null },
]

beforeEach(() => {
  vi.resetAllMocks()
  m.hasScope.mockReturnValue(true)
  m.buildOpsContext.mockResolvedValue({ orders: ORDERS })
  m.storeChatFile.mockResolvedValue({ id: 'f1', name: 'x.pdf' })
  m.postMessage.mockImplementation(async (i: any) => ({ id: 'm1', text: i.text }))
  m.queryMany.mockResolvedValue([])
  m.getStoreRegion.mockResolvedValue(INDIA)
})

describe('listChatDocuments', () => {
  it('offers a receipt only for a paid order, e-invoice / e-way bill only where they exist, a packing slip for each', async () => {
    m.queryMany.mockImplementation(async (sql: string) => (sql.includes('irn_status') ? [{ id: OID, irn_status: 'generated', eway_bill_no: '1234' }] : []))
    const r = await listChatDocuments(session(), admin)
    expect(r.receipt.map(d => d.id)).toEqual([OID])
    expect(r.packing_slip).toHaveLength(2)
    expect(r.einvoice.map(d => d.label)).toEqual(['E-invoice INV-1'])
    expect(r.ewaybill.map(d => d.label)).toEqual(['E-way bill 1234'])
    expect(r.purchase_order).toEqual([])
    expect(r.supplier).toBeNull()
  })

  it('lists a supplier chat’s purchase orders, matched by the chat’s phone, and nothing the admin cannot read', async () => {
    m.buildOpsContext.mockResolvedValue({ orders: [] })
    m.queryMany.mockImplementation(async (sql: string, p: any[]) => {
      if (sql.includes('FROM suppliers')) return p[0] === '9876543210' ? [{ id: 'sup1', name: 'Metro Traders' }] : []
      if (sql.includes('FROM purchase_orders')) return [{ id: 'po1', po_number: 'PO-7', status: 'sent', total: '1200', order_date: '' }]
      return []
    })
    const r = await listChatDocuments(session(), admin)
    expect(r.supplier).toBe('Metro Traders')
    expect(r.purchase_order).toEqual([{ id: 'po1', label: 'Purchase order PO-7', sub: '₹1,200 · sent' }])
    m.hasScope.mockImplementation((_r: string, _s: string[], scope: string) => scope !== 'inventory:read')
    expect((await listChatDocuments(session(), admin)).purchase_order).toEqual([])
  })
})

describe('sendChatDocument', () => {
  it('throws window_closed when the 24 h window is shut, before rendering anything', async () => {
    const err = await sendChatDocument({ session: session({ wa_window_expires_at: null }), admin, agent }, { doc: 'receipt', id: OID }).catch(e => e)
    expect(err).toMatchObject({ status: 409, code: 'window_closed' })
    expect(m.generateReceiptPDF).not.toHaveBeenCalled()
    expect(m.postMessage).not.toHaveBeenCalled()
  })

  it('404 for an order that is not this customer’s', async () => {
    const err = await sendChatDocument({ session: session(), admin, agent }, { doc: 'packing_slip', id: '44444444-4444-4444-8444-444444444444' }).catch(e => e)
    expect(err).toMatchObject({ status: 404 })
  })

  it('a packing slip is rendered, kept in the chat’s Drive folder and posted with the order as its entity', async () => {
    m.queryOne.mockResolvedValue({ order_number: '1001' })
    m.buildOrderDocuments.mockResolvedValue({ pdf: new Uint8Array([1, 2, 3]) })
    await sendChatDocument({ session: session(), admin, agent }, { doc: 'packing_slip', id: OID })
    expect(m.buildOrderDocuments).toHaveBeenCalledWith(expect.objectContaining({ orderIds: [OID], docs: ['packing_slip'], admin }))
    expect(m.storeChatFile).toHaveBeenCalledWith(expect.anything(), 'a1', expect.objectContaining({ mime: 'application/pdf' }))
    expect(m.storeChatFile.mock.calls.at(-1)![2].name).toMatch(/^Packing-slip_1001_[\d-]{10}\.pdf$/)
    expect(m.postMessage).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'order', entityId: OID, attachments: [expect.objectContaining({ driveFileId: 'f1' })] }))
  })

  it('an e-way bill goes as text with its number and validity; one without a bill is refused', async () => {
    m.queryOne.mockResolvedValue({ order_number: '1001', invoice_number: 'INV-1', eway_bill_no: '123456789012', eway_bill_valid_upto: '2026-12-10T12:00:00Z' })
    await sendChatDocument({ session: session(), admin, agent }, { doc: 'ewaybill', id: OID })
    const sent = m.postMessage.mock.calls[0][0]
    expect(sent.text).toMatch(/E-way bill 123456789012 for invoice INV-1, valid up to/)
    expect(sent.attachments).toBeUndefined()
    m.queryOne.mockResolvedValue({ order_number: '1001', eway_bill_no: null })
    expect(await sendChatDocument({ session: session(), admin, agent }, { doc: 'ewaybill', id: OID }).catch(e => e)).toMatchObject({ status: 422 })
  })

  it('an e-invoice needs an IRN; it is the invoice PDF under an e-invoice name', async () => {
    m.queryOne.mockResolvedValue({ order_number: '1001', irn_status: null })
    expect(await sendChatDocument({ session: session(), admin, agent }, { doc: 'einvoice', id: OID }).catch(e => e)).toMatchObject({ status: 422 })
    m.queryOne.mockResolvedValue({ order_number: '1001', irn_status: 'generated' })
    m.loadDocument.mockResolvedValue({ bytes: Buffer.from('x'), number: 'INV-1', amount: 500 })
    await sendChatDocument({ session: session(), admin, agent }, { doc: 'einvoice', id: OID })
    expect(m.storeChatFile.mock.calls.at(-1)![2].name).toMatch(/^E-Invoice_INV-1_[\d-]{10}\.pdf$/)
  })

  it('a purchase order goes only to its own supplier, rendered by document-service', async () => {
    m.queryMany.mockResolvedValue([{ id: 'sup1', name: 'Metro' }])
    m.queryOne.mockResolvedValueOnce(null)
    expect(await sendChatDocument({ session: session(), admin, agent }, { doc: 'purchase_order', id: OID }).catch(e => e)).toMatchObject({ status: 404 })
    m.queryOne.mockResolvedValueOnce({ po_number: 'PO-7', total: '1200' })
    m.docServiceFetch.mockResolvedValue({ ok: true, arrayBuffer: async () => new Uint8Array([1]).buffer })
    await sendChatDocument({ session: session(), admin, agent }, { doc: 'purchase_order', id: OID })
    expect(m.docServiceFetch).toHaveBeenCalledWith(`/admin/inventory/po/${OID}/pdf`, expect.objectContaining({ adminId: 'a1' }))
    expect(m.postMessage).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'purchase_order', text: expect.stringContaining('PO-7') }))
  })
})

describe('receipts', () => {
  const order = { id: OID, order_number: '1001', invoice_number: 'INV-1', created_at: '2026-12-01', payment_status: 'paid', total_amount: '500', paid_by: 'upi' }
  it('refuses an unpaid order', async () => {
    m.queryOne.mockResolvedValue({ ...order, payment_status: 'pending' })
    expect(await buildReceiptPdf(OID).catch(e => e)).toMatchObject({ status: 409 })
  })

  it('is rendered by the receipt PDF code and posted as a "receipt" message for the order', async () => {
    m.queryOne.mockResolvedValue(order)
    m.queryMany.mockImplementation(async (sql: string) => (sql.includes('order_items') ? [{ product_name: 'Hammer', quantity: '2', unit_price: '250', total_price: '500' }] : []))
    m.generateReceiptPDF.mockResolvedValue(Buffer.from('pdf'))
    await sendReceiptToChat({ session: session(), agent }, OID)
    expect(m.generateReceiptPDF).toHaveBeenCalledWith(expect.objectContaining({ invoice_number: 'INV-1', payment_mode: 'upi', total_amount: 500 }), [expect.objectContaining({ product_name: 'Hammer', quantity: 2 })], expect.anything())
    expect(m.postMessage).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'receipt', entityId: OID, text: 'Payment receipt INV-1 · ₹500' }))
  })

  it('in India a line saved without a rate still reads 18%, with the store region on the PDF', async () => {
    m.queryOne.mockResolvedValue(order)
    m.queryMany.mockImplementation(async (sql: string) => (sql.includes('order_items') ? [{ product_name: 'Hammer', quantity: '2', unit_price: '250', total_price: '500' }] : []))
    m.generateReceiptPDF.mockResolvedValue(Buffer.from('pdf'))
    await sendReceiptToChat({ session: session(), agent }, OID)
    const [sentOrder, sentLines, sentBusiness] = m.generateReceiptPDF.mock.calls[0]
    expect(sentOrder.currency).toBe('INR')
    expect(sentLines[0].gst_rate).toBe(18)
    expect(sentBusiness.region).toEqual(INDIA)
  })

  it('abroad it is in the order’s currency, with no 18% on a line without a rate', async () => {
    m.getStoreRegion.mockResolvedValue(GERMANY)
    m.queryOne.mockResolvedValue({ ...order, total_amount: '42.5', currency: 'EUR' })
    m.queryMany.mockImplementation(async (sql: string) => (sql.includes('order_items') ? [{ product_name: 'Hammer', quantity: '1', unit_price: '42.5', total_price: '42.5', gst_rate: null }] : []))
    m.generateReceiptPDF.mockResolvedValue(Buffer.from('pdf'))
    await sendReceiptToChat({ session: session(), agent }, OID)
    const [sentOrder, sentLines, sentBusiness] = m.generateReceiptPDF.mock.calls[0]
    expect(sentOrder).toMatchObject({ currency: 'EUR', total_amount: 42.5 })
    expect(sentLines[0].gst_rate).toBe(0)
    expect(sentBusiness.region).toEqual(GERMANY)
    expect(m.postMessage).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'receipt', text: 'Payment receipt INV-1 · €42.50' }))
  })

  it('needs the window open', async () => {
    expect(await sendReceiptToChat({ session: session({ wa_window_expires_at: null }), agent }, OID).catch(e => e)).toMatchObject({ code: 'window_closed' })
  })
})
