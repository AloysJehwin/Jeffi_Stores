import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ queryOne: vi.fn(), getSessionRow: vi.fn(), sendDocumentToChat: vi.fn(), sendReceiptToChat: vi.fn(), notify: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: m.queryOne, queryMany: vi.fn(), query: vi.fn() }))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: vi.fn() }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: m.notify }))
vi.mock('@/lib/support/sessions', () => ({ getSessionRow: m.getSessionRow }))
vi.mock('@/lib/support/inbox/send', () => ({ sendDocumentToChat: m.sendDocumentToChat }))
vi.mock('@/lib/whatsapp/documents', () => ({ sendReceiptToChat: m.sendReceiptToChat }))

import { afterOrderPaid, sendOrderPaidDocuments } from '@/lib/whatsapp/paid'

const OID = '33333333-3333-4333-8333-333333333333'
const open = () => new Date(Date.now() + 3600_000).toISOString()
const chat = (over: Record<string, unknown> = {}) => ({ id: 's1', channel: 'whatsapp', wa_provider: 'meta', assigned_admin_id: 'a1', wa_window_expires_at: open(), ...over }) as any

// Rows by what the query asks for; flip the flags per test.
let linked = true
let receiptSent = false
beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  linked = true
  receiptSent = false
  m.queryOne.mockImplementation(async (sql: string) => {
    if (sql.includes('FROM support_sessions')) return linked ? { id: 's1' } : null
    if (sql.includes("entity_type = 'receipt'")) return receiptSent ? { '?column?': 1 } : null
    if (sql.includes('invoice_number IS NOT NULL')) return { '?column?': 1 }
    if (sql.includes('FROM orders WHERE id')) return { order_number: '1001', total: 500 }
    if (sql.includes('FROM admins')) return { name: 'Asha', support_language: 'en' }
    return null
  })
  m.getSessionRow.mockResolvedValue(chat())
  m.sendDocumentToChat.mockResolvedValue({ id: 'm1' })
  m.sendReceiptToChat.mockResolvedValue({ id: 'm2' })
})

describe('afterOrderPaid', () => {
  it('does nothing for an order that is not linked to a WhatsApp chat', async () => {
    linked = false
    await afterOrderPaid(OID)
    expect(m.sendDocumentToChat).not.toHaveBeenCalled()
    expect(m.notify).not.toHaveBeenCalled()
  })

  it('sends the invoice and the receipt into the chat and rings the bell for the assigned staff', async () => {
    await afterOrderPaid(OID)
    expect(m.sendDocumentToChat).toHaveBeenCalledWith(expect.objectContaining({ agent: { adminId: 'a1', name: 'Asha', lang: 'en' } }), { doc: 'invoice', id: OID })
    expect(m.sendReceiptToChat).toHaveBeenCalledWith(expect.anything(), OID)
    expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({ title: 'Payment received in chat', recipientAdminId: 'a1', entityType: 'order', entityId: OID, message: expect.stringContaining('Invoice and receipt sent') }))
  })

  it('sends once: a receipt already in the chat ends it', async () => {
    receiptSent = true
    await afterOrderPaid(OID)
    expect(m.sendDocumentToChat).not.toHaveBeenCalled()
    expect(m.sendReceiptToChat).not.toHaveBeenCalled()
    expect(m.notify).not.toHaveBeenCalled()
  })

  it('an unassigned chat rings the bell for everyone who may read it', async () => {
    m.getSessionRow.mockResolvedValue(chat({ assigned_admin_id: null }))
    await afterOrderPaid(OID)
    expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({ recipientAdminId: null, scope: 'whatsapp:read' }))
  })

  it('with the window closed the receipt is skipped, the invoice still goes', async () => {
    m.getSessionRow.mockResolvedValue(chat({ wa_window_expires_at: null }))
    await afterOrderPaid(OID)
    expect(m.sendDocumentToChat).toHaveBeenCalled()
    expect(m.sendReceiptToChat).not.toHaveBeenCalled()
    expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('Invoice sent; no receipt') }))
  })

  it('never throws: a failing send is reported in the bell, a failing database is swallowed', async () => {
    m.sendDocumentToChat.mockRejectedValue(new Error('template not approved'))
    m.sendReceiptToChat.mockRejectedValue(new Error('drive down'))
    await expect(afterOrderPaid(OID)).resolves.toBeUndefined()
    expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('Nothing could be sent') }))
    m.queryOne.mockRejectedValue(new Error('db down'))
    await expect(afterOrderPaid(OID)).resolves.toBeUndefined()
  })
})

describe('sendOrderPaidDocuments', () => {
  it('reports which documents reached the chat', async () => {
    const r = await sendOrderPaidDocuments({ session: chat(), agent: { adminId: 'a1', name: 'Asha', lang: 'en' } }, OID)
    expect(r).toEqual({ invoice: true, receipt: true })
  })
})
