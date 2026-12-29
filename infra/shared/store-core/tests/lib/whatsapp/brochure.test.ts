import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ products: vi.fn(), pdf: vi.fn(), store: vi.fn(), storeChatFile: vi.fn(), postMessage: vi.fn(), takeChat: vi.fn() }))
vi.mock('@/lib/queries', () => ({ getBrochureProductsByIds: m.products }))
vi.mock('@/lib/documents/brochure-pdf', () => ({ generateBrochurePDF: m.pdf, loadBrochureStore: m.store }))
vi.mock('@/lib/support/messages', () => ({ postMessage: m.postMessage }))
vi.mock('@/lib/support/inbox/files', () => ({ storeChatFile: m.storeChatFile, attachmentOf: (f: any) => ({ driveFileId: f.id, kind: 'pdf', mime: f.mime_type, name: f.name, size: 4 }) }))
vi.mock('@/lib/whatsapp/products', () => ({ takeChat: m.takeChat }))

import { sendBrochureToChat } from '@/lib/whatsapp/brochure'

const agent = { adminId: 'a1', name: 'Asha', lang: 'en' }
const session = (over: Record<string, unknown> = {}) => ({ id: 's1', channel: 'whatsapp', ticket_number: 'SUP-1', wa_window_expires_at: new Date(Date.now() + 3600_000).toISOString(), ...over }) as any

beforeEach(() => {
  vi.resetAllMocks()
  m.products.mockResolvedValue([{ id: 'p1' }, { id: 'p2' }])
  m.store.mockResolvedValue({ name: 'Shop' })
  m.pdf.mockResolvedValue(Buffer.from('%PDF'))
  m.takeChat.mockImplementation(async (s: any) => s)
  m.storeChatFile.mockResolvedValue({ id: 'f1', mime_type: 'application/pdf', name: 'brochure.pdf' })
  m.postMessage.mockResolvedValue({ id: 'm1' })
})

describe('sendBrochureToChat', () => {
  it('renders the PDF, stores it in the chat\'s private Drive folder and posts it as a document', async () => {
    const out = await sendBrochureToChat(session(), { productIds: ['p1', 'p2', 'p1'], showPrices: false, title: ' Tools ' }, agent)
    expect(m.products).toHaveBeenCalledWith(['p1', 'p2'])
    expect(m.pdf).toHaveBeenCalledWith([{ id: 'p1' }, { id: 'p2' }], { store: { name: 'Shop' }, title: 'Tools', showPrices: false })
    expect(m.storeChatFile).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }), 'a1', expect.objectContaining({ mime: 'application/pdf', name: expect.stringMatching(/^tools-\d{4}-\d{2}-\d{2}\.pdf$/) }))
    expect(m.postMessage).toHaveBeenCalledWith(expect.objectContaining({ sender: 'admin', adminId: 'a1', text: 'Tools', attachments: [expect.objectContaining({ driveFileId: 'f1', kind: 'pdf' })] }))
    expect(out).toEqual({ id: 'm1' })
  })

  it('window closed is a 409 window_closed and nothing is rendered', async () => {
    await expect(sendBrochureToChat(session({ wa_window_expires_at: null }), { productIds: ['p1'], showPrices: true }, agent)).rejects.toMatchObject({ status: 409, code: 'window_closed' })
    expect(m.pdf).not.toHaveBeenCalled()
  })

  it('needs 1..30 products and at least one still active', async () => {
    await expect(sendBrochureToChat(session(), { productIds: [], showPrices: true }, agent)).rejects.toMatchObject({ status: 400 })
    m.products.mockResolvedValue([])
    await expect(sendBrochureToChat(session(), { productIds: ['p1'], showPrices: true }, agent)).rejects.toMatchObject({ status: 404 })
    expect(m.postMessage).not.toHaveBeenCalled()
  })
})
