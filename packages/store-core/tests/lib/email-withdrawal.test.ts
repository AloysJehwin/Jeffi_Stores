// The acknowledgement a withdrawal declaration gets at once: what was declared and when it arrived.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ send: vi.fn(), store: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(async () => null), queryMany: vi.fn(async () => []), query: vi.fn() }))
vi.mock('@/lib/i18n/store-locales', () => ({ getStoreLocales: m.store }))
vi.mock('@/lib/email/shared', async () => {
  const { mailShell, escapeHtml } = await import('@jeffi/mail-shell')
  return { mailShell, escapeHtml, sendAuditedMail: m.send, currentBrandNameAsync: async () => 'Brezel Haus' }
})

import { sendWithdrawalConfirmation, type WithdrawalMail } from '@/lib/email/withdrawal'

const MAIL: WithdrawalMail = {
  id: 'w-1',
  to: 'asha@example.com',
  locale: 'en',
  name: 'Asha <Rao>',
  order: '#1042',
  items: null,
  received: '24 December 2026 at 9:30 pm CET',
  userId: null,
}
const sent = () => m.send.mock.calls.at(-1)![0]

beforeEach(() => {
  vi.clearAllMocks()
  m.send.mockResolvedValue({ messageId: 'm1' })
  m.store.mockResolvedValue({ defaultLocale: 'en', enabled: ['en'] })
})

describe('withdrawal confirmation email', () => {
  it('goes to the address given with what was declared and when it was received', async () => {
    await sendWithdrawalConfirmation(MAIL)
    const mail = sent()
    expect(mail.to).toBe('asha@example.com')
    expect(mail.subject).toBe('We received your withdrawal')
    expect(mail.text).toContain('This confirms that we received your declaration of withdrawal on 24 December 2026 at 9:30 pm CET.')
    expect(mail.text).toContain('Order number: #1042')
    expect(mail.text).toContain('Items: The whole order')
    expect(mail.text).toContain('Received: 24 December 2026 at 9:30 pm CET')
    expect(mail.html).toContain('Asha &lt;Rao&gt;')
    expect(mail.html).not.toContain('Asha <Rao>')
    expect(mail).toMatchObject({ kind: 'withdrawal', templateName: 'withdrawal_confirmation', entityType: 'withdrawal', entityId: 'w-1', locale: 'en' })
  })

  it('lists the items when the declaration names them', async () => {
    await sendWithdrawalConfirmation({ ...MAIL, items: 'The blue mug' })
    expect(sent().text).toContain('Items: The blue mug')
  })
})
