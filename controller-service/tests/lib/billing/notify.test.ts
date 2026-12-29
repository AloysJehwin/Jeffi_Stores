import { describe, it, expect, vi, beforeEach } from 'vitest'

// Owner billing mails (lib/billing/notify.ts): where a notice's button leads.

const sendBillingEmail = vi.hoisted(() => vi.fn(async (..._a: any[]) => undefined))
vi.mock('@/lib/shared/ecom-emails', () => ({ sendBillingEmail }))
vi.mock('@/lib/tenant-registry', () => ({
  controlPlanePool: () => ({ query: async () => ({ rows: [{ email: 'owner@example.com', name: 'Owner', slug: 'acme ws', store: null }] }) }),
}))
const t = Object.assign((k: string) => k, { markup: (k: string) => k })
vi.mock('@/lib/email/recipient', () => ({ mailFor: vi.fn(async () => ({ t, f: { date: () => '1 December 2026' }, locale: 'en' })) }))

import { notifyBilling } from '@controller/lib/billing/notify'

const cta = () => (sendBillingEmail.mock.calls[0][1] as { cta: { href: string; label: string } }).cta

beforeEach(() => sendBillingEmail.mockClear())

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
