import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ query: vi.fn(), send: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: m.query }) }))
vi.mock('@/lib/tenant-registry/shared', () => ({ ROOT_DOMAIN: 'example.test' }))
vi.mock('@/lib/shared/ecom-emails', () => ({ sendBillingEmail: m.send }))
vi.mock('@/lib/email/recipient', () => ({
  mailFor: async () => ({ t: (k: string, v?: Record<string, unknown>) => (v?.amount ? `${k}: ${v.amount}` : k), f: { date: () => '1 Jan 2027' }, locale: 'en' }),
}))

import { notifyBilling } from '@controller/lib/billing/notify'

const sent = () => m.send.mock.calls[0][1]

beforeEach(() => {
  vi.clearAllMocks()
  m.query.mockResolvedValue({ rows: [{ email: 'owner@example.test', name: 'Owner', slug: 'shop', store: 'Shop' }] })
})

describe('notifyBilling payment_pending', () => {
  it('says a rupee amount as before', async () => {
    await notifyBilling('t1', { kind: 'payment_pending', amount: 3499, currency: 'INR', payUrl: null })
    expect(sent().lines).toEqual(['paymentPending.line: ₹3,499'])
  })

  it("says an amount in the bill's own currency in it", async () => {
    await notifyBilling('t1', { kind: 'payment_pending', amount: 46.98, currency: 'USD', payUrl: 'https://rzp.io/i/pay' })
    expect(sent().lines).toEqual(['paymentPending.line: $46.98'])
    expect(sent().cta).toEqual({ href: 'https://rzp.io/i/pay', label: 'paymentPending.cta' })
  })
})
