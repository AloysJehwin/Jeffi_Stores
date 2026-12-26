import { describe, it, expect } from 'vitest'
import { usdFromInr, usdText } from '@controller/lib/ecom/usd'

describe('approximate dollars', () => {
  it('converts rupees at the given rate', () => {
    expect(usdFromInr(880, 88)).toBe(10)
    expect(usdFromInr(2235, 88)).toBeCloseTo(25.398, 3)
  })

  it('rounds to whole dollars from ten up and keeps cents below', () => {
    expect(usdText(2235, 88)).toBe('$25')
    expect(usdText(880, 88)).toBe('$10')
    expect(usdText(199, 88)).toBe('$2.26')
    expect(usdText(123456, 88)).toBe('$1,403')
  })
})
