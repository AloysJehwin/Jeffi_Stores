import { describe, it, expect, vi, beforeEach } from 'vitest'

// Owner billing mails (lib/billing/notify.ts): the amount as the bill's currency writes it, and where a notice's button leads.

const sendBillingEmail = vi.hoisted(() => vi.fn(async (..._a: any[]) => undefined))
vi.mock('@/lib/shared/ecom-emails', () => ({ sendBillingEmail }))
vi.mock('@/lib/tenant-registry', () => ({
  controlPlanePool: () => ({ query: async () => ({ rows: [{ email: 'owner@example.com', name: 'Owner', slug: 'acme ws', store: null }] }) }),
}))
vi.mock('@/lib/tenant-registry/shared', () => ({ ROOT_DOMAIN: 'example.test' }))
const t = Object.assign((k: string, v?: Record<string, unknown>) => (v?.amount ? `${k}: ${v.amount}` : k), { markup: (k: string) => k })
vi.mock('@/lib/email/recipient', () => ({ mailFor: vi.fn(async () => ({ t, f: { date: () => '1 December 2026' }, locale: 'en' })) }))

import { notifyBilling } from '@controller/lib/billing/notify'

const sent = () => sendBillingEmail.mock.calls[0][1] as { lines: string[]; cta: { href: string; label: string } }
const cta = () => sent().cta

beforeEach(() => sendBillingEmail.mockClear())

describe('notifyBilling payment_pending', () => {
  it('says a rupee amount as before', async () => {
    await notifyBilling('t1', { kind: 'payment_pending', amount: 3499, currency: 'INR', payUrl: null })
    expect(sent().lines).toEqual(['paymentPending.line: ₹3,499'])
  })

  it("says an amount in the bill's own currency in it", async () => {
    await notifyBilling('t1', { kind: 'payment_pending', amount: 46.98, currency: 'USD', payUrl: 'https://rzp.io/i/pay' })
    expect(sent().lines).toEqual(['paymentPending.line: $46.98'])
    expect(cta()).toEqual({ href: 'https://rzp.io/i/pay', label: 'paymentPending.cta' })
  })
})

describe('notifyBilling trial_ending', () => {
  it("leads a Showcase site's reminder to its page, to pay there", async () => {
    await notifyBilling('t-1', { kind: 'trial_ending', site: 'Acme', endsAt: '2026-12-01T00:00:00Z', siteId: 's 1' })
    expect(cta().href).toMatch(/\/dashboard\/showcase\/s%201\?tenant=acme%20ws$/)
    expect(cta().label).toBe('trialEnding.cta')
  })

  it('leads any other trial reminder to billing', async () => {
    await notifyBilling('t-1', { kind: 'trial_ending', site: 'Acme', endsAt: '2026-12-01T00:00:00Z' })
    expect(cta().href).toMatch(/\/dashboard\/billing\?tenant=acme%20ws$/)
    expect(cta().label).toBe('openBilling')
  })
})
