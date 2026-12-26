import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('@controller/lib/client/ecom-analytics', () => ({ trackSubscriptionCheckout: vi.fn() }))
vi.mock('@/components/payments', () => ({
  PaymentSections: () => <p>UPI or other</p>,
  cardDisplayConfig: () => 'card only',
  otherDisplayConfig: () => 'other',
  upiAutopayDisplayConfig: () => 'upi autopay',
}))

import PaymentTrigger from '@controller/app/(ecom)/ecom/onboard/PaymentTrigger'

const opened: { config?: string; subscription_id: string }[] = []
beforeEach(() => {
  opened.length = 0
  ;(window as any).Razorpay = class { constructor(o: any) { opened.push(o) } on() {} open() {} }
})
afterEach(() => { delete (window as any).Razorpay })

const view = (over: Partial<Parameters<typeof PaymentTrigger>[0]> = {}) => render(
  <PaymentTrigger
    subscriptionId="sub_1" checkoutUrl={null} slug="werkmeister" displayName="Werkmeister" ownerEmail="owner@example.com" ownerName={null}
    planName="Grow" plan={{ slug: 'grow', monthlyPrice: 2235, interval: 'monthly' }} razorpayKeyId="rzp_test_x" {...over}
  />
)
const pay = () => fireEvent.click(screen.getByRole('button', { name: 'Complete payment' }))

describe('PaymentTrigger', () => {
  it('in India offers UPI Autopay beside the rest', () => {
    view({ upiAutopay: true })
    expect(screen.getByText('UPI or other')).toBeInTheDocument()
    expect(screen.queryByText(/charged in Indian rupees/)).toBeNull()
    pay()
    expect(opened[0]).toMatchObject({ subscription_id: 'sub_1', config: 'upi autopay' })
  })

  it('abroad takes a card only and says what it comes to in dollars', () => {
    view({ upiAutopay: true, abroad: { amountInr: 2235, yearly: false, usdRate: 88 } })
    expect(screen.queryByText('UPI or other')).toBeNull()
    expect(screen.getByText(/charged in Indian rupees/)).toHaveTextContent('You pay ₹2,235/mo (about $25), charged in Indian rupees.')
    pay()
    expect(opened[0].config).toBe('card only')
  })

  it('abroad without a rate names the rupee price alone', () => {
    view({ abroad: { amountInr: 22350, yearly: true, usdRate: null } })
    expect(screen.getByText(/charged in Indian rupees/)).toHaveTextContent('You pay ₹22,350/yr, charged in Indian rupees.')
  })

  it('with a plan coupon says what the first payment covers and what follows it', () => {
    view({ firstPayment: { code: 'HALF3', months: 3, firstPaise: 335300, thenPaise: 223500, yearly: false, startsAt: '2027-04-01T06:00:00.000Z' } })
    expect(screen.getByText(/^Your first payment of/)).toHaveTextContent(/^Your first payment of ₹3,353 covers your first 3 months \(coupon HALF3\)\. After that, ₹2,235 a month from .*2027\.$/)
  })

  it('names an add-on that is charged and comes back, after the first payment or without one', () => {
    const ad = { id: 'ad_free' as const, code: 'ADS', months: 2, backPaise: 50000, yearly: false }
    const { unmount } = view({ addonBacks: [ad] })
    expect(screen.getByText(/^Ad-free store:/)).toHaveTextContent('Ad-free store: ₹500 comes back after each of your first 2 charges with coupon ADS.')
    unmount()
    view({ firstPayment: { code: 'HALF', months: 1, firstPaise: 111750, thenPaise: 273500, yearly: false, startsAt: '2027-04-01T06:00:00.000Z' }, addonBacks: [ad] })
    expect(screen.getByText(/^Ad-free store:/)).toHaveTextContent('Ad-free store: then ₹500 comes back after each of your next 2 charges with coupon ADS.')
  })

  it('without a coupon says nothing of one', () => {
    view()
    expect(screen.queryByText(/coupon/i)).toBeNull()
  })
})
