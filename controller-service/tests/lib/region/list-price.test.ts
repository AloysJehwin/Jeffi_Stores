import { describe, expect, it } from 'vitest'
import { listPrice, shareOff } from '@controller/lib/region/list-price'

describe('the regular price over a plan price', () => {
  it('is a round figure about 35% above the price', () => {
    expect(listPrice(2600)).toBe(4000)
    expect(listPrice(2654)).toBe(4000)
    expect(listPrice(5300)).toBe(8000)
    expect(listPrice(9000)).toBe(15000)
    expect(listPrice(499)).toBe(750)
    expect(listPrice(29)).toBe(45)
  })

  it('takes between a quarter and a little over two fifths off, whatever the price', () => {
    for (let price = 10; price < 200_000; price = Math.ceil(price * 1.01)) {
      const off = shareOff(price, listPrice(price)!)
      expect(off).toBeGreaterThan(0.24)
      expect(off).toBeLessThan(0.44)
    }
  })

  it('is not shown without a price', () => {
    expect(listPrice(0)).toBeNull()
    expect(listPrice(Number.NaN)).toBeNull()
  })
})
