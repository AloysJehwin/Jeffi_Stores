import { describe, expect, it } from 'vitest'
import { istToday, matchPreset, presetRange } from '@/lib/finance/overview-period'

// 22:00 UTC on 10 May: already the 11th in India and Tokyo, still the 10th in New York.
const now = new Date('2026-05-10T22:00:00Z')

describe('finance periods in the store zone', () => {
  it('keeps India when no region is given', () => {
    expect(istToday(now)).toBe('2026-05-11')
    expect(presetRange('7d', now)).toEqual({ from: '2026-05-05', to: '2026-05-11' })
    expect(presetRange('fy', now)).toEqual({ from: '2026-04-01', to: '2026-05-11' })
  })

  it("counts days on the store's calendar", () => {
    expect(istToday(now, 'America/New_York')).toBe('2026-05-10')
    expect(presetRange('month', now, { timeZone: 'America/New_York' })).toEqual({ from: '2026-05-01', to: '2026-05-10' })
  })

  it("starts the financial year in the store's month", () => {
    expect(presetRange('fy', now, { timeZone: 'Asia/Tokyo', fyStartMonth: 1 })).toEqual({ from: '2026-01-01', to: '2026-05-11' })
    expect(presetRange('fy', now, { timeZone: 'Australia/Sydney', fyStartMonth: 7 })).toEqual({ from: '2025-07-01', to: '2026-05-11' })
  })

  it('matches a preset read with the same region', () => {
    const region = { timeZone: 'America/New_York', fyStartMonth: 1 }
    expect(matchPreset(presetRange('fy', now, region), now, region)).toBe('fy')
  })
})
