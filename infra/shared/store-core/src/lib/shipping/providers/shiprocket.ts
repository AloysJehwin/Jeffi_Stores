import 'server-only'
import { query, queryMany } from '@/lib/shared/db'
import { resolveShiprocketAuth } from '@/lib/integrations/resolve'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { resolveShiprocketStatus, rankOf, type ShipmentStatus } from '@/lib/shipping/shipment-status'
import { parseCourierDate } from '@/lib/shipping/courier-edd'
import { TrackingError } from '@/lib/shipping/tracking-types'
import { aggregatePackages } from '@/lib/shipping/providers/packages'
import { SHIPROCKET_COURIER_RULE_KEY, SHIPROCKET_PICKUP_KEY } from '@/lib/shipping/providers/types'
import type {
  DeliveryProvider,
  CreateShipmentRequest,
  CreateShipmentOutcome,
  ProviderTracking,
  PickupLocationInfo,
  LabelFormat,
} from '@/lib/shipping/providers/types'
import { resilientFetch } from '@jeffi/resilience'

// Every Shiprocket request and response shape lives in this file, behind typed helpers.
// Docs: https://apidocs.shiprocket.in/ (external API v1).

export const SHIPROCKET_BASE = 'https://apiv2.shiprocket.in/v1/external'
const TOKEN_TTL_MS = 9 * 24 * 60 * 60 * 1000
const FALLBACK_EMAIL = 'no-reply@jeffistores.in'

// ---- Response shapes (only the fields we read) ----------------------------------------------

interface SrCourier {
  courier_company_id: number
  courier_name: string
  rate: number
  freight_charge?: number
  cod_charges?: number
  cod?: number
  etd?: string
  estimated_delivery_days?: string | number
  rating?: number
  zone?: string
}
interface SrServiceability {
  status?: number
  message?: string
  data?: {
    available_courier_companies?: SrCourier[]
    recommended_courier_company_id?: number
    shiprocket_recommended_courier_id?: number
  }
}
interface SrPickupAddress {
  pickup_location: string
  address?: string
  address_2?: string
  city?: string
  state?: string
  pin_code?: string
  phone?: string
  status?: number
}
interface SrCreateOrder {
  order_id?: number
  shipment_id?: number
  status?: string
  awb_code?: string
  courier_name?: string
  message?: string
  errors?: Record<string, string[]>
}
interface SrAssignAwb {
  awb_assign_status?: number
  message?: string
  response?: { data?: { awb_code?: string; courier_name?: string; courier_company_id?: number; shipment_id?: number; order_id?: number } }
}
interface SrTrack {
  tracking_data?: {
    track_status?: number
    shipment_status?: number
    shipment_track?: Array<{
      awb_code?: string
      current_status?: string
      pickup_date?: string | null
      edd?: string | null
      origin?: string | null
      destination?: string | null
      weight?: string | number | null
      courier_name?: string | null
    }>
    shipment_track_activities?: Array<{ date?: string; status?: string; activity?: string; location?: string; 'sr-status'?: string | number; 'sr-status-label'?: string }> | null
    etd?: string | null
    error?: string
  }
}

// ---- Auth ------------------------------------------------------------------------------------

class ShiprocketHttpError extends Error {
  constructor(message: string, readonly status: number, readonly body?: unknown) {
    super(message)
  }
}

const tokenCache = new Map<string, { token: string; exp: number }>()

/** Logs in with an API user's email and password; the token is valid for 10 days. */
export async function shiprocketLogin(email: string, password: string): Promise<string> {
  const res = await resilientFetch('shiprocket:auth', `${SHIPROCKET_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
    cache: 'no-store',
  }, { retries: 0 })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data?.token) throw new ShiprocketHttpError(data?.message || 'Shiprocket login failed', res.status, data)
  return String(data.token)
}

async function authFor(tenantId?: string) {
  const id = tenantId ?? (await billingTenantId())
  const creds = await resolveShiprocketAuth(id)
  if (!creds) throw new TrackingError('Shiprocket is not configured', 503)
  return { id, creds, key: `${id}:${creds.email}` }
}

async function tokenFor(a: Awaited<ReturnType<typeof authFor>>, force = false): Promise<string> {
  const hit = tokenCache.get(a.key)
  if (!force && hit && hit.exp > Date.now()) return hit.token
  const token = await shiprocketLogin(a.creds.email, a.creds.password)
  tokenCache.set(a.key, { token, exp: Date.now() + TOKEN_TTL_MS })
  return token
}

/** One call; logs in again once on a 401. A non-2xx response throws ShiprocketHttpError with Shiprocket's message. */
async function sr<T>(tenantId: string | undefined, method: 'GET' | 'POST', path: string, opts: { body?: unknown; params?: Record<string, string | number> } = {}): Promise<T> {
  const a = await authFor(tenantId)
  const qs = opts.params ? `?${new URLSearchParams(Object.entries(opts.params).map(([k, v]) => [k, String(v)]))}` : ''
  const call = async (force: boolean) => {
    const token = await tokenFor(a, force)
    return resilientFetch(`shiprocket:${method === 'GET' ? 'read' : 'book'}`, `${SHIPROCKET_BASE}${path}${qs}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      cache: 'no-store',
    }, method === 'POST' ? { retries: 0 } : {})
  }
  let res = await call(false)
  if (res.status === 401) {
    tokenCache.delete(a.key)
    res = await call(true)
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ShiprocketHttpError(describe(data) || `Shiprocket ${res.status}`, res.status, data)
  return data as T
}

function describe(data: any): string {
  if (!data) return ''
  const errs = data.errors && typeof data.errors === 'object' ? Object.values(data.errors).flat().join('; ') : ''
  return [data.message, errs].filter(Boolean).join(': ')
}

// ---- Courier choice --------------------------------------------------------------------------

export type CourierRule = 'recommended' | 'cheapest' | 'fastest' | `pinned:${string}`

export function parseCourierRule(v: unknown): CourierRule {
  const s = String(v ?? '').trim()
  if (s === 'cheapest' || s === 'fastest') return s
  if (/^pinned:\d+$/.test(s)) return s as CourierRule
  return 'recommended'
}

const etaDays = (c: SrCourier): number => {
  const d = Number(c.estimated_delivery_days)
  return Number.isFinite(d) && d > 0 ? d : 99
}

export function pickCourier(list: SrCourier[], rule: CourierRule, recommendedId?: number | null): SrCourier | null {
  if (!list.length) return null
  const byRating = () => [...list].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || a.rate - b.rate)[0]
  if (rule.startsWith('pinned:')) {
    const id = Number(rule.slice(7))
    const hit = list.find(c => c.courier_company_id === id)
    if (hit) return hit
  }
  if (rule === 'cheapest') return [...list].sort((a, b) => a.rate - b.rate)[0]
  if (rule === 'fastest') return [...list].sort((a, b) => etaDays(a) - etaDays(b) || a.rate - b.rate)[0]
  return list.find(c => c.courier_company_id === recommendedId) ?? byRating()
}

async function loadCourierRule(): Promise<CourierRule> {
  const rows = await queryMany<{ value: string }>(`SELECT value FROM site_settings WHERE key = '${SHIPROCKET_COURIER_RULE_KEY}'`, []).catch(() => [])
  return parseCourierRule(rows?.[0]?.value)
}

async function couriers(tenantId: string | undefined, o: { originPin: string; destPin: string; cod: boolean; weightKg: number; isReturn?: boolean }) {
  try {
    const r = await sr<SrServiceability>(tenantId, 'GET', '/courier/serviceability/', {
      params: {
        pickup_postcode: o.originPin,
        delivery_postcode: o.destPin,
        cod: o.cod ? 1 : 0,
        weight: Math.max(0.1, o.weightKg),
        ...(o.isReturn ? { is_return: 1 } : {}),
      },
    })
    const list = r.data?.available_courier_companies ?? []
    return { list, recommendedId: r.data?.recommended_courier_company_id ?? r.data?.shiprocket_recommended_courier_id ?? null }
  } catch (e) {
    // 404 is how Shiprocket says "no courier serves this lane".
    if (e instanceof ShiprocketHttpError && e.status === 404) return { list: [] as SrCourier[], recommendedId: null }
    throw e
  }
}

// ---- Helpers ---------------------------------------------------------------------------------

const splitName = (full: string) => {
  const parts = full.trim().split(/\s+/)
  return { first: parts[0] || 'Customer', last: parts.slice(1).join(' ') }
}

const srDate = (ymd: string) => `${ymd} 10:00`

function toTracking(awb: string, data: SrTrack): ProviderTracking | null {
  const td = data.tracking_data
  const shipment = td?.shipment_track?.[0]
  if (!td || td.track_status === 0 || !shipment) return null
  const activities = td.shipment_track_activities ?? []
  const scans = activities.map(a => ({
    date: a.date ?? null,
    location: a.location ?? null,
    activity: a.activity ?? null,
    instructions: a.status ?? null,
    scanType: a['sr-status'] != null ? String(a['sr-status']) : null,
  }))
  const label = shipment.current_status ?? null
  const mapped = resolveShiprocketStatus(td.shipment_status, label, scans.map(s => ({ activity: s.activity, scanType: s.scanType, date: s.date })))
  const shipmentStatus: ShipmentStatus = mapped ?? 'created'
  return {
    awb: shipment.awb_code || awb,
    status: label,
    statusType: td.shipment_status != null ? String(td.shipment_status) : null,
    shipmentStatus,
    statusDateTime: scans[0]?.date ?? null,
    instructions: scans[0]?.activity ?? null,
    pickUpDate: shipment.pickup_date ?? null,
    expectedDelivery: parseCourierDate(td.etd ?? shipment.edd),
    origin: shipment.origin ?? null,
    destination: shipment.destination ?? null,
    scans,
    chargedWeightKg: shipment.weight != null && Number(shipment.weight) > 0 ? Number(shipment.weight) : null,
    courierName: shipment.courier_name ?? null,
    isNdr: shipmentStatus === 'delivery_attempted',
  }
}

async function shipmentIdsFor(awbs: string[]): Promise<number[]> {
  const rows = await queryMany<{ provider_shipment_id: string | null }>(
    `SELECT provider_shipment_id FROM orders WHERE awb_number = ANY($1::text[]) AND provider_shipment_id IS NOT NULL`,
    [awbs]
  ).catch(() => [])
  return rows.map(r => Number(r.provider_shipment_id)).filter(Number.isFinite)
}

async function createShipment(req: CreateShipmentRequest): Promise<CreateShipmentOutcome> {
  const parcel = aggregatePackages(req.packages)
  const c = req.consignee
  const cod = req.payment.mode === 'cod'
  let lane: Awaited<ReturnType<typeof couriers>>
  try {
    lane = await couriers(req.tenantId, { originPin: req.origin.pin, destPin: c.pin, cod, weightKg: parcel.weightKg })
  } catch (e) {
    return fail(e, 'Could not check Shiprocket couriers')
  }
  const rule = parseCourierRule(req.courierRule ?? (await loadCourierRule()))
  const courier = pickCourier(lane.list, rule, lane.recommendedId)
  if (!courier) return { ok: false, status: 422, error: 'No Shiprocket courier serves this pincode for this parcel.' }

  const { first, last } = splitName(c.name)
  let created: SrCreateOrder
  try {
    created = await sr<SrCreateOrder>(req.tenantId, 'POST', '/orders/create/adhoc', {
      body: {
        order_id: req.invoiceRef,
        order_date: srDate(req.orderDate),
        pickup_location: req.pickupLocation,
        billing_customer_name: first,
        billing_last_name: last,
        billing_address: c.address,
        billing_city: c.city,
        billing_pincode: c.pin,
        billing_state: c.state,
        billing_country: 'India',
        billing_email: c.email || FALLBACK_EMAIL,
        billing_phone: c.phone,
        shipping_is_billing: true,
        order_items: req.items.map(i => ({ name: i.name, sku: i.sku || i.name.slice(0, 40), units: i.units, selling_price: i.price, discount: 0, tax: 0, hsn: i.hsn || '' })),
        payment_method: cod ? 'COD' : 'Prepaid',
        sub_total: req.payment.totalAmount,
        length: parcel.lengthCm,
        breadth: parcel.breadthCm,
        height: parcel.heightCm,
        weight: parcel.weightKg,
        ...(req.ewayBill ? { ewaybill_no: req.ewayBill } : {}),
      },
    })
  } catch (e) {
    return fail(e, 'Shiprocket order creation failed')
  }
  if (!created.shipment_id) return { ok: false, status: 502, error: 'Shiprocket order creation failed', details: describe(created) || 'No shipment id returned' }

  const providerOrderId = created.order_id != null ? String(created.order_id) : null
  const providerShipmentId = String(created.shipment_id)
  let awb = created.awb_code || ''
  let courierName = created.courier_name || courier.courier_name

  if (!awb) {
    try {
      const a = await sr<SrAssignAwb>(req.tenantId, 'POST', '/courier/assign/awb', { body: { shipment_id: created.shipment_id, courier_id: courier.courier_company_id } })
      const d = a.response?.data
      awb = d?.awb_code || ''
      courierName = d?.courier_name || courierName
      if (!awb) throw new ShiprocketHttpError(a.message || 'No AWB assigned', 422, a)
    } catch (e) {
      // Don't leave a bookable order behind with no AWB.
      if (providerOrderId) await sr(req.tenantId, 'POST', '/orders/cancel', { body: { ids: [Number(providerOrderId)] } }).catch(() => {})
      return fail(e, 'Shiprocket could not assign an AWB')
    }
  }

  let estimatedDeliveryDate = parseCourierDate(courier.etd)
  if (!estimatedDeliveryDate && etaDays(courier) < 99) {
    const d = new Date()
    d.setDate(d.getDate() + etaDays(courier))
    estimatedDeliveryDate = d.toISOString().slice(0, 10)
  }
  return { ok: true, awb, providerOrderId, providerShipmentId, courierName, estimatedDeliveryDate }
}

function fail(e: unknown, fallback: string): { ok: false; status: number; error: string; details?: string } {
  if (e instanceof ShiprocketHttpError) {
    const status = e.status === 401 || e.status === 403 ? 503 : e.status >= 500 ? 502 : 422
    return { ok: false, status, error: fallback, details: e.message }
  }
  if (e instanceof TrackingError) return { ok: false, status: e.status, error: e.message }
  return { ok: false, status: 502, error: fallback, details: e instanceof Error ? e.message : String(e) }
}

export const shiprocketProvider: DeliveryProvider = {
  id: 'shiprocket',
  label: 'Shiprocket',
  capabilities: {
    multiPackage: false,
    webhook: true,
    billedCharges: false,
    courierChoice: true,
    pickupPerShipment: true,
    labelFormats: ['4x6', 'a4'],
  },

  async serviceability(pincode, opts, tenantId) {
    const pin = String(pincode ?? '').replace(/\D/g, '')
    const none = { serviceable: false, pickup: false, cod: false, prepaid: false }
    if (!/^\d{6}$/.test(pin)) return { ...none, error: 'A pincode is six digits.' }
    try {
      const { list } = await couriers(tenantId, { originPin: opts.originPin, destPin: pin, cod: opts.cod, weightKg: opts.weightKg })
      if (!list.length) return none
      return { serviceable: true, pickup: true, cod: opts.cod ? true : list.some(c => c.cod === 1), prepaid: true }
    } catch (e) {
      if (e instanceof TrackingError) return { ...none, error: 'Delivery partner not configured.', unconfigured: true }
      return { ...none, error: 'Could not reach the delivery partner.' }
    }
  },

  async transitDays(input, tenantId) {
    try {
      const lane = await couriers(tenantId, input)
      const courier = pickCourier(lane.list, await loadCourierRule(), lane.recommendedId)
      return courier && etaDays(courier) < 99 ? etaDays(courier) : null
    } catch {
      return null
    }
  },

  async verifyCredentials(creds) {
    try {
      await shiprocketLogin(String(creds.email ?? ''), String(creds.password ?? ''))
      return 'valid'
    } catch (e) {
      if (e instanceof ShiprocketHttpError && (e.status === 400 || e.status === 401 || e.status === 403 || e.status === 422)) return 'invalid'
      return 'unverified'
    }
  },

  pickupLocations: {
    async list(tenantId) {
      const r = await sr<{ data?: { shipping_address?: SrPickupAddress[] } }>(tenantId, 'GET', '/settings/company/pickup')
      return (r.data?.shipping_address ?? []).map((p): PickupLocationInfo => ({
        name: p.pickup_location,
        pin: String(p.pin_code ?? ''),
        phone: String(p.phone ?? ''),
        address: [p.address, p.address_2].filter(Boolean).join(', '),
        city: p.city ?? '',
        state: p.state ?? '',
        active: p.status !== 0,
      }))
    },
    async upsert(a, tenantId) {
      if (!a.city || !a.state) return { ok: false, error: 'Shiprocket needs the city and state of the pickup address.' }
      try {
        await sr(tenantId, 'POST', '/settings/company/addpickup', {
          body: {
            pickup_location: a.name,
            name: a.registeredName || a.name,
            email: a.email || FALLBACK_EMAIL,
            phone: a.phone,
            address: a.address,
            address_2: '',
            city: a.city,
            state: a.state,
            country: 'India',
            pin_code: a.pin,
          },
        })
        return { ok: true, remoteName: a.name }
      } catch (e) {
        // Re-adding an existing nickname is how an upsert looks here; the booking can still use it.
        if (e instanceof ShiprocketHttpError && /already|exist|duplicate/i.test(e.message)) return { ok: true, remoteName: a.name }
        return { ok: false, error: e instanceof Error ? e.message : String(e) }
      }
    },
    // Shiprocket's API can't remove a location: a booking just stops naming it.
    async deactivate() {
      return { ok: true }
    },
    // The default is ours: the nickname bookings use (site_settings shiprocket_pickup_location).
    async setDefault(name) {
      if (!name) return { ok: false, error: 'no pickup location name' }
      await query(
        `INSERT INTO site_settings (key, value, updated_at) VALUES ('${SHIPROCKET_PICKUP_KEY}', $1, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [name]
      )
      return { ok: true }
    },
  },

  async quoteRate(input, tenantId) {
    const weightKg = Math.max(0.1, input.chargedWeightGrams / 1000)
    const { list, recommendedId } = await couriers(tenantId, { originPin: input.originPin, destPin: input.destinationPin, cod: input.cod, weightKg })
    const c = pickCourier(list, await loadCourierRule(), recommendedId)
    if (!c) throw new Error('no rate')
    return { charge: Number(c.rate), zone: c.zone ?? '', chargedWeightGrams: input.chargedWeightGrams, courierName: c.courier_name, etaDays: etaDays(c) < 99 ? etaDays(c) : null }
  },

  createShipment,

  async updateShipment(ref, patch, tenantId) {
    if (!ref.providerOrderId) return { ok: false, error: 'This shipment has no Shiprocket order id to update.' }
    try {
      const raw = await sr(tenantId, 'POST', '/orders/update/adhoc', {
        body: {
          order_id: ref.providerOrderId,
          ...(patch.name ? { shipping_customer_name: patch.name } : {}),
          ...(patch.phone ? { shipping_phone: patch.phone } : {}),
          ...(patch.address ? { shipping_address: patch.address } : {}),
          ...(patch.weightGrams != null ? { weight: Math.max(0.1, patch.weightGrams / 1000) } : {}),
          ...(patch.lengthCm != null ? { length: patch.lengthCm } : {}),
          ...(patch.widthCm != null ? { breadth: patch.widthCm } : {}),
          ...(patch.heightCm != null ? { height: patch.heightCm } : {}),
        },
      })
      return { ok: true, raw }
    } catch (e) {
      return { ok: false, error: 'Shiprocket update failed', details: e instanceof Error ? e.message : String(e) }
    }
  },

  async cancelShipment(ref, tenantId) {
    try {
      let raw: unknown = null
      if (ref.awb) raw = await sr(tenantId, 'POST', '/orders/cancel/shipment/awbs', { body: { awbs: [ref.awb] } })
      if (ref.providerOrderId) raw = await sr(tenantId, 'POST', '/orders/cancel', { body: { ids: [Number(ref.providerOrderId)] } }).catch(e => (ref.awb ? raw : Promise.reject(e)))
      return { ok: true, raw }
    } catch (e) {
      return { ok: false, error: 'Shiprocket cancellation failed', details: e instanceof Error ? e.message : String(e) }
    }
  },

  async createReverseShipment(req) {
    const w = req.returnWarehouse
    const c = req.consignee
    const { first, last } = splitName(c.name)
    const created = await sr<SrCreateOrder>(req.tenantId, 'POST', '/orders/create/return', {
      body: {
        order_id: `RVP-${req.invoiceRef}`,
        order_date: srDate(req.orderDate),
        pickup_customer_name: first,
        pickup_last_name: last,
        pickup_address: c.address,
        pickup_city: c.city,
        pickup_state: c.state,
        pickup_country: 'India',
        pickup_pincode: c.pin,
        pickup_email: c.email || FALLBACK_EMAIL,
        pickup_phone: c.phone,
        shipping_customer_name: w?.name || 'Warehouse',
        shipping_address: w?.address || '',
        shipping_city: w?.city || '',
        shipping_state: w?.state || '',
        shipping_country: 'India',
        shipping_pincode: w?.pin || '',
        shipping_email: FALLBACK_EMAIL,
        shipping_phone: w?.phone || '',
        order_items: [{ name: req.productDesc, sku: req.orderRef, units: req.quantity, selling_price: req.totalAmount, hsn: '' }],
        payment_method: 'Prepaid',
        total_discount: 0,
        sub_total: req.totalAmount,
        length: 20,
        breadth: 15,
        height: 15,
        weight: req.weightKg,
      },
    })
    if (!created.shipment_id) throw new Error(describe(created) || 'Shiprocket return creation failed')
    let awb = created.awb_code || ''
    if (!awb) {
      const a = await sr<SrAssignAwb>(req.tenantId, 'POST', '/courier/assign/awb', { body: { shipment_id: created.shipment_id, is_return: 1 } })
      awb = a.response?.data?.awb_code || ''
    }
    if (!awb) throw new Error('No AWB returned by Shiprocket')
    return { awb, providerOrderId: created.order_id != null ? String(created.order_id) : null, providerShipmentId: String(created.shipment_id) }
  },

  async track(awb, tenantId) {
    const data = await sr<SrTrack>(tenantId, 'GET', `/courier/track/awb/${encodeURIComponent(awb)}`).catch(e => {
      if (e instanceof ShiprocketHttpError && e.status === 404) return null
      throw e instanceof ShiprocketHttpError ? new TrackingError('Tracking unavailable', 502) : e
    })
    return data ? toTracking(awb, data) : null
  },

  async trackReverse(awb, tenantId) {
    const t = await shiprocketProvider.track(awb, tenantId)
    return t ? { ...t, orderType: 'reverse' } : null
  },

  async schedulePickup(input, tenantId) {
    const ids = (input.shipmentIds ?? []).map(Number).filter(Number.isFinite)
    if (!ids.length) return { ok: false, error: 'No Shiprocket shipment ids to schedule' }
    try {
      const raw = await sr<{ pickup_status?: number; response?: { pickup_token_number?: string; pickup_scheduled_date?: string } }>(tenantId, 'POST', '/courier/generate/pickup', { body: { shipment_id: ids } })
      if (raw.pickup_status === 0) return { ok: false, error: 'Shiprocket rejected the pickup request', details: JSON.stringify(raw) }
      return { ok: true, pickupId: raw.response?.pickup_token_number ?? null, raw }
    } catch (e) {
      return { ok: false, error: 'Shiprocket rejected the pickup request', details: e instanceof Error ? e.message : String(e) }
    }
  },

  async pickupStatus(awbs, tenantId) {
    let pickedUp = false
    for (const awb of awbs) {
      const t = await shiprocketProvider.track(awb, tenantId).catch(() => null)
      if (t && rankOf(t.shipmentStatus as ShipmentStatus) >= rankOf('picked_up')) pickedUp = true
    }
    return { pickedUp, rescheduledDate: null }
  },

  async printLabels(awbs: string[], _format: LabelFormat, tenantId?: string) {
    const ids = await shipmentIdsFor(awbs)
    if (!ids.length) return { ok: false, error: 'No Shiprocket shipment found for this AWB' }
    try {
      const r = await sr<{ label_created?: number; label_url?: string; response?: string }>(tenantId, 'POST', '/courier/generate/label', { body: { shipment_id: ids } })
      if (!r.label_url) return { ok: false, error: r.response || 'Shiprocket returned no label', status: 502 }
      return { ok: true, kind: 'url', url: r.label_url }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Shiprocket label failed', status: 502 }
    }
  },
}
