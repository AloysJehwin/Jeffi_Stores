import 'server-only'
import { resolveDelhiveryToken } from '@/lib/integrations/resolve'
import {
  checkPincodeServiceability,
  verifyDelhiveryToken,
  listDelhiveryPickupLocations,
  createDelhiveryPickupLocation,
  deactivateDelhiveryPickupLocation,
  setDefaultPickupLocation,
  createRVPShipment,
  fetchDelhiveryInvoiceCharges,
} from '@/lib/shipping/delhivery'
import { fetchDelhiveryA4Label, DelhiveryLabelError } from '@/lib/documents/delhivery-label'
import { resolveShipmentStatus } from '@/lib/shipping/shipment-status'
import { extractCourierEdd } from '@/lib/shipping/courier-edd'
import { TrackingError } from '@/lib/shipping/tracking-types'
import { aggregatePackages } from '@/lib/shipping/providers/packages'
import type {
  DeliveryProvider,
  CreateShipmentRequest,
  CreateShipmentOutcome,
  ProviderTracking,
  PickupPollResult,
  LabelFormat,
} from '@/lib/shipping/providers/types'
import { resilientFetch } from '@jeffi/resilience'

const BASE = 'https://track.delhivery.com'
const CREATE_URL = `${BASE}/api/cmu/create.json`
const EDIT_URL = `${BASE}/api/p/edit`
const PICKUP_URL = `${BASE}/fm/request/new/`
const RATE_URL = `${BASE}/api/kinko/v1/invoice/charges/.json`

const PICKED_UP_TYPES = new Set(['PU', 'IT', 'RAD', 'OT', 'OD', 'DL', 'RTO', 'RTRN', 'RTO-IT', 'RTO-OT', 'RTO-OFD', 'RTO-DL'])
const EXCEPTION_TYPES = new Set(['UD', 'NDR', 'HOLD', 'LOST', 'MIS'])

function addBusinessDays(from: Date, days: number): Date {
  const d = new Date(from)
  let added = 0
  while (added < days) {
    d.setDate(d.getDate() + 1)
    if (d.getDay() !== 0) added++ // skip Sundays
  }
  return d
}

/** Resolve a Delhivery status type to a canonical code (walks scans for ambiguous types). */
function resolveStatusCode(rawType: string, scans: { scanType?: string | null; activity?: string | null }[]): string {
  if (!EXCEPTION_TYPES.has(rawType) && rawType !== 'PP' && rawType !== 'MF') return rawType
  for (const scan of [...scans].reverse()) {
    const t = (scan.scanType ?? '').toUpperCase()
    if (t && !EXCEPTION_TYPES.has(t) && t !== 'PP' && t !== 'MF') return t
    const a = (scan.activity ?? '').toLowerCase()
    if (a.includes('out for delivery')) return 'OD'
    if (a.includes('rto delivered') || a.includes('returned to origin')) return 'RTO-DL'
    if (a.includes('out for return')) return 'RTO-OT'
    if (a.includes('return in transit') || a.includes('in return transit')) return 'RTO-IT'
    if (a.includes('rto initiated') || a.includes('return initiated')) return 'RTO'
    if (a.includes('in transit') || a === 'transit') return 'IT'
    if (a.includes('picked up') || a.includes('shipment picked') || a.includes('pickup')) return 'PU'
    if (a === 'manifested' || a.includes('manifest')) return 'MF'
    if (a.includes('delivered')) return 'DL'
  }
  return rawType
}

const mapScans = (raw: any[]) =>
  (raw ?? []).map((s: any) => ({
    date: s.ScanDetail?.ScanDateTime ?? null,
    location: s.ScanDetail?.ScannedLocation ?? null,
    activity: s.ScanDetail?.Scan ?? null,
    instructions: s.ScanDetail?.Instructions ?? null,
    scanType: s.ScanDetail?.ScanType ?? null,
  }))

async function fetchPackages(awbs: string[], tenantId?: string, revalidate = 60): Promise<any[]> {
  const token = await resolveDelhiveryToken(tenantId).catch(() => '')
  if (!token) throw new TrackingError('Tracking service not configured', 503)
  const res = await resilientFetch('delhivery:track', `${BASE}/api/v1/packages/json/?waybill=${encodeURIComponent(awbs.join(','))}`, {
    headers: { Authorization: `Token ${token}` },
    next: { revalidate },
  })
  if (!res.ok) throw new TrackingError('Tracking unavailable', 502)
  const data = await res.json()
  return (data?.ShipmentData ?? []).map((e: any) => e?.Shipment).filter(Boolean)
}

function toTracking(shipment: any): ProviderTracking {
  const scans = mapScans(shipment.Scans)
  const rawStatusType: string = (shipment.Status?.StatusType ?? '').toUpperCase()
  const shipmentStatus = resolveShipmentStatus(rawStatusType, scans, shipment.Status?.Status ?? null)
  return {
    awb: shipment.AWB,
    status: shipment.Status?.Status ?? null,
    statusType: shipment.Status?.StatusType ?? null,
    shipmentStatus,
    statusDateTime: shipment.Status?.StatusDateTime ?? null,
    instructions: shipment.Status?.Instructions ?? null,
    pickUpDate: shipment.PickUpDate ?? null,
    expectedDelivery: extractCourierEdd(shipment),
    origin: shipment.Origin ?? null,
    destination: shipment.Destination ?? null,
    scans,
    chargedWeightKg: shipment.ChargedWeight != null ? Number(shipment.ChargedWeight) : null,
    courierName: 'Delhivery',
    isNdr: shipmentStatus === 'delivery_attempted',
  }
}

async function createShipment(req: CreateShipmentRequest): Promise<CreateShipmentOutcome> {
  const token = await resolveDelhiveryToken(req.tenantId)
  if (!token) return { ok: false, status: 503, error: 'Delhivery API key not configured' }
  const parcel = aggregatePackages(req.packages)
  const c = req.consignee
  // Fast orders book Express with NDD (transport_speed F), the quickest speed Delhivery's API offers.
  const fast = req.speed === 'same_day' || req.speed === 'next_day'
  const shipmentPayload = {
    shipments: [
      {
        name: c.name,
        add: c.address,
        pin: c.pin,
        city: c.city,
        state: c.state,
        country: 'India',
        phone: c.phone,
        order: req.invoiceRef,
        payment_mode: req.payment.mode === 'cod' ? 'COD' : 'Prepaid',
        return_pin: req.origin.pin,
        return_city: req.origin.city,
        return_phone: req.origin.phone,
        return_add: req.origin.address,
        return_state: req.origin.state,
        return_country: 'India',
        products_desc: req.productDesc,
        hsn_code: '7318',
        cod_amount: String(req.payment.codAmount),
        order_date: req.orderDate,
        total_amount: String(req.payment.totalAmount),
        seller_add: req.origin.address,
        seller_name: req.origin.sellerName,
        seller_inv: req.invoiceRef,
        quantity: '1',
        waybill: '',
        shipment_width: String(parcel.breadthCm),
        shipment_height: String(parcel.heightCm),
        shipment_length: String(parcel.lengthCm),
        weight: String(parcel.weightKg),
        ...(fast ? { shipping_mode: 'Express', transport_speed: 'F' } : {}),
        ...(req.ewayBill ? { ewbn: req.ewayBill } : {}),
      },
    ],
    pickup_location: { name: req.pickupLocation },
  }

  const formData = new URLSearchParams()
  formData.append('format', 'json')
  formData.append('data', JSON.stringify(shipmentPayload))

  const res = await resilientFetch('delhivery:book', CREATE_URL, {
    method: 'POST',
    headers: { Authorization: `Token ${token}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formData.toString(),
    next: { revalidate: 0 },
  })
  const data = await res.json()

  if (!res.ok || !data.packages || data.packages.length === 0) {
    return { ok: false, status: 502, error: 'Delhivery API error', details: data.rmk || 'Unknown error' }
  }
  const pkg = data.packages[0]
  if (pkg.status === 'Fail' || pkg.err_code) {
    const details = pkg.remarks?.join('; ') || 'Unknown error'
    console.error(`[create-shipment] Delhivery ${pkg.err_code} order=${req.orderRef} ref=${req.invoiceRef}: ${details}`)
    return {
      ok: false,
      status: 422,
      error: 'Shipment creation failed',
      code: pkg.err_code,
      details:
        pkg.err_code === 'ER0005'
          ? `Delhivery flagged the consignee as suspicious. Check the customer's name, phone and address on this order (no placeholders, full street address), then retry — a retry uses a fresh reference. (${details})`
          : details,
    }
  }
  const awb = pkg.waybill
  if (!awb) return { ok: false, status: 502, error: 'No AWB returned by Delhivery' }

  // Courier TAT (read-only, non-fatal): recorded as the courier EDD until tracking supplies its own.
  // Fast orders keep the promise made at checkout; tracking still reports Delhivery's own date.
  let estimatedDeliveryDate: string | null = null
  if (!fast) try {
    const tatRes = await resilientFetch(
      'delhivery',
      `${BASE}/api/dc/expected_tat?origin_pin=${req.origin.pin}&destination_pin=${c.pin}&mot=S&pdt=B2C`,
      { headers: { Authorization: `Token ${token}` }, next: { revalidate: 0 } },
      { retries: 0 }
    )
    if (tatRes.ok) {
      const tatData = await tatRes.json()
      const tat = Number(tatData?.data?.tat ?? tatData?.tat ?? tatData?.[0]?.tat ?? NaN)
      if (Number.isFinite(tat) && tat > 0) estimatedDeliveryDate = addBusinessDays(new Date(), tat).toISOString().slice(0, 10)
    }
  } catch {
    // TAT lookup failed: keep the promised EDD
  }

  return { ok: true, awb, sortCode: pkg.sort_code ?? null, courierName: 'Delhivery', estimatedDeliveryDate }
}

/** Delhivery's expected delivery for a lane (mot N = NDD), with the pickup at `pickupAt` ('YYYY-MM-DD HH:mm' IST).
 *  Null when the lane or the account does not offer that speed, or the call fails. */
export async function delhiveryExpectedDelivery(
  input: { originPin: string; destPin: string; mot: 'S' | 'E' | 'N'; pickupAt: string },
  tenantId?: string
): Promise<{ tat: number; date: string | null } | null> {
  try {
    const token = await resolveDelhiveryToken(tenantId).catch(() => '')
    if (!token) return null
    const params = new URLSearchParams({
      origin_pin: input.originPin,
      destination_pin: input.destPin,
      mot: input.mot,
      pdt: 'B2C',
      expected_pickup_date: input.pickupAt,
    })
    const res = await resilientFetch('delhivery', `${BASE}/api/dc/expected_tat?${params}`, { headers: { Authorization: `Token ${token}` }, next: { revalidate: 0 } }, { retries: 0 })
    if (!res.ok) return null
    const data = await res.json()
    if (data?.success === false) return null
    const tat = Number(data?.data?.tat ?? data?.tat ?? NaN)
    const raw = String(data?.data?.expected_delivery_date ?? '')
    const date = /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : null
    return Number.isFinite(tat) && tat >= 0 ? { tat, date } : null
  } catch {
    return null
  }
}

export const delhiveryProvider: DeliveryProvider = {
  id: 'delhivery',
  label: 'Delhivery',
  capabilities: {
    multiPackage: false,
    webhook: false,
    billedCharges: true,
    courierChoice: false,
    pickupPerShipment: false,
    labelFormats: ['a4'],
  },

  serviceability: (pincode, _opts, tenantId) => checkPincodeServiceability(pincode, tenantId),

  async transitDays(input, tenantId) {
    try {
      const token = await resolveDelhiveryToken(tenantId).catch(() => '')
      if (!token) return null
      const params = new URLSearchParams({
        origin_pin: input.originPin,
        destination_pin: input.destPin,
        mot: input.mode === 'express' ? 'E' : 'S',
        pdt: 'B2C',
        expected_pickup_date: new Date().toISOString().slice(0, 10),
      })
      const res = await resilientFetch('delhivery', `${BASE}/api/dc/expected_tat?${params}`, { headers: { Authorization: `Token ${token}` }, next: { revalidate: 0 } }, { retries: 0 })
      if (!res.ok) return null
      const data = await res.json()
      const tat = Number(data?.data?.tat ?? data?.tat ?? data?.[0]?.tat ?? NaN)
      return Number.isFinite(tat) && tat > 0 ? Math.round(tat) : null
    } catch {
      return null
    }
  },

  async verifyCredentials(creds) {
    return verifyDelhiveryToken(String(creds.token ?? ''))
  },

  pickupLocations: {
    async list(tenantId) {
      return listDelhiveryPickupLocations(tenantId)
    },
    async upsert(a, tenantId) {
      const r = await createDelhiveryPickupLocation({
        name: a.name,
        phone: a.phone,
        pincode: a.pin,
        address: a.address,
        registeredName: a.registeredName,
        email: a.email,
        city: a.city,
        state: a.state,
        tenantId,
      })
      return r.ok ? { ok: true, remoteName: a.name } : { ok: false, error: r.error || 'Delhivery warehouse creation failed' }
    },
    deactivate: (name, tenantId) => deactivateDelhiveryPickupLocation(name, tenantId),
    setDefault: (name, tenantId) => setDefaultPickupLocation(name, tenantId),
  },

  async quoteRate(input, tenantId) {
    const token = await resolveDelhiveryToken(tenantId).catch(() => '')
    if (!token) throw new Error('Delhivery API key not configured')
    const cgm = Number(input.actualWeightGrams) > 0 ? Number(input.actualWeightGrams) : input.chargedWeightGrams
    const params = new URLSearchParams({
      md: input.mode === 'express' ? 'E' : 'S',
      ss: 'Delivered',
      d_pin: input.destinationPin,
      o_pin: input.originPin,
      cgm: String(Math.max(1, Math.round(cgm))),
      pt: input.cod ? 'COD' : 'Pre-paid',
      cod: '0',
    })
    // Dimensions are optional; sent when known so Delhivery applies its own volumetric divisor.
    for (const [key, val] of [['l', input.lengthCm], ['b', input.breadthCm], ['h', input.heightCm]] as const) {
      if (Number(val) > 0) params.set(key, String(Math.round(Number(val))))
    }
    const res = await resilientFetch('delhivery:rate', `${RATE_URL}?${params}`, {
      headers: { Authorization: `Token ${token}`, 'Content-Type': 'application/json' },
      next: { revalidate: 0 },
    }, { retries: 0 })
    if (!res.ok) throw new Error(`Delhivery ${res.status}`)
    const data = await res.json()
    const rate = Array.isArray(data) ? data[0] : data
    if (!rate || rate.error || rate.total_amount == null) throw new Error(rate?.error || 'no rate')
    return {
      charge: Number(rate.total_amount),
      zone: String(rate.zone || ''),
      chargedWeightGrams: Number(rate.charged_weight) || input.chargedWeightGrams,
      courierName: 'Delhivery',
    }
  },

  createShipment,

  async updateShipment(ref, patch, tenantId) {
    const token = await resolveDelhiveryToken(tenantId)
    if (!token) return { ok: false, error: 'Delhivery API key not configured' }
    const payload: Record<string, unknown> = { waybill: ref.awb }
    if (patch.name) payload.name = patch.name
    if (patch.phone) payload.phone = patch.phone
    if (patch.address) payload.add = patch.address
    if (patch.productDesc) payload.products_desc = patch.productDesc
    if (patch.weightGrams != null) payload.gm = patch.weightGrams
    if (patch.heightCm != null) payload.shipment_height = patch.heightCm
    if (patch.widthCm != null) payload.shipment_width = patch.widthCm
    if (patch.lengthCm != null) payload.shipment_length = patch.lengthCm
    const res = await fetch(EDIT_URL, {
      method: 'POST',
      headers: { Authorization: `Token ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
      next: { revalidate: 0 },
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return { ok: false, error: 'Delhivery update failed', details: JSON.stringify(data) }
    return { ok: true, raw: data }
  },

  async cancelShipment(ref, tenantId) {
    const token = await resolveDelhiveryToken(tenantId)
    if (!token) return { ok: false, error: 'Delhivery API key not configured' }
    const res = await fetch(EDIT_URL, {
      method: 'POST',
      headers: { Authorization: `Token ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ waybill: ref.awb, cancellation: 'true' }),
      next: { revalidate: 0 },
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return { ok: false, error: 'Delhivery cancellation failed', details: JSON.stringify(data) }
    return { ok: true, raw: data }
  },

  async createReverseShipment(req) {
    const awb = await createRVPShipment({
      consigneeName: req.consignee.name,
      address: req.consignee.address,
      pin: req.consignee.pin,
      city: req.consignee.city,
      state: req.consignee.state,
      phone: req.consignee.phone,
      invoiceRef: req.invoiceRef,
      totalAmount: String(req.totalAmount),
      orderDate: req.orderDate,
      weightKg: req.weightKg,
      productDesc: req.productDesc,
      quantity: req.quantity,
      tenantId: req.tenantId,
      returnWarehouse: req.returnWarehouse,
    })
    return { awb }
  },

  async trackReverse(awb, tenantId) {
    const [shipment] = await fetchPackages([awb], tenantId)
    if (!shipment) return null
    return {
      ...toTracking(shipment),
      expectedDelivery: shipment.ExpectedDeliveryDate ?? null,
      orderType: shipment.OrderType ?? null,
      reverseInTransit: shipment.ReverseInTransit ?? false,
      destReceiveDate: shipment.DestRecieveDate ?? null,
      returnedDate: shipment.ReturnedDate ?? null,
    }
  },

  async track(awb, tenantId) {
    const [shipment] = await fetchPackages([awb], tenantId)
    return shipment ? toTracking(shipment) : null
  },

  async schedulePickup(input, tenantId) {
    const token = await resolveDelhiveryToken(tenantId)
    if (!token) return { ok: false, error: 'Delhivery API key not configured' }
    const res = await fetch(PICKUP_URL, {
      method: 'POST',
      headers: { Authorization: `Token ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pickup_time: '14:00:00',
        pickup_date: input.pickupDate,
        pickup_location: input.pickupLocation,
        expected_package_count: input.awbs.length,
      }),
      next: { revalidate: 0 },
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || data.error) {
      return { ok: false, error: 'Delhivery rejected the pickup request', details: String(data.error || data.prepaid || JSON.stringify(data)) }
    }
    return { ok: true, pickupId: data.pickup_id != null ? String(data.pickup_id) : null, raw: data }
  },

  async pickupStatus(awbs, tenantId): Promise<PickupPollResult> {
    const shipments = await fetchPackages(awbs, tenantId, 0)
    let pickedUp = false
    let rescheduledDate: string | null = null
    for (const shipment of shipments) {
      const rawType: string = (shipment.Status?.StatusType ?? '').toUpperCase()
      const scans = mapScans(shipment.Scans).map(s => ({ scanType: s.scanType, activity: s.activity }))
      if (PICKED_UP_TYPES.has(resolveStatusCode(rawType, scans))) {
        pickedUp = true
        break
      }
      // A pickup moved to a later day: surface the new date so it doesn't look stuck on pending.
      const moved = [...scans].reverse().find(s => (s.activity ?? '').toLowerCase().includes('reschedul'))
      const expected = shipment.ExpectedDate ?? shipment.PickupDate ?? shipment.Status?.StatusDateTime ?? null
      if (moved && expected) rescheduledDate = String(expected).slice(0, 10)
    }
    return { pickedUp, rescheduledDate }
  },

  async printLabels(awbs: string[], format: LabelFormat, tenantId?: string) {
    // The 4x6 label is drawn from the order (shipping-label route); only the carrier's A4 PDF is fetched here.
    if (format !== 'a4') return { ok: false, error: 'Delhivery 4x6 labels are built from the order' }
    const token = await resolveDelhiveryToken(tenantId).catch(() => '')
    if (!token) return { ok: false, error: 'Delhivery API key not configured', status: 503 }
    try {
      return { ok: true, kind: 'pdf', pdf: await fetchDelhiveryA4Label(awbs[0], token) }
    } catch (e) {
      if (e instanceof DelhiveryLabelError) return { ok: false, error: e.message, status: 502 }
      throw e
    }
  },

  async billedCharges(q, tenantId) {
    return fetchDelhiveryInvoiceCharges({ ...q, tenantId })
  },
}

/** Delhivery's package row for our own 4x6 label; null when the account has no token. */
export async function delhiveryLabelPackage(awb: string, tenantId?: string): Promise<{ ok: true; pkg: any } | { ok: false; status: number; error: string }> {
  const token = await resolveDelhiveryToken(tenantId).catch(() => '')
  if (!token) return { ok: false, status: 503, error: 'Delhivery API key not configured' }
  const res = await fetch(`${BASE}/api/p/packing_slip?wbns=${encodeURIComponent(awb)}`, { headers: { Authorization: `Token ${token}` }, next: { revalidate: 0 } })
  if (!res.ok) return { ok: false, status: 502, error: `Delhivery label API returned ${res.status}` }
  const data = await res.json()
  return { ok: true, pkg: data?.packages?.[0] ?? {} }
}
