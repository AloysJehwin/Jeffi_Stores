import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({
  queryOne: vi.fn(), query: vi.fn(), postMessage: vi.fn(), updateWaChat: vi.fn(), openSessionFor: vi.fn(), openContactSession: vi.fn(), openWhatsAppChat: vi.fn(),
  createSession: vi.fn(), updateSession: vi.fn(), resolveCart: vi.fn(), byRetailer: vi.fn(),
}))
vi.mock('@/lib/shared/db', () => ({ query: m.query, queryOne: m.queryOne }))
vi.mock('@/lib/shared/message-log', () => ({ logMessage: vi.fn() }))
vi.mock('@/lib/shared/activity', () => ({ logActivity: vi.fn(async () => {}) }))
vi.mock('@/lib/catalog/brand', () => ({ currentBrandNameAsync: vi.fn() }))
vi.mock('@/lib/shared/whatsapp', () => ({ sendFreeTextWhatsApp: vi.fn() }))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: vi.fn() }))
vi.mock('@/lib/messaging/meta-graph', () => ({ downloadMedia: vi.fn() }))
vi.mock('@/lib/messaging/meta-token', () => ({ reportMetaAuthError: vi.fn() }))
vi.mock('@/lib/messaging/tenant-senders', () => ({ getTenantSender: vi.fn(), updateSenderMeta: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: vi.fn(async () => 'platform') }))
vi.mock('@/lib/drive/files', () => ({ storeFile: vi.fn() }))
vi.mock('@/lib/drive/folders', () => ({ supportFolder: vi.fn() }))
vi.mock('@/lib/support/sessions', () => ({ closeSession: vi.fn(), createSession: m.createSession, openContactSession: m.openContactSession, openSessionFor: m.openSessionFor, updateSession: m.updateSession }))
vi.mock('@/lib/support/inbox/chat', () => ({ openWhatsAppChat: m.openWhatsAppChat }))
vi.mock('@/lib/support/messages', () => ({ postMessage: m.postMessage, setReactions: vi.fn(), messageIdByProviderSid: vi.fn(async () => null) }))
vi.mock('@/lib/support/translate', () => ({ settleCustomerLang: vi.fn(async (s: any) => ({ session: s, lang: 'en' })) }))
vi.mock('@/lib/whatsapp/chats', () => ({ updateWaChat: m.updateWaChat }))
vi.mock('@/lib/whatsapp/cart', () => ({ resolveCart: m.resolveCart, catalogByRetailerId: m.byRetailer }))

import { cloudMessagePayloads, cloudMessageText, handleInboundWhatsApp } from '@controller/lib/support/inbound'

beforeEach(() => {
  vi.resetAllMocks()
  m.postMessage.mockResolvedValue({ id: 'msg' })
  m.queryOne.mockResolvedValue(null)
  m.updateWaChat.mockResolvedValue(null)
})

const order = { id: 'w', from: '1', timestamp: '1', type: 'order', order: { catalog_id: 'cat1', text: 'Please pack well', product_items: [
  { product_retailer_id: 'SKU-1', quantity: 2, item_price: '50.5', currency: 'INR' },
  { product_retailer_id: 'SKU-2', quantity: '1', item_price: 10, currency: 'INR' },
] } } as any

describe('order and referred_product messages', () => {
  it('the text is the customer\'s own words, else a cart count', () => {
    expect(cloudMessageText(order)).toBe('Please pack well')
    expect(cloudMessageText({ ...order, order: { product_items: [{ product_retailer_id: 'a' }] } })).toBe('Cart: 1 item(s)')
  })
  it('an order becomes a CartPayload with the total', () => {
    const [cart] = cloudMessagePayloads(order) as any[]
    expect(cart).toMatchObject({ type: 'cart', catalogId: 'cat1', note: 'Please pack well', total: 111, currency: 'INR' })
    expect(cart.items[0]).toMatchObject({ retailerId: 'SKU-1', quantity: 2, price: 50.5, productId: null })
    expect(cart.items[1].quantity).toBe(1)
  })
  it('context.referred_product becomes a ProductRefPayload beside the text', () => {
    const p = cloudMessagePayloads({ id: 'w', from: '1', timestamp: '1', type: 'text', text: { body: 'is this in stock?' }, context: { id: 'x', referred_product: { catalog_id: 'cat1', product_retailer_id: 'SKU-9' } } } as any)
    expect(p).toEqual([{ type: 'product_ref', catalogId: 'cat1', retailerId: 'SKU-9', productId: null, variantId: null, name: null, imageUrl: null, price: null, url: null }])
  })
})

const inbound = { provider: 'meta' as const, providerSid: 'wamid.1', from: '+919876543210', to: '+919800000000', text: 'hi', media: [] }

describe('handleInboundWhatsApp (meta)', () => {
  it('resolves cart payloads before posting', async () => {
    m.openWhatsAppChat.mockResolvedValue({ id: 's1', status: 'open', wa_provider: 'meta', contact_phone: '+919876543210', wa_audience: 'customer' })
    const [cart] = cloudMessagePayloads(order)
    m.resolveCart.mockResolvedValue({ ...cart, items: [{ ...(cart as any).items[0], name: 'Hammer' }], total: 101 })
    await handleInboundWhatsApp({ ...inbound, payloads: [cart] })
    expect(m.postMessage.mock.calls[0][0].payloads[0]).toMatchObject({ type: 'cart', total: 101 })
  })

  it('reuses and reopens the latest meta chat instead of creating one', async () => {
    m.openWhatsAppChat.mockResolvedValue(null)
    m.queryOne.mockImplementation(async (sql: string) => {
      if (/FROM support_messages/.test(sql)) return null
      if (/FROM users/.test(sql)) return null
      if (/WHERE channel = 'whatsapp' AND wa_provider = 'meta'/.test(sql)) return { id: 'old', status: 'closed', wa_provider: 'meta', contact_phone: '+919876543210', wa_audience: 'customer' }
      if (/WHERE id = \$1/.test(sql)) return { id: 'old', status: 'open', wa_provider: 'meta', contact_phone: '+919876543210', wa_audience: 'customer' }
      return null
    })
    const r = await handleInboundWhatsApp(inbound)
    expect(m.updateWaChat).toHaveBeenCalledWith('old', { status: 'open' })
    expect(m.createSession).not.toHaveBeenCalled()
    expect(r?.session.id).toBe('old')
  })

  it('creates a session when the contact has none', async () => {
    m.openWhatsAppChat.mockResolvedValue(null)
    m.createSession.mockResolvedValue({ id: 'new', status: 'open', wa_provider: 'meta', contact_phone: '+919876543210', wa_audience: 'customer' })
    await handleInboundWhatsApp(inbound)
    expect(m.createSession).toHaveBeenCalled()
  })

  it('an archived chat returns to the list; a twilio one is left alone', async () => {
    m.openWhatsAppChat.mockResolvedValue({ id: 's1', status: 'open', wa_provider: 'meta', contact_phone: '+919876543210', wa_audience: 'customer', archived_at: '2026-12-01' })
    await handleInboundWhatsApp(inbound)
    expect(m.updateWaChat).toHaveBeenCalledWith('s1', { archived: false })
    m.updateWaChat.mockClear()
    m.openContactSession.mockResolvedValue({ id: 's2', status: 'open', wa_provider: 'twilio', contact_phone: '+919876543210', wa_audience: 'customer', archived_at: '2026-12-01' })
    m.updateSession.mockImplementation(async (_id: string, set: any) => ({ id: 's2', status: 'open', contact_phone: '+919876543210', wa_audience: 'customer', ...set }))
    await handleInboundWhatsApp({ ...inbound, provider: 'twilio', providerSid: 'SM1' })
    expect(m.updateWaChat).not.toHaveBeenCalled()
  })

  it('never takes a Support chat over, and STOP there is a message, not an opt-out', async () => {
    m.openContactSession.mockResolvedValue({ id: 'support', status: 'open', wa_provider: null, contact_phone: '+919876543210', wa_audience: 'customer' })
    m.openWhatsAppChat.mockResolvedValue(null)
    m.createSession.mockResolvedValue({ id: 'new', status: 'open', wa_provider: 'meta', contact_phone: '+919876543210', wa_audience: 'customer' })
    const r = await handleInboundWhatsApp({ ...inbound, text: 'STOP' })
    expect(r?.session.id).toBe('new')
    expect(m.openWhatsAppChat).toHaveBeenCalledWith('9876543210', null, true)
    expect(m.updateSession).not.toHaveBeenCalledWith('support', expect.anything())
    expect(m.query.mock.calls.some(c => /marketing_opt_out/.test(c[0]))).toBe(false)
  })
})
