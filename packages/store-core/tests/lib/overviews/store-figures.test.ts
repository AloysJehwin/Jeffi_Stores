import { describe, expect, it } from 'vitest'
import { CURRENCY_COL, amountParam, billsInRupees, countText, wholeMoney } from '@/lib/overviews/store-figures'
import { bucketOf, formatKpi, periodSql, plural } from '@/lib/overviews/ops-kpi'
import { BOUNDS as SALES_BOUNDS, TODAY, inBucket, storeDay } from '@/lib/overviews/sales-documents'
import { BOUNDS as ORDER_BOUNDS, bucketSql } from '@/lib/overviews/orders'
import { BOUNDS as MARKETING_BOUNDS, inBucket as marketingBucket } from '@/lib/overviews/marketing'
import { inIst, istDay } from '@/lib/overviews/catalog'
import { rsLine, supplierAttention } from '@/lib/overviews/suppliers'
import { CASH_SALE_SQL } from '@/lib/overviews/cash-sale'
import { INVOICE_SQL } from '@/lib/overviews/invoices'
import { QUOTATION_SQL } from '@/lib/overviews/quotations'
import { SUBSCRIPTION_SQL } from '@/lib/overviews/subscriptions'
import { ENRICHMENT_STATE_SQL, enrichmentAttention, enrichmentState } from '@/lib/overviews/catalog-enrichment'
import { shelfAttention } from '@/lib/overviews/shelving'
import { programAttention, toLoyaltyTotals, toReferralTotals } from '@/lib/overviews/customer-programs'

const ZONE = '(SELECT public.store_tz())'

describe('store figures', () => {
  it('keeps the rupee text as it was', () => {
    expect(billsInRupees()).toBe(true)
    expect(billsInRupees(' inr ')).toBe(true)
    expect(countText(123456)).toBe('1,23,456')
    expect(wholeMoney(123456.4)).toBe('₹1,23,456')
    expect(amountParam(123456.4, 'INR')).toBe('1,23,456')
  })

  it('writes other currencies with their own sign and Western grouping', () => {
    expect(billsInRupees('EUR')).toBe(false)
    expect(countText(123456, 'EUR')).toBe('123,456')
    expect(wholeMoney(123456.4, 'EUR')).toBe('€123,456')
    expect(amountParam(123456.4, 'USD')).toBe('$123,456')
  })

  it('reads the currency in a query the overview already runs', () => {
    expect(CURRENCY_COL).toBe('(SELECT public.store_currency()) AS currency')
    for (const sql of [CASH_SALE_SQL.unlinked, INVOICE_SQL.pending, QUOTATION_SQL.pipeline, SUBSCRIPTION_SQL.snapshot, ENRICHMENT_STATE_SQL])
      expect(sql).toContain(CURRENCY_COL)
  })
})

describe('formatKpi and plural in the store currency', () => {
  it('keep the rupee text by default', () => {
    expect(formatKpi(150000, 'money')).toBe('Rs 1,50,000')
    expect(formatKpi(0.2959, 'money', 'INR')).toBe('Rs 0.30')
    expect(formatKpi(150000, 'count')).toBe('1,50,000')
    expect(plural(150000, 'order')).toBe('1,50,000 orders')
  })

  it('write euros and Western grouping for a store in euros', () => {
    expect(formatKpi(150000, 'money', 'EUR')).toBe('€150,000')
    expect(formatKpi(0.2959, 'money', 'EUR')).toBe('€0.30')
    expect(formatKpi(150000, 'count', 'EUR')).toBe('150,000')
    expect(formatKpi(0.5, 'pct', 'EUR')).toBe('50.0%')
    expect(formatKpi(null, 'money', 'EUR')).toBe('-')
    expect(plural(1, 'order', undefined, 'EUR')).toBe('1 order')
    expect(plural(150000, 'order', undefined, 'EUR')).toBe('150,000 orders')
  })
})

describe('overview SQL on the store clock', () => {
  it('dates bounds, days, buckets and hours in the store zone', () => {
    const p = { from: '2026-10-01', to: '2026-10-10' }
    const all = [
      SALES_BOUNDS, ORDER_BOUNDS, MARKETING_BOUNDS, TODAY, storeDay('x'), inBucket('x', 'week'), marketingBucket('x', 'week'),
      bucketSql('x', 'day'), bucketSql('x', 'month'), bucketOf('x', 'month'), inIst('x', 1, 2), istDay('x'),
      periodSql(p).cur('x'), periodSql(p).span('x'), CASH_SALE_SQL.byHour, CASH_SALE_SQL.today, INVOICE_SQL.aging,
    ]
    for (const sql of all) {
      expect(sql).toContain(ZONE)
      expect(sql).not.toContain('Asia/Kolkata')
    }
  })
})

describe('counts in the store grouping', () => {
  it('groups shelved units the store way', () => {
    const s = { warehouses: 1, locations: 10, used: 8, products_shelved: 5, unshelved_products: 2, unshelved_units: 150000, over_shelved: 0 }
    expect(shelfAttention(s)[0]).toMatchObject({ key: 'unshelved', sub: '1,50,000 units unassigned' })
    const abroad = shelfAttention({ ...s, currency: 'EUR' })[0]
    expect(abroad.sub).toBe('150,000 units unassigned')
    expect(abroad.i18n?.params).toMatchObject({ units: '150,000' })
  })

  it('groups loyalty points the store way', () => {
    const facts = { loyaltyOn: false, referralsOn: true, liability: 0, outstandingPoints: 150000, redeemableMembers: 0, minRedeemPoints: 100, staleJoined: 0, qualifyDays: 30 }
    expect(programAttention(facts, toLoyaltyTotals({}), toReferralTotals({}))[0].sub).toBe('1,50,000 points cannot be redeemed.')
    const abroad = programAttention(facts, toLoyaltyTotals({}), toReferralTotals({}), 'EUR')[0]
    expect(abroad).toMatchObject({ key: 'loyalty_off', sub: '150,000 points cannot be redeemed.' })
    expect(abroad.i18n?.params).toEqual({ points: '150,000' })
  })

  it('groups products never enriched the store way', () => {
    const notEnriched = (row: Record<string, unknown>) => enrichmentAttention(enrichmentState(row), 0).find(a => a.key === 'not_enriched')
    expect(notEnriched({ active: '150000', enriched: '0' })?.title).toBe('1,50,000 active products never enriched')
    expect(notEnriched({ active: '150000', enriched: '0', currency: 'EUR' })?.title).toBe('150,000 active products never enriched')
    expect(enrichmentState({ active: '1' })).not.toHaveProperty('currency')
  })
})

describe('supplier bills in the store currency', () => {
  it('writes a rupee money line as before, and an amount abroad in its own sign', () => {
    expect(rsLine(123456.4)).toBe('Rs 1,23,456')
    expect(rsLine(1234.6, 'EUR')).toBe('€1,235')
  })

  it('words bills due soon abroad in the store currency and keeps the rupee message', () => {
    const pay = { overdue_amount: 0, overdue_count: 0, due_soon_amount: 1500, due_soon_count: 2 }
    expect(supplierAttention([], pay, 0, 'EUR')).toMatchObject([
      { key: 'payables_due', title: '€1,500 due to suppliers in the next 7 days', i18n: { title: 'suppliers.abroad.payablesDue', params: { amount: '€1,500' } } },
    ])
    expect(supplierAttention([], pay, 0)).toMatchObject([
      { key: 'payables_due', title: 'Rs 1,500 due to suppliers in the next 7 days', i18n: { title: 'suppliers.payablesDue.title', params: { amount: '1,500' } } },
    ])
  })
})
