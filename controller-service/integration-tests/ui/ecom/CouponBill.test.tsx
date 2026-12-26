import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }))

import { AddonBacksNote, AddonCouponNote, FirstPaymentNote, LineCouponNote, PlanCouponLine } from '@controller/app/(ecom)/ecom/_ui/CouponBill'
import BillingCoupons from '@controller/app/(ecom)/ecom/dashboard/billing/BillingCoupons'
import type { QuoteCoupon } from '@controller/lib/billing/coupon-preview'

const plan = (over: Partial<NonNullable<QuoteCoupon['plan']>> = {}): QuoteCoupon => ({
  plan: { code: 'HALF', offPaise: 111800, months: 1, firstPaise: 111700, thenPaise: 223500, interval: 'monthly', cyclePaise: 223500, backPaise: 0, ...over },
  addons: [],
  prepaidUntil: null,
})
const text = (c: HTMLElement) => c.textContent?.replace(/\s+/g, ' ').trim()

describe('PlanCouponLine', () => {
  it('says the first months at the lower price and the normal price after them', () => {
    const { container } = render(<PlanCouponLine coupon={plan()} />)
    expect(text(container)).toBe('Coupon HALF: ₹1,117 for your first month, then ₹2,235 a month')
  })

  it('says free months, and a yearly first year', () => {
    const { container, rerender } = render(<PlanCouponLine coupon={plan({ code: 'FREE3', months: 3, firstPaise: 0 })} />)
    expect(text(container)).toBe('Coupon FREE3: your first 3 months are free, then ₹2,235 a month')
    rerender(<PlanCouponLine coupon={plan({ code: 'YR', months: 3, firstPaise: 1676250, interval: 'yearly', cyclePaise: 2235000 })} />)
    expect(text(container)).toBe('Coupon YR: ₹16,762.50 for your first year (3 months of it at the lower price), then ₹22,350 a year')
    rerender(<PlanCouponLine coupon={plan({ code: 'YR', months: 12, firstPaise: 0, interval: 'yearly', cyclePaise: 2235000 })} />)
    expect(text(container)).toBe('Coupon YR: your first year is free, then ₹22,350 a year')
  })

  it('on a running plan says what comes back, or that the coupon is not for it', () => {
    const { container, rerender } = render(<PlanCouponLine coupon={plan({ firstPaise: null, months: 2, backPaise: 50000, offPaise: 50000 })} />)
    expect(text(container)).toBe('Coupon HALF: ₹500 back after each of your next 2 charges')
    rerender(<PlanCouponLine coupon={plan({ firstPaise: null, months: 2, backPaise: 83333, offPaise: 50000, interval: 'yearly' })} />)
    expect(text(container)).toBe('Coupon HALF: ₹833.33 back after your next yearly charge')
    rerender(<PlanCouponLine coupon={plan({ firstPaise: null, offPaise: 0 })} />)
    expect(text(container)).toBe('Coupon HALF isn’t for this plan: it gives nothing back while you are on it.')
  })

  it('names the end of prepaid months, and shows nothing without a coupon', () => {
    const { container, rerender } = render(<PlanCouponLine coupon={{ plan: null, addons: [], prepaidUntil: '2027-04-01T06:00:00.000Z' }} />)
    expect(text(container)).toMatch(/^Your coupon months are paid until .*2027\. A higher price costs only the difference until then; a lower price starts on .*2027\.$/)
    rerender(<PlanCouponLine coupon={null} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('FirstPaymentNote', () => {
  it('says what the first payment covers and what follows it', () => {
    const { container, rerender } = render(
      <FirstPaymentNote payment={{ code: 'Q', months: 3, firstPaise: 335100, thenPaise: 223500, yearly: false, startsAt: '2027-04-01T06:00:00.000Z' }} />
    )
    expect(text(container)).toMatch(/^Your first payment of ₹3,351 covers your first 3 months \(coupon Q\)\. After that, ₹2,235 a month from .*2027\.$/)
    rerender(<FirstPaymentNote payment={{ code: 'Z', months: 12, firstPaise: 0, thenPaise: 2235000, yearly: true, startsAt: '2028-01-01T06:00:00.000Z' }} />)
    expect(text(container)).toMatch(/^Your first year is free with coupon Z: you only approve the autopay now\. After that, ₹22,350 a year from .*2028\.$/)
    rerender(<FirstPaymentNote payment={null} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('AddonBacksNote', () => {
  it('says what of an add-on comes back after which charges, monthly and yearly, after a first payment or not', () => {
    const ad = { id: 'ad_free' as const, code: 'ADS', months: 2, backPaise: 50000, yearly: false }
    const { container, rerender } = render(<AddonBacksNote backs={[ad]} />)
    expect(text(container)).toBe('Ad-free store: ₹500 comes back after each of your first 2 charges with coupon ADS.')
    rerender(<AddonBacksNote backs={[{ ...ad, months: 1 }]} afterFirst />)
    expect(text(container)).toBe('Ad-free store: then ₹500 comes back after your next charge with coupon ADS.')
    rerender(<AddonBacksNote backs={[{ ...ad, id: 'messaging', backPaise: 83333, yearly: true }]} />)
    expect(text(container)).toBe('SMS & WhatsApp: ₹833.33 comes back after your first yearly charge with coupon ADS.')
    rerender(<AddonBacksNote backs={[{ ...ad, yearly: true }]} afterFirst />)
    expect(text(container)).toBe('Ad-free store: then ₹500 comes back after your next yearly charge with coupon ADS.')
    rerender(<AddonBacksNote backs={[]} />)
    expect(container.textContent).toBe('')
  })
})

describe('AddonCouponNote and LineCouponNote', () => {
  it('say free months, a free day, the next charges, a share back, a yearly share', () => {
    const { container, rerender } = render(<AddonCouponNote coupon={{ code: 'ADS', months: 2 }} />)
    expect(text(container)).toBe('Free for 2 months with coupon ADS')
    rerender(<LineCouponNote coupon={{ code: 'ADS', freeUntil: '2027-03-01T06:00:00.000Z', monthsLeft: 0 }} />)
    expect(text(container)).toMatch(/^Free with coupon ADS until .*2027$/)
    rerender(<LineCouponNote coupon={{ code: 'ADS', freeUntil: null, monthsLeft: 2 }} />)
    expect(text(container)).toBe('Free with coupon ADS for your next 2 charges')
    rerender(<LineCouponNote coupon={{ code: 'P', freeUntil: null, monthsLeft: 2, offPaise: 50000 }} pricePaise={223500} />)
    expect(text(container)).toBe('Coupon P: ₹500 back after each of your next 2 charges')
    rerender(<LineCouponNote coupon={{ code: 'P', freeUntil: null, monthsLeft: 2, offPaise: 0 }} pricePaise={223500} />)
    expect(text(container)).toBe('Coupon P isn’t for this plan: it gives nothing back while you are on it.')
    rerender(<LineCouponNote coupon={{ code: 'ADS', freeUntil: null, monthsLeft: 3, yearly: true }} />)
    expect(text(container)).toBe('Coupon ADS: 3 months of your next yearly charge come back after it')
    rerender(<LineCouponNote coupon={{ code: 'P', freeUntil: null, monthsLeft: 3, yearly: true, offPaise: 50000, backPaise: 125000 }} pricePaise={223500} />)
    expect(text(container)).toBe('Coupon P: ₹1,250 back after your next yearly charge')
    rerender(<LineCouponNote coupon={{ code: 'P', freeUntil: null, monthsLeft: 0 }} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('BillingCoupons', () => {
  const calls: { url: string; body: any }[] = []
  let status = 200
  beforeEach(() => {
    calls.length = 0
    status = 200
    refresh.mockClear()
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/ecom/coupons') return new Response(JSON.stringify({ coupons: [], offer: null }))
      calls.push({ url, body: JSON.parse(String(init?.body)) })
      return new Response(JSON.stringify({ ok: status === 200 }), { status })
    }))
  })
  afterEach(() => vi.unstubAllGlobals())

  const sites = [{ id: '11111111-1111-4111-8111-111111111111', name: 'Bakery' }, { id: '22222222-2222-4222-8222-222222222222', name: 'Florist' }]

  it('puts the coupon on the site picked and refreshes the page', async () => {
    render(<BillingCoupons tenantSlug="werk" picks={[{ claimId: 'c1', index: 0, code: 'SITE2', kind: 'showcase_site', months: 2, sites }]} />)
    expect(screen.getByText('Coupon SITE2 makes a Showcase site free for 2 months. Choose the site:')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Use the coupon' }))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(calls).toEqual([{ url: '/api/ecom/billing/coupon-site?tenant=werk', body: { claimId: 'c1', index: 0, siteId: sites[0].id } }])
  })

  it('says so when the coupon could not go on the site', async () => {
    status = 409
    render(<BillingCoupons tenantSlug="werk" picks={[{ claimId: 'c1', index: 1, code: 'ML', kind: 'showcase_multilingual', months: 1, sites }]} />)
    expect(screen.getByText('Coupon ML makes Showcase multilingual free for 1 month. Choose the site:')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Use the coupon' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The coupon could not be used on this site. Try again.')
    expect(refresh).not.toHaveBeenCalled()
  })

  it('without a coupon waiting shows only the coupon field', () => {
    render(<BillingCoupons tenantSlug="werk" picks={[]} />)
    expect(screen.getByLabelText('Coupon code')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Use the coupon' })).toBeNull()
  })
})
