// Mails in the recipient's language: the customer's own, and one send per language for a staff list.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ send: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), store: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: m.queryOne, queryMany: m.queryMany, query: vi.fn() }))
vi.mock('@/lib/i18n/store-locales', () => ({ getStoreLocales: m.store }))
vi.mock('@/lib/catalog/brand', () => ({ storeBaseUrlAsync: async () => 'https://acme.example' }))
vi.mock('@/lib/shared/customer-links', () => ({
  orderUrlById: async (id: string) => `https://acme.example/account/orders/${id}`,
}))
vi.mock('@/lib/email/shared', async () => {
  const { mailShell, escapeHtml } = await import('@jeffi/mail-shell')
  return {
    mailShell,
    escapeHtml,
    sendAuditedMail: m.send,
    customerMailFromAsync: async () => 'shop@acme.example',
    currentBrandNameAsync: async () => 'Acme',
    storeContactLine: async () => '',
    storeAddressLine: async () => '',
  }
})

import { sendOrderStatusUpdate } from '@/lib/email/order-status'
import { sendStaffMail, type Mail } from '@/lib/email/recipient'

beforeEach(() => {
  vi.clearAllMocks()
  m.send.mockResolvedValue({ messageId: 'm1' })
  m.store.mockResolvedValue({ defaultLocale: 'en', enabled: ['en'] })
})

describe('mail in the recipient’s language', () => {
  it('writes an order update in the customer’s language and links their storefront pages', async () => {
    m.queryOne.mockResolvedValue({ preferred_locale: 'ta' })
    await sendOrderStatusUpdate('a@example.com', 'Asha', 'ORD-1', 'o1', 'shipped')
    const mail = m.send.mock.calls[0][0]
    expect(mail.locale).toBe('ta')
    expect(mail.html).toContain('<html lang="ta">')
    expect(mail.html).toContain('href="https://acme.example/ta/account/orders/o1"')
  })

  it('sends a staff list once per language', async () => {
    m.queryMany.mockResolvedValue([{ email: 'b@example.com', preferred_locale: 'hi' }])
    const send = vi.fn(async (_to: string, _mail: Mail) => ({}))
    await sendStaffMail('a@example.com, b@example.com', 'email', send)
    expect(send.mock.calls.map(([to, mail]) => [to, mail.locale])).toEqual([
      ['a@example.com', 'en'],
      ['b@example.com', 'hi'],
    ])
  })

  it('sends staff of one language a mail each, never one joined address, and each address once', async () => {
    m.queryMany.mockResolvedValue([])
    const send = vi.fn(async (_to: string, _mail: Mail) => ({}))
    await sendStaffMail('a@example.com, b@example.com, A@example.com', 'email', send)
    expect(send.mock.calls.map(([to, mail]) => [to, mail.locale])).toEqual([
      ['a@example.com', 'en'],
      ['b@example.com', 'en'],
    ])
  })
})
