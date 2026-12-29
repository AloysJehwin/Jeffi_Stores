import { describe, it, expect, vi } from 'vitest'
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(), queryMany: vi.fn(), query: vi.fn() }))
import { courierConsignee, courierPhone, delhiveryRefusal } from '@/lib/shipping/delhivery'

describe('courierConsignee', () => {
  it('cleans symbols, emoji and newlines', () => {
    const c = courierConsignee({ name: 'Ravi 😀 Kumar', phones: ['+91 94892 54099'], addressParts: ['No.12 #4th St; "Near" Temple & Bus Stop\n', 'Anna Nagar'], city: 'Chennai', state: 'Tamil Nadu' })
    expect(c).toMatchObject({ ok: true, name: 'Ravi Kumar', phone: '9489254099' })
    if (c.ok) expect(c.address).toBe('No.12 4th St Near Temple and Bus Stop, Anna Nagar')
  })
  it('refuses placeholders instead of sending them', () => {
    expect(courierPhone('9999999999')).toBeNull()
    expect(courierConsignee({ name: 'Customer', phones: [null], addressParts: ['x'] })).toMatchObject({ ok: false })
  })
  it('falls back to the second phone', () => {
    expect(courierConsignee({ name: 'Asha', phones: ['123', '08903031299'], addressParts: ['14 Gandhi Road, T Nagar'] })).toMatchObject({ ok: true, phone: '8903031299' })
  })
})

describe('delhiveryRefusal', () => {
  const saving = (why: string) => `Crashing while saving package due to exception ${why}. Package might have been partially saved.`
  it('says that Delhivery blocked the customer and that another try will not help', () => {
    const text = delhiveryRefusal(saving('suspicious order/consignee'))
    expect(text).toMatch(/^Delhivery has blocked this customer in its own system.*Trying again or changing the address will not help.*another courier/)
    expect(text).toContain(saving('suspicious order/consignee'))
    expect(delhiveryRefusal(saving('Shipment restricted based on historical delivery outcomes'))).toMatch(/blocked this customer's number/)
  })
  it('leaves any other remark as Delhivery wrote it', () => {
    const remark = saving("'110001 is non serviceable pincode'")
    expect(delhiveryRefusal(remark)).toBe(remark)
  })
})
