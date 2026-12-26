import { describe, it, expect } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { useTranslations } from 'next-intl'
import { Money, fmt, fmtBalance, fmtDate, fmtIn, fmtWhole, paidWith, walletEntryNote } from '@controller/app/(ecom)/ecom/dashboard/_components/finance'

describe('owner console money', () => {
  it('keeps rupee amounts letter for letter', () => {
    expect(fmt(-123456.5)).toBe('₹1,23,456.50')
    expect(fmt(0)).toBe('₹0.00')
    expect(fmtWhole(1180)).toBe('₹1,180')
    expect(fmtWhole(-1234.12)).toBe('₹1,234.12')
    expect(fmtIn(99, 'INR')).toBe('₹99.00')
    expect(fmtIn(99, null)).toBe('₹99.00')
  })

  it("prints a store's own amounts in its currency", () => {
    expect(fmtIn(-1234.5, 'EUR', 'en')).toBe('€1,234.50')
  })

  it('shows that a balance is below zero', () => {
    const text = (value: number, currency?: string) => renderToStaticMarkup(createElement(Money, { value, currency, locale: 'en' })).split(/<[^>]*>/).join('')
    expect(text(-3.43)).toBe('−₹3.43')
    expect(text(3.43)).toBe('₹3.43')
    expect(text(-12.5, 'EUR')).toBe('−€12.50')
    expect([fmtBalance(-3.43), fmtBalance(120)]).toEqual(['−₹3.43', '₹120.00'])
  })

  it("reads times on the store's clock, wherever the page is drawn", () => {
    expect(fmtDate('2026-12-25T13:11:00Z', 'en', 'Asia/Kolkata')).toBe('25 Dec 2026, 06:41 pm')
    expect(fmtDate('2026-12-25T13:11:00Z', 'en', 'Europe/Berlin')).toBe('25 Dec 2026, 02:11 pm')
  })

  it('leaves out a note that is only a message id', () => {
    const t = useTranslations('controller.ecom')
    const note = (value: string) => walletEntryNote(t, { category: 'email', note: value })
    expect(note('email <b00c9693-302f@jeffistores.in>')).toBeNull()
    expect(note('sms message SM6b1f00 (estimated)')).toBeNull()
    expect(note('email → buyer@example.com')).toBe('email → buyer@example.com')
    expect(note('refund: email failed')).toBe('refund: email failed')
  })

  it('names how a sale was paid, never by its code', () => {
    const t = useTranslations('controller.ecom')
    const by = (gateway: string | null, is_cod = false) => paidWith(t, { gateway, is_cod })
    expect([by('razorpay'), by('razorpay_own'), by('razorpay_route')]).toEqual(['Razorpay', 'Razorpay', 'Razorpay'])
    expect([by('upi_manual'), by('stripe_own'), by('paypal_own')]).toEqual(['UPI', 'Stripe', 'PayPal'])
    expect([by('bank_transfer'), by('manual_method')]).toEqual(['Bank transfer', 'Paid to you directly'])
    expect([by(null), by(null, true), by('new_way')]).toEqual(['-', 'COD', 'New way'])
  })
})
