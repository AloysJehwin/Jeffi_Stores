import { describe, it, expect } from 'vitest'
import { warehousePatchSchema, warehousePatchSchemaFor, warehouseSchema, warehouseSchemaFor } from '@/lib/warehouses/schemas'

describe('warehouseSchemaFor', () => {
  it('keeps the Indian shape for India', () => {
    expect(warehouseSchemaFor('IN')).toBe(warehouseSchema)
    expect(warehousePatchSchemaFor('IN')).toBe(warehousePatchSchema)
    expect(warehouseSchema.safeParse({ name: 'Main', pincode: '10115' }).success).toBe(false)
    expect(warehouseSchema.safeParse({ name: 'Main', pincode: '492001', phone: '9876543210' }).success).toBe(true)
  })

  it("checks a German store's postcode and keeps its phone in E.164", () => {
    const de = warehouseSchemaFor('DE')
    const ok = de.safeParse({ name: 'Hamburg', pincode: '20095', phone: '040 1234567' })
    expect(ok.success && ok.data).toMatchObject({ pincode: '20095', phone: '+49401234567' })
    expect(de.safeParse({ name: 'Hamburg', pincode: '492001' }).success).toBe(false)
    expect(de.safeParse({ name: 'Hamburg', pincode: '' }).success).toBe(true)
    expect(warehousePatchSchemaFor('DE').safeParse({ pincode: '20095' }).success).toBe(true)
  })
})
