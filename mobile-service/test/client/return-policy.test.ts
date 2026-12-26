import { describe, expect, it } from 'vitest'
import { resolveReturnPolicy } from '../../client/src/lib/return-policy'

describe('resolveReturnPolicy', () => {
  it('keeps the same answer without a minimum', () => {
    expect(resolveReturnPolicy({ productReturnWindowDays: null })).toEqual({
      returnAllowed: true,
      returnDays: 7,
      replacementAllowed: true,
      replacementDays: 7,
    })
    expect(resolveReturnPolicy({ brand: { return_window_days: 10 }, category: { return_window_days: 5 } }).returnDays).toBe(5)
    expect(resolveReturnPolicy({ productReturnWindowDays: '3' }).returnDays).toBe(3)
  })
  it('raises a shorter window to the minimum', () => {
    expect(resolveReturnPolicy({ productReturnWindowDays: 3, minReturnDays: 14 }).returnDays).toBe(14)
    expect(resolveReturnPolicy({ minReturnDays: 14 }).returnDays).toBe(14)
    expect(resolveReturnPolicy({ productReturnWindowDays: 30, minReturnDays: 14 }).returnDays).toBe(30)
  })
  it('leaves goods marked as not returnable so', () => {
    expect(resolveReturnPolicy({ productReturnWindowDays: 0, minReturnDays: 14 })).toMatchObject({ returnAllowed: false, returnDays: 0 })
    expect(resolveReturnPolicy({ brand: { return_allowed: false }, minReturnDays: 14 })).toMatchObject({ returnAllowed: false, returnDays: 0 })
  })
})
