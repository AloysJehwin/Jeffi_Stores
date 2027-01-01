import { describe, it, expect, vi, beforeEach } from 'vitest'

const { query } = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@/lib/tenant-registry/shared', () => ({ controlPlanePool: () => ({ query }) }))

import { joinAddress } from '@controller/lib/kyb/intl'
import { saveKybProfile } from '@controller/lib/kyb/store'

describe('joinAddress', () => {
  it("writes the parts where the country writes them and ends with the country's name", () => {
    expect(joinAddress('DE', { line: 'Hauptstraße 1', city: 'Berlin', region: 'BE', postcode: '10115' })).toBe('Hauptstraße 1, 10115 Berlin, Germany')
    expect(joinAddress('GB', { line: '10 Downing Street', city: 'London', region: null, postcode: 'sw1a 2aa' })).toBe('10 Downing Street, London SW1A 2AA, United Kingdom')
    expect(joinAddress('US', { line: '1 Main St, Suite 2', city: 'Springfield', region: 'IL', postcode: '62701' })).toBe(
      '1 Main St, Suite 2, Springfield, Illinois 62701, United States'
    )
    expect(joinAddress('JP', { line: '1-1 Marunouchi', city: 'Chiyoda', region: '13', postcode: '100-0001' })).toBe('100-0001, Tokyo, Chiyoda, 1-1 Marunouchi, Japan')
  })

  it('leaves out the parts that are empty', () => {
    expect(joinAddress('US', { line: '1 Main St', city: 'Springfield', region: '', postcode: null })).toBe('1 Main St, Springfield, United States')
    expect(joinAddress('US', { line: '1 Main St', city: 'Springfield', region: null, postcode: '62701' })).toBe('1 Main St, Springfield 62701, United States')
  })
})

describe('saveKybProfile', () => {
  beforeEach(() => {
    query.mockReset()
  })
  const kycRow = (row: object) => query.mockImplementation(async (sql: string) => ({ rows: sql.startsWith('SELECT t.country') ? [row] : [] }))

  it("rebuilds a store abroad's business address the way its country writes one", async () => {
    kycRow({ country: 'DE', line: 'Hauptstraße 1', city: 'Berlin', region: null, postcode: '10115' })
    await saveKybProfile('t1', 'o1', { addressLine: 'Hauptstraße 1', city: 'Berlin', state: '', pincode: '10115' })
    expect(query).toHaveBeenLastCalledWith('UPDATE tenant_kyc SET business_address = $2 WHERE tenant_id = $1', ['t1', 'Hauptstraße 1, 10115 Berlin, Germany'])
  })

  it("keeps India's join", async () => {
    kycRow({ country: 'IN', line: '12 Market Road', city: 'Chennai', region: 'Tamil Nadu', postcode: '600001' })
    await saveKybProfile('t1', 'o1', { addressLine: '12 Market Road', city: 'Chennai', state: 'Tamil Nadu', pincode: '600001' })
    const [sql, params] = query.mock.calls.at(-1)!
    expect(sql).toContain("SET business_address = concat_ws(', ', address_line, address_city, nullif(trim(concat_ws(' ', address_state, address_pincode)), ''))")
    expect(params).toEqual(['t1'])
  })

  it('sets each column once, whatever the GST answer comes with', async () => {
    kycRow({ country: 'IN', line: null, city: null, region: null, postcode: null })
    for (const [answer, set] of [
      [{ gstRegistered: true, gstin: '27AAPFU0939F1ZV', gstExemptReason: null, gstExemptNote: null }, { gst_number: '27AAPFU0939F1ZV', gst_exempt_reason: null }],
      [{ gstRegistered: false, gstin: null, gstExemptReason: 'below_threshold' }, { gst_number: null, gst_exempt_reason: 'below_threshold' }],
    ] as const) {
      query.mockClear()
      await saveKybProfile('t1', 'o1', answer as never)
      const [sql, params] = query.mock.calls.find(([q]) => String(q).startsWith('UPDATE tenant_kyc SET'))!
      const columns = [...String(sql).matchAll(/(\w+) = \$(\d+)/g)].filter(m => m[1] !== 'tenant_id')
      expect(new Set(columns.map(m => m[1])).size).toBe(columns.length)
      expect(Object.fromEntries(columns.map(m => [m[1], params[Number(m[2]) - 1]]))).toMatchObject(set)
    }
  })

  it('leaves the business address of a store abroad with no street yet', async () => {
    kycRow({ country: 'DE', line: null, city: 'Berlin', region: null, postcode: '10115' })
    await saveKybProfile('t1', 'o1', { city: 'Berlin' })
    expect(query.mock.calls.some(([sql]) => String(sql).includes('business_address'))).toBe(false)
  })
})
