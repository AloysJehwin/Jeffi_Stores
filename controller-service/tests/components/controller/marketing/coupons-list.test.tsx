import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'

const { canWrite, push } = vi.hoisted(() => ({ canWrite: vi.fn(() => true), push: vi.fn() }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: canWrite }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn() }), usePathname: () => '/marketing/coupons', useSearchParams: () => new URLSearchParams() }))
// The figures' area asks for saved layouts.
vi.mock('@/components/admin/kit/core', async importOriginal => ({ ...(await importOriginal<typeof import('@/components/admin/kit/core')>()), api: vi.fn(async () => ({ ok: false, data: {} })) }))

import CouponsClient from '@controller/app/(controller)/controller/marketing/coupons/CouponsClient'
import type { CouponRow } from '@controller/lib/platform-coupons/admin'

const coupon = (o: Partial<CouponRow>): CouponRow => ({
  id: 'c1', code: 'START50', name: 'New year', benefits: [{ kind: 'plan', percentOff: 50, amountOffInr: null, months: 3, plans: null }], status: 'active', state: 'active', startsAt: null, endsAt: null,
  maxClaims: null, useWithinDays: null, audience: 'everyone', region: 'any', named: 0, offered: false, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', taken: 0, used: 0, discountInr: 0, creditInr: 0, ...o,
})
const rows = [
  coupon({ maxClaims: 50, taken: 12, used: 4, discountInr: 12_500, creditInr: 1_000, endsAt: '2027-01-31T18:29:59.999Z', benefits: [{ kind: 'design', design: 'ai', percentOff: 100 }, { kind: 'wallet_credit', amountInr: 250 }] }),
  coupon({ id: 'c2', code: 'HALF', name: 'Partners', state: 'paused', status: 'paused', taken: 1_234 }),
]
const totals = { running: 1, owners: 1_240, discountInr: 12_500, creditInr: 1_000 }

beforeEach(() => {
  canWrite.mockReturnValue(true)
  push.mockReset()
})
afterEach(cleanup)

describe('CouponsClient', () => {
  it('says what each coupon gives, how many took and used it, what it cost and its last day', () => {
    render(<CouponsClient coupons={rows} totals={totals} filtered={false} />)
    const row = screen.getByText('START50').closest('tr')!
    for (const text of ['New year', 'Free AI design', '₹250 wallet credit', 'Active', '12 of 50', '4', '₹12,500', '+ ₹1,000 wallet credit', '31 Jan 2027']) expect(within(row).getByText(text), text).toBeTruthy()
    expect(within(row).getByRole('button', { name: 'Copy' })).toBeTruthy()
    const other = screen.getByText('HALF').closest('tr')!
    // Without a limit: only the number.
    for (const text of ['50% off the plan for 3 months', 'Paused', '1,234']) expect(within(other).getByText(text), text).toBeTruthy()
  })

  it('is a card per coupon on phones, with the state beside the code', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(query => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList)
    render(<CouponsClient coupons={rows} totals={totals} filtered={false} />)
    const card = screen.getByText('START50').closest('[data-list-card]') as HTMLElement
    for (const text of ['Active', 'Free AI design', 'Taken', '12 of 50', 'Used', 'Last day', '31 Jan 2027']) expect(within(card).getByText(text), text).toBeTruthy()
    fireEvent.click(card)
    expect(push).toHaveBeenCalledWith('/marketing/coupons/c1')
  })

  it('has the figures of all coupons on top', () => {
    render(<CouponsClient coupons={[]} totals={totals} filtered />)
    for (const [label, value] of [['Running coupons', '1'], ['Owners who took one', '1,240'], ['Discount given', '₹12,500'], ['Wallet credit given', '₹1,000']]) {
      const card = screen.getByText(label).closest('.kpi-card') as HTMLElement
      expect(within(card).getByText(value), label).toBeTruthy()
    }
  })

  it('opens a coupon by its row or its code, once', () => {
    render(<CouponsClient coupons={rows} totals={totals} filtered={false} />)
    fireEvent.click(screen.getByText('Partners').closest('tr')!)
    expect(push).toHaveBeenCalledWith('/marketing/coupons/c2')
    push.mockReset()
    const link = screen.getByRole('link', { name: 'HALF' })
    expect(link.getAttribute('href')).toBe('/marketing/coupons/c2')
    fireEvent.click(link)
    expect(push).not.toHaveBeenCalled()
  })

  it('offers a new coupon to who may write', () => {
    render(<CouponsClient coupons={[]} totals={totals} filtered={false} />)
    expect(screen.getByText('No coupons yet')).toBeTruthy()
    expect(screen.getAllByRole('link', { name: 'New coupon' }).every(a => a.getAttribute('href') === '/marketing/coupons/new')).toBe(true)
    cleanup()
    canWrite.mockReturnValue(false)
    render(<CouponsClient coupons={[]} totals={totals} filtered={false} />)
    expect(screen.queryByRole('link', { name: 'New coupon' })).toBeNull()
  })

  it('says so when nothing fits the filter', () => {
    render(<CouponsClient coupons={[]} totals={totals} filtered />)
    expect(screen.getByText('No results found')).toBeTruthy()
    expect(screen.queryByText('No coupons yet')).toBeNull()
  })
})
