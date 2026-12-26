import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ queryMany: vi.fn(), aiChat: vi.fn(), aiAllowed: vi.fn(), docFetch: vi.fn(), getMessage: vi.fn(), matchItems: vi.fn(), draftQuotation: vi.fn(), sendDoc: vi.fn(), getFileRow: vi.fn(), readBytes: vi.fn(), readAttachment: vi.fn(), followUp: vi.fn(), byRetailer: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryMany: m.queryMany, queryOne: vi.fn(), query: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/support/events', () => ({ publishSupportEvent: vi.fn() }))
vi.mock('@/lib/shared/ai-client', () => ({ aiChat: m.aiChat }))
vi.mock('@/lib/shared/storefront-ai', () => ({ storefrontAiAllowed: m.aiAllowed }))
vi.mock('@/lib/documents/proxy', () => ({ docServiceFetch: m.docFetch }))
vi.mock('@/lib/support/messages', () => ({ getMessage: m.getMessage }))
vi.mock('@/lib/support/wa-ai/catalog-match', () => ({ matchItems: m.matchItems }))
vi.mock('@/lib/support/wa-ai/quote-draft', () => ({
  draftQuotation: m.draftQuotation,
  QuoteDraftError: class QuoteDraftError extends Error {
    constructor(message: string, readonly status = 400) {
      super(message)
    }
  },
}))
vi.mock('@/lib/support/inbox/send', () => ({ sendDocumentToChat: m.sendDoc }))
vi.mock('@/lib/drive/files', () => ({ getFileRow: m.getFileRow, readFileBytes: m.readBytes }))
vi.mock('@/lib/admin-agent/files', () => ({ readAttachment: m.readAttachment }))
vi.mock('@/lib/whatsapp/cart', () => ({ catalogByRetailerId: m.byRetailer }))
vi.mock('@/lib/whatsapp/thread', () => ({ threadSessionIds: async (id: string) => [id, 'older'] }))
vi.mock('@/lib/whatsapp/quote-followups', () => ({ followUpQuote: m.followUp }))

import { draftQuoteFromMessages, createQuotationFromChat, lineStatus, normaliseQuoteRead } from '@/lib/whatsapp/quote-from-chat'
import { InboxError } from '@/lib/support/inbox/errors'

const session = { id: 's1' } as any
const msg = (id: string, over: Record<string, unknown> = {}) => ({ message: { id, sessionId: 's1', sender: 'customer', text: 'anna 2 kilo nail venum', at: '2026-12-01T10:00:00Z', attachments: [], ...over } })
const cm = (score: number, id = 'p1') => ({ productId: id, variantId: null, name: id, sku: null, price: 10, mrp: null, stockStatus: 'In Stock', stockQty: null, unit: null, imageUrl: null, url: null, score })
const admin = { adminId: 'a1', role: 'admin', scopes: ['quotations:write'] }
const agent = { adminId: 'a1', name: 'Asha', lang: 'en' }

beforeEach(() => {
  vi.resetAllMocks()
  m.aiAllowed.mockResolvedValue(true)
  m.queryMany.mockResolvedValue([])
})

describe('lineStatus', () => {
  it('matched = one clear best match at 0.8 or better', () => {
    expect(lineStatus([{ score: 0.9 }])).toBe('matched')
    expect(lineStatus([{ score: 0.9 }, { score: 0.6 }])).toBe('matched')
  })
  it('ambiguous = several close, or only a weak match', () => {
    expect(lineStatus([{ score: 0.9 }, { score: 0.85 }])).toBe('ambiguous')
    expect(lineStatus([{ score: 0.79 }])).toBe('ambiguous')
  })
  it('unmatched = nothing found', () => expect(lineStatus([])).toBe('unmatched'))
})

describe('normaliseQuoteRead', () => {
  it('keeps clean lines and drops the unusable ones', () => {
    const out = normaliseQuoteRead({ summary: ' Wants nails ', lines: [{ text: '2 kilo nail', name: 'iron nail', qty: '2', unit: 'kg', specs: { size: '2 inch', x: '' } }, { qty: 3 }, { name: 'hammer', qty: -1 }] })
    expect(out).toEqual({ summary: 'Wants nails', lines: [
      { text: '2 kilo nail', name: 'iron nail', qty: 2, unit: 'kg', specs: { size: '2 inch' } },
      { text: 'hammer', name: 'hammer', qty: null, unit: null, specs: {} },
    ] })
    expect(normaliseQuoteRead(null)).toBeNull()
  })
})

describe('draftQuoteFromMessages', () => {
  const ai = (lines: unknown[], summary = 'Nails and a hammer') => m.aiChat.mockResolvedValue({ content: JSON.stringify({ summary, lines }) })

  it('reads the selected messages (text, transcript, image text), matches the lines and flags each', async () => {
    m.getMessage.mockImplementation(async (id: string) => (id === 'm1' ? msg('m1') : msg('m2', { text: '', attachments: [{ transcript: 'hammer 110 gram' }] })))
    m.queryMany.mockResolvedValue([{ message_id: 'm1', image_text: 'handwritten: 5 pcs saw', transcript: null }])
    ai([{ text: '2 kilo nail', name: 'nail', qty: 2, unit: 'kg' }, { text: 'hammer', name: 'hammer', qty: 1 }, { text: 'saw', name: 'saw', qty: 5 }, { text: 'zzz', name: 'zzz' }])
    m.matchItems.mockImplementation(async (items: any[]) => [[cm(0.95)], [cm(0.9, 'h1'), cm(0.88, 'h2')], [cm(0.5, 's1')], []].map((matches, i) => ({ ...items[i], matches })))
    const out = await draftQuoteFromMessages(session, ['m1', 'm2', 'm1'])
    expect(m.aiChat).toHaveBeenCalledTimes(1)
    expect(m.aiChat.mock.calls[0][0]).toMatchObject({ feature: 'wa_inbox_quote', jsonMode: true })
    const prompt = m.aiChat.mock.calls[0][0].messages[1].content
    expect(prompt).toContain('anna 2 kilo nail venum')
    expect(prompt).toContain('Voice note, transcribed: hammer 110 gram')
    expect(prompt).toContain('handwritten: 5 pcs saw')
    expect(out.summary).toBe('Nails and a hammer')
    expect(out.lines.map(l => [l.key, l.status, l.pick])).toEqual([
      ['l0', 'matched', { productId: 'p1', variantId: null }],
      ['l1', 'ambiguous', null],
      ['l2', 'ambiguous', null],
      ['l3', 'unmatched', null],
    ])
    expect(out.lines[0]).toMatchObject({ text: '2 kilo nail', name: 'nail', qty: 2, unit: 'kg' })
  })

  it('writes nothing: no database writes, no quotation', async () => {
    m.getMessage.mockResolvedValue(msg('m1'))
    ai([{ text: 'a', name: 'a' }])
    m.matchItems.mockImplementation(async (items: any[]) => items.map(i => ({ ...i, matches: [] })))
    await draftQuoteFromMessages(session, ['m1'])
    expect(m.draftQuotation).not.toHaveBeenCalled()
    expect(m.docFetch).not.toHaveBeenCalled()
  })

  it('only reads messages of this chat; none left is a 400, no words at all a 422', async () => {
    m.getMessage.mockResolvedValue(msg('m1', { sessionId: 'other' }))
    await expect(draftQuoteFromMessages(session, ['m1'])).rejects.toMatchObject({ status: 400 })
    m.getMessage.mockResolvedValue(msg('m1', { text: '' }))
    await expect(draftQuoteFromMessages(session, ['m1'])).rejects.toMatchObject({ status: 422 })
    expect(m.aiChat).not.toHaveBeenCalled()
  })

  it('refuses without the AI plan and reports a used-up wallet as 402', async () => {
    m.getMessage.mockResolvedValue(msg('m1'))
    m.aiAllowed.mockResolvedValue(false)
    await expect(draftQuoteFromMessages(session, ['m1'])).rejects.toMatchObject({ status: 403 })
    m.aiAllowed.mockResolvedValue(true)
    m.aiChat.mockRejectedValue(Object.assign(new Error('x'), { name: 'AiWalletError' }))
    await expect(draftQuoteFromMessages(session, ['m1'])).rejects.toMatchObject({ status: 402 })
  })

  it('an unreadable model answer is a 502', async () => {
    m.getMessage.mockResolvedValue(msg('m1'))
    m.aiChat.mockResolvedValue({ content: 'sorry, no' })
    await expect(draftQuoteFromMessages(session, ['m1'])).rejects.toBeInstanceOf(InboxError)
  })
})

describe('draftQuoteFromMessages: photos, PDFs and sheets', () => {
  const att = (id: string, name: string, kind: string, mime: string) => ({ id, name, kind, mime, size: 1000, transcript: null })
  const ai = (lines: unknown[]) => m.aiChat.mockResolvedValue({ content: JSON.stringify({ summary: 'List', lines }) })
  beforeEach(() => {
    m.matchItems.mockImplementation(async (items: any[]) => items.map(i => ({ ...i, matches: [cm(0.95)] })))
    m.getFileRow.mockResolvedValue({ id: 'd1' })
    m.readBytes.mockResolvedValue(Buffer.from('x'))
  })

  it('reads the files with the admin agent\'s reader (purpose quotation) and tags each line with its file', async () => {
    m.getMessage.mockResolvedValue(msg('m1', { text: '', attachments: [att('a1', 'list.pdf', 'pdf', 'application/pdf'), att('a2', 'rates.xlsx', 'doc', 'application/vnd.ms-excel')] }))
    m.queryMany.mockImplementation(async (sql: string) => (sql.includes('support_message_attachments') ? [{ id: 'a1', drive_file_id: 'd1' }, { id: 'a2', drive_file_id: 'd2' }] : []))
    m.readAttachment.mockResolvedValueOnce({ ok: true, text: '10 pcs hammer' }).mockResolvedValueOnce({ ok: true, text: '5 kg nail' })
    ai([{ text: '10 pcs hammer', name: 'hammer', qty: 10, src: 1 }, { text: '5 kg nail', name: 'nail', qty: 5, src: 2 }, { text: 'saw', name: 'saw', src: 0 }])
    const out = await draftQuoteFromMessages(session, ['m1'])
    expect(m.readAttachment).toHaveBeenCalledWith(Buffer.from('x'), 'application/pdf', 'quotation')
    const call = m.aiChat.mock.calls[0][0]
    expect(call.messages[0].content).toContain('numbered sources')
    expect(call.messages[1].content).toContain('[Source 1: file "list.pdf"]\n10 pcs hammer')
    expect(call.messages[1].content).toContain('[Source 2: file "rates.xlsx"]\n5 kg nail')
    expect(out.lines.map(l => l.source)).toEqual(['list.pdf', 'rates.xlsx', null])
    expect(out.files).toEqual([{ name: 'list.pdf', ok: true }, { name: 'rates.xlsx', ok: true }])
  })

  it('a photo already read for the chat reuses that reading instead of reading it again', async () => {
    m.getMessage.mockResolvedValue(msg('m1', { text: '', attachments: [att('a1', 'photo.jpg', 'image', 'image/jpeg')] }))
    m.queryMany.mockImplementation(async (sql: string) => (sql.includes('support_ai_insights') ? [{ message_id: 'm1', image_text: 'handwritten: 3 saw', transcript: null }] : [{ id: 'a1', drive_file_id: 'd1' }]))
    ai([{ text: '3 saw', name: 'saw', qty: 3, src: 1 }])
    const out = await draftQuoteFromMessages(session, ['m1'])
    expect(m.readAttachment).not.toHaveBeenCalled()
    expect(m.aiChat.mock.calls[0][0].messages[1].content).toContain('handwritten: 3 saw')
    expect(m.aiChat.mock.calls[0][0].messages[1].content.match(/handwritten/g)).toHaveLength(1)
    expect(out.lines[0].source).toBe('photo.jpg')
  })

  it('an unreadable file is reported; with nothing else to read it is a 422, with the AI not called', async () => {
    m.getMessage.mockResolvedValue(msg('m1', { text: '', attachments: [att('a1', 'blurry.jpg', 'image', 'image/jpeg')] }))
    m.queryMany.mockImplementation(async (sql: string) => (sql.includes('support_message_attachments') ? [{ id: 'a1', drive_file_id: 'd1' }] : []))
    m.readAttachment.mockResolvedValue({ ok: false, reason: 'The file has no readable text' })
    await expect(draftQuoteFromMessages(session, ['m1'])).rejects.toMatchObject({ status: 422, message: expect.stringContaining('no readable text') })
    expect(m.aiChat).not.toHaveBeenCalled()
  })

  it('audio and video attachments are not read as files', async () => {
    m.getMessage.mockResolvedValue(msg('m1', { attachments: [att('a1', 'v.ogg', 'audio', 'audio/ogg'), att('a2', 'c.mp4', 'video', 'video/mp4')] }))
    ai([{ text: 'a', name: 'a' }])
    await draftQuoteFromMessages(session, ['m1'])
    expect(m.readAttachment).not.toHaveBeenCalled()
  })
})

describe('createQuotationFromChat', () => {
  const items = [{ productId: 'p1', variantId: null, qty: 2 }]
  beforeEach(() => m.draftQuotation.mockResolvedValue({ quotationId: 'q1', number: 'QT-1', editUrl: '/admin/quotations/q1' }))

  it('creates at catalog rates, finalises through the editor\'s PATCH and, with send, puts the PDF in the chat', async () => {
    m.docFetch.mockResolvedValue({ ok: true })
    m.sendDoc.mockResolvedValue({ id: 'msg1' })
    const out = await createQuotationFromChat(session, admin, { items, notes: ' thanks ', send: true }, agent)
    expect(m.draftQuotation).toHaveBeenCalledWith({ session, admin: { adminId: 'a1', role: 'admin', scopes: ['quotations:write'] }, items })
    expect(m.docFetch).toHaveBeenCalledWith('/admin/quotations/q1', expect.objectContaining({ adminId: 'a1' }), { method: 'PATCH', body: { status: 'final', notes: 'thanks' } })
    expect(m.sendDoc).toHaveBeenCalledWith({ session, admin, agent }, { doc: 'quotation', id: 'q1' })
    expect(out).toEqual({ quotationId: 'q1', number: 'QT-1', editUrl: '/admin/quotations/q1', message: { id: 'msg1' } })
    expect(m.followUp).toHaveBeenCalledWith(session, { quotationId: 'q1', number: 'QT-1' })
  })

  it('without send there is no message and nothing is sent', async () => {
    m.docFetch.mockResolvedValue({ ok: true })
    const out = await createQuotationFromChat(session, admin, { items, send: false }, agent)
    expect(m.docFetch.mock.calls[0][2].body).toEqual({ status: 'final' })
    expect(out.message).toBeUndefined()
    expect(m.sendDoc).not.toHaveBeenCalled()
    expect(m.followUp).not.toHaveBeenCalled()
  })

  it('a failed finalise says the draft exists and does not send', async () => {
    m.docFetch.mockResolvedValue({ ok: false, status: 423, json: async () => ({ error: 'being edited by Bala' }) })
    await expect(createQuotationFromChat(session, admin, { items, send: true }, agent)).rejects.toMatchObject({ status: 423, message: expect.stringContaining('QT-1 was created as a draft') })
    expect(m.sendDoc).not.toHaveBeenCalled()
  })

  it('a failed send keeps the status and code and says the quotation was created', async () => {
    m.docFetch.mockResolvedValue({ ok: true })
    m.sendDoc.mockRejectedValue(new InboxError('The 24-hour window is closed.', 409, 'window_closed'))
    await expect(createQuotationFromChat(session, admin, { items, send: true }, agent)).rejects.toMatchObject({ status: 409, code: 'window_closed', message: expect.stringContaining('QT-1 was created') })
    expect(m.followUp).not.toHaveBeenCalled()
  })
})

describe('draftQuoteFromMessages with a cart', () => {
  const cart = { type: 'cart', catalogId: 'c', note: null, total: 30, currency: 'INR', items: [
    { retailerId: 'SKU-1', quantity: 3, price: 10, currency: 'INR', productId: 'p1', variantId: null, name: 'Nail', sku: 'SKU-1', imageUrl: null },
    { retailerId: 'GONE', quantity: 1, price: null, currency: null, productId: null, variantId: null, name: null, sku: null, imageUrl: null },
  ] }
  const known = { ...cm(1, 'p1'), variantId: 'v1', unit: 'kg', name: 'Nail 1 kg' }

  it('builds lines from the cart without the AI', async () => {
    m.getMessage.mockResolvedValue(msg('c1', { text: 'Cart: 2 item(s)', payloads: [cart] }))
    m.byRetailer.mockResolvedValue(new Map([['SKU-1', known]]))
    const out = await draftQuoteFromMessages(session, ['c1'])
    expect(m.aiChat).not.toHaveBeenCalled()
    expect(m.aiAllowed).not.toHaveBeenCalled()
    expect(out.lines).toHaveLength(2)
    expect(out.lines[0]).toMatchObject({ key: 'c0', status: 'matched', qty: 3, unit: 'kg', pick: { productId: 'p1', variantId: 'v1' }, matches: [known] })
    expect(out.lines[1]).toMatchObject({ status: 'unmatched', pick: null, matches: [], name: 'GONE' })
  })

  it('quotes as many as the price in the catalog was for', async () => {
    m.getMessage.mockResolvedValue(msg('c1', { text: 'Cart: 2 item(s)', payloads: [cart] }))
    m.byRetailer.mockResolvedValue(new Map([['SKU-1', { ...known, each: 5 }]]))
    expect((await draftQuoteFromMessages(session, ['c1'])).lines[0].qty).toBe(15)
  })

  it('runs the AI on the other text and appends the cart lines', async () => {
    m.getMessage.mockImplementation(async (id: string) => (id === 'c1' ? msg('c1', { text: 'Cart: 2 item(s)', payloads: [cart] }) : msg('m2')))
    m.byRetailer.mockResolvedValue(new Map([['SKU-1', known]]))
    m.aiChat.mockResolvedValue({ content: JSON.stringify({ summary: 'Nails', lines: [{ text: 'hammer', name: 'hammer', qty: 1 }] }) })
    m.matchItems.mockImplementation(async (items: any[]) => items.map(i => ({ ...i, matches: [cm(0.95, 'h1')] })))
    const out = await draftQuoteFromMessages(session, ['c1', 'm2'])
    expect(m.aiChat.mock.calls[0][0].messages[1].content).not.toContain('Cart:')
    expect(out.lines.map(l => l.key)).toEqual(['l0', 'c0', 'c1'])
  })
})
