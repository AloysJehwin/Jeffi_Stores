// Shared by track.ts and the delivery providers (kept apart so neither imports the other).

export interface Tracking {
  awb: string
  status: string | null
  statusType: string | null
  shipmentStatus: string
  statusDateTime: string | null
  instructions: string | null
  pickUpDate: string | null
  expectedDelivery: string | null
  origin: string | null
  destination: string | null
  scans: Array<{ date: string | null; location: string | null; activity: string | null; instructions: string | null; scanType: string | null; status?: string | null }>
  // Own-carrier shipments (lib/shipping/manual-tracking.ts): the carrier's name and its tracking page.
  manual?: boolean
  carrier?: string | null
  trackingUrl?: string | null
}

export class TrackingError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}
