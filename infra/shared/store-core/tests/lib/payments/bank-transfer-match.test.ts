import { describe, it, expect } from 'vitest'
import { compareReceipt, toLocalAmount } from '@/lib/payments/bank-transfer/match'

const expected = { utr: 'ABC12345678', paidOn: '2026-12-24', typedAmount: 1234.56, orderTotal: 1234.56, accountNumber: null }

describe('receipt amounts', () => {
  it('reads an Indian receipt as before, and no decimal comma', () => {
    expect(compareReceipt('Amount Paid: ₹1,234.56', expected).checks.amount).toBe('match')
    expect(compareReceipt('Betrag: 1.234,56 €', expected).checks.amount).not.toBe('match')
    expect(compareReceipt('Betrag: 1.234,56 €', { ...expected, currency: 'INR' }).checks.amount).not.toBe('match')
  })

  it("reads a receipt abroad in the store's sign and number style", () => {
    const de = { ...expected, currency: 'EUR' }
    expect(compareReceipt('Betrag: 1.234,56 €', de).checks.amount).toBe('match')
    expect(compareReceipt('EUR 1,234.56 sent', de).checks.amount).toBe('match')
    expect(compareReceipt('Überweisung 1 234,56 EUR', de).checks.amount).toBe('match')
    const other = compareReceipt('Betrag: 1.200,00 €', de)
    expect(other.checks.amount).toBe('mismatch')
    expect(other.fields.amount).toBe(1200)
  })

  it('reads either number style', () => {
    expect(toLocalAmount('1.234,56')).toBe(1234.56)
    expect(toLocalAmount('1,234.56')).toBe(1234.56)
    expect(toLocalAmount("1'234.50")).toBe(1234.5)
    expect(toLocalAmount('1.234')).toBe(1234)
    expect(toLocalAmount('12,5')).toBe(12.5)
  })
})
