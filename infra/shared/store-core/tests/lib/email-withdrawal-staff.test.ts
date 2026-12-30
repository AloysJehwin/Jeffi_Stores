// Staff hear of a withdrawal by email too, in each reader's language, with the facts the task holds.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ send: vi.fn(), store: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(async () => null), queryMany: m.queryMany, query: vi.fn() }))
vi.mock('@/lib/i18n/store-locales', () => ({ getStoreLocales: m.store }))
vi.mock('@/lib/email/shared', async () => {
  const { mailShell, escapeHtml } = await import('@jeffi/mail-shell')
  return {
    mailShell,
    escapeHtml,
    sendAuditedMail: m.send,
    currentBrandNameAsync: async () => 'Brezel Haus',
    currentAdminBaseUrlAsync: async () => 'https://admin-brezel.jeffistores.in',
    getAdminNotificationEmails: async () => 'owner@brezel.example, lena@brezel.example',
  }
})

import { sendWithdrawalStaffMail, type WithdrawalStaffMail } from '@/lib/email/withdrawal'

const MAIL: WithdrawalStaffMail = {
  id: 'w-1',
  name: 'Asha <Rao>',
  email: 'asha@example.com',
  order: '#1042',
  items: 'The blue mug',
  received: locale => `24 December 2026, 21:30 CET (${locale})`,
  match: { id: 'order-1', number: '1042' },
}
const sent = () => m.send.mock.calls.map(([mail]) => mail)

beforeEach(() => {
  vi.clearAllMocks()
  m.send.mockResolvedValue({ messageId: 'm1' })
  m.store.mockResolvedValue({ defaultLocale: 'en', enabled: ['en'] })
  m.queryMany.mockResolvedValue([])
})

describe('withdrawal mail to staff', () => {
  it('sends the admins what the task holds, with a link to the matched order', async () => {
    await sendWithdrawalStaffMail(MAIL)
    // One mail per address: the message service takes a single one.
    expect(sent().map(s => s.to)).toEqual(['owner@brezel.example', 'lena@brezel.example'])
    const [mail] = sent()
    expect(mail.subject).toBe('Withdrawal received for order #1042')
    expect(mail.text).toContain('It arrived on 24 December 2026, 21:30 CET (en).')
    for (const line of ['Name: Asha <Rao>', 'Email: asha@example.com', 'Order number: #1042', 'Items: The blue mug', 'Received: 24 December 2026, 21:30 CET (en)'])
      expect(mail.text).toContain(line)
    expect(mail.text).toContain('Nothing is refunded automatically.')
    expect(mail.text).toContain('Open the order: https://admin-brezel.jeffistores.in/orders/order-1')
    expect(mail.html).toContain('href="https://admin-brezel.jeffistores.in/orders/order-1"')
    expect(mail.html).toContain('Asha &lt;Rao&gt;')
    expect(mail.html).not.toContain('Asha <Rao>')
    expect(mail).toMatchObject({ kind: 'withdrawal', templateName: 'withdrawal_staff', entityType: 'withdrawal', entityId: 'w-1', locale: 'en' })
  })

  it('says so when no order matched, and links none', async () => {
    await sendWithdrawalStaffMail({ ...MAIL, items: null, match: null })
    const [mail] = sent()
    expect(mail.subject).toBe('Withdrawal received, no order matched')
    expect(mail.text).toContain('Items: The whole order')
    expect(mail.text).toContain('No order matched this number and email')
    expect(mail.text).not.toContain('/orders/')
    expect(mail.html).not.toContain('/orders/')
  })

  it('writes to each admin in their own language, the date too', async () => {
    m.queryMany.mockResolvedValue([{ email: 'lena@brezel.example', preferred_locale: 'hi' }])
    await sendWithdrawalStaffMail(MAIL)
    expect(sent().map(mail => [mail.to, mail.locale])).toEqual([
      ['owner@brezel.example', 'en'],
      ['lena@brezel.example', 'hi'],
    ])
    expect(sent()[1].text).toContain('24 December 2026, 21:30 CET (hi)')
  })

  it('throws when sending fails, so the caller can log it', async () => {
    m.send.mockRejectedValue(new Error('smtp down'))
    await expect(sendWithdrawalStaffMail(MAIL)).rejects.toThrow('smtp down')
  })
})
