import type { ShipmentStatus } from '@/lib/shipping/shipment-status'

// Ship24's normalized statuses (docs.ship24.com/status: statusMilestone for the shipment, statusCode for the event) in
// our ten shipment statuses. An exception that may still resolve (a customs hold, a damaged parcel, a lost one) is a
// note on the current status that staff must act on, not a status of its own. A parcel Ship24 reports as returning
// (exception_return) starts its way back (rto_initiated); from then on its events are the rto_* statuses.

export interface Ship24Mapped {
  /** null: a note on the status the parcel already has. */
  status: ShipmentStatus | null
  needsAttention: boolean
}

const EXCEPTION_CODES = new Set(['customs_exception', 'customs_rejected', 'delivery_exception', 'exception_lost', 'exception_discarded', 'data_order_cancelled'])

const MILESTONES: Record<string, ShipmentStatus> = {
  info_received: 'created',
  in_transit: 'in_transit',
  out_for_delivery: 'out_for_delivery',
  failed_attempt: 'delivery_attempted',
  // Waiting at a pickup point: still on its way to the shopper (the carrier's words say where).
  available_for_pickup: 'in_transit',
  delivered: 'delivered',
}

// On the way back: where the parcel is on its return to the store.
const RETURN_MILESTONES: Record<string, ShipmentStatus> = {
  in_transit: 'rto_in_transit',
  failed_attempt: 'rto_in_transit',
  available_for_pickup: 'rto_in_transit',
  exception: 'rto_in_transit',
  out_for_delivery: 'rto_out_for_return',
  delivered: 'rto_delivered',
}

/**
 * Our status for one Ship24 event, or null for one that says nothing new (pending). `returning`: the parcel is
 * already on its way back to the store.
 */
export function mapShip24Event(e: { statusCode: string | null; statusMilestone: string | null }, returning = false): Ship24Mapped | null {
  const code = e.statusCode ?? ''
  const milestone = e.statusMilestone ?? ''
  if (code === 'exception_return') return { status: returning ? 'rto_in_transit' : 'rto_initiated', needsAttention: false }
  if (returning) {
    if (EXCEPTION_CODES.has(code)) return { status: null, needsAttention: true }
    const back = RETURN_MILESTONES[milestone]
    return back ? { status: back, needsAttention: false } : null
  }
  if (EXCEPTION_CODES.has(code) || milestone === 'exception') return { status: null, needsAttention: true }
  if (code === 'transit_handover') return { status: 'picked_up', needsAttention: false }
  if (code === 'data_order_created') return { status: 'created', needsAttention: false }
  const status = MILESTONES[milestone]
  return status ? { status, needsAttention: false } : null
}
