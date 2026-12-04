import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), getClient: vi.fn() }))

import { mapSalesTraffic, parseSettlement, settlementLines } from '@/lib/amazon/reports'

describe('Amazon reports', () => {
  it('maps sales and traffic by day and by child ASIN', () => {
    const r = mapSalesTraffic({
      salesAndTrafficByDate: [
        { date: '2026-10-10', salesByDate: { orderedProductSales: { amount: 1500.5 }, unitsOrdered: 3, totalOrderItems: 2, unitsRefunded: 0 }, trafficByDate: { sessions: 40, pageViews: 55, buyBoxPercentage: 92.5, unitSessionPercentage: 7.5 } },
      ],
      salesAndTrafficByAsin: [{ childAsin: 'B0X', sku: 'SKU1', salesByAsin: { orderedProductSales: { amount: 900 }, unitsOrdered: 2 }, trafficByAsin: { sessions: 10, pageViews: 12 } }, { salesByAsin: {} }],
    })
    expect(r.daily).toEqual([['2026-10-10', 1500.5, 3, 2, 0, 40, 55, 92.5, 7.5]])
    expect(r.byAsin).toEqual([{ asin: 'B0X', sku: 'SKU1', sales: 900, units: 2, sessions: 10, pageViews: 12, buyBox: null, unitSession: null }])
  })

  it('groups settlement rows by order and transaction for the shared ledger', () => {
    const head = ['settlement-id', 'transaction-type', 'order-id', 'amount-type', 'amount-description', 'amount', 'posted-date'].join('\t')
    const row = (...v: string[]) => v.join('\t')
    const tsv = [
      head,
      row('S1', 'Order', 'O1', 'ItemPrice', 'Principal', '1500', '05.10.2026'),
      row('S1', 'Order', 'O1', 'ItemFees', 'Commission', '-180', '05.10.2026'),
      row('S1', 'Order', 'O1', 'ItemWithheldTax', 'TCS-IGST', '-15', '05.10.2026'),
      row('S1', 'Refund', 'O2', 'ItemPrice', 'Principal', '-125', '2026-10-06'),
    ].join('\n')
    expect(settlementLines(tsv)).toEqual([
      { settlementRef: 'S1', externalOrderId: 'O1', lineType: 'sale', gross: 1500, commission: 180, fees: 0, taxWithheld: 15, net: 1305, postedOn: '2026-10-05' },
      { settlementRef: 'S1', externalOrderId: 'O2', lineType: 'refund', gross: -125, commission: 0, fees: 0, taxWithheld: 0, net: -125, postedOn: '2026-10-06' },
    ])
  })

  it('sums a settlement into sales, fees, refunds and TCS/TDS', () => {
    const head = ['settlement-id', 'settlement-start-date', 'settlement-end-date', 'deposit-date', 'total-amount', 'currency', 'transaction-type', 'amount-type', 'amount-description', 'amount'].join('\t')
    const row = (...v: string[]) => v.join('\t')
    const tsv = [
      head,
      row('S1', '2026-10-01', '2026-10-08', '2026-10-10', '1450.00', 'INR', '', '', '', ''),
      row('S1', '', '', '', '', '', 'Order', 'ItemPrice', 'Principal', '1500'),
      row('S1', '', '', '', '', '', 'Order', 'ItemPrice', 'Tax', '270'),
      row('S1', '', '', '', '', '', 'Order', 'ItemFees', 'Commission', '-180'),
      row('S1', '', '', '', '', '', 'Order', 'ItemWithheldTax', 'TCS-IGST', '-15'),
      row('S1', '', '', '', '', '', 'Refund', 'ItemPrice', 'Principal', '-125'),
    ].join('\n')
    expect(parseSettlement(tsv)).toMatchObject({ settlementId: 'S1', total: 1450, productSales: 1770, fees: -180, taxWithheld: -15, refunds: -125, other: 0 })
    expect(parseSettlement('')).toBeNull()
  })
})
