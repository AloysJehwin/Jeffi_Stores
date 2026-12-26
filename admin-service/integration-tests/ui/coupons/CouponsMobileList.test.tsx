import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { asAdmin } from '../_support'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/admin/coupons' }))
vi.mock('@/contexts/ToastContext', async importOriginal => ({ ...(await importOriginal<object>()), useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('@/contexts/ConfirmContext', async importOriginal => ({ ...(await importOriginal<object>()), useConfirm: () => vi.fn().mockResolvedValue(true) }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import CouponsMobileList from '@admin/app/(admin)/admin/coupons/_components/CouponsMobileList'

const coupon = {
  id: 'c1',
  code: 'WINTER10',
  description: null,
  discount_type: 'fixed',
  discount_value: 10,
  min_purchase_amount: 50,
  usage_limit: null,
  times_used: 0,
  valid_until: null,
  is_active: true,
  generated_for_campaign: null,
}

describe('CouponsMobileList', () => {
  beforeEach(() => {
    region = undefined
  })

  it('shows rupees in an Indian store', () => {
    render(asAdmin(<CouponsMobileList coupons={[coupon]} backUrl="/admin/coupons" />))
    expect(screen.getAllByText('Rs. 10 off').length).toBeGreaterThan(0)
  })

  it('shows euros in a German store, on the card and in the detail', () => {
    region = GERMANY
    render(asAdmin(<CouponsMobileList coupons={[coupon]} backUrl="/admin/coupons" />))
    expect(screen.getAllByText('€10.00 off').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByLabelText('Open WINTER10'))
    expect(screen.getByText('€50.00')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/Rs\.|₹/)
  })
})
