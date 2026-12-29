// The withdrawal form takes any address, so the mails it sends carry no link a stranger typed into it.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ send: vi.fn(), store: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(async () => null), queryMany: vi.fn(async () => []), query: vi.fn() }))
vi.mock('@/lib/i18n/store-locales', () => ({ getStoreLocales: m.store }))
vi.mock('@/lib/email/shared', async () => {
  const { mailShell, escapeHtml } = await import('@jeffi/mail-shell')
  return {
    mailShell,
    escapeHtml,
    sendAuditedMail: m.send,
    currentBrandNameAsync: async () => 'Brezel Haus',
    currentAdminBaseUrlAsync: async () => 'https://admin-brezel.jeffistores.in',
    getAdminNotificationEmails: async () => 'owner@brezel.example',
  }
})

import { sendWithdrawalConfirmation, sendWithdrawalStaffMail, unlinked } from '@/lib/email/withdrawal'

const TYPED = {
  name: 'Visit https://evil.example',
  order: 'evil.com/1042',
  items: 'A gift card from www.evil.com, 2.5 kg, Nr. 1042',
}
const BROKEN = ['Visit https: //evil .example', 'evil .com/1042', 'A gift card from www .evil .com, 2.5 kg, Nr. 1042']
const sent = () => m.send.mock.calls.at(-1)![0]

beforeEach(() => {
  vi.clearAllMocks()
  m.send.mockResolvedValue({ messageId: 'm1' })
  m.store.mockResolvedValue({ defaultLocale: 'en', enabled: ['en'] })
})

describe('unlinked', () => {
  it('breaks web addresses, domains and email domains', () => {
    expect(unlinked('https://evil.example/login')).toBe('https: //evil .example/login')
    expect(unlinked('www.evil.com')).toBe('www .evil .com')
    expect(unlinked('EVIL.COM')).toBe('EVIL .COM')
    expect(unlinked('Write to bob@evil.co')).toBe('Write to bob@evil .co')
    expect(unlinked('пример.рф')).toBe('пример .рф')
  })

  it('leaves numbers, abbreviations and plain text as they are', () => {
    for (const text of ['2.5 kg', 'Nr. 1042', 'e.g. the mug', 'v1.2.3', '#1042', 'Asha <Rao>', '']) expect(unlinked(text)).toBe(text)
  })
})

describe('the withdrawal mails', () => {
  it('confirm a declaration with its links broken, in the HTML and the text', async () => {
    await sendWithdrawalConfirmation({ id: 'w-1', to: 'asha@example.com', locale: 'en', ...TYPED, received: '24 December 2026, 21:30 CET', userId: null })
    const mail = sent()
    for (const text of BROKEN) {
      expect(mail.text).toContain(text)
      expect(mail.html).toContain(text)
    }
    for (const link of ['://evil', 'evil.example', 'evil.com']) {
      expect(mail.text).not.toContain(link)
      expect(mail.html).not.toContain(link)
    }
    expect(mail.text).toContain('Email for the confirmation: asha@example.com')
  })

  it('tell staff the same way, and keep the link to the order', async () => {
    await sendWithdrawalStaffMail({
      id: 'w-1',
      email: 'asha@example.com',
      ...TYPED,
      received: () => '24 December 2026, 21:30 CET',
      match: { id: 'order-1', number: '1042' },
    })
    const mail = sent()
    for (const text of BROKEN) {
      expect(mail.text).toContain(text)
      expect(mail.html).toContain(text)
    }
    for (const link of ['://evil', 'evil.example', 'evil.com']) {
      expect(mail.text).not.toContain(link)
      expect(mail.html).not.toContain(link)
    }
    expect(mail.text).toContain('Email: asha@example.com')
    expect(mail.html).toContain('href="https://admin-brezel.jeffistores.in/orders/order-1"')
  })
})
