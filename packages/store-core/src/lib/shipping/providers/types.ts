import type { Tracking } from '@/lib/shipping/tracking-types'
import type { PincodeServiceability } from '@/lib/shipping/delhivery'

export type ProviderId = 'delhivery' | 'shiprocket'
export const PROVIDER_IDS: ProviderId[] = ['delhivery', 'shiprocket']
/** A coded carrier or a courier added in the controller's provider registry (its slug). */
export type CarrierId = string

// site_settings keys
export const SHIPROCKET_WEBHOOK_TOKEN_KEY = 'shiprocket_webhook_token'
export const SHIPROCKET_COURIER_RULE_KEY = 'shiprocket_courier_rule'
export const SHIPROCKET_PICKUP_KEY = 'shiprocket_pickup_location'

export interface ProviderCapabilities {
  /** One booking can carry several boxes (otherwise they are summed into one parcel). */
  multiPackage: boolean
  /** Pushes status changes to our webhook; the poll stays as a fallback either way. */
  webhook: boolean
  /** Wallet true-up from the carrier's invoice (billedCharges). */
  billedCharges: boolean
  /** Picks the courier per booking (Shiprocket aggregates several). */
  courierChoice: boolean
  /** Pickup is scheduled per shipment ids rather than per warehouse and count. */
  pickupPerShipment: boolean
  labelFormats: Array<'4x6' | 'a4'>
}

export interface ProviderPackage {
  weightGrams: number
  lengthCm: number
  breadthCm: number
  heightCm: number
}

export interface ServiceabilityOptions {
  originPin: string
  cod: boolean
  weightKg: number
}

/** Delhivery's two modes of transport; Express is what fast delivery books. */
export type ServiceMode = 'surface' | 'express'

export interface TransitInput {
  originPin: string
  destPin: string
  cod: boolean
  weightKg: number
  mode?: ServiceMode
}

export interface PickupAddress {
  name: string
  phone: string
  pin: string
  address: string
  city?: string
  state?: string
  email?: string
  registeredName?: string
}

export interface PickupLocationInfo {
  /** The name or id the carrier knows it by; what a booking carries as pickup location. */
  name: string
  pin: string
  phone: string
  address: string
  city: string
  state: string
  active: boolean
  isDefault?: boolean
}

export interface RateQuoteInput {
  destinationPin: string
  originPin: string
  cod: boolean
  /** Charged (volumetric-aware) weight of the carton. */
  chargedWeightGrams: number
  actualWeightGrams?: number
  lengthCm?: number
  breadthCm?: number
  heightCm?: number
  mode?: ServiceMode
}

export interface RateQuote {
  charge: number
  zone: string
  chargedWeightGrams: number
  courierName?: string | null
  etaDays?: number | null
}

export interface ShipmentItem {
  name: string
  sku?: string
  units: number
  price: number
  hsn?: string
}

export interface CreateShipmentRequest {
  tenantId: string
  orderRef: string
  /** Unique reference per attempt, so a retry never collides with an earlier one. */
  invoiceRef: string
  orderDate: string
  consignee: { name: string; phone: string; address: string; city: string; state: string; pin: string; email?: string }
  payment: { mode: 'cod' | 'prepaid'; codAmount: number; totalAmount: number }
  /** Measured boxes from the packing station, or the single estimated parcel. */
  packages: ProviderPackage[]
  pickupLocation: string
  origin: { pin: string; address: string; phone: string; sellerName: string; city: string; state: string }
  items: ShipmentItem[]
  productDesc: string
  ewayBill?: string | null
  /** Shiprocket: courier rule override for this booking. */
  courierRule?: string
  /** same_day / next_day book Delhivery Express with NDD and keep the promised date instead of the courier's TAT. */
  speed?: 'standard' | 'same_day' | 'next_day'
}

export type CreateShipmentOutcome =
  | {
      ok: true
      awb: string
      providerOrderId?: string | null
      providerShipmentId?: string | null
      courierName?: string | null
      sortCode?: string | null
      estimatedDeliveryDate?: string | null
    }
  | { ok: false; status: number; error: string; code?: string; details?: string }

export interface UpdateShipmentInput {
  name?: string | null
  phone?: string | null
  address?: string | null
  productDesc?: string | null
  weightGrams?: number | null
  heightCm?: number | null
  widthCm?: number | null
  lengthCm?: number | null
}

export interface ShipmentRef {
  awb: string
  providerOrderId?: string | null
  providerShipmentId?: string | null
}

export interface ReverseShipmentRequest {
  tenantId: string
  invoiceRef: string
  orderRef: string
  orderDate: string
  consignee: { name: string; phone: string; address: string; city: string; state: string; pin: string; email?: string }
  totalAmount: number
  weightKg: number
  quantity: number
  productDesc: string
  returnWarehouse?: { name: string; pin: string; phone: string; address: string; city: string; state: string }
}

export interface ReverseShipmentOutcome {
  awb: string
  providerOrderId?: string | null
  providerShipmentId?: string | null
}

/** Live tracking, normalised. `chargedWeightKg` is what the carrier billed on, when it says. */
export type ProviderTracking = Tracking & { chargedWeightKg?: number | null; courierName?: string | null; isNdr?: boolean }

export interface PickupScheduleInput {
  pickupDate: string
  pickupLocation: string
  awbs: string[]
  /** Shiprocket pickups are booked per shipment id. */
  shipmentIds?: string[]
}

export type PickupScheduleOutcome =
  | { ok: true; pickupId: string | null; raw: unknown }
  | { ok: false; error: string; details?: string }

export interface PickupPollResult {
  pickedUp: boolean
  rescheduledDate: string | null
}

export type LabelFormat = '4x6' | 'a4'

export type LabelOutcome =
  | { ok: true; kind: 'pdf'; pdf: ArrayBuffer }
  | { ok: true; kind: 'url'; url: string }
  | { ok: false; error: string; status?: number }

export interface BilledCharges {
  total: number
  freight: number
  codCharge: number
  oda: number
  gross: number
  tax: number
  chargedWeightG: number
  zone: string | null
}

export interface BilledChargesQuery {
  awb: string
  settledStatus: 'Delivered' | 'RTO' | 'DTO'
  chargedWeightG: number
  originPin: string
  destPin: string
  paymentType?: 'Pre-paid' | 'COD'
}

export type CredentialCheck = 'valid' | 'invalid' | 'unverified'

/** One carrier behind the same calls. Every method resolves credentials for `tenantId` itself. */
export interface DeliveryProvider {
  readonly id: CarrierId
  readonly label: string
  readonly capabilities: ProviderCapabilities

  serviceability(pincode: string, opts: ServiceabilityOptions, tenantId?: string): Promise<PincodeServiceability>
  /** Credentials a new account would save; does not store them. Delhivery: `{ token }`; Shiprocket: `{ email, password }`. */
  verifyCredentials(creds: Record<string, string>): Promise<CredentialCheck>

  pickupLocations: {
    list(tenantId?: string): Promise<PickupLocationInfo[]>
    /** Creates or updates the location at the carrier; resolves to the name/id a booking should carry. */
    upsert(address: PickupAddress, tenantId?: string): Promise<{ ok: true; remoteName: string } | { ok: false; error: string }>
    deactivate(remoteName: string, tenantId?: string): Promise<{ ok: boolean; error?: string }>
    setDefault(remoteName: string, tenantId?: string): Promise<{ ok: boolean; error?: string }>
  }

  /** Carrier-quoted transit days for a lane; null when the carrier cannot say. Never throws. */
  transitDays(input: TransitInput, tenantId?: string): Promise<number | null>

  quoteRate(input: RateQuoteInput, tenantId?: string): Promise<RateQuote>

  createShipment(req: CreateShipmentRequest): Promise<CreateShipmentOutcome>
  updateShipment(ref: ShipmentRef, patch: UpdateShipmentInput, tenantId?: string): Promise<{ ok: true; raw: unknown } | { ok: false; error: string; details?: string }>
  cancelShipment(ref: ShipmentRef, tenantId?: string): Promise<{ ok: true; raw: unknown } | { ok: false; error: string; details?: string }>

  createReverseShipment(req: ReverseShipmentRequest): Promise<ReverseShipmentOutcome>
  trackReverse(awb: string, tenantId?: string): Promise<(ProviderTracking & Record<string, unknown>) | null>

  /** Null when the carrier has no record of the AWB. Throws TrackingError when it is down or unconfigured. */
  track(awb: string, tenantId?: string): Promise<ProviderTracking | null>

  schedulePickup(input: PickupScheduleInput, tenantId?: string): Promise<PickupScheduleOutcome>
  pickupStatus(awbs: string[], tenantId?: string): Promise<PickupPollResult>

  printLabels(awbs: string[], format: LabelFormat, tenantId?: string): Promise<LabelOutcome>

  billedCharges?(q: BilledChargesQuery, tenantId?: string): Promise<BilledCharges | null>
}
