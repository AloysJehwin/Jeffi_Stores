import { describe, it, expect } from 'vitest'
import {
  CLASSIC_METHOD_TYPES,
  MANUAL_METHOD_TYPES,
  methodProblem,
  normalizeMethod,
  offeredMethodTypes,
  parseManualMethods,
  payeeLabelKey,
  publicManualMethod,
  shopperManualMethods,
  type ManualMethod,
} from '@/lib/payments/manual-methods/catalog'

const method = (over: Partial<ManualMethod>): ManualMethod => ({
  id: 'm1',
  type: 'paypal',
  name: 'Pay',
  payee: {},
  link: '',
  qrUrl: '',
  instructions: '',
  requireReference: false,
  requireScreenshot: false,
  enabled: true,
  ...over,
})

describe('manual method types', () => {
  it('keeps the ten classic types first and in their order', () => {
    expect(CLASSIC_METHOD_TYPES).toEqual(['paypal', 'wise', 'intl_bank', 'zelle', 'venmo', 'cash_app', 'interac', 'pix', 'mpesa', 'other'])
    expect(MANUAL_METHOD_TYPES).toHaveLength(20)
  })

  it('offers India the classic list, and the same before the region is known', () => {
    expect(offeredMethodTypes({ country: 'IN', isIndia: true })).toEqual([...CLASSIC_METHOD_TYPES])
    expect(offeredMethodTypes(undefined)).toEqual([...CLASSIC_METHOD_TYPES])
  })

  it("puts a store's own schemes first, a national one before SEPA, and 'other' last", () => {
    expect(offeredMethodTypes({ country: 'SE', isIndia: false }).slice(0, 2)).toEqual(['swish', 'sepa'])
    expect(offeredMethodTypes({ country: 'GB', isIndia: false }).slice(0, 2)).toEqual(['uk_bank', 'sepa'])
    expect(offeredMethodTypes({ country: 'US', isIndia: false }).slice(0, 3)).toEqual(['zelle', 'venmo', 'cash_app'])
    const nz = offeredMethodTypes({ country: 'NZ', isIndia: false })
    expect(nz).toHaveLength(20)
    expect(nz[0]).toBe('paypal')
    expect(nz.at(-1)).toBe('other')
  })

  it('keeps a saved type in the list', () => {
    expect(offeredMethodTypes({ country: 'IN', isIndia: true }, ['spei'])).toEqual([...CLASSIC_METHOD_TYPES, 'spei'])
  })

  it('labels a field by type where its meaning differs', () => {
    expect(payeeLabelKey('uk_bank', 'routing')).toBe('sortCode')
    expect(payeeLabelKey('intl_bank', 'routing')).toBe('routing')
    expect(payeeLabelKey('sepa', 'account')).toBe('account.sepa')
  })

  it('reads the newer types with their own fields and keeps classic methods as they were', () => {
    const stored = JSON.stringify([
      { id: 'abcd1', type: 'sepa', name: 'SEPA', payee: { holder: 'Shop', account: 'DE89 3704 0044 0532 0130 00', swift: 'COBADEFFXXX', routing: 'x' } },
      { id: 'abcd2', type: 'paypal', name: 'PayPal', payee: { account: 'pay@shop.example' } },
    ])
    const [sepa, paypal] = parseManualMethods(stored)
    expect(sepa.payee).toEqual({ holder: 'Shop', account: 'DE89 3704 0044 0532 0130 00', swift: 'COBADEFFXXX' })
    expect(paypal).toEqual(normalizeMethod({ id: 'abcd2', type: 'paypal', name: 'PayPal', payee: { account: 'pay@shop.example' } }))
  })

  it("needs a newer type's own fields, and lets QR Ph and TWINT stand on a link or QR alone", () => {
    expect(methodProblem(method({ type: 'uk_bank', payee: { holder: 'Shop', account: '12345678' } }))).toBe('payee')
    expect(methodProblem(method({ type: 'spei', link: 'https://pay.example' }))).toBe('payee')
    expect(methodProblem(method({ type: 'qrph', qrUrl: 'https://cdn.example/qr.png' }))).toBeNull()
    expect(methodProblem(method({ type: 'twint', link: 'https://pay.example' }))).toBeNull()
    expect(methodProblem(method({ type: 'paypal', link: 'https://paypal.me/shop' }))).toBeNull()
  })
})

describe('publicManualMethod', () => {
  const payee = (type: string, given: Record<string, string>) => publicManualMethod(normalizeMethod({ type, name: 'x', payee: given })!).payee

  it('shows an IBAN and a BIC in capitals, and any other account as it was typed', () => {
    expect(payee('sepa', { holder: 'Muster', account: 'de89 3704 0044 0532 0130 00', swift: 'cobadeffxxx' })).toEqual({ holder: 'Muster', account: 'DE89 3704 0044 0532 0130 00', swift: 'COBADEFFXXX' })
    expect(payee('intl_bank', { holder: 'Muster', account: 'acc-12 x' })).toEqual({ holder: 'Muster', account: 'acc-12 x' })
    expect(payee('paypal', { account: 'shop@example.com' })).toEqual({ account: 'shop@example.com' })
  })
})

describe('shopperManualMethods', () => {
  const ready = method({ link: 'https://paypal.me/shop' })
  const bank = method({ id: 'm2', type: 'wise', name: 'Wise' })
  it('hides the manual PayPal only while the automatic one stands in for it', () => {
    expect(shopperManualMethods({ manualMethods: [ready] }).map(m => m.id)).toEqual(['m1'])
    expect(shopperManualMethods({ manualMethods: [ready], hiddenManualTypes: ['paypal'] })).toEqual([])
    expect(shopperManualMethods({ manualMethods: [ready, bank], hiddenManualTypes: ['paypal'] }).every(m => m.type !== 'paypal')).toBe(true)
  })
})

