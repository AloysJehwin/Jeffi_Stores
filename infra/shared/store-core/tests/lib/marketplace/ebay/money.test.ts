import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { clearTokenCache } from '@/lib/marketplace/http'
import { ebayAdapter } from '@/lib/marketplace/ebay/adapter'
import { ebayClient } from '@/lib/marketplace/ebay/client'
import { payoutGap, parsePayout } from '@/lib/marketplace/ebay/money'
import { callsToday, countCall, limitLeft, resetCallCounts } from '@/lib/marketplace/ebay/limits'
import { connectedFields, fakeEbay, withTokens, type FakeEbay } from './fake-ebay'

beforeEach(() => {
  clearTokenCache()
  resetCallCounts()
})
afterEach(() => vi.unstubAllGlobals())

const usd = (value: string) => ({ value, currency: 'USD' })
const adapter = () => ebayAdapter({ mode: 'live', fields: connectedFields() }, { perSecond: 0, retryDelays: [] })

// getPayouts / getTransactions, documented form.
const payout = { payoutId: '6000123456', payoutStatus: 'SUCCEEDED', amount: usd('57.46'), payoutDate: '2027-01-05T03:00:00.000Z', transactionCount: 4, payoutInstrument: { instrumentType: 'PAYONEER', accountLastFourDigits: '4821' }, bankReference: 'PYN-998877' }
const transactions = [
  {
    transactionId: 'T-1', orderId: '12-34567-89012', transactionType: 'SALE', bookingEntry: 'CREDIT', transactionDate: '2026-12-20T09:16:30.000Z', amount: usd('52.40'), totalFeeAmount: usd('9.40'),
    orderLineItems: [{ lineItemId: '10001', marketplaceFees: [{ feeType: 'FINAL_VALUE_FEE', amount: usd('7.95') }, { feeType: 'FINAL_VALUE_FEE_FIXED_PER_ORDER', amount: usd('0.40') }, { feeType: 'INTERNATIONAL_FEE', amount: usd('1.05') }] }],
  },
  { transactionId: 'T-2', transactionType: 'NON_SALE_CHARGE', feeType: 'AD_FEE', bookingEntry: 'DEBIT', transactionDate: '2026-12-29T00:00:00.000Z', amount: usd('2.15'), references: [{ referenceId: '110000000001', referenceType: 'ITEM_ID' }] },
  { transactionId: 'T-3', orderId: '12-34567-89012', transactionType: 'REFUND', bookingEntry: 'DEBIT', transactionDate: '2027-01-02T00:00:00.000Z', amount: usd('28.91') },
  {
    transactionId: 'T-4', orderId: '23-45678-90123', transactionType: 'SALE', bookingEntry: 'CREDIT', transactionDate: '2026-12-21T14:00:05.000Z',
    amount: { value: '36.12', currency: 'USD', convertedFromValue: '34.25', convertedFromCurrency: 'EUR', exchangeRate: '1.0546' },
    orderLineItems: [{ lineItemId: '20001', marketplaceFees: [{ feeType: 'FINAL_VALUE_FEE', amount: usd('4.20') }] }],
  },
]

function withFinances(fake: FakeEbay) {
  return fake
    .on('GET', '/sell/finances/v1/payout', () => ({ total: 1, payouts: [payout] }))
    .on('GET', '/sell/finances/v1/transaction', c => ({ total: 4, transactions: c.url.searchParams.get('filter') === 'payoutId:{6000123456}' ? transactions : [] }))
    .on('GET', '/commerce/identity/v1/user/', () => ({ userId: 'u-9', username: 'store_seller', accountType: 'BUSINESS', registrationMarketplaceId: 'EBAY_US', businessAccount: { address: { country: 'IN' } } }))
}

describe('eBay payouts and fees', () => {
  it('a payout comes in with its lines, fees split, the currency kept, sums to the cent', async () => {
    const fake = withFinances(withTokens(fakeEbay()))
    const rows: any[] = await adapter().settlements({ from: '2027-01-01T00:00:00.000Z', to: '2027-01-31T23:59:59.000Z' })
    expect(rows.map(r => [r.lineType, r.externalOrderId, r.gross, r.commission, r.fees, r.net, r.currency])).toEqual([
      ['sale', '12-34567-89012', 61.8, 8.35, 1.05, 52.4, 'USD'],
      ['fee', null, 0, 0, 2.15, -2.15, 'USD'],
      ['refund', '12-34567-89012', -28.91, 0, 0, -28.91, 'USD'],
      ['sale', '23-45678-90123', 40.32, 4.2, 0, 36.12, 'USD'],
    ])
    expect(rows.every(r => r.settlementRef === '6000123456')).toBe(true)
    expect(rows[3].convertedFrom).toEqual({ value: 34.25, currency: 'EUR', rate: 1.0546 })
    expect(payoutGap(parsePayout(payout), rows)).toBe(0)
    expect(parsePayout(payout)).toMatchObject({ amount: 57.46, currency: 'USD', instrument: 'PAYONEER 4821', bankReference: 'PYN-998877' })
    const call = fake.callsTo('GET', '/sell/finances/v1/payout')[0]
    expect(call.url.origin).toBe('https://apiz.ebay.com')
    expect(call.url.searchParams.get('filter')).toBe('payoutDate:[2027-01-01T00:00:00.000Z..2027-01-31T23:59:59.000Z]')
    expect(call.headers['x-ebay-c-marketplace-id']).toBe('EBAY_US')
  })

  it('a refund\'s fee credit lowers the fees, and tax deducted on its own is tax withheld', async () => {
    const { transactionRow } = await import('@/lib/marketplace/ebay/money')
    const fee = (feeType: string, value: string) => ({ feeType, amount: usd(value) })
    const sale = transactionRow({ transactionType: 'SALE', bookingEntry: 'CREDIT', amount: usd('41.65'), orderLineItems: [{ marketplaceFees: [fee('FINAL_VALUE_FEE', '8.35')] }] }, 'P')
    const refund = transactionRow({ transactionType: 'REFUND', bookingEntry: 'DEBIT', amount: usd('41.65'), orderLineItems: [{ marketplaceFees: [fee('FINAL_VALUE_FEE', '8.35')] }] }, 'P')
    expect(sale.commission + refund.commission).toBe(0)
    expect([refund.gross, refund.net]).toEqual([-50, -41.65])
    const tds = transactionRow({ transactionType: 'NON_SALE_CHARGE', feeType: 'TAX_DEDUCTION_AT_SOURCE', bookingEntry: 'DEBIT', amount: usd('0.50') }, 'P')
    expect([tds.lineType, tds.fees, tds.taxWithheld, tds.net]).toEqual(['tax', 0, 0.5, -0.5])
  })

  it('reads a day from start to end in the store\'s zone, as full times', async () => {
    const { dayBoundUtc } = await import('@/lib/marketplace/ebay/money')
    expect(dayBoundUtc('2026-12-26', 'Asia/Kolkata')).toBe('2026-12-25T18:30:00.000Z')
    expect(dayBoundUtc('2026-12-26', 'Asia/Kolkata', true)).toBe('2026-12-26T18:29:59.999Z')
    expect(dayBoundUtc('2027-01-01T00:00:00.000Z', 'Asia/Kolkata')).toBe('2027-01-01T00:00:00.000Z')
  })

  it('refuses to read money of a UK or EU seller without signed calls, in words', async () => {
    const fake = withFinances(withTokens(fakeEbay()))
    fake.on('GET', '/commerce/identity/v1/user/', () => ({ userId: 'u', businessAccount: { address: { country: 'DE' } } }))
    await expect(adapter().settlements({ from: 'a', to: 'b' })).rejects.toThrow(/registered in the UK or the EU/)
  })
})

describe('eBay limits', () => {
  it('reads the selling limit and shows what is left', async () => {
    withTokens(fakeEbay()).on('GET', '/sell/account/v1/privilege', () => ({ sellerRegistrationCompleted: true, sellingLimit: { amount: usd('5000.00'), quantity: 100 } }))
    const a = adapter()
    expect(await a.limits({ quantity: 37, amount: 1234.56 })).toEqual({ limit: { quantity: 100, amount: 5000, currency: 'USD' }, left: { quantity: 63, amount: 3765.44, reached: false } })
    expect(limitLeft({ quantity: 10, amount: null, currency: null }, { quantity: 12, amount: 0 })).toEqual({ quantity: 0, amount: null, reached: true })
    expect((await a.test()).message).toBe('Connected to eBay. Selling limit: 100 items, 5000.00 USD a month.')
  })

  it('keeps within eBay\'s daily allowance per store and waits on a 429', async () => {
    const now = Date.parse('2026-12-26T12:00:00Z')
    for (let i = 0; i < 300; i++) countCall('store-x', 'graphql:createOrderCancellation', now)
    expect(() => countCall('store-x', 'graphql:createOrderCancellation', now)).toThrow(/300 calls a day/)
    expect(() => countCall('store-y', 'graphql:createOrderCancellation', now)).not.toThrow()
    expect(() => countCall('store-x', 'graphql:createOrderCancellation', now + 86_400_000)).not.toThrow()

    const fake = fakeEbay()
    let n = 0
    fake.on('GET', '/sell/account/v1/privilege', () => (++n === 1 ? { status: 429, body: { errors: [{ errorId: 2001, message: 'Too many requests' }] }, headers: { 'retry-after': '0' } } : { sellingLimit: null }))
    const waits: number[] = []
    const c = ebayClient({ env: 'production', getToken: async () => 't', paceKey: 'store-z', perSecond: 0, retryDelays: [5, 5], sleep: async ms => void waits.push(ms) })
    expect(await c.json({ api: 'account', path: '/sell/account/v1/privilege' })).toEqual({ sellingLimit: null })
    expect(waits).toEqual([0])
    expect(callsToday('store-z', 'account')).toBe(1)
  })
})
