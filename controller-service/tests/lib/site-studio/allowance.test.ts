import { describe, it, expect } from 'vitest'
import { allowanceOf, FREE_CAP_INR, studioCapInr } from '@controller/lib/site-studio/allowance'

// What a store's studio may do about its site design, one row per state: paid for here, promised free before payment
// moved into Your site (or from abroad, where no online payment is taken), begun or used under the old free generation.

const AGO = '2026-12-01T10:00:00Z'
const studio = (over: Record<string, unknown> = {}) =>
  ({ product: 'store', free_used_at: null, generated_at: null, spent_inr: 0, tweaks_today: 0, tweaks_day: null, corrections_week: 0, free_blocked: false, design_paid_at: null, design_kind: null, free_promised_at: null, ...over }) as any
const money = (over: Record<string, unknown>) => {
  const { free, afterPayment, payFirst, designPaid } = allowanceOf(studio(over))
  return { free, afterPayment, payFirst, designPaid }
}

describe('allowanceOf, a store’s site design', () => {
  const rows: { name: string; over: Record<string, unknown>; want: Record<string, unknown> }[] = [
    { name: 'new, nothing paid: pays first', over: {}, want: { free: 'available', payFirst: true } },
    { name: 'promised free (before payment moved here, or abroad): built once the plan is paid', over: { free_promised_at: AGO }, want: { free: 'available', afterPayment: true } },
    { name: 'AI’s design paid for: builds at once', over: { design_paid_at: AGO, design_kind: 'ai' }, want: { free: 'available', designPaid: 'ai' } },
    { name: 'only a theme paid for: the AI’s design still pays first', over: { design_paid_at: AGO, design_kind: 'theme' }, want: { free: 'available', payFirst: true, designPaid: 'theme' } },
    { name: 'promised, then paid: the payment counts', over: { free_promised_at: AGO, design_paid_at: AGO, design_kind: 'ai' }, want: { free: 'available', designPaid: 'ai' } },
    { name: 'begun under the old free generation and stopped: resumes without paying', over: { free_used_at: AGO, spent_inr: 12 }, want: { free: 'resume' } },
    { name: 'paid build that stopped: resumes without paying again', over: { free_used_at: AGO, spent_inr: 12, design_paid_at: AGO, design_kind: 'ai' }, want: { free: 'resume', designPaid: 'ai' } },
    { name: 'built: used', over: { free_used_at: AGO, generated_at: AGO }, want: { free: 'used' } },
    { name: 'stopped with its budget spent: used', over: { free_used_at: AGO, spent_inr: FREE_CAP_INR() }, want: { free: 'used' } },
  ]
  it.each(rows)('$name', ({ over, want }) => {
    expect(money(over)).toEqual({ afterPayment: undefined, payFirst: undefined, designPaid: undefined, ...want })
  })

  it('never asks a Showcase, or a studio not started, to pay here', () => {
    expect(money({ product: 'showcase' })).toEqual({ free: 'available', afterPayment: undefined, payFirst: undefined, designPaid: undefined })
    expect(allowanceOf(null)).toMatchObject({ free: 'available' })
    expect(allowanceOf(null).payFirst).toBeUndefined()
  })

  it('gives a paid design the whole budget from its payment on, whatever the free help before it cost', () => {
    const paid = { design_paid_at: AGO, design_kind: 'ai', free_used_at: AGO, design_payments: [{ order: 'o', kind: 'ai', inr: 1000, gst: 152.54, at: AGO, payment: 'p', paidAt: AGO, spent: 300 }] }
    expect(studioCapInr(studio(paid))).toBe(FREE_CAP_INR() + 300)
    expect(money({ ...paid, spent_inr: FREE_CAP_INR() + 100 })).toMatchObject({ free: 'resume' })
    expect(money({ ...paid, spent_inr: FREE_CAP_INR() + 300 })).toMatchObject({ free: 'used' })
    // An order not paid adds nothing.
    expect(studioCapInr(studio({ design_payments: [{ order: 'o', kind: 'ai', inr: 1000, gst: 0, at: AGO, spent: 300 }] }))).toBe(FREE_CAP_INR())
  })
})

describe('allowanceOf, what an AI change and a redesign cost', () => {
  const designed = studio({ product: 'showcase', free_used_at: AGO, generated_at: AGO })

  it('is India’s list, unless given the prices of the wallet that pays', () => {
    expect(allowanceOf(designed)).toMatchObject({
      correctionPriceInr: 20,
      correctionPrice: { amount: 20, currency: 'INR', text: '₹20' },
      paid: { priceInr: 199, price: { amount: 199, currency: 'INR', text: '₹199' } },
    })
    const prices = { change: { amount: 0.25, currency: 'USD', text: '$0.25' }, redesign: { amount: 2.49, currency: 'USD', text: '$2.49' } }
    // The rupee fields stay rupees: a client that still reads them never takes dollars for them.
    expect(allowanceOf(designed, prices)).toMatchObject({ correctionPriceInr: 20, correctionPrice: prices.change, paid: { priceInr: 199, price: prices.redesign } })
    expect(allowanceOf(studio(), prices)).toMatchObject({ correctionPrice: prices.change })
    expect(allowanceOf(studio(), prices).paid).toBeUndefined()
  })
})
