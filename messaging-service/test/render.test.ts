import { describe, it, expect } from 'vitest'
import { render, missingKeys, withStoreCurrency, currencyPrefix } from '../src/render.js'
import { messagePriceInr, withMargin } from '@jeffi/pricing'
import { formatMoney } from '@jeffi/i18n'
import { CATALOG } from '../seed/catalog.js'

describe('render', () => {
  it('substitutes both token syntaxes, case-insensitively, and escapes html when asked', () => {
    expect(render('Hi {{Name}}, code {code}', { name: 'A<b>', code: 1 })).toBe('Hi A<b>, code 1')
    expect(render('<p>{{name}}</p>', { name: 'A<b>' }, true)).toBe('<p>A&lt;b&gt;</p>')
    expect(render('{{missing}}', {})).toBe('{{missing}}')
  })
  it('reports missing keys', () => {
    expect(missingKeys('{{a}} {{b}}', { a: 1 })).toEqual(['b'])
  })
})

describe('withStoreCurrency', () => {
  const text = 'Total ₹{{total}}, refund ₹{ refund_amount }, ₹500 off, ₹ {{credit}}'
  it('leaves a rupee store untouched and gives a store abroad its own sign before each amount token', () => {
    expect(withStoreCurrency(text, 'INR')).toBe(text)
    expect(withStoreCurrency(text, null)).toBe(text)
    expect(withStoreCurrency(text, 'EUR')).toBe('Total €{{total}}, refund €{ refund_amount }, ₹500 off, ₹ {{credit}}')
    expect(withStoreCurrency('₹{{total}}', 'usd')).toBe('${{total}}')
    expect(withStoreCurrency('₹{{total}}', 'CHF')).toBe('CHF\u00a0{{total}}')
    expect(withStoreCurrency('₹{{total}}', 'JPY')).toBe('¥{{total}}')
    expect(withStoreCurrency(null, 'EUR')).toBeNull()
    expect(render(withStoreCurrency('Paid ₹{{total}}', 'EUR'), { total: '49.90' })).toBe('Paid €49.90')
  })
  it("says India's words another way abroad, in every standard mail and SMS", () => {
    const indian = (text: string) => /\bAWB\b|\bPIN code\b|pincode|landmark|GSTIN|Delhivery/i.test(text.replace(/\{\{\w+\}\}/g, ''))
    const copy = CATALOG.filter(t => t.channel === 'email' || t.channel === 'sms').flatMap(t => [t.subject, t.preheader, t.body].filter(Boolean).map(text => [t.slug, text as string] as const))
    expect(copy.filter(([, text]) => indian(withStoreCurrency(text, 'EUR'))).map(([slug]) => slug)).toEqual([])
    expect(new Set(copy.filter(([, text]) => indian(text)).map(([slug]) => slug))).toEqual(new Set(['order/shipped', 'order/address-confirm', 'order/delivery-attempt-failed']))
    expect(withStoreCurrency('Shipped with {{courier}}. Track it with AWB {{awb}}.', 'EUR')).toBe('Shipped with {{courier}}. Track it with number {{awb}}.')
  })
  it('uses the prefix formatMoney prints', () => {
    for (const currency of ['INR', 'EUR', 'USD', 'CHF', 'GBP', 'JPY', 'AUD']) {
      expect(formatMoney(5, { currency }).startsWith(currencyPrefix(currency))).toBe(true)
    }
  })
})

describe('pricing', () => {
  it('applies the 40% public margin', () => {
    expect(withMargin(7)).toBe(9.8)
    expect(messagePriceInr('email')).toBe(0.07)
  })
})
