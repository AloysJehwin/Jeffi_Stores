import 'server-only'
import { TrackingError } from '@/lib/shipping/tracking-types'
import { rankOf, type ShipmentStatus } from '@/lib/shipping/shipment-status'
import { resolveRegistryCourierCreds } from '@/lib/integrations/resolve'
import { cachedCourierLabel, courierRow, type CourierRow } from '@/lib/shipping/providers/registry'
import { mapStatus, parseCourierConfig, pick, render, type CourierOperation, type GenericCourierConfig } from './config'
import type {
  CreateShipmentOutcome, CreateShipmentRequest, DeliveryProvider, LabelOutcome, ProviderCapabilities, ProviderTracking, ShipmentRef,
} from '@/lib/shipping/providers/types'

// A courier added in the controller (provider_registry kind 'courier', adapter generic_http): every call is the HTTP
// operation its settings describe. Pickup locations travel inside each booking; there is no wallet true-up.

const CAPABILITIES: ProviderCapabilities = {
  multiPackage: false, webhook: true, billedCharges: false, courierChoice: false, pickupPerShipment: false, labelFormats: ['4x6'],
}

export class CourierCallError extends Error {
  constructor(message: string, readonly status: number, readonly details?: string) {
    super(message)
  }
}

export interface LoadedCourier {
  row: CourierRow
  config: GenericCourierConfig
  baseUrl: string
  creds: Record<string, string>
}

async function definition(slug: string): Promise<{ row: CourierRow; config: GenericCourierConfig; baseUrl: string }> {
  const row = await courierRow(slug)
  if (!row || row.builtin) throw new CourierCallError(`Courier ${slug} is not in the provider registry`, 404)
  if (!row.enabled) throw new CourierCallError(`${row.label} is switched off`, 503)
  const parsed = parseCourierConfig(row.config)
  if (!parsed.ok) throw new CourierCallError(`${row.label} settings are invalid: ${parsed.error}`, 500)
  if (!row.baseUrl) throw new CourierCallError(`${row.label} has no base URL`, 500)
  return { row, config: parsed.config, baseUrl: row.baseUrl }
}

export async function loadCourier(slug: string, tenantId?: string, creds?: Record<string, string>): Promise<LoadedCourier> {
  const d = await definition(slug)
  const values = creds ?? (await resolveRegistryCourierCreds(slug, d.row.credentials, tenantId)).values
  if (d.config.auth.type !== 'none' && !values.api_key) throw new CourierCallError(`${d.row.label} has no key for this store`, 503)
  return { ...d, creds: values }
}

/** Runs one operation; the parsed JSON answer (or text). Throws CourierCallError. */
export async function callOperation(c: LoadedCourier, name: CourierOperation, ctx: Record<string, unknown>): Promise<unknown> {
  const op = c.config.operations[name]
  if (!op) throw new CourierCallError(`${c.row.label} has no ${name} operation`, 501)
  const base = new URL(c.baseUrl)
  const url = new URL(base.href.replace(/\/$/, '') + String(render(op.path, ctx, true)))
  if (url.origin !== base.origin) throw new CourierCallError(`${c.row.label}: the ${name} path leaves the base URL`, 500)
  for (const [k, v] of Object.entries(op.query ?? {})) url.searchParams.set(k, String(render(v, ctx) ?? ''))

  const headers: Record<string, string> = { Accept: 'application/json', ...(c.config.headers ?? {}) }
  const key = c.creds.api_key ?? ''
  const { type, name: authName, prefix } = c.config.auth
  if (type === 'bearer') headers.Authorization = `${prefix ?? 'Bearer '}${key}`
  else if (type === 'header' && authName) headers[authName] = `${prefix ?? ''}${key}`
  else if (type === 'query' && authName) url.searchParams.set(authName, `${prefix ?? ''}${key}`)
  else if (type === 'basic') headers.Authorization = `Basic ${Buffer.from(key).toString('base64')}`

  let body: string | undefined
  if (op.body !== undefined && op.method !== 'GET') {
    const filled = render(op.body, ctx)
    if (op.bodyType === 'form') {
      const form = new URLSearchParams()
      for (const [k, v] of Object.entries((filled ?? {}) as Record<string, unknown>)) form.set(k, v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v))
      body = form.toString()
      headers['Content-Type'] = 'application/x-www-form-urlencoded'
    } else {
      body = JSON.stringify(filled)
      headers['Content-Type'] = 'application/json'
    }
  }

  let res: Response
  try {
    res = await fetch(url, { method: op.method, headers, body, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(c.config.timeoutMs ?? 30_000) })
  } catch (err) {
    throw new CourierCallError(`${c.row.label} did not answer: ${err instanceof Error ? err.message : String(err)}`, 502)
  }
  const text = await res.text()
  let data: unknown = text
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    // Not JSON: kept as text.
  }
  const said = op.error ? pick(data, op.error) : undefined
  const detail = text.slice(0, 500)
  if (!res.ok) throw new CourierCallError(`${c.row.label}: ${said ? String(said) : `HTTP ${res.status}`}`, res.status, detail)
  if (op.ok && !pick(data, op.ok)) throw new CourierCallError(`${c.row.label}: ${said ? String(said) : 'the carrier refused the request'}`, 422, detail)
  return data
}

const field = (c: LoadedCourier, name: CourierOperation, data: unknown, f: string): unknown => {
  const path = c.config.operations[name]?.map?.[f]
  return path ? pick(data, path) : undefined
}
const text = (v: unknown): string | null => (v == null || v === '' ? null : String(v))
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}
const truthy = (v: unknown): boolean => v === true || v === 1 || (typeof v === 'string' && /^(true|yes|y|1|ok)$/i.test(v.trim()))

function shipmentContext(req: CreateShipmentRequest): Record<string, unknown> {
  const weightGrams = req.packages.reduce((s, p) => s + (p.weightGrams || 0), 0)
  const first = req.packages[0]
  return {
    order: { ref: req.orderRef, invoiceRef: req.invoiceRef, date: req.orderDate },
    consignee: req.consignee,
    payment: { mode: req.payment.mode, cod: req.payment.mode === 'cod', codAmount: req.payment.codAmount, totalAmount: req.payment.totalAmount },
    package: { weightGrams, weightKg: weightGrams / 1000, lengthCm: first?.lengthCm ?? null, breadthCm: first?.breadthCm ?? null, heightCm: first?.heightCm ?? null },
    packages: req.packages,
    pickup: { location: req.pickupLocation, ...req.origin },
    items: req.items,
    productDesc: req.productDesc,
    ewayBill: req.ewayBill ?? null,
  }
}

const refContext = (ref: ShipmentRef) => ({ awb: ref.awb, providerOrderId: ref.providerOrderId ?? null, providerShipmentId: ref.providerShipmentId ?? null })

function trackingFrom(c: LoadedCourier, awb: string, data: unknown): ProviderTracking {
  const raw = field(c, 'track', data, 'status')
  const shipmentStatus: ShipmentStatus = mapStatus(c.config, raw) ?? 'created'
  const list = field(c, 'track', data, 'scans')
  const map = c.config.operations.track?.map ?? {}
  const scans = (Array.isArray(list) ? list : []).slice(0, 200).map(s => ({
    date: text(pick(s, map['scan.time'])),
    location: text(pick(s, map['scan.location'])),
    activity: text(pick(s, map['scan.status'])),
    instructions: null,
    scanType: null,
  }))
  return {
    awb, status: text(raw), statusType: null, shipmentStatus, statusDateTime: text(field(c, 'track', data, 'statusTime')),
    instructions: null, pickUpDate: null, expectedDelivery: text(field(c, 'track', data, 'edd')), origin: null, destination: null,
    scans, courierName: text(field(c, 'track', data, 'courierName')), isNdr: shipmentStatus === 'delivery_attempted',
  }
}

const failure = (err: unknown) => ({
  error: err instanceof Error ? err.message : String(err),
  details: err instanceof CourierCallError ? err.details : undefined,
})

const memo = new Map<string, DeliveryProvider>()

/** The DeliveryProvider for a registry courier; its settings and keys are read on each call (cached 30s). */
export function genericCourier(slug: string): DeliveryProvider {
  const hit = memo.get(slug)
  if (hit) return hit
  const track = async (awb: string, tenantId?: string): Promise<ProviderTracking | null> => {
    let c: LoadedCourier
    try {
      c = await loadCourier(slug, tenantId)
    } catch (err) {
      throw new TrackingError(err instanceof Error ? err.message : String(err), err instanceof CourierCallError ? err.status : 503)
    }
    try {
      return trackingFrom(c, awb, await callOperation(c, 'track', { awb, awbs: awb }))
    } catch (err) {
      if (err instanceof CourierCallError && err.status === 404) return null
      throw new TrackingError(err instanceof Error ? err.message : String(err), err instanceof CourierCallError ? err.status : 502)
    }
  }

  const provider: DeliveryProvider = {
    id: slug as DeliveryProvider['id'],
    get label() {
      return cachedCourierLabel(slug) ?? slug
    },
    capabilities: CAPABILITIES,

    async serviceability(pincode, opts, tenantId) {
      try {
        const c = await loadCourier(slug, tenantId)
        const cod = c.config.cod !== false
        if (!c.config.operations.serviceability) return { serviceable: true, pickup: true, cod, prepaid: true }
        const data = await callOperation(c, 'serviceability', { pin: pincode, originPin: opts.originPin, cod: opts.cod, weightKg: opts.weightKg })
        const at = (f: string, dflt: boolean) => {
          const v = field(c, 'serviceability', data, f)
          return v === undefined ? dflt : truthy(v)
        }
        return { serviceable: at('serviceable', false), pickup: at('pickup', true), cod: cod && at('cod', true), prepaid: at('prepaid', true) }
      } catch (err) {
        return { serviceable: false, pickup: false, cod: false, prepaid: false, error: failure(err).error }
      }
    },

    async verifyCredentials(creds) {
      try {
        const c = await loadCourier(slug, undefined, creds)
        if (!c.config.operations.test) return 'unverified'
        await callOperation(c, 'test', {})
        return 'valid'
      } catch (err) {
        return err instanceof CourierCallError && (err.status === 401 || err.status === 403) ? 'invalid' : 'unverified'
      }
    },

    pickupLocations: {
      list: async () => [],
      upsert: async address => ({ ok: true, remoteName: address.name }),
      deactivate: async () => ({ ok: true }),
      setDefault: async () => ({ ok: true }),
    },

    async transitDays(input, tenantId) {
      try {
        const c = await loadCourier(slug, tenantId)
        if (c.config.operations.rate?.map?.etaDays) {
          const data = await callOperation(c, 'rate', { origin: { pin: input.originPin }, destination: { pin: input.destPin }, cod: input.cod, weightKg: input.weightKg, weightGrams: Math.round(input.weightKg * 1000) })
          return num(field(c, 'rate', data, 'etaDays'))
        }
        if (c.config.operations.serviceability?.map?.etaDays) {
          const data = await callOperation(c, 'serviceability', { pin: input.destPin, originPin: input.originPin, cod: input.cod, weightKg: input.weightKg })
          return num(field(c, 'serviceability', data, 'etaDays'))
        }
        return null
      } catch {
        return null
      }
    },

    async quoteRate(input, tenantId) {
      const c = await loadCourier(slug, tenantId)
      const data = await callOperation(c, 'rate', {
        origin: { pin: input.originPin }, destination: { pin: input.destinationPin }, cod: input.cod,
        weightGrams: input.chargedWeightGrams, weightKg: input.chargedWeightGrams / 1000, actualWeightGrams: input.actualWeightGrams ?? null,
        lengthCm: input.lengthCm ?? null, breadthCm: input.breadthCm ?? null, heightCm: input.heightCm ?? null,
      })
      const charge = num(field(c, 'rate', data, 'charge'))
      if (charge == null) throw new CourierCallError(`${c.row.label} sent no rate`, 502)
      return {
        charge, zone: text(field(c, 'rate', data, 'zone')) ?? '', chargedWeightGrams: input.chargedWeightGrams,
        courierName: text(field(c, 'rate', data, 'courierName')), etaDays: num(field(c, 'rate', data, 'etaDays')),
      }
    },

    async createShipment(req): Promise<CreateShipmentOutcome> {
      try {
        const c = await loadCourier(slug, req.tenantId)
        const data = await callOperation(c, 'create', shipmentContext(req))
        const awb = text(field(c, 'create', data, 'awb'))
        if (!awb) return { ok: false, status: 502, error: `${c.row.label} sent no AWB`, details: JSON.stringify(data)?.slice(0, 500) }
        return {
          ok: true, awb,
          providerOrderId: text(field(c, 'create', data, 'providerOrderId')),
          providerShipmentId: text(field(c, 'create', data, 'providerShipmentId')),
          courierName: text(field(c, 'create', data, 'courierName')),
          estimatedDeliveryDate: text(field(c, 'create', data, 'estimatedDeliveryDate')),
        }
      } catch (err) {
        const status = err instanceof CourierCallError ? (err.status >= 500 ? 502 : err.status) : 502
        return { ok: false, status, ...failure(err) }
      }
    },

    async updateShipment() {
      return { ok: false, error: `${provider.label} does not take shipment edits here; cancel and book again` }
    },

    async cancelShipment(ref, tenantId) {
      try {
        const c = await loadCourier(slug, tenantId)
        return { ok: true, raw: await callOperation(c, 'cancel', refContext(ref)) }
      } catch (err) {
        return { ok: false, ...failure(err) }
      }
    },

    async createReverseShipment() {
      throw new Error(`Return pickups are not set up for ${provider.label}`)
    },

    trackReverse: (awb, tenantId) => track(awb, tenantId) as Promise<(ProviderTracking & Record<string, unknown>) | null>,
    track,

    async schedulePickup(input, tenantId) {
      try {
        const c = await loadCourier(slug, tenantId)
        if (!c.config.operations.pickup) return { ok: true, pickupId: null, raw: null }
        const data = await callOperation(c, 'pickup', { pickupDate: input.pickupDate, pickupLocation: input.pickupLocation, awbs: input.awbs, awb: input.awbs[0] ?? null })
        return { ok: true, pickupId: text(field(c, 'pickup', data, 'pickupId')), raw: data }
      } catch (err) {
        return { ok: false, ...failure(err) }
      }
    },

    async pickupStatus(awbs, tenantId) {
      for (const awb of awbs.slice(0, 20)) {
        const t = await track(awb, tenantId).catch(() => null)
        if (t && rankOf(t.shipmentStatus as ShipmentStatus) >= rankOf('picked_up')) return { pickedUp: true, rescheduledDate: null }
      }
      return { pickedUp: false, rescheduledDate: null }
    },

    async printLabels(awbs, format, tenantId): Promise<LabelOutcome> {
      try {
        const c = await loadCourier(slug, tenantId)
        const data = await callOperation(c, 'label', { awb: awbs[0] ?? null, awbs: awbs.join(','), format })
        const url = text(field(c, 'label', data, 'url'))
        if (url && /^https:\/\//.test(url)) return { ok: true, kind: 'url', url }
        const b64 = text(field(c, 'label', data, 'base64'))
        if (b64) {
          const buf = Buffer.from(b64, 'base64')
          return { ok: true, kind: 'pdf', pdf: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer }
        }
        return { ok: false, error: `${c.row.label} sent no label`, status: 502 }
      } catch (err) {
        return { ok: false, error: failure(err).error, status: err instanceof CourierCallError ? err.status : 502 }
      }
    },
  }
  memo.set(slug, provider)
  return provider
}
