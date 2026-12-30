import { describe, it, expect } from 'vitest'
import { placedAddress } from '@/lib/orders/placed-address'

const flat3 = { id: 'a3', full_name: 'Asha Rao', phone: '+919876543210', address_line1: '12 Lake Road', address_line2: 'Flat 3', landmark: null, city: 'Kochi', state: 'Kerala', postal_code: '682001' }
const flat5 = { ...flat3, id: 'a5', full_name: 'Ravi Menon', phone: '+919812345678', address_line2: 'Flat 5' }
const sent = (row: typeof flat3) => ({
  fullName: row.full_name, phone: row.phone, addressLine1: row.address_line1, addressLine2: row.address_line2, landmark: row.landmark,
  city: row.city, state: row.state, postalCode: row.postal_code,
})

describe('the saved address an order was placed with', () => {
  it('is the one that was picked, when two share the street, city and PIN', () => {
    expect(placedAddress([flat3, flat5], sent(flat5))).toEqual({ id: 'a5', copy: flat5 })
    expect(placedAddress([flat5, flat3], sent(flat3))).toEqual({ id: 'a3', copy: flat3 })
  })

  it('keeps on the order what was sent, when no saved one is quite the same', () => {
    const got = placedAddress([flat3, flat5], { ...sent(flat5), fullName: 'Meera Menon', addressLine2: '', landmark: 'Opposite the temple' })
    expect(got).toEqual({ id: 'a5', copy: { ...flat5, full_name: 'Meera Menon', address_line2: null, landmark: 'Opposite the temple' } })
  })

  it('takes the saved name, phone and state when none was sent, and what differs only in capitals', () => {
    expect(placedAddress([flat3], { addressLine1: '12 Lake Road', fullName: '', state: 'kerala' })).toEqual({ id: 'a3', copy: flat3 })
  })

  it('is nobody when none is saved', () => {
    expect(placedAddress([], sent(flat3))).toBeNull()
  })
})
