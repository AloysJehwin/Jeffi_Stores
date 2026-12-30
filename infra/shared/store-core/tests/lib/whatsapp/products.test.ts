import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ loadMatch: vi.fn(), postMessage: vi.fn(), joinChat: vi.fn(), getSessionRow: vi.fn(), storeChatFile: vi.fn(), fetch: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(), queryMany: vi.fn(), query: vi.fn() }))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/drive/files', () => ({ DriveError: class DriveError extends Error {}, storeFile: vi.fn() }))
vi.mock('@/lib/catalog/brand', () => ({ storeBaseUrlAsync: vi.fn().mockResolvedValue('https://shop.example') }))
vi.mock('@/lib/support/sessions', () => ({ getSessionRow: m.getSessionRow }))
vi.mock('@/lib/support/messages', () => ({ postMessage: m.postMessage }))
vi.mock('@/lib/support/admin', () => ({ joinChat: m.joinChat }))
vi.mock('@/lib/support/inbox/catalog', () => ({ loadMatch: m.loadMatch }))
vi.mock('@/lib/support/inbox/files', () => ({ storeChatFile: m.storeChatFile, attachmentOf: (f: any) => ({ driveFileId: f.id, kind: 'image', mime: f.mime_type, name: f.name, size: 3 }) }))

import { sendProductsToChat, productCaption, productLink } from '@/lib/whatsapp/products'
import { InboxError } from '@/lib/support/inbox/errors'

const agent = { adminId: 'a1', name: 'Asha', lang: 'en' }
const open = () => new Date(Date.now() + 3600_000).toISOString()
const session = (over: Record<string, unknown> = {}) => ({ id: 's1', channel: 'whatsapp', handler: 'human', assigned_admin_id: 'a1', ticket_number: 'SUP-1', wa_window_expires_at: open(), ...over }) as any
const match = (over: Record<string, unknown> = {}) => ({ productId: 'p1', variantId: null, name: 'Hammer', sku: 'H1', price: 1250, mrp: null, stockStatus: 'In Stock', stockQty: null, unit: null, imageUrl: 'https://cdn.example/h.jpg', url: 'https://shop.example/products/hammer', score: 1, ...over })
const image = (ok = true) => ({ ok, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer })

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', m.fetch)
  m.fetch.mockResolvedValue(image())
  m.storeChatFile.mockResolvedValue({ id: 'f1', mime_type: 'image/jpeg', name: 'H1.jpg' })
  m.postMessage.mockImplementation(async (i: any) => ({ id: `m-${i.entityId}`, text: i.text }))
})

describe('caption', () => {
  it('is "<name> — <price>" and the storefront link tagged for the inbox', () => {
    expect(productCaption('Hammer (110 g)', '₹1,250', 'https://shop.example/products/hammer')).toBe(
      'Hammer (110 g) — ₹1,250\nhttps://shop.example/products/hammer?utm_source=whatsapp&utm_medium=chat&utm_campaign=inbox'
    )
  })

  it('keeps a query the link already has, and has no link line without a url', () => {
    expect(productLink('https://shop.example/products/h?v=2')).toBe('https://shop.example/products/h?v=2&utm_source=whatsapp&utm_medium=chat&utm_campaign=inbox')
    expect(productCaption('Hammer', '₹10', null)).toBe('Hammer — ₹10')
  })
})

describe('sendProductsToChat', () => {
  it('refuses when the 24 h window is closed (409 window_closed) and sends nothing', async () => {
    const err = await sendProductsToChat(session({ wa_window_expires_at: new Date(Date.now() - 1000).toISOString() }), [{ productId: 'p1' }], agent).catch(e => e)
    expect(err).toBeInstanceOf(InboxError)
    expect(err).toMatchObject({ status: 409, code: 'window_closed' })
    expect(m.loadMatch).not.toHaveBeenCalled()
    expect(m.postMessage).not.toHaveBeenCalled()
  })

  it('sends one message per product, in order, the image attached and the caption with the UTM link', async () => {
    m.loadMatch.mockImplementation(async (id: string) => match({ productId: id, name: `Item ${id}` }))
    const out = await sendProductsToChat(session(), [{ productId: 'p1' }, { productId: 'p2', variantId: 'v2' }], agent)
    expect(out).toHaveLength(2)
    expect(m.loadMatch).toHaveBeenNthCalledWith(2, 'p2', 'v2')
    const first = m.postMessage.mock.calls[0][0]
    expect(first).toMatchObject({ sender: 'admin', adminId: 'a1', entityType: 'product', entityId: 'p1', text: 'Item p1 — ₹1,250\nhttps://shop.example/products/hammer?utm_source=whatsapp&utm_medium=chat&utm_campaign=inbox' })
    expect(first.attachments).toEqual([{ driveFileId: 'f1', kind: 'image', mime: 'image/jpeg', name: 'H1.jpg', size: 3 }])
    expect(m.storeChatFile.mock.calls[0][2].name).toBe('H1.jpg')
    expect(m.joinChat).not.toHaveBeenCalled()
  })

  it("says what the shop asks: a whole pack's price, or where the options start, in the customer's language", async () => {
    const said = async (asked: unknown, lang: string | null) => {
      m.loadMatch.mockResolvedValue(match({ price: 23.6, asked, imageUrl: null, url: null }))
      await sendProductsToChat(session({ customer_lang: lang }), [{ productId: 'p1' }], agent)
      return m.postMessage.mock.lastCall![0].text
    }
    expect(await said({ price: 236, varies: false, pack: 'box' }, null)).toBe('Hammer — ₹236 / box')
    expect(await said({ price: 100, varies: true, pack: null }, 'en')).toBe('Hammer — From ₹100')
    expect(await said({ price: 100, varies: true, pack: null }, 'de')).toBe('Hammer — Ab ₹100')
  })

  it('sends the text alone when the image cannot be fetched (WhatsApp shows the link preview)', async () => {
    m.loadMatch.mockResolvedValue(match())
    m.fetch.mockResolvedValue(image(false))
    await sendProductsToChat(session(), [{ productId: 'p1' }], agent)
    expect(m.postMessage.mock.calls[0][0].attachments).toEqual([])
    expect(m.storeChatFile).not.toHaveBeenCalled()
  })

  it('takes the chat first when the assistant had it', async () => {
    m.loadMatch.mockResolvedValue(match({ imageUrl: null }))
    m.joinChat.mockResolvedValue(session({ handler: 'human' }))
    m.getSessionRow.mockResolvedValue(session({ assigned_admin_id: 'a1' }))
    await sendProductsToChat(session({ handler: 'ai', assigned_admin_id: null }), [{ productId: 'p1' }], agent)
    expect(m.joinChat).toHaveBeenCalledTimes(1)
    expect(m.postMessage.mock.calls[0][0].session.assigned_admin_id).toBe('a1')
  })

  it('404 before sending anything when a product is gone; 400 for an empty or oversized pick', async () => {
    m.loadMatch.mockResolvedValueOnce(match()).mockResolvedValueOnce(null)
    await expect(sendProductsToChat(session(), [{ productId: 'p1' }, { productId: 'p2' }], agent)).rejects.toMatchObject({ status: 404 })
    expect(m.postMessage).not.toHaveBeenCalled()
    await expect(sendProductsToChat(session(), [], agent)).rejects.toMatchObject({ status: 400 })
    await expect(sendProductsToChat(session(), Array.from({ length: 11 }, (_, i) => ({ productId: `p${i}` })), agent)).rejects.toMatchObject({ status: 400 })
  })
})
