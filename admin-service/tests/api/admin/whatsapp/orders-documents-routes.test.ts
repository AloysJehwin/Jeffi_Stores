import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// The sell (orders from the chat) and documents routes: gates, scopes, the confirm-before-money rules and the error shapes.
// The libs behind them have their own tests.

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn(), authenticateAnyUser: vi.fn(), authenticateBusiness: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn(), isPlatformOwner: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/support/sessions', () => ({ getSessionRow: vi.fn() }))
vi.mock('@/lib/support/http', async orig => ({ ...(await orig<typeof import('@/lib/support/http')>()), agentRef: async () => ({ adminId: 'admin-1', name: 'Asha', lang: 'en' }) }))
vi.mock('@/lib/whatsapp/orders', () => ({ priceCart: vi.fn(), reorderPreview: vi.fn(), createChatOrder: vi.fn(), qrFirstSale: vi.fn(), orderActionInfo: vi.fn() }))
vi.mock('@/lib/whatsapp/documents', () => ({
  CHAT_DOC_KINDS: ['receipt', 'packing_slip', 'einvoice', 'ewaybill', 'purchase_order'],
  CHAT_DOC_SCOPE: { receipt: 'orders:read', packing_slip: 'packing_slips:read', einvoice: 'invoices:read', ewaybill: 'orders:read', purchase_order: 'inventory:read' },
  listChatDocuments: vi.fn(),
  sendChatDocument: vi.fn(),
}))

import * as sell from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/sell/route'
import * as sellOrder from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/sell/order/route'
import * as documents from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/documents/route'

import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { getSessionRow } from '@/lib/support/sessions'
import { InboxError, windowClosed } from '@/lib/support/inbox/errors'
import { createChatOrder, orderActionInfo, priceCart, qrFirstSale, reorderPreview } from '@/lib/whatsapp/orders'
import { listChatDocuments, sendChatDocument } from '@/lib/whatsapp/documents'

const SID = '11111111-1111-4111-8111-111111111111'
const PID = '22222222-2222-4222-8222-222222222222'
const PARAMS = { params: Promise.resolve({ sessionId: SID }) }
const ITEMS = [{ productId: PID, qty: 2 }]

const req = (method: string, path: string, body?: unknown) =>
  new NextRequest(`http://localhost/api/admin/whatsapp/chats/${SID}${path}`, {
    method,
    ...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  })
const admin = (scopes: string[]) => ({ adminId: 'admin-1', email: 'a@x.in', role: 'admin', scopes })
const ALL = ['whatsapp:read', 'whatsapp:write', 'orders:read', 'invoices:write', 'invoices:read', 'packing_slips:read', 'inventory:read']
const metaChat = (over: Record<string, unknown> = {}) => ({ id: SID, status: 'open', channel: 'whatsapp', wa_provider: 'meta', ...over })

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(authenticateAdmin).mockResolvedValue(admin(ALL) as any)
  vi.mocked(hasScope).mockImplementation(((_r: string, scopes: string[], scope: string) => scopes.includes(scope)) as any)
  vi.mocked(getSessionRow).mockResolvedValue(metaChat() as any)
})

type Mod = Record<string, any>
const ROUTES: Array<[string, Mod, 'GET' | 'POST', string, unknown, string]> = [
  ['sell', sell, 'POST', '/sell', { action: 'preview', items: ITEMS }, 'whatsapp:write'],
  ['sell order', sellOrder, 'GET', '/sell/order?orderId=x', undefined, 'whatsapp:read'],
  ['documents', documents, 'GET', '/documents', undefined, 'whatsapp:read'],
  ['documents', documents, 'POST', '/documents', { doc: 'receipt', id: PID }, 'whatsapp:write'],
]

describe.each(ROUTES)('%s %s', (_l, mod, method, path, body, scope) => {
  it('401 without an admin', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await mod[method](req(method, path, body), PARAMS)).status).toBe(401)
  })
  it(`403 without ${scope}`, async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(['customers:read', 'customers:write']) as any)
    expect((await mod[method](req(method, path, body), PARAMS)).status).toBe(403)
  })
  it('404 unless the chat is on the store’s own WhatsApp number', async () => {
    for (const row of [metaChat({ channel: 'web' }), metaChat({ wa_provider: 'twilio' }), null]) {
      vi.mocked(getSessionRow).mockResolvedValue(row as any)
      expect((await mod[method](req(method, path, body), PARAMS)).status).toBe(404)
    }
  })
})

describe('sell', () => {
  it('previews a cart and the last order with orders:read only', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(['whatsapp:write', 'orders:read']) as any)
    vi.mocked(priceCart).mockResolvedValue({ lines: [], skipped: [], total: 0 })
    vi.mocked(reorderPreview).mockResolvedValue({ lines: [], skipped: [], total: 0, orderNumber: '1001' })
    expect((await sell.POST(req('POST', '/sell', { action: 'preview', items: ITEMS }), PARAMS)).status).toBe(200)
    expect(priceCart).toHaveBeenCalledWith([{ productId: PID, variantId: null, qty: 2, name: undefined }])
    expect((await sell.POST(req('POST', '/sell', { action: 'reorder_preview' }), PARAMS)).status).toBe(200)
  })

  it('creating an order needs confirm, and a cash sale also "cash received"; nothing is created before', async () => {
    const unconfirmed = await sell.POST(req('POST', '/sell', { action: 'create', items: ITEMS, mode: 'unpaid' }), PARAMS)
    expect(unconfirmed.status).toBe(400)
    const noCash = await sell.POST(req('POST', '/sell', { action: 'create', items: ITEMS, mode: 'cash', confirm: true }), PARAMS)
    expect(noCash.status).toBe(400)
    expect((await noCash.json()).error).toMatch(/cash was received/)
    const noQrConfirm = await sell.POST(req('POST', '/sell', { action: 'qr', items: ITEMS }), PARAMS)
    expect(noQrConfirm.status).toBe(400)
    expect(createChatOrder).not.toHaveBeenCalled()
    expect(qrFirstSale).not.toHaveBeenCalled()
  })

  it('creating needs invoices:write', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(['whatsapp:write', 'orders:read']) as any)
    const res = await sell.POST(req('POST', '/sell', { action: 'create', items: ITEMS, mode: 'unpaid', confirm: true }), PARAMS)
    expect(res.status).toBe(403)
    expect(createChatOrder).not.toHaveBeenCalled()
  })

  it('creates the order and the cash sale, and sends the QR', async () => {
    vi.mocked(createChatOrder).mockResolvedValue({ orderId: 'o1', orderNumber: '1', invoiceNumber: null, total: 10, posted: true })
    vi.mocked(qrFirstSale).mockResolvedValue({ intentId: 'i1', amount: 10, expiresAt: 'x', message: {} as any })
    const a = await sell.POST(req('POST', '/sell', { action: 'create', items: ITEMS, mode: 'unpaid', confirm: true }), PARAMS)
    expect(a.status).toBe(200)
    expect(createChatOrder).toHaveBeenCalledWith(expect.objectContaining({ agent: expect.objectContaining({ adminId: 'admin-1' }) }), { items: [{ productId: PID, variantId: null, qty: 2, name: undefined }], mode: 'unpaid' })
    expect((await sell.POST(req('POST', '/sell', { action: 'create', items: ITEMS, mode: 'cash', confirm: true, cashReceived: true }), PARAMS)).status).toBe(200)
    expect(vi.mocked(createChatOrder).mock.calls[1][1].mode).toBe('cash')
    expect((await sell.POST(req('POST', '/sell', { action: 'qr', items: ITEMS, confirm: true }), PARAMS)).status).toBe(200)
  })

  it('answers the lib’s errors as they are (409 window_closed, 409 save the customer) and anything else as a generic 500', async () => {
    vi.mocked(qrFirstSale).mockRejectedValueOnce(windowClosed())
    const closed = await sell.POST(req('POST', '/sell', { action: 'qr', items: ITEMS, confirm: true }), PARAMS)
    expect(closed.status).toBe(409)
    expect((await closed.json()).code).toBe('window_closed')
    vi.mocked(createChatOrder).mockRejectedValueOnce(new InboxError('Save the customer first', 409))
    expect((await sell.POST(req('POST', '/sell', { action: 'create', items: ITEMS, mode: 'unpaid', confirm: true }), PARAMS)).status).toBe(409)
    vi.mocked(createChatOrder).mockRejectedValueOnce(new Error('db down'))
    const boom = await sell.POST(req('POST', '/sell', { action: 'create', items: ITEMS, mode: 'unpaid', confirm: true }), PARAMS)
    expect(boom.status).toBe(500)
    expect((await boom.json()).error).not.toMatch(/db down/)
  })

  it('rejects a bad body (no items, a non-uuid product)', async () => {
    expect((await sell.POST(req('POST', '/sell', { action: 'preview', items: [] }), PARAMS)).status).toBe(400)
    expect((await sell.POST(req('POST', '/sell', { action: 'preview', items: [{ productId: 'nope', qty: 1 }] }), PARAMS)).status).toBe(400)
  })
})

describe('sell order', () => {
  it('needs orders:read and returns the order info', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(['whatsapp:read']) as any)
    expect((await sellOrder.GET(req('GET', `/sell/order?orderId=${PID}`), PARAMS)).status).toBe(403)
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(ALL) as any)
    vi.mocked(orderActionInfo).mockResolvedValue({ id: PID } as any)
    const res = await sellOrder.GET(req('GET', `/sell/order?orderId=${PID}`), PARAMS)
    expect(await res.json()).toEqual({ order: { id: PID } })
    expect(orderActionInfo).toHaveBeenCalledWith(expect.anything(), PID)
    vi.mocked(orderActionInfo).mockRejectedValueOnce(new InboxError('Order not found for this customer', 404))
    expect((await sellOrder.GET(req('GET', `/sell/order?orderId=${PID}`), PARAMS)).status).toBe(404)
  })
})

describe('documents', () => {
  it('lists what is available', async () => {
    vi.mocked(listChatDocuments).mockResolvedValue({ receipt: [], packing_slip: [], einvoice: [], ewaybill: [], purchase_order: [], supplier: null })
    const res = await documents.GET(req('GET', '/documents'), PARAMS)
    expect(res.status).toBe(200)
    expect(Object.keys(await res.json())).toContain('purchase_order')
  })

  it('sends a document with the record’s own scope on top of whatsapp:write', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(['whatsapp:write']) as any)
    expect((await documents.POST(req('POST', '/documents', { doc: 'purchase_order', id: PID }), PARAMS)).status).toBe(403)
    expect(sendChatDocument).not.toHaveBeenCalled()
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(ALL) as any)
    vi.mocked(sendChatDocument).mockResolvedValue({ id: 'm1' } as any)
    const res = await documents.POST(req('POST', '/documents', { doc: 'purchase_order', id: PID }), PARAMS)
    expect(await res.json()).toEqual({ message: { id: 'm1' } })
    expect(sendChatDocument).toHaveBeenCalledWith(expect.objectContaining({ agent: expect.anything() }), { doc: 'purchase_order', id: PID })
  })

  it('409 window_closed when the window is shut, 400 for an unknown document, generic 500 otherwise', async () => {
    vi.mocked(sendChatDocument).mockRejectedValueOnce(windowClosed())
    const closed = await documents.POST(req('POST', '/documents', { doc: 'receipt', id: PID }), PARAMS)
    expect(closed.status).toBe(409)
    expect((await closed.json()).code).toBe('window_closed')
    expect((await documents.POST(req('POST', '/documents', { doc: 'nope', id: PID }), PARAMS)).status).toBe(400)
    vi.mocked(sendChatDocument).mockRejectedValueOnce(new Error('boom'))
    expect((await documents.POST(req('POST', '/documents', { doc: 'receipt', id: PID }), PARAMS)).status).toBe(500)
  })
})
