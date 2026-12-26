import { describe, expect, it } from 'vitest'
import { indianPromise, reviewPromises } from '../../client/src/lib/indianTiles'

// Home tiles a store abroad leaves out: GST invoices, cash on delivery, UPI.
describe('indianPromise', () => {
  it('finds a GST, COD or UPI promise in any of the texts', () => {
    expect(indianPromise('GST invoice on every order')).toBe(true)
    expect(indianPromise('Business pricing', 'Claim GSTIN input credit')).toBe(true)
    expect(indianPromise('Cash on Delivery')).toBe(true)
    expect(indianPromise('COD available')).toBe(true)
    expect(indianPromise('Pay by UPI')).toBe(true)
  })
  it('keeps tiles without one', () => {
    expect(indianPromise('Free delivery above {amount}')).toBe(false)
    expect(indianPromise('In stock and ready to ship', null, undefined)).toBe(false)
    expect(indianPromise('Encoded', 'Upcoming')).toBe(false)
    expect(indianPromise()).toBe(false)
  })
})

describe('reviewPromises', () => {
  it('names a dispatch time only in an Indian store', () => {
    expect(reviewPromises(true)).toEqual(['sameDay', 'tracked', 'packaging'])
    expect(reviewPromises(false)).toEqual(['tracked', 'packaging'])
  })
})
