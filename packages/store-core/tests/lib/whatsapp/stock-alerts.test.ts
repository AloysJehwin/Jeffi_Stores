import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ query: vi.fn(), queryMany: vi.fn(), queryOne: vi.fn(), postMessage: vi.fn(), getMessage: vi.fn(), sendWa: vi.fn(), restock: vi.fn(), mail: vi.fn(), findUser: vi.fn(), chatPhone: vi.fn(), locale: vi.fn(), overlay: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: m.query, queryMany: m.queryMany, queryOne: m.queryOne }))
vi.mock('@/lib/queries/shared', () => ({ PRODUCT_IN_STOCK_SQL: '(p.stock_status IS DISTINCT FROM \'Out of Stock\')', askedSql: () => 'NULL' }))
vi.mock('@/lib/catalog/brand', () => ({ storeBaseUrlAsync: async () => 'https://shop.example', currentBrandNameAsync: async () => 'Acme' }))
vi.mock('@/lib/shared/whatsapp', () => ({ normalizeWhatsAppPhone: (p: string | null) => (p ? `+91${p.replace(/\D/g, '').slice(-10)}` : null), sendBackInStockWhatsApp: m.sendWa }))
vi.mock('@/lib/shared/automation-emails', () => ({ sendRestockEmail: m.restock }))
vi.mock('@/lib/shared/mail-audit', () => ({ sendAuditedMail: m.mail }))
vi.mock('@/lib/support/messages', () => ({ postMessage: m.postMessage, getMessage: m.getMessage }))
vi.mock('@/lib/support/inbox/common', () => ({ chatPhone: m.chatPhone }))
vi.mock('@/lib/support/inbox/context', () => ({ findUserByPhone: m.findUser }))
vi.mock('@/lib/messaging/recipient-locale', () => ({ recipientLocale: m.locale }))
vi.mock('@/lib/messaging/content', () => ({ oneForRecipient: m.overlay }))
vi.mock('@/lib/whatsapp/products', () => ({ productLink: (u: string) => `${u}?utm_source=whatsapp&utm_medium=chat&utm_campaign=inbox` }))

import { registerBackInStock, sweepBackInStock, withStock, pendingBackInStock } from '@/lib/whatsapp/stock-alerts'

const P1 = '11111111-1111-4111-8111-111111111111'
const V1 = '22222222-2222-4222-8222-222222222222'
const session = { id: 's1', user_id: null, contact_phone: '+919876543210', contact_email: null } as any
const claimed = (over: Record<string, unknown> = {}) => ({ id: 'n1', product_id: P1, variant_id: null, email: null, phone: '+919876543210', session_id: 's1', ...over })

beforeEach(() => {
  vi.resetAllMocks()
  m.chatPhone.mockResolvedValue('+919876543210')
  m.postMessage.mockResolvedValue({ id: 'msg1' })
  m.getMessage.mockResolvedValue({ message: { status: 'sent' } })
  m.sendWa.mockResolvedValue(true)
  m.locale.mockResolvedValue('en')
  m.overlay.mockImplementation(async (row: unknown) => row)
})

describe('withStock', () => {
  it('adds each product\'s stock state and its active variants', async () => {
    m.queryMany
      .mockResolvedValueOnce([{ id: P1, in_stock: false }])
      .mockResolvedValueOnce([{ id: V1, product_id: P1, variant_name: '2 in', sku: 'S2', price: 95, asked: { price: 950, pack: 'box', varies: false }, in_stock: true }])
    const out = await withStock([{ productId: P1, variantId: null, name: 'Hook', stockStatus: 'Out of Stock' } as any])
    expect(out[0]).toMatchObject({ inStock: false, variants: [{ variantId: V1, name: '2 in', price: 95, asked: { price: 950, pack: 'box' }, inStock: true }] })
    expect(await withStock([])).toEqual([])
  })
})

describe('registerBackInStock', () => {
  it('registers the phone with the source, chat and the known customer\'s email', async () => {
    m.queryOne.mockResolvedValueOnce({ email: 'Asha@Example.com' }).mockResolvedValueOnce({ in_stock: false })
    m.findUser.mockResolvedValue('u1')
    const out = await registerBackInStock(session, [{ productId: P1 }])
    expect(out).toEqual({ registered: [{ productId: P1, variantId: null }], email: true })
    const [sql, params] = m.query.mock.calls[0]
    expect(sql).toContain("'whatsapp'")
    expect(sql).toContain('ON CONFLICT (product_id, phone) WHERE phone IS NOT NULL')
    expect(params).toEqual([P1, null, 'asha@example.com', '+919876543210', 's1'])
  })

  it('phone only when the chat has no matched account', async () => {
    m.findUser.mockResolvedValue(null)
    m.queryOne.mockResolvedValueOnce({ in_stock: false })
    const out = await registerBackInStock(session, [{ productId: P1, variantId: V1 }])
    expect(out.email).toBe(false)
    expect(m.query.mock.calls[0][1]).toEqual([P1, V1, null, '+919876543210', 's1'])
  })

  it('refuses an item that is in stock, one that is gone, and a chat with no phone', async () => {
    m.findUser.mockResolvedValue(null)
    m.queryOne.mockResolvedValueOnce({ in_stock: true })
    await expect(registerBackInStock(session, [{ productId: P1 }])).rejects.toMatchObject({ status: 409 })
    m.queryOne.mockResolvedValueOnce(null)
    await expect(registerBackInStock(session, [{ productId: P1 }])).rejects.toMatchObject({ status: 404 })
    m.chatPhone.mockResolvedValue(null)
    await expect(registerBackInStock(session, [{ productId: P1 }])).rejects.toMatchObject({ status: 422 })
    expect(m.query).not.toHaveBeenCalled()
  })

  it('lists what the chat is waiting for', async () => {
    m.queryMany.mockResolvedValue([{ product_id: P1, variant_id: null }])
    expect(await pendingBackInStock('s1')).toEqual([{ productId: P1, variantId: null }])
  })
})

describe('sweepBackInStock', () => {
  const rows = (c: unknown[]) => {
    m.queryMany.mockResolvedValueOnce(c).mockResolvedValueOnce([{ id: P1, name: 'Brass Hook', slug: 'brass-hook' }]).mockResolvedValueOnce([{ id: V1, variant_name: '2 in' }])
  }

  it('does nothing when nothing is back', async () => {
    m.queryMany.mockResolvedValueOnce([])
    expect(await sweepBackInStock()).toEqual({ claimed: 0, sent: 0, released: 0 })
    expect(m.sendWa).not.toHaveBeenCalled()
  })

  it('claims the rows first (notified = true, SKIP LOCKED, capped) so a second sweep cannot double-notify', async () => {
    m.queryMany.mockResolvedValueOnce([])
    await sweepBackInStock()
    const [sql, params] = m.queryMany.mock.calls[0]
    expect(sql).toContain('SET notified = true, notified_at = now()')
    expect(sql).toContain('FOR UPDATE OF b SKIP LOCKED')
    expect(sql).toContain('b.notified = false')
    expect(params).toEqual([25])
  })

  it('an open meta chat gets a free-text message with the product link, not a template', async () => {
    rows([claimed()])
    m.queryOne.mockResolvedValueOnce({ id: 's1', channel: 'whatsapp', wa_provider: 'meta' })
    const out = await sweepBackInStock()
    expect(m.postMessage).toHaveBeenCalledWith(expect.objectContaining({ sender: 'admin', text: expect.stringContaining('https://shop.example/products/brass-hook?utm_source=whatsapp') }))
    expect(m.sendWa).not.toHaveBeenCalled()
    expect(out).toEqual({ claimed: 1, sent: 1, released: 0 })
    expect(m.query).not.toHaveBeenCalled()
  })

  it('no open window: the approved restock template; a variant is named', async () => {
    rows([claimed({ variant_id: V1 })])
    m.queryOne.mockResolvedValueOnce(null)
    await sweepBackInStock()
    expect(m.sendWa).toHaveBeenCalledWith({ phone: '+919876543210', product: 'Brass Hook (2 in)', entity: { entityType: 'product', entityId: P1 } })
    expect(m.postMessage).not.toHaveBeenCalled()
  })

  it('a customer who reads Hindi: the English name for the approved template, theirs for the Hindi one', async () => {
    rows([claimed({ variant_id: V1 })])
    m.queryOne.mockResolvedValueOnce(null)
    m.locale.mockResolvedValue('hi')
    m.overlay.mockImplementation(async (row: any, locale: string) => (locale === 'hi' ? { ...row, name: 'पीतल का हुक' } : row))
    await sweepBackInStock()
    expect(m.sendWa).toHaveBeenCalledWith({ phone: '+919876543210', product: 'Brass Hook (2 in)', localized: 'पीतल का हुक (2 in)', entity: { entityType: 'product', entityId: P1 } })
  })

  it('releases only the rows nothing could be sent for (switch off, failed delivery)', async () => {
    rows([claimed({ id: 'n1' }), claimed({ id: 'n2' })])
    m.queryOne.mockResolvedValueOnce({ id: 's1' }).mockResolvedValueOnce(null)
    m.getMessage.mockResolvedValueOnce({ message: { status: 'failed' } })
    m.sendWa.mockResolvedValue(false)
    const out = await sweepBackInStock()
    expect(out).toEqual({ claimed: 2, sent: 0, released: 2 })
    expect(m.query).toHaveBeenCalledWith(expect.stringContaining('SET notified = false WHERE'), [['n1', 'n2']])
  })

  it('email: the restock campaign for a known account, else a plain mail with the store name, never "Jeffi"', async () => {
    rows([claimed({ id: 'n1', phone: null, email: 'a@x.in' }), claimed({ id: 'n2', phone: null, email: 'b@x.in' })])
    m.queryOne.mockResolvedValueOnce({ id: 'u1' }).mockResolvedValueOnce(null)
    m.restock.mockResolvedValue({ ok: true })
    const out = await sweepBackInStock()
    expect(m.restock).toHaveBeenCalledWith('u1', { id: P1, name: 'Brass Hook', slug: 'brass-hook' })
    expect(m.mail).toHaveBeenCalledTimes(1)
    const mail = m.mail.mock.calls[0][0]
    expect(mail).toMatchObject({ to: 'b@x.in', subject: 'Brass Hook is back in stock' })
    expect(mail.html).toContain('Acme')
    expect(JSON.stringify(mail)).not.toMatch(/jeffi/i)
    expect(out).toEqual({ claimed: 2, sent: 2, released: 0 })
  })

  it('a declined campaign mail falls back to the plain mail; either channel sent marks the row notified', async () => {
    rows([claimed({ phone: '+919876543210', email: 'a@x.in' })])
    m.queryOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'u1' })
    m.sendWa.mockResolvedValue(false)
    m.restock.mockResolvedValue({ ok: false, reason: 'already_sent' })
    const out = await sweepBackInStock()
    expect(m.mail).toHaveBeenCalled()
    expect(out.sent).toBe(1)
    expect(m.query).not.toHaveBeenCalled()
  })
})
