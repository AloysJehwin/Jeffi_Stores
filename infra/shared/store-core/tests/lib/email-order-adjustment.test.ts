// The mail asking a customer to agree to changed items: what an order not paid yet now costs, and how someone without an
// account answers it.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ send: vi.fn(), store: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(async () => null), queryMany: vi.fn(async () => []), query: vi.fn() }))
vi.mock('@/lib/i18n/store-locales', () => ({ getStoreLocales: m.store }))
vi.mock('@/lib/shared/customer-links', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/shared/customer-links')>()),
  orderUrlById: async (id: string) => `https://shop.example.com/account/orders/${id}`,
}))
vi.mock('@/lib/email/shared', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/email/shared')>()),
  sendAuditedMail: m.send,
  customerMailFromAsync: async () => 'Halo Audio <shop@example.com>',
  currentBrandNameAsync: async () => 'Halo Audio',
}))

import { sendOrderAdjustmentEmail } from '@/lib/email/lifecycle'

const MAIL = {
  customerEmail: 'asha@example.com',
  customerName: 'Asha',
  orderNumber: 'ORD-42',
  orderId: 'o42',
  changes: [{ action: 'quantity' as const, from: 'Bolt × 2', to: 'Bolt × 1' }],
  netDiff: -472,
  settlementType: 'none' as const,
  newTotal: 472,
}
const sent = () => m.send.mock.calls.at(-1)![0]

beforeEach(() => {
  vi.clearAllMocks()
  m.send.mockResolvedValue({ messageId: 'm1' })
  m.store.mockResolvedValue({ defaultLocale: 'en', enabled: ['en'] })
})

describe('order change email', () => {
  it('tells a customer who has not paid yet what they now pay instead, never a refund or "no change"', async () => {
    await sendOrderAdjustmentEmail({ ...MAIL, oldTotal: 944, unpaid: true })
    const html = sent().html as string
    expect(html).toMatch(/You pay <strong>₹472\.00<\/strong> instead of ₹944\.00\./)
    expect(html).not.toMatch(/no change to what you pay/i)
    expect(html).not.toMatch(/refund/i)
  })

  it('says how many pieces the packs before and after hold', async () => {
    const pack = { unit: 'box', factor: 20 }
    await sendOrderAdjustmentEmail({ ...MAIL, changes: [{ action: 'quantity', from: 'Bolt × 4 box', to: 'Bolt × 6 box', packs: [{ ...pack, quantity: 4 }, { ...pack, quantity: 6 }] }] })
    const html = sent().html as string
    expect(html).toContain('Bolt × 4 box (80 pieces)')
    expect(html).toContain('<strong>Bolt × 6 box (120 pieces)</strong>')
  })

  it('keeps "no change" for an order already paid whose difference is waived', async () => {
    await sendOrderAdjustmentEmail({ ...MAIL, oldTotal: 944, unpaid: false })
    expect(sent().html).toContain('There is no change to what you pay.')
  })

  it('gives a customer without an account no button to a page they cannot open, but a way to answer', async () => {
    await sendOrderAdjustmentEmail({ ...MAIL, oldTotal: 944, unpaid: true, guest: true })
    const html = sent().html as string
    expect(html).not.toContain('class="button"')
    expect(html).not.toContain('https://shop.example.com/account/orders/o42')
    expect(html).toContain('To answer, simply reply to this email')
    expect(html).toContain('or give us a call')
  })

  it('leads a customer with an account to their order page', async () => {
    await sendOrderAdjustmentEmail({ ...MAIL, oldTotal: 944, unpaid: true })
    const html = sent().html as string
    expect(html).toContain('href="https://shop.example.com/account/orders/o42"')
    expect(html).toContain('Nothing changes until you confirm.')
    expect(sent()).toMatchObject({ to: 'asha@example.com', templateName: 'order_adjustment_requested', entityId: 'o42' })
  })
})
