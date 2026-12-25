import { describe, it, expect } from 'vitest'
import { separateBilling } from '../../src/lib/billing-address.js'

const address = { full_name: 'Asha Rao', address_line1: '12 Old Road', address_line2: null, city: 'Kochi', state: 'Kerala', postal_code: '682001' }
const order = (billing_address: unknown, more = {}) => ({ ...address, address_phone: '+919000000001', billing_address, ...more })

describe('separateBilling', () => {
  it('is null without a billing address, and when it repeats the delivery address', () => {
    expect(separateBilling(order(null))).toBeNull()
    // The copy holds more than the paper prints, and a field left out counts as empty.
    const { address_line2: _none, ...copy } = address
    expect(separateBilling(order({ ...copy, id: 'a1', landmark: 'Near the lake', phone: '+919000000001' }))).toBeNull()
  })

  it('gives the billing address when any printed field differs, also when both links are gone', () => {
    const office = { ...address, address_line1: '1 Office Park', phone: '+919000000001' }
    expect(separateBilling(order(office, { shipping_address_id: null, billing_address_id: null }))).toBe(office)
    expect(separateBilling(order({ ...address, phone: '+919000000002' }))).not.toBeNull()
  })
})
