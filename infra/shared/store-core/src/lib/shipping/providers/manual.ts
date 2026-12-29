import 'server-only'
import type { DeliveryProvider, ProviderCapabilities } from '@/lib/shipping/providers/types'

// Orders the merchant ships with a carrier of their own and tracks by hand (lib/shipping/manual-tracking.ts).
// Nothing is booked or polled here: track() returns null, so the status sync skips these orders.

export const MANUAL_PROVIDER_ID = 'manual'

const CAPABILITIES: ProviderCapabilities = {
  multiPackage: false, webhook: false, billedCharges: false, courierChoice: false, pickupPerShipment: false, labelFormats: [],
}

const NOT_BOOKED = 'This order ships with your own carrier. Edit its tracking on the order page instead.'

export const manualProvider: DeliveryProvider = {
  id: MANUAL_PROVIDER_ID,
  label: 'Own carrier',
  capabilities: CAPABILITIES,
  async serviceability() {
    return { serviceable: false, pickup: false, cod: false, prepaid: false, error: NOT_BOOKED }
  },
  async verifyCredentials() {
    return 'unverified'
  },
  pickupLocations: {
    async list() {
      return []
    },
    async upsert() {
      return { ok: false, error: NOT_BOOKED }
    },
    async deactivate() {
      return { ok: false, error: NOT_BOOKED }
    },
    async setDefault() {
      return { ok: false, error: NOT_BOOKED }
    },
  },
  async transitDays() {
    return null
  },
  async quoteRate() {
    throw new Error(NOT_BOOKED)
  },
  async createShipment() {
    return { ok: false, status: 400, error: NOT_BOOKED }
  },
  async updateShipment() {
    return { ok: false, error: NOT_BOOKED }
  },
  // Nothing to cancel at a carrier: callers then clear the number from the order.
  async cancelShipment() {
    return { ok: true, raw: null }
  },
  async createReverseShipment() {
    throw new Error('Return pickups are not set up for orders shipped with your own carrier.')
  },
  async trackReverse() {
    return null
  },
  async track() {
    return null
  },
  async schedulePickup() {
    return { ok: false, error: NOT_BOOKED }
  },
  async pickupStatus() {
    return { pickedUp: false, rescheduledDate: null }
  },
  async printLabels() {
    return { ok: false, error: "Orders shipped with your own carrier have no label here: print it from your carrier's site.", status: 400 }
  },
}
