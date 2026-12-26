import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const { canWrite, api, push, toast } = vi.hoisted(() => ({
  canWrite: vi.fn(() => true),
  api: vi.fn(),
  push: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() },
}))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: canWrite }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), usePathname: () => '/marketing/coupons/new', useSearchParams: () => new URLSearchParams() }))
vi.mock('@/components/admin/kit/core', async importOriginal => ({ ...(await importOriginal<typeof import('@/components/admin/kit/core')>()), api }))
vi.mock('@/components/admin/kit/toast', async importOriginal => ({ ...(await importOriginal<typeof import('@/components/admin/kit/toast')>()), useActionToast: () => toast }))

import CouponFormClient from '@controller/app/(controller)/controller/marketing/coupons/CouponFormClient'
import type { AdminCoupon } from '@controller/lib/platform-coupons/admin'
import type { CouponPrices } from '@controller/lib/platform-coupons/cost'

const prices: CouponPrices = {
  designInr: { ai: 1_000, theme: 500 },
  plans: [{ slug: 'starter', name: 'Starter', monthlyInr: 1_000, servers: true }, { slug: 'growth', name: 'Growth', monthlyInr: 2_000, servers: true }],
  addonInr: { messaging_addon: 499, ad_free: 199, showcase_site: 299, showcase_multilingual: 99 },
}
const taken: AdminCoupon = {
  id: 'c1', code: 'START50', name: 'New year', note: null, benefits: [{ kind: 'plan', percentOff: 50, amountOffInr: null, months: 3, plans: null }], status: 'active', state: 'active', startsAt: null, endsAt: null,
  maxClaims: 50, useWithinDays: null, audience: 'everyone', region: 'any', emails: null, offered: false, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', taken: 12, used: 4, discountInr: 0, creditInr: 0,
}

const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
/** The card of a section, by its title. */
const card = (title: string) => within(screen.getByRole('heading', { name: title }).closest('section')!)

beforeEach(() => {
  api.mockReset()
  push.mockReset()
  Object.values(toast).forEach(f => f.mockReset())
  canWrite.mockReturnValue(true)
})
afterEach(cleanup)

describe('CouponFormClient', () => {
  it('fills what a quick pick gives, and shows what the owner reads and what it can cost', () => {
    render(<CouponFormClient prices={prices} />)
    press('Free AI design')
    type(/^Code/, 'start free')
    const owner = card('What the owner reads')
    expect(owner.getByText('STARTFREE')).toBeTruthy()
    // The portal's words, not the console's.
    expect(owner.getByText('A free site design by AI')).toBeTruthy()
    const cost = card('What it can cost')
    expect(cost.getByText('Each owner who uses it: up to ₹1,000 less income. Any number of owners can take it.')).toBeTruthy()
    expect(cost.getByText('Each free AI design costs us about ₹550 to ₹850 in AI. Set how many owners can take it.')).toBeTruthy()

    type('How many owners', '50')
    expect(cost.getByText('If all 50 owners use it: up to ₹50,000 less income.')).toBeTruthy()
    expect(cost.queryByRole('status')).toBeNull()

    // On the dearest plan, over all its months.
    press('50% off the plan')
    expect(owner.getByText('50% off your plan for 3 months')).toBeTruthy()
    expect(cost.getByText('If all 50 owners use it: up to ₹2,00,000 less income.')).toBeTruthy()
    expect(cost.getByText('This counts plan and servers: Growth costs ₹2,000 a month, GST included.')).toBeTruthy()
  })

  it('changes the benefit that is there instead of giving the same thing twice', () => {
    render(<CouponFormClient prices={prices} />)
    press('50% off the plan')
    press('30% off the plan')
    expect(screen.getAllByRole('button', { name: /^Remove: / })).toHaveLength(1)
    expect((screen.getByLabelText('Percent off') as HTMLInputElement).value).toBe('30')
    press('Free add-on')
    press('Free add-on')
    press('Wallet credit')
    expect(screen.getAllByRole('button', { name: /^Remove: / })).toHaveLength(4)
    // Four at most; what is there can still be filled.
    expect((screen.getByRole('button', { name: 'Free AI design' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '50% off the plan' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('makes up a code that is easy to read out', () => {
    render(<CouponFormClient prices={prices} />)
    press('Make one up')
    expect((screen.getByLabelText(/^Code/) as HTMLInputElement).value).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/)
  })

  it('says what is wrong at each field and sends nothing', async () => {
    render(<CouponFormClient prices={prices} />)
    press('50% off the plan')
    type('Percent off', '120')
    type('How many owners', '5-0')
    type('Only these email addresses', 'asha@firm.in\nravi@agency')
    press('Save')
    for (const text of ['1 to 100 percent.', 'Give it a name of up to 120 characters.', 'A whole number from 1 to 10,00,000, or empty for any number.', 'ravi@agency is not an email address.']) expect(screen.getByText(text), text).toBeTruthy()
    expect(screen.getByText(/^Use 3 to 32 capital letters/)).toBeTruthy()
    expect(toast.error).toHaveBeenCalledWith('Check the marked fields.')
    expect(api).not.toHaveBeenCalled()
    type('Percent off', '20')
    expect(screen.queryByText('1 to 100 percent.')).toBeNull()
  })

  it('saves a new coupon and opens it', async () => {
    api.mockResolvedValue({ ok: true, data: { coupon: { id: 'new1', code: 'HALF' } } })
    render(<CouponFormClient prices={prices} />)
    type(/^Code/, 'half')
    type(/^Name/, 'Autumn')
    press('50% off the plan')
    type('For how many months', '6')
    press('Only these')
    fireEvent.click(screen.getByLabelText('Growth'))
    press('Wallet credit')
    type('Rupees', '1,250')
    type('Days to use it', '30')
    press('Never paid for a plan')
    press('India')
    fireEvent.click(screen.getByLabelText(/^Offer it in the portal by itself/))
    press('Save')
    await waitFor(() => expect(push).toHaveBeenCalledWith('/marketing/coupons/new1'))
    expect(api).toHaveBeenCalledWith('/api/controller/marketing/coupons', {
      method: 'POST',
      json: {
        code: 'HALF', name: 'Autumn', note: null,
        benefits: [{ kind: 'plan', percentOff: 50, amountOffInr: null, months: 6, plans: ['growth'] }, { kind: 'wallet_credit', amountInr: 1_250 }],
        startsOn: null, endsOn: null, maxClaims: null, useWithinDays: 30, audience: 'new', region: 'india', emails: null, offered: true,
      },
    })
    expect(toast.success).toHaveBeenCalledWith('Coupon HALF is saved.')
  })

  it('keeps the code and what it gives once an owner took it, and shows what the server refuses', async () => {
    api.mockResolvedValue({ ok: false, data: { error: 'More owners than that took it already', problem: 'fewerThanTaken', field: 'maxClaims', taken: 13 } })
    render(<CouponFormClient coupon={taken} prices={prices} />)
    expect(screen.getByText(/^Owners took it already, so its code and what it gives stay as they are\./)).toBeTruthy()
    expect(screen.getByText('12 owners took it already. Empty: any number.')).toBeTruthy()
    for (const label of [/^Code/, 'Percent off', 'For how many months']) expect((screen.getByLabelText(label) as HTMLInputElement).closest('fieldset[disabled]'), String(label)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Free AI design' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Remove: / })).toBeNull()

    type('How many owners', '5')
    press('Save')
    await waitFor(() => expect(screen.getByText('13 owners took it already, so the limit cannot be lower.')).toBeTruthy())
    const [url, sent] = api.mock.calls[0]
    expect(url).toBe('/api/controller/marketing/coupons/c1')
    expect(sent.method).toBe('PATCH')
    expect(sent.json).toMatchObject({ name: 'New year', maxClaims: 5 })
    expect(Object.keys(sent.json)).not.toContain('code')
    expect(Object.keys(sent.json)).not.toContain('benefits')
    expect(push).not.toHaveBeenCalled()
  })

  it('is only to read without the write scope', () => {
    canWrite.mockReturnValue(false)
    render(<CouponFormClient coupon={taken} prices={prices} />)
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    expect((screen.getByLabelText(/^Name/) as HTMLInputElement).closest('fieldset[disabled]')).toBeTruthy()
  })
})
