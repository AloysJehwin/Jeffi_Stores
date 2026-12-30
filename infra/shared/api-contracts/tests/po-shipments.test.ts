import { describe, it, expect } from 'vitest'
import { checkPoShipmentLines, cleanFileName, fillTrackingUrl, isPoShipmentLate, poLeftToShip, poPaperPolicy, poShipmentErrors, poShipmentInput, sniffPoDocument } from '../src/po-shipments'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'

describe('purchase order shipments: shared rules', () => {
  it('reads a form as typed: empty fields are none, e-way bill digits without spaces, vehicle in capitals', () => {
    const r = poShipmentInput.safeParse({
      mode: 'transporter', carrier_name: 'Road Lines', tracking_number: ' LR-55 ', tracking_url: '', vehicle_number: 'tn 01 ab 1234',
      eway_bill_no: '1234 5678 9012', dispatched_on: '2026-12-30', expected_on: '2027-01-02', parcels: '3', weight_kg: '12.5',
      lines: [{ po_item_id: A, quantity: '4' }],
    })
    expect(r.success).toBe(true)
    if (!r.success) return
    expect(r.data).toMatchObject({ tracking_number: 'LR-55', tracking_url: null, vehicle_number: 'TN 01 AB 1234', eway_bill_no: '123456789012', parcels: 3, weight_kg: 12.5 })
  })

  it('names what is wrong per field, as keys', () => {
    const r = poShipmentInput.safeParse({ mode: 'courier', tracking_url: 'javascript:alert(1)', eway_bill_no: '12', expected_on: '2026-01-01', dispatched_on: '2026-02-01', lines: [{ po_item_id: A, quantity: 0 }] })
    expect(r.success).toBe(false)
    if (r.success) return
    expect(poShipmentErrors(r.error.issues)).toEqual({ carrier_name: 'carrierNeeded', tracking_url: 'badUrl', eway_bill_no: 'badEwayBill', expected_on: 'expectedBeforeDispatch', lines: 'pickLines' })
  })

  it('refuses a day that is not on the calendar and amounts that round to nothing, as field errors', () => {
    const L = '00000000-0000-4000-8000-000000000001'
    const errs = (v: Record<string, unknown>) => {
      const r = poShipmentInput.safeParse({ mode: 'courier', carrier_name: 'C', lines: [{ po_item_id: L, quantity: 1 }], ...v })
      return r.success ? {} : poShipmentErrors(r.error.issues)
    }
    expect(errs({ expected_on: '2026-02-31' })).toEqual({ expected_on: 'badDate' })
    expect(errs({ dispatched_on: '2026-13-01' })).toEqual({ dispatched_on: 'badDate' })
    expect(errs({ expected_on: '2028-02-29' })).toEqual({})
    expect(errs({ weight_kg: '0.0004' })).toEqual({ weight_kg: 'badNumber' })
    expect(errs({ lines: [{ po_item_id: L, quantity: '0.0004' }] })).toMatchObject({ lines: 'badNumber' })
    expect(errs({ lines: [{ po_item_id: L, quantity: '0.001' }] })).toEqual({})
  })

  it('sandboxes photos but not PDFs', () => {
    expect(poPaperPolicy('application/pdf')).not.toContain('sandbox')
    expect(poPaperPolicy('image/png')).toContain('sandbox')
    expect(poPaperPolicy(null)).toContain('sandbox')
  })

  it('own vehicle needs the vehicle number, not a carrier', () => {
    const r = poShipmentInput.safeParse({ mode: 'own_vehicle', lines: [{ po_item_id: A, quantity: 1 }] })
    expect(r.success).toBe(false)
    if (!r.success) expect(poShipmentErrors(r.error.issues)).toEqual({ vehicle_number: 'vehicleNeeded' })
  })

  it('what was received counts, with or without a shipment', () => {
    const left = poLeftToShip([{ id: A, quantity: 10, received: '6' }, { id: B, quantity: 5, received: null }], [{ po_item_id: B, quantity: 2 }])
    expect(left.get(A)).toBe(4)
    expect(left.get(B)).toBe(3)
  })

  it('never sends more than is left of a line', () => {
    const left = poLeftToShip([{ id: A, quantity: '10' }, { id: B, quantity: 5 }], [{ po_item_id: A, quantity: '6.5' }])
    expect(left.get(A)).toBe(3.5)
    expect(left.get(B)).toBe(5)
    expect(checkPoShipmentLines([{ po_item_id: A, quantity: 4 }], left)).toEqual({ ok: false, key: 'tooMany' })
    expect(checkPoShipmentLines([{ po_item_id: 'x', quantity: 1 }], left)).toEqual({ ok: false, key: 'unknownLine' })
    expect(checkPoShipmentLines([{ po_item_id: A, quantity: 3.5 }, { po_item_id: B, quantity: 0 }], left)).toEqual({ ok: true, lines: [{ po_item_id: A, quantity: 3.5 }] })
  })

  it('tells papers by their first bytes', () => {
    expect(sniffPoDocument(new TextEncoder().encode('%PDF-1.7 ...'))?.type).toBe('application/pdf')
    expect(sniffPoDocument(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))?.ext).toBe('jpg')
    expect(sniffPoDocument(new TextEncoder().encode('<html><script>'))).toBeNull()
    expect(cleanFileName('C:\\fake\\path\\in"voice<1>.pdf')).toBe('invoice1.pdf')
  })

  it('is late once the expected day is past and nothing arrived', () => {
    const open = { expected_on: '2026-12-29', received_at: null, cancelled_at: null }
    expect(isPoShipmentLate(open, '2026-12-30')).toBe(true)
    expect(isPoShipmentLate(open, '2026-12-29')).toBe(false)
    expect(isPoShipmentLate({ ...open, received_at: '2026-12-30' }, '2026-12-31')).toBe(false)
    expect(isPoShipmentLate({ ...open, status: 'delivered' }, '2026-12-31')).toBe(false)
  })

  it('fills the number into a carrier link', () => {
    expect(fillTrackingUrl('https://t.example/?n={number}', 'A B')).toBe('https://t.example/?n=A%20B')
    expect(fillTrackingUrl(null, 'x')).toBeNull()
  })
})
