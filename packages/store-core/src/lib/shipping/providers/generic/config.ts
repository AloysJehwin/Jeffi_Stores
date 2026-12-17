// Settings of a courier added in the controller's provider registry (adapter generic_http): which HTTP call each
// operation is, how its request is built from our shipment and where the answer's fields sit. Client-safe and
// pure: the controller validates with it, the store's adapter runs with it.

export const SHIPMENT_STATUSES = [
  'created', 'picked_up', 'in_transit', 'out_for_delivery', 'delivery_attempted', 'delivered',
  'rto_initiated', 'rto_in_transit', 'rto_out_for_return', 'rto_delivered',
] as const
export type GenericShipmentStatus = (typeof SHIPMENT_STATUSES)[number]

export const COURIER_OPERATIONS = ['create', 'track', 'cancel', 'rate', 'serviceability', 'label', 'pickup', 'test'] as const
export type CourierOperation = (typeof COURIER_OPERATIONS)[number]

/** Fields each operation's `map` may name; the ones marked required must be mapped. */
export const OPERATION_FIELDS: Record<CourierOperation, { fields: string[]; required: string[] }> = {
  create: { fields: ['awb', 'providerOrderId', 'providerShipmentId', 'courierName', 'estimatedDeliveryDate'], required: ['awb'] },
  track: { fields: ['status', 'statusTime', 'edd', 'courierName', 'scans', 'scan.status', 'scan.time', 'scan.location'], required: ['status'] },
  cancel: { fields: [], required: [] },
  rate: { fields: ['charge', 'etaDays', 'courierName', 'zone'], required: ['charge'] },
  serviceability: { fields: ['serviceable', 'cod', 'prepaid', 'pickup', 'etaDays'], required: ['serviceable'] },
  label: { fields: ['url', 'base64'], required: [] },
  pickup: { fields: ['pickupId'], required: [] },
  test: { fields: [], required: [] },
}

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const
const AUTH_TYPES = ['bearer', 'header', 'query', 'basic', 'none'] as const
const SECRET_HEADER = /^(authorization|proxy-authorization|cookie|x-api-key|api-key|token)$/i
const HEADER_NAME = /^[A-Za-z0-9-]{1,64}$/
const PATH_RE = /^[A-Za-z0-9/_.~%{}:?=&,+-]*$/
const RESPONSE_PATH = /^[A-Za-z0-9_$-]+(\.[A-Za-z0-9_$-]+)*$/

export interface CourierOp {
  method: (typeof METHODS)[number]
  /** Appended to the base URL; {{field}} values are URL-encoded. */
  path: string
  query?: Record<string, string>
  /** JSON template: a string that is exactly "{{field}}" keeps the value's type, others interpolate. */
  body?: unknown
  /** "form" sends the body as application/x-www-form-urlencoded. */
  bodyType?: 'json' | 'form'
  /** Response path that must be truthy for the call to count as done. */
  ok?: string
  /** Response path holding the carrier's error message. */
  error?: string
  map?: Record<string, string>
}

export interface CourierAuth {
  type: (typeof AUTH_TYPES)[number]
  /** Header or query parameter name (header and query types). */
  name?: string
  /** Put before the key, e.g. "Token ". */
  prefix?: string
}

export interface GenericCourierConfig {
  auth: CourierAuth
  headers?: Record<string, string>
  timeoutMs?: number
  operations: Partial<Record<CourierOperation, CourierOp>> & { create: CourierOp }
  /** Carrier status text (case-insensitive) to our shipment status. */
  statusMap: Record<string, GenericShipmentStatus>
  /** Status pushes to /api/webhooks/courier/<slug>: where the AWB and status sit in the payload. */
  webhook?: { awb: string; status: string; time?: string; edd?: string; courierName?: string; tokenHeader?: string }
  cod?: boolean
  labelFormat?: '4x6' | 'a4'
}

export type ParseResult = { ok: true; config: GenericCourierConfig } | { ok: false; error: string }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

function stringMap(v: unknown, what: string, check: (k: string, val: string) => string | null): Record<string, string> | string {
  if (v == null) return {}
  if (!isObj(v)) return `${what} must be an object`
  const out: Record<string, string> = {}
  for (const [k, val] of Object.entries(v)) {
    if (typeof val !== 'string') return `${what}.${k} must be text`
    const bad = check(k, val)
    if (bad) return bad
    out[k] = val
  }
  return out
}

function parseOp(name: CourierOperation, v: unknown): CourierOp | string {
  if (!isObj(v)) return `operations.${name} must be an object`
  const method = String(v.method ?? 'POST').toUpperCase()
  if (!(METHODS as readonly string[]).includes(method)) return `operations.${name}.method must be one of ${METHODS.join(', ')}`
  const path = typeof v.path === 'string' ? v.path : ''
  if (!path.startsWith('/') || path.length > 300 || !PATH_RE.test(path) || path.includes('..')) return `operations.${name}.path must start with / and be a plain URL path`
  const query = stringMap(v.query, `operations.${name}.query`, k => (/^[A-Za-z0-9_.-]{1,64}$/.test(k) ? null : `operations.${name}.query has a bad name: ${k}`))
  if (typeof query === 'string') return query
  const spec = OPERATION_FIELDS[name]
  const map = stringMap(v.map, `operations.${name}.map`, (k, val) =>
    !spec.fields.includes(k) ? `operations.${name}.map: unknown field ${k} (allowed: ${spec.fields.join(', ') || 'none'})`
      : !RESPONSE_PATH.test(val) ? `operations.${name}.map.${k} must be a dotted response path` : null)
  if (typeof map === 'string') return map
  for (const r of spec.required) if (!map[r]) return `operations.${name}.map.${r} is required`
  for (const k of ['ok', 'error'] as const) {
    if (v[k] != null && (typeof v[k] !== 'string' || !RESPONSE_PATH.test(v[k] as string))) return `operations.${name}.${k} must be a dotted response path`
  }
  if (v.bodyType != null && v.bodyType !== 'json' && v.bodyType !== 'form') return `operations.${name}.bodyType must be json or form`
  if (v.bodyType === 'form' && v.body != null && !isObj(v.body)) return `operations.${name}.body must be an object for a form body`
  return {
    method: method as CourierOp['method'], path,
    ...(Object.keys(query).length ? { query } : {}),
    ...(v.body !== undefined ? { body: v.body } : {}),
    ...(v.bodyType ? { bodyType: v.bodyType as 'json' | 'form' } : {}),
    ...(v.ok ? { ok: v.ok as string } : {}),
    ...(v.error ? { error: v.error as string } : {}),
    ...(Object.keys(map).length ? { map } : {}),
  }
}

/** Validates a generic courier's settings; the error names the first bad field. */
export function parseCourierConfig(v: unknown): ParseResult {
  const fail = (error: string): ParseResult => ({ ok: false, error })
  if (!isObj(v)) return fail('Settings must be a JSON object')
  if (JSON.stringify(v).length > 32_000) return fail('Settings are too large')

  const a = isObj(v.auth) ? v.auth : { type: 'bearer' }
  const type = String(a.type ?? 'bearer')
  if (!(AUTH_TYPES as readonly string[]).includes(type)) return fail(`auth.type must be one of ${AUTH_TYPES.join(', ')}`)
  if ((type === 'header' || type === 'query') && (typeof a.name !== 'string' || !HEADER_NAME.test(a.name))) return fail('auth.name is required for header and query auth')
  if (a.prefix != null && (typeof a.prefix !== 'string' || a.prefix.length > 32)) return fail('auth.prefix must be short text')
  const auth: CourierAuth = { type: type as CourierAuth['type'], ...(typeof a.name === 'string' ? { name: a.name } : {}), ...(typeof a.prefix === 'string' ? { prefix: a.prefix } : {}) }

  const headers = stringMap(v.headers, 'headers', k =>
    !HEADER_NAME.test(k) ? `headers has a bad name: ${k}` : SECRET_HEADER.test(k) ? `headers.${k}: keys belong in the key env var, not here` : null)
  if (typeof headers === 'string') return fail(headers)

  if (v.timeoutMs != null && (typeof v.timeoutMs !== 'number' || v.timeoutMs < 1000 || v.timeoutMs > 120_000)) return fail('timeoutMs must be 1000 to 120000')

  if (!isObj(v.operations)) return fail('operations must be an object with at least create')
  const operations: Partial<Record<CourierOperation, CourierOp>> = {}
  for (const [name, op] of Object.entries(v.operations)) {
    if (!(COURIER_OPERATIONS as readonly string[]).includes(name)) return fail(`operations: unknown operation ${name} (allowed: ${COURIER_OPERATIONS.join(', ')})`)
    const parsed = parseOp(name as CourierOperation, op)
    if (typeof parsed === 'string') return fail(parsed)
    operations[name as CourierOperation] = parsed
  }
  if (!operations.create) return fail('operations.create is required')

  const statusMap: Record<string, GenericShipmentStatus> = {}
  if (v.statusMap != null && !isObj(v.statusMap)) return fail('statusMap must be an object')
  for (const [k, s] of Object.entries((v.statusMap as Record<string, unknown>) ?? {})) {
    if (!(SHIPMENT_STATUSES as readonly string[]).includes(String(s))) return fail(`statusMap.${k} must be one of ${SHIPMENT_STATUSES.join(', ')}`)
    statusMap[k.trim().toLowerCase()] = s as GenericShipmentStatus
  }
  if ((operations.track || v.webhook) && !Object.keys(statusMap).length) return fail('statusMap is required when track or webhook is set')

  let webhook: GenericCourierConfig['webhook']
  if (v.webhook != null) {
    if (!isObj(v.webhook)) return fail('webhook must be an object')
    const w = v.webhook
    for (const k of ['awb', 'status', 'time', 'edd', 'courierName'] as const) {
      if ((k === 'awb' || k === 'status' || w[k] != null) && (typeof w[k] !== 'string' || !RESPONSE_PATH.test(w[k] as string))) return fail(`webhook.${k} must be a dotted payload path`)
    }
    if (w.tokenHeader != null && (typeof w.tokenHeader !== 'string' || !HEADER_NAME.test(w.tokenHeader))) return fail('webhook.tokenHeader must be a header name')
    webhook = Object.fromEntries(Object.entries(w).filter(([k]) => ['awb', 'status', 'time', 'edd', 'courierName', 'tokenHeader'].includes(k))) as GenericCourierConfig['webhook']
  }
  if (v.cod != null && typeof v.cod !== 'boolean') return fail('cod must be true or false')
  if (v.labelFormat != null && v.labelFormat !== '4x6' && v.labelFormat !== 'a4') return fail('labelFormat must be 4x6 or a4')

  return {
    ok: true,
    config: {
      auth,
      ...(Object.keys(headers).length ? { headers } : {}),
      ...(typeof v.timeoutMs === 'number' ? { timeoutMs: v.timeoutMs } : {}),
      operations: operations as GenericCourierConfig['operations'],
      statusMap,
      ...(webhook ? { webhook } : {}),
      ...(typeof v.cod === 'boolean' ? { cod: v.cod } : {}),
      ...(v.labelFormat ? { labelFormat: v.labelFormat as '4x6' | 'a4' } : {}),
    },
  }
}

/** Dotted path into a value; numeric parts index arrays. */
export function pick(v: unknown, path: string | undefined): unknown {
  if (!path) return undefined
  let cur: unknown = v
  for (const part of path.split('.')) {
    if (cur == null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[part]
  }
  return cur
}

const WHOLE = /^\{\{\s*([A-Za-z0-9_.]+)\s*\}\}$/
const INLINE = /\{\{\s*([A-Za-z0-9_.]+)\s*\}\}/g

/** Fills a JSON template from `ctx`. `encode` URL-encodes inline values (paths and query strings). */
export function render(t: unknown, ctx: Record<string, unknown>, encode = false): unknown {
  if (typeof t === 'string') {
    const whole = t.match(WHOLE)
    if (whole && !encode) return pick(ctx, whole[1]) ?? null
    return t.replace(INLINE, (_, p: string) => {
      const val = pick(ctx, p)
      const s = val == null ? '' : typeof val === 'object' ? JSON.stringify(val) : String(val)
      return encode ? encodeURIComponent(s) : s
    })
  }
  if (Array.isArray(t)) return t.map(x => render(x, ctx, encode))
  if (isObj(t)) return Object.fromEntries(Object.entries(t).map(([k, x]) => [k, render(x, ctx, encode)]))
  return t
}

/** Our status for a carrier's status text, or null when the map does not know it. */
export function mapStatus(config: GenericCourierConfig, raw: unknown): GenericShipmentStatus | null {
  if (raw == null) return null
  return config.statusMap[String(raw).trim().toLowerCase()] ?? null
}

/** A starting point the controller offers for a new courier. */
export const COURIER_TEMPLATE: GenericCourierConfig = {
  auth: { type: 'bearer' },
  operations: {
    create: {
      method: 'POST', path: '/shipments',
      body: {
        reference: '{{order.invoiceRef}}', cod: '{{payment.cod}}', cod_amount: '{{payment.codAmount}}',
        consignee: '{{consignee}}', pickup: '{{pickup}}', weight_grams: '{{package.weightGrams}}', items: '{{items}}',
      },
      map: { awb: 'data.awb', courierName: 'data.courier' },
    },
    track: { method: 'GET', path: '/shipments/{{awb}}', map: { status: 'data.status', statusTime: 'data.updated_at', scans: 'data.events', 'scan.status': 'status', 'scan.time': 'time', 'scan.location': 'location' } },
    cancel: { method: 'POST', path: '/shipments/{{awb}}/cancel' },
    rate: { method: 'POST', path: '/rates', body: { from: '{{origin.pin}}', to: '{{destination.pin}}', weight_grams: '{{weightGrams}}', cod: '{{cod}}' }, map: { charge: 'data.amount', etaDays: 'data.days' } },
    label: { method: 'GET', path: '/shipments/{{awb}}/label', map: { url: 'data.url' } },
  },
  statusMap: { booked: 'created', picked: 'picked_up', 'in transit': 'in_transit', 'out for delivery': 'out_for_delivery', delivered: 'delivered', rto: 'rto_initiated', 'rto delivered': 'rto_delivered' },
  webhook: { awb: 'awb', status: 'status', time: 'time', tokenHeader: 'X-Webhook-Token' },
}
