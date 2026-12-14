import { looksLikeOrderCode, type ScanResolve } from '@/lib/packing/logic'
import { call } from './packing-api'

export type ScanOutcome =
  | { kind: 'order'; orderId: string; orderNumber: string }
  | { kind: 'location'; bin: string }
  | { kind: 'item'; resolve: ScanResolve & { item?: any } }
  | { kind: 'none' }

/** Order numbers, invoice numbers and AWBs first (when the code looks like one), then products, serials, lots and bins. */
export async function classifyScan(code: string): Promise<ScanOutcome> {
  if (looksLikeOrderCode(code)) {
    const r = await call('/api/admin/packing/lookup', { method: 'POST', json: { code } })
    if (r.ok) return { kind: 'order', orderId: r.data.orderId, orderNumber: r.data.orderNumber }
  }
  const r = await call('/api/admin/scan/resolve', { method: 'POST', json: { code, also: ['order', 'location'] } })
  if (!r.ok) return { kind: 'none' }
  const d = r.data
  if (d.kind === 'order') return { kind: 'order', orderId: d.order.id, orderNumber: d.order.order_number }
  if (d.kind === 'location') return { kind: 'location', bin: d.location.display_code }
  if (['product', 'variant', 'serial', 'batch'].includes(d.kind)) return { kind: 'item', resolve: d }
  return { kind: 'none' }
}

/** A valid barcode the system did not know, saved to the unit of an open line. */
export const saveScannedBarcode = (sessionId: string, itemId: string, code: string) =>
  call(`/api/admin/packing/sessions/${sessionId}/barcode`, { method: 'POST', json: { code, itemId } })
