// A purchase order's saved receipt (on the server or in this browser): its lines by item, and the shipment it is received against.

export type SavedReceipt = { lines: Record<string, Record<string, unknown>>; notes: string; warehouseId: string | null; shipmentId: string | null }

/** A saved draft from its lines; each line carries the shipment, if any. A draft without lines is none. */
export function savedReceipt(lines: unknown, notes = '', warehouseId: string | null = null): SavedReceipt | null {
  if (!Array.isArray(lines) || !lines.length) return null
  const byId: SavedReceipt['lines'] = {}
  let shipmentId: string | null = null
  for (const l of lines as Array<Record<string, unknown>>) {
    if (!l || typeof l.id !== 'string') continue
    byId[l.id] = l
    if (typeof l.shipment_id === 'string') shipmentId = l.shipment_id
  }
  return { lines: byId, notes, warehouseId, shipmentId }
}

/** What opens: a saved draft for the same thing is resumed; one for something else is kept, never overwritten by a shipment. */
export function receiptToOpen(saved: SavedReceipt | null, shipmentId: string | null): 'fresh' | 'shipment' | 'saved' | 'savedKept' {
  if (!saved) return shipmentId ? 'shipment' : 'fresh'
  if (!shipmentId || saved.shipmentId === shipmentId) return 'saved'
  return 'savedKept'
}
