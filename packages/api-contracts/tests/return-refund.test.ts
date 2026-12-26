import { describe, it, expect } from 'vitest'
import { lineRefund, returnRefund } from '../src/return-refund'

describe('lineRefund', () => {
  it('gives back the part of the line that was sent back', () => {
    expect(lineRefund(1798, 2, 2)).toBe(1798)
    expect(lineRefund(1798, 2, 1)).toBe(899)
    // A line less its discount share: a third of 89.99, to the cent, as the server stores it.
    expect(lineRefund(89.99, 3, 1)).toBe(30)
  })

  it('never gives back more than the line, nor anything for nothing', () => {
    expect(lineRefund(1798, 2, 5)).toBe(1798)
    expect(lineRefund(1798, 2, 0)).toBe(0)
    expect(lineRefund(1798, 0, 1)).toBe(0)
  })
})

describe('returnRefund', () => {
  it('takes the return charge off the total once', () => {
    expect(returnRefund([899, 899], 100)).toEqual({ gross: 1798, charge: 100, net: 1698 })
    expect(returnRefund([899], 0)).toEqual({ gross: 899, charge: 0, net: 899 })
  })

  it('keeps the total to what the order cost, and the charge to the total', () => {
    expect(returnRefund([600, 400], 0, 900)).toEqual({ gross: 900, charge: 0, net: 900 })
    expect(returnRefund([80], 100)).toEqual({ gross: 80, charge: 80, net: 0 })
  })
})
