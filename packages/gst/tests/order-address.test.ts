import { describe, it, expect } from 'vitest'
import { orderAddressJoinSql, orderAddressSql, orderBillTo } from '../src/index'

// What Postgres makes of these is checked in packages/store-core/integration-tests/api-db/order-address.test.ts.

describe('orderAddressSql', () => {
  it('takes the copy on the order, and the row only when there is no copy', () => {
    const sql = orderAddressSql('o')
    expect(sql).toMatch(/^COALESCE\(NULLIF\(o\.shipping_address_snapshot, '\{\}'::jsonb\), \(SELECT /)
    expect(sql).toContain('FROM addresses adr WHERE adr.id = o.shipping_address_id')
  })

  it('reads one side of the order only', () => {
    expect(orderAddressSql('ord', 'billing')).toContain('ord.billing_address_snapshot')
    expect(orderAddressSql('ord', 'billing')).toContain('ord.billing_address_id')
    expect(orderAddressSql('ord', 'billing')).not.toContain('shipping')
    expect(orderAddressSql('ord')).not.toContain('billing')
  })
})

describe('orderAddressJoinSql', () => {
  it('gives the columns of the address book under the alias', () => {
    const sql = orderAddressJoinSql('sa', 'o')
    expect(sql).toMatch(/^LEFT JOIN LATERAL \(/)
    expect(sql).toMatch(/\) sa ON TRUE$/)
    for (const c of ['full_name', 'phone', 'address_line1', 'address_line2', 'landmark', 'city', 'state', 'state_code', 'postal_code', 'country', 'country_code'])
      expect(sql).toMatch(new RegExp(` AS ${c}\\b`))
  })

  it('reads the same address as the JSON form, on either side', () => {
    expect(orderAddressJoinSql('a', 'o')).toContain(orderAddressSql('o'))
    expect(orderAddressJoinSql('ba', 'o', 'billing')).toContain(orderAddressSql('o', 'billing'))
    expect(orderAddressJoinSql('ba', 'o', 'billing')).not.toContain('shipping')
  })

  it('knows a postcode saved as pincode', () => {
    expect(orderAddressJoinSql('a', 'o')).toContain("COALESCE(k.j->>'postal_code', k.j->>'pincode') AS postal_code")
  })
})

describe('orderBillTo', () => {
  const at = { full_name: 'Asha Rao', address_line1: '12 Old Road', city: 'Mysuru', state: 'Karnataka', postal_code: '570001' }
  it("is the order's GSTIN when its buyer is not the consignee, and nothing when it is", () => {
    const order = { ...at, address_phone: '9000000001', buyer_gstin: '33AAAPS1234S1ZH' }
    expect(orderBillTo({ ...order, billing_address: { ...at, phone: '9000000001' } })).toBeNull()
    expect(orderBillTo({ ...order, billing_address: null })).toBeNull()
    expect(orderBillTo({ ...order, billing_address: { ...at, city: 'Chennai', state: 'Tamil Nadu' } })).toEqual({ gstin: '33AAAPS1234S1ZH' })
    expect(orderBillTo({ ...order, buyer_gstin: undefined, billing_address: { ...at, full_name: 'Office' } })).toEqual({ gstin: null })
  })
})
