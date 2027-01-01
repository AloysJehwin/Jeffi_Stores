import { describe, expect, it } from 'vitest'
import { priceEffects, priceFigures, salesBars, stepsIn, stockFigures, sumProfit, sumSales, versionAt, type SaleLine } from '@/lib/catalog/product-insights-shared'
import type { PriceVersion } from '@/lib/catalog/price-versions-shared'

const at = (day: string, hour = '06') => `${day}T${hour}:00:00.000Z`
const version = (n: number, value: number | null, day: string, change: number | null = null): PriceVersion => ({ n, value, exTax: value, change, at: at(day), by: n > 1 ? 'Asha' : null, history: false })
const line = (day: string, pieces: number, value: number, more: Partial<SaleLine> = {}): SaleLine => ({
  order: `o-${day}-${value}`,
  at: Date.parse(at(day, '12')),
  day,
  item: 'product',
  pieces,
  value,
  paid: value,
  counts: true,
  net: value,
  cost: pieces * 50,
  goods: pieces * 50,
  ...more,
})

const CUR = { from: '2026-02-01', to: '2026-02-28' }
const PREV = { from: '2026-01-04', to: '2026-01-31' }
const dayOf = (iso: string) => iso.slice(0, 10)

describe('sums of a product', () => {
  const sold = line('2026-02-02', 2, 200, { paid: 180, net: 180 })
  // Refunded in full: the money went back, the goods did not.
  const refunded = line('2026-02-03', 1, 100, { counts: false, net: 0, cost: 50 })
  const uncosted = line('2026-02-04', 1, 100, { net: null, cost: null, goods: null })

  it('counts paid sales, and the price got after discounts', () => {
    expect(sumSales([sold, refunded, uncosted])).toEqual({ revenue: 300, orders: 2, units: 3, avgPrice: 280 / 3, discount: 20 })
    expect(sumSales([])).toEqual({ revenue: 0, orders: 0, units: 0, avgPrice: null, discount: 0 })
  })

  it('takes a refunded order as a cost, and leaves a sale without a cost out', () => {
    expect(sumProfit([sold, refunded, uncosted])).toMatchObject({ profit: 30, margin: 30 / 180, costPerPiece: 50, discount: 20, lines: 2, costedLines: 1 })
    expect(sumProfit([uncosted])).toMatchObject({ profit: null, margin: null, costPerPiece: null, lines: 1, costedLines: 0 })
  })
})

describe('the price of an item', () => {
  const versions = [version(1, 120, '2025-01-10'), version(2, 110, '2026-01-20', -8.3), version(3, 100, '2026-02-15', -9.1)]

  it('knows the price of a moment', () => {
    expect(versionAt(versions, Date.parse(at('2026-02-15', '05')))?.value).toBe(110)
    expect(versionAt(versions, Date.parse(at('2026-02-15')))?.value).toBe(100)
    expect(versionAt(versions, Date.parse(at('2024-01-01')))).toBeNull()
  })

  it('counts changes per period and compares what was got with what was shown', () => {
    const lines = [line('2026-02-10', 1, 110), line('2026-02-20', 3, 300, { paid: 270 }), line('2026-01-10', 1, 120)]
    expect(priceFigures(versions, lines, { cur: CUR, prev: PREV, dayOf })).toMatchObject({ now: 100, before: 110, changes: 1, changesBefore: 1, low: 100, high: 120, got: 95, shown: 102.5, gotBefore: 120 })
  })

  it('leaves a price that ended more than a year ago out of the lowest and highest', () => {
    const old = [version(1, 10, '2023-01-01'), version(2, 100, '2024-01-01'), version(3, 90, '2026-02-10')]
    expect(priceFigures(old, [], { cur: CUR, prev: PREV, dayOf })).toMatchObject({ low: 90, high: 100, got: null, shown: null })
  })

  it('starts the line with the price that stood before the period', () => {
    const steps = versions.map(v => ({ day: dayOf(v.at), value: v.value }))
    expect(stepsIn(CUR, steps)).toEqual([
      { day: '2026-02-01', value: 110 },
      { day: '2026-02-15', value: 100 },
    ])
  })
})

describe('what each change did', () => {
  const now = Date.parse(at('2026-03-20'))
  const born = Date.parse(at('2025-01-10'))
  const versions = [version(1, 120, '2025-01-10'), version(2, 100, '2026-02-01', -16.7), version(3, 110, '2026-02-09', 10), version(4, 115, '2026-02-10', 4.5), version(5, 100, '2026-03-19', -13)]
  const lines = [line('2026-01-25', 7, 840), line('2026-02-03', 8, 800), line('2026-02-12', 14, 1610)]
  const effects = priceEffects(versions, lines, { now, born, money: true })

  it('compares fourteen days before with the days after, cut at the next change', () => {
    const e = effects.find(x => x.id === '2')!
    expect(e.before).toEqual({ days: 14, units: 0.5, revenue: 60, profit: 35 })
    expect(e.after).toEqual({ days: 8, units: 1, revenue: 100, profit: 50 })
    expect(e.again).toBeNull()
  })

  it('says when it is too early, and when the price changed again first', () => {
    expect(effects[0]).toMatchObject({ id: '5', after: null, again: null })
    expect(effects.find(x => x.id === '3')).toMatchObject({ after: null, again: 1 })
  })

  it('has no days before for a product that began with the price', () => {
    expect(priceEffects(versions.slice(0, 2), lines, { now, born: Date.parse(versions[1].at), money: true })[0].before).toBeNull()
  })

  it('keeps profit from who may not see it, and says nothing where a cost is unknown', () => {
    expect(priceEffects(versions, lines, { now, born, money: false }).every(e => (e.before?.profit ?? null) === null && (e.after?.profit ?? null) === null)).toBe(true)
    const unknown = priceEffects(versions, [line('2026-02-03', 8, 800, { net: null, cost: null })], { now, born, money: true })
    expect(unknown.find(x => x.id === '2')!.after).toMatchObject({ units: 1, profit: null })
  })
})

describe('bars and stock', () => {
  it('has a bar per day, and whole weeks from the last day back for a longer period', () => {
    const days = salesBars(CUR, [line('2026-02-02', 2, 200), line('2026-02-02', 1, 90), line('2026-01-31', 9, 900)])
    expect(days.bucket).toBe('day')
    expect(days.bars).toHaveLength(28)
    expect(days.bars[1]).toEqual({ from: '2026-02-02', to: '2026-02-02', units: 3, revenue: 290 })

    const weeks = salesBars({ from: '2026-01-01', to: '2026-02-28' }, [line('2026-01-01', 1, 100), line('2026-02-22', 2, 200)])
    expect(weeks.bucket).toBe('week')
    expect(weeks.bars[0]).toEqual({ from: '2026-01-01', to: '2026-01-03', units: 1, revenue: 100 })
    expect(weeks.bars.at(-1)).toEqual({ from: '2026-02-22', to: '2026-02-28', units: 2, revenue: 200 })
  })

  it('works out how long the stock lasts', () => {
    expect(stockFigures({ onHand: 40, value: 2000, uncosted: 0 }, 20, 30)).toMatchObject({ daysLeft: 60, sellThrough: 20 / 60 })
    expect(stockFigures({ onHand: 40, value: null, uncosted: 40 }, 0, 30)).toMatchObject({ daysLeft: null, sellThrough: 0 })
  })
})
