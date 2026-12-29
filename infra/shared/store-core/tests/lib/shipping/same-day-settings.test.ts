import { describe, it, expect } from 'vitest'
import { istParts, istInstant, sameDayWindow, nextDeliveryDay } from '@/lib/shipping/same-day-settings'

// India's clock from the zone helpers: the same answers as the fixed +05:30 maths they replace.
describe('same-day clock', () => {
  it("reads India's wall clock, crossing midnight", () => {
    expect(istParts(new Date('2026-12-01T18:29:00Z'))).toEqual({ date: '2026-12-01', minutes: 23 * 60 + 59, weekday: 2 })
    expect(istParts(new Date('2026-12-01T18:30:00Z'))).toEqual({ date: '2026-12-02', minutes: 0, weekday: 3 })
  })

  it('turns a time on an Indian calendar day into its instant', () => {
    expect(istInstant('2026-12-02', '13:30').toISOString()).toBe('2026-12-02T08:00:00.000Z')
    expect(istInstant('2026-12-02', '00:00').toISOString()).toBe('2026-12-01T18:30:00.000Z')
    expect(Number.isNaN(istInstant('2026-02-30', '12:00').getTime())).toBe(true)
  })

  it('opens before the cut-off on a working day only', () => {
    const s = { cutoff: '12:00', deliverBy: '21:00' }
    const open = sameDayWindow(new Date('2026-12-02T05:00:00Z'), s, null)
    expect(open).toEqual({ open: true, date: '2026-12-02', cutoffAt: new Date('2026-12-02T06:30:00Z'), promiseAt: new Date('2026-12-02T15:30:00Z') })
    expect(sameDayWindow(new Date('2026-12-02T06:30:00Z'), s, null)).toEqual({ open: false, reason: 'after_cutoff' })
    expect(sameDayWindow(new Date('2026-12-06T05:00:00Z'), s, null)).toEqual({ open: false, reason: 'closed_today' })
  })

  it('skips Sunday for the next delivery day', () => {
    expect(nextDeliveryDay('2026-12-05')).toBe('2026-12-07')
    expect(nextDeliveryDay('2026-12-02')).toBe('2026-12-03')
  })
})
