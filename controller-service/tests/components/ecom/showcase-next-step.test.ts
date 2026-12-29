import { describe, it, expect } from 'vitest'
import type { ShowcaseConsoleState } from '@controller/lib/showcase/state'
import { nextStep, stepPays } from '@controller/app/(ecom)/ecom/dashboard/showcase/next-step'

const site = (o: Partial<ShowcaseConsoleState>): ShowcaseConsoleState => ({
  id: 'a1', slug: 'acme', name: 'Acme', status: 'live', pauseReason: null, host: 'site-acme.example.test', url: 'https://site-acme.example.test', previewUrl: 'https://site-acme.example.test?p=1',
  hasPage: true, publishedAt: '2026-11-01T00:00:00Z', paidUntil: '2026-12-15T00:00:00Z', renew: true, lastChargeError: null,
  unreadLeads: 0, priceInr: 200, monthlyInr: 200, free: false, lapsed: false, due: false, pausesOn: null,
  trialEndsAt: null, lineStatus: 'active', onSubscription: true, subscriptionStatus: 'active',
  autopay: true, checkoutUrl: null, endsAt: null, graceUntil: null, ...o,
})

describe('nextStep', () => {
  it('a draft is finished first, then made live', () => {
    expect(nextStep(site({ status: 'draft', hasPage: false, publishedAt: null }))).toBe('finish')
    expect(nextStep(site({ status: 'draft', publishedAt: null }))).toBe('publish')
  })

  it('a site in its free days is paid for; an unfinished payment is finished', () => {
    expect(nextStep(site({ free: true, autopay: false, lineStatus: 'trial', trialEndsAt: '2026-12-01T00:00:00Z' }))).toBe('pay')
    expect(nextStep(site({ autopay: false, checkoutUrl: 'https://rzp.example.test/x' }))).toBe('finishPay')
  })

  it('a site going offline is kept live; a lapsed one needs keeping; a paused one goes live again', () => {
    expect(nextStep(site({ autopay: false, lineStatus: 'ending', endsAt: '2026-12-15T00:00:00Z' }))).toBe('renew')
    expect(nextStep(site({ status: 'paused', pauseReason: 'unpaid', lapsed: true, autopay: false, lineStatus: 'trial' }))).toBe('keep')
    expect(nextStep(site({ status: 'paused', pauseReason: 'owner' }))).toBe('resume')
  })

  it('a wallet-paid site moves to the monthly payment; a paid one is shared', () => {
    expect(nextStep(site({ lineStatus: 'legacy_wallet' }))).toBe('move')
    expect(nextStep(site({}))).toBe('share')
    expect(nextStep(site({ free: true, autopay: true, lineStatus: 'trial', trialEndsAt: '2026-12-01T00:00:00Z' }))).toBe('share')
  })

  it('only the steps that take money show a price', () => {
    expect(['pay', 'finishPay', 'renew'].every(k => stepPays(k as never))).toBe(true)
    expect(['finish', 'publish', 'resume', 'move', 'keep', 'share'].some(k => stepPays(k as never))).toBe(false)
  })
})
