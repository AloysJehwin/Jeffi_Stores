// The reference send path for a message in the recipient's language.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { REPLY_HINT } from '@jeffi/mail-shell'
import english from '../../../i18n/messages/en/email.json'

const m = vi.hoisted(() => ({ send: vi.fn(), queryOne: vi.fn(), store: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: m.queryOne, queryMany: vi.fn(), query: vi.fn() }))
vi.mock('@/lib/i18n/store-locales', () => ({ getStoreLocales: m.store }))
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
    storeBaseUrlAsync: async () => 'https://acme.example',
  }
})

import { sendReferralRewardEmail } from '@/lib/email/referral'

const customer = (preferred_locale: string | null) => ({ email: 'a@example.com', first_name: 'Asha', preferred_locale })
const sent = () => m.send.mock.calls.at(-1)![0]

beforeEach(() => {
  vi.clearAllMocks()
  m.send.mockResolvedValue({ messageId: 'm1' })
  m.store.mockResolvedValue({ defaultLocale: 'en', enabled: ['en'] })
})

describe('referral reward email', () => {
  it('stays English for a customer who never chose', async () => {
    m.queryOne.mockResolvedValue(customer(null))
    await sendReferralRewardEmail('u1', 1200)
    expect(sent().subject).toBe('You earned 1,200 points for referring a friend')
    expect(sent().html).toContain('<p>Hello Asha,</p>')
    expect(sent().html).toContain('added <strong>1,200 points</strong> to your rewards.')
    expect(sent().html).toContain('href="https://acme.example/account/referrals"')
    expect(sent().html).toContain('<html>')
    expect(sent().locale).toBe('en')
    expect(english.shell.replyHint).toBe(REPLY_HINT)
  })

  it('writes in the customer’s own language and records it', async () => {
    m.queryOne.mockResolvedValue(customer('ta'))
    await sendReferralRewardEmail('u1', 1200)
    expect(sent().subject).toContain('1,200 புள்ளிகள்')
    expect(sent().html).toContain('<html lang="ta">')
    expect(sent().html).toContain('data-reply-hint=')
    expect(sent().html).toContain('href="https://acme.example/ta/account/referrals"')
    expect(sent().locale).toBe('ta')
  })

  it('uses the store’s default language without a preference', async () => {
    m.queryOne.mockResolvedValue(customer(null))
    m.store.mockResolvedValue({ defaultLocale: 'hi', enabled: ['en', 'hi'] })
    await sendReferralRewardEmail('u1', 1)
    expect(sent().locale).toBe('hi')
    expect(sent().html).toContain('href="https://acme.example/account/referrals"')
  })
})
