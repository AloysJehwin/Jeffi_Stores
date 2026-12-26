import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const { canWrite, api, router, confirm, toast } = vi.hoisted(() => ({
  canWrite: vi.fn(() => true),
  api: vi.fn(),
  router: { push: vi.fn(), refresh: vi.fn() },
  confirm: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() },
}))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: canWrite }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/marketing/coupons/c1', useSearchParams: () => new URLSearchParams() }))
vi.mock('@/components/admin/kit/core', async importOriginal => ({ ...(await importOriginal<typeof import('@/components/admin/kit/core')>()), api }))
vi.mock('@/components/admin/kit/toast', async importOriginal => ({ ...(await importOriginal<typeof import('@/components/admin/kit/toast')>()), useActionToast: () => toast }))

import CouponViewClient from '@controller/app/(controller)/controller/marketing/coupons/CouponViewClient'
import type { AdminCoupon, CouponTaker } from '@controller/lib/platform-coupons/admin'

const DAY = 86_400_000
const inDays = (n: number) => new Date(Date.now() + n * DAY - 60_000).toISOString()
const coupon: AdminCoupon = {
  id: 'c1', code: 'START50', name: 'New year', note: 'For the fair', benefits: [{ kind: 'design', design: 'ai', percentOff: 100 }, { kind: 'plan', percentOff: 50, amountOffInr: null, months: 3, plans: ['growth'] }],
  status: 'active', state: 'active', startsAt: null, endsAt: '2027-01-31T18:29:59.999Z', maxClaims: 50, useWithinDays: 30, audience: 'new', region: 'india', emails: null, offered: true,
  createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', taken: 2, used: 1, discountInr: 1_500, creditInr: 0,
}
const takers: CouponTaker[] = [
  { claimId: 't1', owner: { id: 'o1', name: 'Asha Verma', email: 'asha@shop.example' }, store: { id: 's1', name: 'Asha Tools' }, source: 'plan', takenAt: '2026-12-20T06:00:00Z', usableUntil: inDays(12), states: ['open', 'held'], discountInr: 0 },
  { claimId: 't2', owner: { id: 'o2', name: null, email: 'ravi@shop.example' }, store: null, source: 'link', takenAt: '2026-11-01T06:00:00Z', usableUntil: inDays(-3), states: ['used', 'open'], discountInr: 1_500 },
]
const show = (o: Partial<AdminCoupon> = {}, list = takers) => render(<CouponViewClient coupon={{ ...coupon, ...o }} takers={list} link="https://portal.example/?coupon=START50" plans={{ growth: 'Growth' }} />)
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
/** What stands under a rule's label. */
const rule = (label: string) => within(screen.getByRole('heading', { name: 'Rules' }).closest('section')!).getByText(label).closest('div')!.textContent

beforeEach(() => {
  api.mockReset()
  api.mockResolvedValue({ ok: false, data: {} })
  confirm.mockReset()
  router.push.mockReset()
  router.refresh.mockReset()
  Object.values(toast).forEach(f => f.mockReset())
  canWrite.mockReturnValue(true)
})
afterEach(cleanup)

describe('CouponViewClient', () => {
  it('has the link to share and the rules in words', () => {
    show()
    expect(screen.getByText('https://portal.example/?coupon=START50')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeTruthy()
    expect(rule('What it gives')).toContain('Free AI design')
    expect(rule('What it gives')).toContain('50% off the plan for 3 months · only Growth')
    for (const [label, value] of [['How many owners', '50'], ['First day', 'At once'], ['Last day to take it', '31 Jan 2027'], ['Days to use it', '30 days'], ['Which owners', 'Never paid for a plan'], ['Where their store is', 'India'], ['In the portal', 'Offered by itself'], ['Note', 'For the fair']]) expect(rule(label), label).toBe(label + value)
    expect(screen.queryByText('Only these email addresses')).toBeNull()
  })

  it('lists who took it, from where, what is left of it and for how long', () => {
    show()
    const first = screen.getByText('Asha Verma').closest('tr')!
    for (const text of ['asha@shop.example', '20 Dec 2026', 'On the plan page', 'Open', 'Held by a payment', '12 days']) expect(within(first).getByText(text), text).toBeTruthy()
    expect(within(first).getByRole('link', { name: 'Asha Tools' }).getAttribute('href')).toBe('/tenants/s1')
    const second = screen.getByText('ravi@shop.example').closest('tr')!
    // Its time is over: what it didn't use is lost.
    for (const text of ['By the link', 'Used', 'Not used in time', '₹1,500', '0 days']) expect(within(second).getByText(text), text).toBeTruthy()
    cleanup()
    show({ taken: 700 })
    expect(screen.getByText('The newest 2 of 700.')).toBeTruthy()
  })

  it('pauses it, lets it go on, and asks before it ends', async () => {
    api.mockResolvedValue({ ok: true, data: { coupon } })
    show()
    press('Pause')
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('The coupon is paused.'))
    expect(api).toHaveBeenCalledWith('/api/controller/marketing/coupons/c1', { method: 'PATCH', json: { status: 'paused' } })
    expect(router.refresh).toHaveBeenCalled()
    api.mockClear()

    confirm.mockResolvedValueOnce(false)
    press('End')
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'End START50?' })))
    expect(api).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ method: 'PATCH' }))
    confirm.mockResolvedValueOnce(true)
    press('End')
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/controller/marketing/coupons/c1', { method: 'PATCH', json: { status: 'ended' } }))
    cleanup()

    show({ status: 'paused', state: 'paused' })
    expect(screen.getByText('Nobody new can take the coupon while it is paused. Owners who took it keep it.')).toBeTruthy()
    press('Resume')
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/controller/marketing/coupons/c1', { method: 'PATCH', json: { status: 'active' } }))
    cleanup()

    show({ status: 'ended', state: 'ended' })
    for (const name of ['Pause', 'Resume', 'End']) expect(screen.queryByRole('button', { name }), name).toBeNull()
  })

  it('can be deleted only while nobody took it', async () => {
    show()
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
    cleanup()
    show({ taken: 0, used: 0 }, [])
    expect(screen.getByText('Nobody took it yet.')).toBeTruthy()
    confirm.mockResolvedValue(true)
    // An owner was faster.
    api.mockResolvedValueOnce({ ok: false, data: { error: 'An owner took this coupon: end it instead', problem: 'taken' } })
    press('Delete')
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('An owner took it, so it cannot be deleted. End it instead.'))
    expect(router.push).not.toHaveBeenCalled()
    api.mockResolvedValue({ ok: true, data: { ok: true } })
    press('Delete')
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/marketing/coupons'))
    expect(api).toHaveBeenLastCalledWith('/api/controller/marketing/coupons/c1', { method: 'DELETE' })
  })

  it('changes nothing without the write scope', () => {
    canWrite.mockReturnValue(false)
    show()
    for (const name of ['Pause', 'End', 'Edit']) expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled, name).toBe(true)
  })
})
