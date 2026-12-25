import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const store = vi.hoisted(() => ({ region: null as unknown }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => store.region }))

import { bucketFor, delta, financialYear, parsePeriod, presetRange, previousPeriod, ratio, spanDays, istRangeSql, istToday, storeRangeSql } from '@/lib/overview/period'
import { storePeriod } from '@/lib/overview/store-period'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

const today = '2026-10-16'

describe('overview period', () => {
  it('builds presets in IST days', () => {
    expect(presetRange('today', today)).toEqual({ from: today, to: today })
    expect(presetRange('yesterday', today)).toEqual({ from: '2026-10-15', to: '2026-10-15' })
    expect(presetRange('30d', today)).toEqual({ from: '2026-09-17', to: today })
    expect(presetRange('last_month', today)).toEqual({ from: '2026-09-01', to: '2026-09-30' })
    expect(presetRange('fy', '2026-02-10')).toEqual({ from: '2025-04-01', to: '2026-02-10' })
  })
  it('names the whole financial year a day falls in, by the month it starts', () => {
    expect(financialYear('2027-02-10')).toEqual({ from: '2026-04-01', to: '2027-03-31' })
    expect(financialYear('2027-02-10', 1)).toEqual({ from: '2027-01-01', to: '2027-12-31' })
    expect(financialYear('2027-02-10', 7)).toEqual({ from: '2026-07-01', to: '2027-06-30' })
  })
  it('compares with the equal span before', () => {
    expect(previousPeriod({ from: '2026-10-01', to: '2026-10-16' })).toEqual({ from: '2026-09-15', to: '2026-09-30' })
  })
  it('falls back and clamps bad input', () => {
    expect(parsePeriod('x', today, today)).toEqual(presetRange('30d', today))
    expect(parsePeriod('2026-10-01', '2026-12-01', today)).toEqual({ from: '2026-10-01', to: today })
    expect(spanDays(parsePeriod('2020-01-01', today, today))).toBe(400)
  })
  it('picks the chart bucket and safe ratios', () => {
    expect(bucketFor({ from: '2026-10-01', to: '2026-10-16' })).toBe('day')
    expect(bucketFor(presetRange('90d', today))).toBe('week')
    expect(bucketFor(presetRange('fy', '2027-03-01'))).toBe('month')
    expect(delta(110, 100)).toBeCloseTo(0.1)
    expect(delta(5, 0)).toBeNull()
    expect(ratio(1, 0)).toBeNull()
  })
  it('renders an IST range predicate', () => {
    const r = istRangeSql('o.created_at', { from: '2026-10-01', to: '2026-10-16' }, 3)
    expect(r.sql).toContain('$3::date')
    expect(r.sql).toContain('$4::date + 1')
    expect(r.params).toEqual(['2026-10-01', '2026-10-16'])
  })
  it("renders a range predicate on the store's clock, India's for the platform", () => {
    expect(istRangeSql('o.created_at', { from: '2026-10-01', to: '2026-10-16' }, 3).sql).toBe(
      "o.created_at >= ($3::date)::timestamp AT TIME ZONE 'Asia/Kolkata' AND o.created_at < ($4::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'"
    )
    expect(storeRangeSql('o.created_at', { from: '2026-10-01', to: '2026-10-16' }, 1).sql).toBe(
      'o.created_at >= ($1::date)::timestamp AT TIME ZONE (SELECT public.store_tz()) AND o.created_at < ($2::date + 1)::timestamp AT TIME ZONE (SELECT public.store_tz())'
    )
  })
  it("counts today and the financial year by the store's clock and year", () => {
    const evening = new Date('2026-12-24T20:00:00Z')
    expect(istToday(evening)).toBe('2026-12-25')
    expect(istToday(evening, 'Europe/Berlin')).toBe('2026-12-24')
    expect(presetRange('fy', '2026-02-10', 1)).toEqual({ from: '2026-01-01', to: '2026-02-10' })
    expect(presetRange('fy', '2026-02-10', 7)).toEqual({ from: '2025-07-01', to: '2026-02-10' })
  })
})

describe('the period of a request', () => {
  const abroad = (country: string) => ({ country, isIndia: false, ...defaultsForCountry(country) })
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-24T20:00:00Z'), toFake: ['Date'] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it("counts by the store's own day and financial year", async () => {
    store.region = abroad('DE')
    expect(await storePeriod(null, null)).toEqual({ from: '2026-11-25', to: '2026-12-24' })
    expect(await storePeriod(null, null, 'fy')).toEqual({ from: '2026-01-01', to: '2026-12-24' })
    expect(await storePeriod('2026-12-01', '2026-12-31')).toEqual({ from: '2026-12-01', to: '2026-12-24' })
  })

  it("keeps India's day and April", async () => {
    store.region = INDIA_REGION
    expect(await storePeriod(null, null)).toEqual({ from: '2026-11-26', to: '2026-12-25' })
    expect(await storePeriod(null, null, 'fy')).toEqual({ from: '2026-04-01', to: '2026-12-25' })
    expect(await storePeriod('2026-12-01', '2026-12-31')).toEqual({ from: '2026-12-01', to: '2026-12-25' })
  })

  it('lets a store east of India ask for its today, which India has not reached', async () => {
    vi.setSystemTime(new Date('2026-12-24T15:00:00Z'))
    store.region = abroad('AU')
    expect(await storePeriod('2026-12-25', '2026-12-25')).toEqual({ from: '2026-12-25', to: '2026-12-25' })
    expect(await storePeriod(null, null, 'fy')).toEqual({ from: '2026-07-01', to: '2026-12-25' })
    store.region = INDIA_REGION
    expect(await storePeriod('2026-12-25', '2026-12-25')).toEqual({ from: '2026-11-25', to: '2026-12-24' })
  })
})
