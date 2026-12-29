import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ToastProvider } from '@/contexts/ToastContext'

vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => async () => false }))

import type { ShownPrice } from '@controller/app/(ecom)/ecom/_ui/shown-price'
import type { PricedSite } from '@controller/app/(ecom)/ecom/dashboard/showcase/hosting-text'
import type { NextKind } from '@controller/app/(ecom)/ecom/dashboard/showcase/next-step'
import NextStep from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/NextStep'
import ShowcaseClient from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/ShowcaseClient'

// The prices on a Showcase site's page: rupees in India as ever, the store's own currency once the page and the answers
// name it, and never the rupee figure of a bill in another currency.

const usd = (amount: number, text: string): ShownPrice => ({ amount, currency: 'USD', text })
const site = (o: Record<string, unknown> = {}) =>
  ({
    id: 's1', slug: 'acme', name: 'Acme', status: 'live', pauseReason: null, host: 'site-acme.example', url: 'https://site-acme.example', previewUrl: 'https://site-acme.example/?p=1',
    hasPage: true, publishedAt: '2026-11-01T00:00:00Z', paidUntil: '2026-12-15T00:00:00Z', renew: true, lastChargeError: null, unreadLeads: 0, subscriptionStatus: 'active',
    autopay: true, checkoutUrl: null, endsAt: null, graceUntil: null, lineStatus: 'active', free: false, lapsed: false, priceInr: 200, monthlyInr: 200, trialEndsAt: null, ...o,
  }) as unknown as PricedSite
const TRIAL = { lineStatus: 'trial', free: true, autopay: false, trialEndsAt: '2026-11-30T00:00:00Z' }

afterEach(() => vi.unstubAllGlobals())

describe('the next step of a site', () => {
  const step = (s: PricedSite, kind: NextKind, more: ShownPrice | null = null) =>
    render(
      <ToastProvider>
        <NextStep s={s} kind={kind} busy={false} onAct={() => {}} editHref="/edit" subscribeHref="/subscribe" languages={more && { price: more, names: 'Hindi' }} />
      </ToastProvider>,
    )

  it.each([
    ['rupees', {}, { amount: 99, currency: 'INR', text: '₹99' }, ['₹200/month', '(+₹99/month)', '₹299/month']],
    ['its own currency', { price: usd(3, '$3') }, usd(1.5, '$1.50'), ['$3/month', '(+$1.50/month)', '$4.50/month']],
  ])('asks for the site, and for both once the languages are ticked, in %s', (_name, price, more, [alone, added, both]) => {
    step(site({ ...TRIAL, ...price }), 'pay', more)
    expect(screen.getByText(alone)).toBeTruthy()
    expect(screen.getByText(`Also show it in more languages ${added}`)).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox'))
    expect(screen.getByText(both)).toBeTruthy()
    expect(screen.queryByText(alone)).toBeNull()
  })

  it.each([
    ['in rupees', {}, '₹299/month'],
    ['in its own currency', { price: usd(3, '$3'), monthly: usd(4.5, '$4.50') }, '$4.50/month'],
    ['not at all while only its rupee figure is known', { price: usd(3, '$3') }, null],
  ])('an open checkout names the whole bill %s', (_name, more, text) => {
    step(site({ ...TRIAL, checkoutUrl: 'https://pay.example/s1', monthlyInr: 299, ...more }), 'finishPay')
    expect(screen.getByRole('link', { name: /Pay to keep your site live/ }).getAttribute('href')).toBe('https://pay.example/s1')
    expect(screen.queryByText(/\/month$/)?.textContent ?? null).toBe(text)
  })

  it('says the month after the free days, and the first payment, in the currency that is charged', () => {
    const { unmount } = step(site({ status: 'draft', price: usd(3, '$3') }), 'publish')
    expect(screen.getByText('Make it live so customers can find it: free for 7 days, then $3/month.')).toBeTruthy()
    unmount()
    step(site({ ...TRIAL, autopay: true, price: usd(3, '$3'), monthly: usd(4.5, '$4.50') }), 'share')
    expect(screen.getByText('Your first $4.50 is paid on 30 Nov 2026. Now share your site with your customers.')).toBeTruthy()
  })
})

describe('the page of a site', () => {
  const answer = (body: PricedSite) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => body })))
  const page = (s: PricedSite) =>
    render(
      <ToastProvider>
        <ShowcaseClient initial={s} tenantSlug="acme" plans={null} />
      </ToastProvider>,
    )

  it('keeps the price the page read when an answer names none, and takes the one an answer brings', async () => {
    answer(site({ status: 'paused', pauseReason: 'owner' }))
    page(site({ price: usd(3, '$3') }))
    expect(screen.getByText('$3/month on your subscription')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Pause site/ }))
    const resume = await screen.findByRole('button', { name: /Go live again/ })
    expect(screen.getByText('$3/month on your subscription')).toBeTruthy()
    answer(site({ price: usd(4, '$4') }))
    fireEvent.click(resume)
    expect(await screen.findByText('$4/month on your subscription')).toBeTruthy()
  })

  it("names the bill's own month, and no rupees, for a store billed in another currency", () => {
    answer(site())
    page(site({ price: usd(3, '$3'), monthly: usd(4.5, '$4.50'), monthlyInr: 440 }))
    expect(screen.getByText('$4.50/month is charged on your subscription each month.')).toBeTruthy()
    expect(document.body.textContent).not.toContain('₹')
  })

  it('is as ever for a store in India', () => {
    answer(site())
    page(site({ monthlyInr: 299 }))
    expect(screen.getByText('₹200/month on your subscription')).toBeTruthy()
    expect(screen.getByText('₹299/month is charged on your subscription each month.')).toBeTruthy()
  })
})
