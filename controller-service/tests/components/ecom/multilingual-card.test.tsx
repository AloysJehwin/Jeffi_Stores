import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { MultilingualState } from '@controller/lib/ecom/multilingual-state'

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn(async () => true) }))

import MultilingualCard from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/MultilingualCard'

const state = (o: Partial<MultilingualState>): MultilingualState => ({ priceInr: 99, lineStatus: null, endsAt: null, checkoutUrl: null, active: false, canAdd: true, ...o })
const sw = () => screen.getByRole('switch') as HTMLButtonElement

describe('MultilingualCard', () => {
  it('is off with the price on offer when the line is not on the bill', () => {
    render(<MultilingualCard siteId="s1" tenantSlug="ecom" initial={state({})} />)
    expect(sw().getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText('₹99/month')).toBeTruthy()
    expect(sw().disabled).toBe(false)
  })

  it('cannot be turned on without autopay', () => {
    render(<MultilingualCard siteId="s1" tenantSlug="ecom" initial={state({ canAdd: false })} />)
    expect(sw().disabled).toBe(true)
    expect(screen.getByText(/Set up autopay/)).toBeTruthy()
  })

  it('is on while the line is active', () => {
    render(<MultilingualCard siteId="s1" tenantSlug="ecom" initial={state({ lineStatus: 'active', active: true })} />)
    expect(sw().getAttribute('aria-checked')).toBe('true')
  })

  it('links to finish the payment of a line waiting for it', () => {
    render(<MultilingualCard siteId="s1" tenantSlug="ecom" initial={state({ lineStatus: 'awaiting_payment', checkoutUrl: 'https://rzp.io/x' })} />)
    expect(screen.getByRole('link', { name: 'Finish payment' }).getAttribute('href')).toBe('https://rzp.io/x')
  })

  it('says what its coupon gives back while it is on the bill', () => {
    render(<MultilingualCard siteId="s1" tenantSlug="ecom" initial={state({ lineStatus: 'active', active: true, coupon: { code: 'ML', freeUntil: null, monthsLeft: 2 } })} />)
    expect(screen.getByText('Free with coupon ML for your next 2 charges')).toBeTruthy()
  })

  it('says nothing of a coupon without one', () => {
    render(<MultilingualCard siteId="s1" tenantSlug="ecom" initial={state({ lineStatus: 'active', active: true })} />)
    expect(screen.queryByText(/coupon/i)).toBeNull()
  })
})
