import { describe, it, expect } from 'vitest'
import { orderAddressJoinSql, orderAddressSql, orderBillTo, typedCountry, writeOrderAddress, writeOrderBilling } from '../src/index'

// What Postgres makes of these is checked in infra/shared/store-core/integration-tests/api-db/order-address.test.ts.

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

describe('typedCountry', () => {
  it('is saved as name and code abroad, and never in an Indian store', () => {
    expect(typedCountry({ isIndia: false }, 'FR')).toEqual(['France', 'FR'])
    expect(typedCountry({ isIndia: false }, 'ZZ')).toEqual(['ZZ', 'ZZ'])
    expect(typedCountry({ isIndia: false }, '')).toBeNull()
    expect(typedCountry({ isIndia: true }, 'FR')).toBeNull()
  })
})

/** A database that answers each statement in turn and keeps what it was asked. */
const db = (...answers: any[]) => {
  const asked: { sql: string; params: any[] }[] = []
  return { asked, query: async (sql: string, params: any[] = []) => (asked.push({ sql, params }), answers.shift()) }
}
const asha = { name: 'Asha Rao', line1: '12 Old Road', city: 'Mysuru', state: 'Karnataka', postalCode: '570001' }

describe('writeOrderAddress', () => {
  it("writes the order's copy and leaves the address book alone", async () => {
    const c = db({ rowCount: 1 })
    await writeOrderAddress(c, 'o1', { ...asha, phone: '9000000001', country: ['France', 'FR'] })
    expect(c.asked).toHaveLength(1)
    expect(c.asked[0].sql).toContain('SET shipping_address_snapshot')
    expect(c.asked[0].params).toEqual(['Asha Rao', '12 Old Road', null, 'Mysuru', 'Karnataka', '570001', 'o1', '9000000001', 'France', 'FR'])
  })

  it('writes the row of an order without a copy, and keeps the phone and country it had when none is typed', async () => {
    const c = db({ rowCount: 0 }, { rowCount: 1 })
    await writeOrderAddress(c, 'o1', { name: 'Asha Rao' })
    expect(c.asked).toHaveLength(2)
    expect(c.asked[1].sql).toMatch(/^UPDATE addresses SET[\s\S]*WHERE user_id IS NULL/)
    expect(c.asked[1].params).toEqual(['Asha Rao', '', null, '', '', '', 'o1', null, null, null])
  })
})

describe('writeOrderBilling', () => {
  it("writes the order's copy, else its own billing row, else makes one", async () => {
    const copy = db({ rowCount: 1 }), own = db({ rowCount: 0 }, { rowCount: 1 }), made = db({ rowCount: 0 }, { rowCount: 0 }, { rowCount: 1 })
    await writeOrderBilling(copy, 'o1', { ...asha, line2: 'Floor 2', phone: '9000000001', country: ['France', 'FR'] })
    await writeOrderBilling(own, 'o1', asha)
    await writeOrderBilling(made, 'o1', { name: 'Office' })
    expect(copy.asked.map(q => q.params)).toEqual([['Asha Rao', '9000000001', '12 Old Road', 'Floor 2', 'Mysuru', 'Karnataka', '570001', 'o1', 'France', 'FR']])
    expect(own.asked).toHaveLength(2)
    expect(own.asked[1].sql).toMatch(/^UPDATE addresses a[\s\S]*a\.user_id IS NULL$/)
    expect(made.asked).toHaveLength(3)
    expect(made.asked[2].sql).toContain('INSERT INTO addresses')
    expect(made.asked[2].params).toEqual(['Office', null, '', null, '', '', '', 'o1', null, null])
  })

  it('without a buyer of its own takes the delivery address again, and drops only the row it had', async () => {
    const copy = db({ rowCount: 1 }), row = db({ rowCount: 0 }, { rows: [{ old: 'b1' }] }, { rowCount: 1 }), none = db({ rowCount: 0 }, { rows: [] })
    for (const c of [copy, row, none]) await writeOrderBilling(c, 'o1', null)
    expect(copy.asked).toHaveLength(1)
    expect(row.asked).toHaveLength(3)
    expect(row.asked[2].sql).toMatch(/^DELETE FROM addresses a WHERE a\.id = \$1 AND a\.user_id IS NULL/)
    expect(row.asked[2].params).toEqual(['b1'])
    expect(none.asked).toHaveLength(2)
  })
})
