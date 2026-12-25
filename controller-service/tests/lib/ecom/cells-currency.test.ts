import { describe, it, expect } from 'vitest'
import { useTranslations } from 'next-intl'
import { abroadText, inr, money, otherSales, otherSalesText, rowRegion } from '@controller/components/admin/ecom/cells'

// next-intl is the English stand-in from the test setup, so this is the real catalog text.
const t = useTranslations('controller.console') as any

describe('a store amount in its own currency', () => {
  it('reads rupees exactly as inr()', () => {
    expect(money(1180, 'INR', 2)).toBe(inr(1180, 2))
    expect(money(1180, null, 2)).toBe('₹1,180.00')
    expect(money(-50, undefined)).toBe(inr(-50))
  })

  it('prints another currency in its own sign, never as rupees', () => {
    expect(money(118, 'EUR', 2)).toBe('€118.00')
    expect(money(1234, ' usd ')).toBe('$1,234')
    expect(money(-5, 'eur', 2)).toBe('−€5.00')
    expect(money(null, 'EUR')).toBe('—')
  })
})

describe('rowRegion and abroadText', () => {
  it('takes India for no country and the country currency for no currency', () => {
    expect(rowRegion({})).toEqual({ country: 'IN', currency: 'INR' })
    expect(rowRegion({ country: ' de ', currency: '' })).toEqual({ country: 'DE', currency: 'EUR' })
    expect(rowRegion({ country: 'DE', currency: 'usd' })).toEqual({ country: 'DE', currency: 'USD' })
  })

  it('names a store abroad and stays silent for one in India', () => {
    expect(abroadText({ country: 'DE' })).toBe('Germany · EUR')
    expect(abroadText({ country: 'in' })).toBeNull()
    expect(abroadText({})).toBeNull()
  })
})

describe('otherSales', () => {
  it('adds up each currency apart across the rows and counts its stores', () => {
    const rows: { gmv_30d_other?: Record<string, number> | null }[] = [{ gmv_30d_other: { EUR: 100 } }, { gmv_30d_other: { USD: 40, EUR: 18 } }, { gmv_30d_other: null }, {}]
    expect(otherSales(rows)).toEqual([
      { currency: 'EUR', amount: 118, stores: 2 },
      { currency: 'USD', amount: 40, stores: 1 },
    ])
    expect(otherSales([{ gmv_30d_other: null }])).toEqual([])
  })

  it('reads them out beside a rupee total', () => {
    const text = otherSalesText(t, [
      { currency: 'EUR', amount: 118, stores: 1 },
      { currency: 'USD', amount: 40, stores: 2 },
    ])
    expect(text).toBe('€118.00 from 1 store · $40.00 from 2 stores')
    expect(otherSalesText(t, null)).toBe('')
    expect(otherSalesText(t, [])).toBe('')
  })
})
