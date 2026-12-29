/**
 * Tests for src/lib/ecom-emails.ts
 *
 * These are the onboarding transactional emails. Two things matter beyond "does
 * it render": the per-tenant sender addresses must be derived correctly (SES has
 * a single domain identity for jeffistores.in, so a malformed local-part silently
 * fails to deliver), and send() must SWALLOW SMTP failures — an email outage must
 * never fail a KYC approval or a provisioning webhook.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const sendMail = vi.fn()
vi.mock('nodemailer', () => ({
  default: { createTransport: vi.fn(() => ({ sendMail })) },
  createTransport: vi.fn(() => ({ sendMail })),
}))

const OWNER = { email: 'owner@example.com', name: 'Asha' }
const OWNER_NO_NAME = { email: 'owner@example.com', name: null }

/** The options object passed to the most recent sendMail call. */
function lastMail() {
  return sendMail.mock.calls[sendMail.mock.calls.length - 1][0]
}

describe('ecom-emails', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sendMail.mockResolvedValue({ messageId: 'ok' })
  })

  describe('per-tenant sender addresses', () => {
    it('builds the storefront noreply sender', async () => {
      const { tenantNoReplyEmail } = await import('@/lib/shared/ecom-emails')
      expect(tenantNoReplyEmail('acme')).toBe('"acme Store" <noreply-acme@jeffistores.in>')
    })

    it('builds the campaign sender (Pro+)', async () => {
      const { tenantCampaignEmail } = await import('@/lib/shared/ecom-emails')
      expect(tenantCampaignEmail('acme')).toBe('"acme Store" <campaigns-acme@jeffistores.in>')
    })

    it('keeps both senders under the single jeffistores.in SES identity', async () => {
      const { tenantNoReplyEmail, tenantCampaignEmail } = await import('@/lib/shared/ecom-emails')
      expect(tenantNoReplyEmail('x')).toContain('@jeffistores.in>')
      expect(tenantCampaignEmail('x')).toContain('@jeffistores.in>')
    })
  })

  describe('sendKycSubmittedEmail', () => {
    it('emails the applicant and notifies the platform admin', async () => {
      const { sendKycSubmittedEmail } = await import('@/lib/shared/ecom-emails')
      await sendKycSubmittedEmail(OWNER)
      expect(sendMail).toHaveBeenCalledTimes(2)
      const recipients = sendMail.mock.calls.map((c: any[]) => c[0].to)
      expect(recipients[0]).toBe('owner@example.com')
      expect(recipients[1]).toMatch(/@/) // platform admin
      expect(sendMail.mock.calls[1][0].subject).toContain('New merchant application')
    })

    it('promises a store abroad no payment step, and gives staff the time in India', async () => {
      const { sendKycSubmittedEmail } = await import('@/lib/shared/ecom-emails')
      vi.useFakeTimers({ now: new Date('2026-12-25T15:32:07Z'), toFake: ['Date'] })
      try {
        await sendKycSubmittedEmail(OWNER, true)
      } finally {
        vi.useRealTimers()
      }
      expect(sendMail.mock.calls[0][0].html).toContain('Once approved, your store is set up automatically.')
      expect(sendMail.mock.calls[0][0].html).not.toMatch(/payment/i)
      expect(sendMail.mock.calls[1][0].html).toContain('25/12/2026, 9:02:07')
    })

    it('falls back to "there" when the owner has no name', async () => {
      const { sendKycSubmittedEmail } = await import('@/lib/shared/ecom-emails')
      await sendKycSubmittedEmail(OWNER_NO_NAME)
      expect(sendMail.mock.calls[0][0].html).toContain('Hi there')
    })
  })

  describe('sendKycApprovedEmail', () => {
    it('includes the checkout link and the future store URL', async () => {
      const { sendKycApprovedEmail } = await import('@/lib/shared/ecom-emails')
      await sendKycApprovedEmail(OWNER, { display_name: 'Acme Ltd', slug: 'acme' }, 'https://rzp.io/checkout/abc')
      const mail = lastMail()
      expect(mail.to).toBe('owner@example.com')
      expect(mail.html).toContain('https://rzp.io/checkout/abc')
      expect(mail.html).toContain('acme.jeffistores.in')
      expect(mail.html).toContain('Acme Ltd')
    })

    it('handles a missing owner name', async () => {
      const { sendKycApprovedEmail } = await import('@/lib/shared/ecom-emails')
      await sendKycApprovedEmail(OWNER_NO_NAME, { display_name: 'Acme', slug: 'acme' }, 'https://x')
      expect(lastMail().html).toContain('Hi there')
    })

    it('with payments off (no checkout link) says the store is being built and asks for no payment', async () => {
      const { sendKycApprovedEmail } = await import('@/lib/shared/ecom-emails')
      await sendKycApprovedEmail(OWNER, { display_name: 'Acme Ltd', slug: 'acme' }, null)
      const mail = lastMail()
      expect(mail.subject).toMatch(/building your store/i)
      expect(mail.html).toContain('acme.jeffistores.in')
      expect(mail.html).not.toContain('Complete payment')
      // The text version reads like the mail: no entities, a label apart from its value.
      expect(mail.text).toContain("We're building your store now.")
      expect(mail.text).toContain('Store name: Acme Ltd')
    })

    it('with a plan coupon says what the first payment covers and what follows it', async () => {
      const { sendKycApprovedEmail } = await import('@/lib/shared/ecom-emails')
      await sendKycApprovedEmail(OWNER, { display_name: 'Acme Ltd', slug: 'acme' }, 'https://rzp.io/checkout/abc', {
        code: 'HALF3', months: 3, firstPaise: 335300, thenPaise: 223500, yearly: false, startsAt: '2027-04-01T06:00:00.000Z',
      })
      const mail = lastMail()
      expect(mail.html).toContain('Your first payment is <strong>₹3,353</strong>: it covers your first 3 months with coupon <strong>HALF3</strong>.')
      expect(mail.html).toMatch(/After that, <strong>₹2,235<\/strong> a month from [^<]*2027\./)
      expect(mail.html).toContain('https://rzp.io/checkout/abc')
    })

    it('with a free first year says only the autopay is approved now', async () => {
      const { sendKycApprovedEmail } = await import('@/lib/shared/ecom-emails')
      await sendKycApprovedEmail(OWNER, { display_name: 'Acme Ltd', slug: 'acme' }, 'https://x', { code: 'YEAR', months: 12, firstPaise: 0, thenPaise: 2235000, yearly: true, startsAt: '2028-01-01T06:00:00.000Z' })
      const mail = lastMail()
      expect(mail.html).toContain('Your first year is free with coupon <strong>YEAR</strong>: you only approve the autopay now.')
      expect(mail.html).toMatch(/After that, <strong>₹22,350<\/strong> a year from [^<]*2028\./)
    })

    it('names an add-on that is charged and comes back, after the first payment or without one', async () => {
      const { sendKycApprovedEmail } = await import('@/lib/shared/ecom-emails')
      const ad = { addon: 'Ad-free store', code: 'ADS', months: 2, backPaise: 50000, yearly: false }
      await sendKycApprovedEmail(OWNER, { display_name: 'Acme Ltd', slug: 'acme' }, 'https://x', null, [ad])
      expect(lastMail().html).toContain('Ad-free store: <strong>₹500</strong> comes back after each of your first 2 charges with coupon <strong>ADS</strong>.')
      await sendKycApprovedEmail(OWNER, { display_name: 'Acme Ltd', slug: 'acme' }, 'https://x', { code: 'HALF', months: 1, firstPaise: 111750, thenPaise: 273500, yearly: false, startsAt: '2027-04-01T06:00:00.000Z' }, [{ ...ad, yearly: true, backPaise: 83333 }])
      expect(lastMail().html).toContain('Ad-free store: then <strong>₹833.33</strong> comes back after your next yearly charge with coupon <strong>ADS</strong>.')
    })

    it('without a coupon names none', async () => {
      const { sendKycApprovedEmail } = await import('@/lib/shared/ecom-emails')
      await sendKycApprovedEmail(OWNER, { display_name: 'Acme Ltd', slug: 'acme' }, 'https://x')
      expect(lastMail().html).not.toMatch(/coupon/i)
    })
  })

  describe('sendBillingEmail', () => {
    it('shows its first line as plain words in the inbox preview', async () => {
      const { sendBillingEmail } = await import('@/lib/shared/ecom-emails')
      await sendBillingEmail(OWNER, { subject: 'Your store closes', title: 'Your store is going to close', lines: ['You asked us to close <strong>Tom &amp; Co</strong>.'] })
      const mail = lastMail()
      expect(mail.html).not.toContain('&lt;strong&gt;')
      expect(mail.html).toContain('You asked us to close Tom &amp; Co.</span>')
      expect(mail.html).toContain('You asked us to close <strong>Tom &amp; Co</strong>.')
      expect(mail.text).toMatch(/^You asked us to close Tom & Co\./)
    })
  })

  describe('sendKycRejectedEmail', () => {
    it('states the reason and points at support', async () => {
      const { sendKycRejectedEmail } = await import('@/lib/shared/ecom-emails')
      await sendKycRejectedEmail(OWNER, 'GST certificate unreadable')
      const mail = lastMail()
      expect(mail.html).toContain('GST certificate unreadable')
      expect(mail.html).toContain('ecommerce@jeffistores.in')
      expect(mail.subject).toMatch(/action required/i)
    })
  })

  describe('sendPaymentConfirmedEmail', () => {
    it('summarises store, plan and billing interval', async () => {
      const { sendPaymentConfirmedEmail } = await import('@/lib/shared/ecom-emails')
      await sendPaymentConfirmedEmail(OWNER, {
        display_name: 'Acme Ltd',
        slug: 'acme',
        plan: 'growth',
        billing_interval: 'monthly',
      })
      const mail = lastMail()
      expect(mail.html).toContain('growth')
      expect(mail.html).toContain('monthly')
      expect(mail.subject).toContain('Acme Ltd')
    })

    it('defaults a null plan to Basic', async () => {
      const { sendPaymentConfirmedEmail } = await import('@/lib/shared/ecom-emails')
      await sendPaymentConfirmedEmail(OWNER, {
        display_name: 'Acme',
        slug: 'acme',
        plan: null,
        billing_interval: 'yearly',
      })
      expect(lastMail().html).toContain('Basic')
    })
  })

  describe('sendStoreLiveEmail', () => {
    it('includes both the storefront and the tenant admin URL', async () => {
      const { sendStoreLiveEmail } = await import('@/lib/shared/ecom-emails')
      await sendStoreLiveEmail(OWNER, { display_name: 'Acme Ltd', slug: 'acme', plan: 'pro' })
      const mail = lastMail()
      expect(mail.html).toContain('https://acme.jeffistores.in')
      expect(mail.html).toContain('https://admin-acme.jeffistores.in')
      expect(mail.html).toContain('owner@example.com') // login reminder
    })

    it('defaults a null plan to Basic', async () => {
      const { sendStoreLiveEmail } = await import('@/lib/shared/ecom-emails')
      await sendStoreLiveEmail(OWNER, { display_name: 'Acme', slug: 'acme', plan: null })
      expect(lastMail().html).toContain('Basic')
    })
  })

  describe('SMTP failures must never break the caller', () => {
    it('swallows a send failure rather than failing the KYC flow', async () => {
      sendMail.mockRejectedValue(new Error('554 Message rejected'))
      const { sendKycApprovedEmail } = await import('@/lib/shared/ecom-emails')
      await expect(
        sendKycApprovedEmail(OWNER, { display_name: 'Acme', slug: 'acme' }, 'https://x')
      ).resolves.toBeUndefined()
    })

    it('swallows a send failure in the store-live notification', async () => {
      sendMail.mockRejectedValue(new Error('connection reset'))
      const { sendStoreLiveEmail } = await import('@/lib/shared/ecom-emails')
      await expect(
        sendStoreLiveEmail(OWNER, { display_name: 'Acme', slug: 'acme', plan: 'basic' })
      ).resolves.toBeUndefined()
    })
  })

  describe('shared shell', () => {
    it('every email renders a complete HTML document from the platform sender', async () => {
      const { sendKycRejectedEmail } = await import('@/lib/shared/ecom-emails')
      await sendKycRejectedEmail(OWNER, 'reason')
      const mail = lastMail()
      expect(mail.html).toMatch(/^<!DOCTYPE html>/)
      expect(mail.html).toContain('Jeffi Commerce')
      expect(mail.from).toContain('Jeffi Commerce')
    })
  })
})
