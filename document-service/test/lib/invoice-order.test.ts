import { describe, it, expect } from 'vitest'
import { placeOfSupplyBlock, placeOfSupplyOf } from '../../src/lib/invoice-order'

// An order row as the paper loads it: the delivery address as columns, the billing address as JSON.
const ship = { full_name: 'Ravi Kumar', address_line1: '4 Lake View Road', address_line2: null, city: 'Mysuru', state: 'Karnataka', postal_code: '570001', address_phone: '9000000001' }
const bill = { full_name: 'Asha Traders', address_line1: '4 Mount Road', address_line2: null, city: 'Chennai', state: 'Tamil Nadu', postal_code: '600002', phone: '9000000002' }

describe('the place of supply an invoice prints', () => {
  it("is each block's own state without a buyer billed apart", () => {
    expect(placeOfSupplyOf({ ...ship, buyer_gstin: '33AAAPS1234S1ZH', billing_address: null })).toBe('')
    expect(placeOfSupplyOf({ ...ship, billing_address: { ...ship, phone: ship.address_phone } })).toBe('')
  })

  it("is a registered buyer's state when billed apart, else where the goods go", () => {
    expect(placeOfSupplyOf({ ...ship, billing_address: bill, buyer_gstin: '33AAAPS1234S1ZH' })).toBe('Tamil Nadu')
    expect(placeOfSupplyOf({ ...ship, billing_address: bill, buyer_gstin: null })).toBe('Karnataka')
    expect(placeOfSupplyOf({ ...ship, billing_address: bill, buyer_gstin: '01AAAPS1234S1ZH' })).toBe('Jammu and Kashmir')
  })

  it("stands in the buyer's block when the buyer's GSTIN decided it, else in the consignee's", () => {
    expect(placeOfSupplyBlock({ ...ship, billing_address: bill, buyer_gstin: '33AAAPS1234S1ZH' })).toBe('buyer')
    expect(placeOfSupplyBlock({ ...ship, billing_address: bill, buyer_gstin: null })).toBe('consignee')
  })
})
