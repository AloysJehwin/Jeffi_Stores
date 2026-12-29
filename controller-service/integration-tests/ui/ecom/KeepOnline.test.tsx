import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

import KeepOnline, { storeOnboardHref } from '@controller/components/ecom/KeepOnline'

const site = (over: Record<string, unknown> = {}) =>
  ({
    host: 'acme.jeffi.site',
    status: 'paused',
    lineStatus: 'trial',
    lapsed: true,
    autopay: false,
    free: false,
    priceInr: 200,
    subscriptionStatus: null,
    checkoutUrl: null,
    graceUntil: null,
    ...over,
  }) as any
const plans = [
  { slug: 'basic', name: 'Basic', price: 2081, currency: 'INR' },
  { slug: 'pro', name: 'Pro', price: 3188, currency: 'INR' },
]

describe('KeepOnline', () => {
  it('after a trial, offers Keep Showcase at the monthly price and calls onKeep', () => {
    const onKeep = vi.fn<(...a: any[]) => any>()
    render(<KeepOnline site={site()} plans={null} tenantSlug="acme" onKeep={onKeep} busy={false} />)
    expect(screen.getByText('Your free trial has ended')).toBeInTheDocument()
    expect(screen.getByText(/acme.jeffi.site is offline/)).toBeInTheDocument()
    expect(screen.getByText('₹200/month')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Keep Showcase · ₹200\/month/ }))
    expect(onKeep).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Upgrade to an online store')).toBeNull()
  })

  it('names the month in the currency its workspace pays, on the card and on the button', () => {
    const { rerender } = render(<KeepOnline site={site({ price: { amount: 2.99, currency: 'EUR', text: '€2.99' } })} plans={null} tenantSlug="acme" onKeep={() => {}} busy={false} />)
    expect(screen.getByText('€2.99/month')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Keep Showcase · €2\.99\/month/ })).toBeInTheDocument()
    expect(screen.queryByText(/₹/)).toBeNull()
    // Abroad while billing there is off: rupees, as it is billed.
    rerender(<KeepOnline site={site({ price: { amount: 200, currency: 'INR', text: '₹200' } })} plans={null} tenantSlug="acme" onKeep={() => {}} busy={false} />)
    expect(screen.getByRole('button', { name: /Keep Showcase · ₹200\/month/ })).toBeInTheDocument()
  })

  it('disables Keep while busy', () => {
    render(<KeepOnline site={site()} plans={null} tenantSlug="acme" onKeep={() => {}} busy />)
    expect(screen.getByRole('button', { name: /Keep Showcase/ })).toBeDisabled()
  })

  it('lists store plans with prices linking to the store application', () => {
    render(<KeepOnline site={site()} plans={plans} tenantSlug="acme" onKeep={() => {}} busy={false} />)
    expect(screen.getByText('Upgrade to an online store')).toBeInTheDocument()
    const pro = screen.getByRole('link', { name: /Pro/ })
    expect(pro).toHaveAttribute('href', '/onboard?mode=add-store&plan=pro')
    expect(pro).toHaveTextContent('₹3,188/month')
    expect(storeOnboardHref('a b')).toBe('/onboard?mode=add-store&plan=a%20b')
  })

  it("prices the plans in the workspace's own currency, as its pricing page does", () => {
    render(<KeepOnline site={site()} plans={[{ slug: 'pro', name: 'Pro', price: 39.5, currency: 'EUR' }]} tenantSlug="acme" onKeep={() => {}} busy={false} />)
    expect(screen.getByRole('link', { name: /Pro/ })).toHaveTextContent('€39.50/month')
  })

  it('after a failed payment sends the owner to Billing instead of a Keep button', () => {
    render(
      <KeepOnline
        site={site({ status: 'published', lineStatus: 'active', lapsed: false, subscriptionStatus: 'halted', graceUntil: '2026-12-05T00:00:00Z' })}
        plans={null}
        tenantSlug="acme store"
        onKeep={() => {}}
        busy={false}
      />,
    )
    expect(screen.getByText('Your last payment didn’t go through')).toBeInTheDocument()
    expect(screen.getByText(/it goes offline on 5 Dec 2026/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Pay on Billing' })).toHaveAttribute('href', '/dashboard/billing?tenant=acme%20store')
    expect(screen.queryByRole('button', { name: /Keep Showcase/ })).toBeNull()
  })

  it('warns of lapsing hosting while the site is still online', () => {
    render(<KeepOnline site={site({ status: 'published', lineStatus: 'active' })} plans={null} tenantSlug="acme" onKeep={() => {}} busy={false} />)
    expect(screen.getByText('Hosting for this site has lapsed')).toBeInTheDocument()
    expect(screen.getByText(/goes offline soon unless it is paid/)).toBeInTheDocument()
  })
})
