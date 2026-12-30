import { describe, expect, it } from 'vitest'
import { receiptToOpen, savedReceipt } from '@admin/app/(admin)/admin/purchase-orders/_components/receive-draft'

const S1 = 'shipment-1'

describe('a purchase order receipt draft', () => {
  it('keeps the shipment it was received against', () => {
    const saved = savedReceipt([{ id: 'l1', receive_qty: '4', shipment_id: S1 }, { id: 'l2', receive_qty: '0', shipment_id: S1 }], 'note', 'w1')
    expect(saved).toEqual({ lines: { l1: { id: 'l1', receive_qty: '4', shipment_id: S1 }, l2: { id: 'l2', receive_qty: '0', shipment_id: S1 } }, notes: 'note', warehouseId: 'w1', shipmentId: S1 })
    expect(savedReceipt([{ id: 'l1', receive_qty: '4', shipment_id: null }])?.shipmentId).toBeNull()
    expect(savedReceipt([])).toBeNull()
  })

  it('opening from a shipment never overwrites an earlier draft for something else', () => {
    const plain = savedReceipt([{ id: 'l1', receive_qty: '4' }])
    const forS1 = savedReceipt([{ id: 'l1', receive_qty: '4', shipment_id: S1 }])
    expect(receiptToOpen(null, S1)).toBe('shipment')
    expect(receiptToOpen(null, null)).toBe('fresh')
    expect(receiptToOpen(plain, S1)).toBe('savedKept')
    expect(receiptToOpen(forS1, 'shipment-2')).toBe('savedKept')
    expect(receiptToOpen(forS1, S1)).toBe('saved')
    expect(receiptToOpen(forS1, null)).toBe('saved')
  })
})
