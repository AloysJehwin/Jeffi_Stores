import { describe, expect, it } from 'vitest'
import { purchasableNow } from '../../client/src/components/pdp/pdp'

// Launch and discontinue dates are days in the store's zone, whatever the phone's zone.
describe('purchasableNow', () => {
  const kolkataMorning = new Date('2026-12-25T00:30:00Z') // 06:00 in Kolkata, still 24 Dec in New York
  it('opens on the launch day itself', () => {
    expect(purchasableNow('2026-12-25', null, 'Asia/Kolkata', kolkataMorning)).toBe(true)
    expect(purchasableNow('2026-12-26', null, 'Asia/Kolkata', kolkataMorning)).toBe(false)
  })
  it('reads the day in the store zone', () => {
    expect(purchasableNow('2026-12-25', null, 'America/New_York', kolkataMorning)).toBe(false)
    expect(purchasableNow('2026-12-24', null, 'America/New_York', kolkataMorning)).toBe(true)
  })
  it('closes on the discontinue day', () => {
    expect(purchasableNow(null, '2026-12-25', 'Asia/Kolkata', kolkataMorning)).toBe(false)
    expect(purchasableNow(null, '2026-12-26', 'Asia/Kolkata', kolkataMorning)).toBe(true)
  })
  it('takes a timestamp a server wrote for a date column', () => {
    expect(purchasableNow('2026-12-24T18:30:00.000Z', null, 'Asia/Kolkata', kolkataMorning)).toBe(true)
  })
})
