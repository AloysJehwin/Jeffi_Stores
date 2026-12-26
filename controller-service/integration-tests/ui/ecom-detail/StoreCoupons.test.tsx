import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import StoreCoupons from '@controller/components/admin/ecom/detail/StoreCoupons'
import type { StoreCoupon } from '@controller/lib/platform-coupons/admin'

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000 - 60_000).toISOString()
const coupon = (code: string, over: Partial<StoreCoupon>): StoreCoupon => ({ claimId: code, couponId: 'c1', code, takenAt: '2026-12-20T06:00:00Z', usableUntil: null, benefits: [], discountInr: 0, ...over })

describe('StoreCoupons', () => {
  it('says what of a coupon is left, and that the rest is lost once its time is over', () => {
    const addon: StoreCoupon['benefits'][number]['benefit'] = { kind: 'addon', addon: 'ad_free', months: 1 }
    const plan: StoreCoupon['benefits'][number]['benefit'] = { kind: 'plan', percentOff: 30, amountOffInr: null, months: 6, plans: null }
    render(
      <StoreCoupons
        coupons={[
          coupon('RUNS', { usableUntil: inDays(12), benefits: [{ benefit: addon, state: 'open' }, { benefit: plan, state: 'held' }] }),
          coupon('OVER', { usableUntil: inDays(-2), benefits: [{ benefit: addon, state: 'open' }] }),
          coupon('DONE', { usableUntil: inDays(-2), benefits: [{ benefit: plan, state: 'used' }], discountInr: 900 }),
        ]}
      />
    )
    const row = (code: string) => within(screen.getByRole('link', { name: code }).closest('tr')!)
    for (const text of ['Open', 'Ad-free store for 1 month', 'Held by a payment', '30% off the plan for 6 months', '12 days']) expect(row('RUNS').getByText(text)).toBeInTheDocument()
    for (const text of ['Not used in time', '0 days']) expect(row('OVER').getByText(text)).toBeInTheDocument()
    // All of it is used: no days to count.
    for (const text of ['Used', '₹900', '—']) expect(row('DONE').getByText(text)).toBeInTheDocument()
  })
})
