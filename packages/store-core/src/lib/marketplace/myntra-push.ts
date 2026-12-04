import { query, queryMany, queryOne } from '@/lib/shared/db'
import { AdapterUnavailableError, eventKey, type PushEvent } from './adapter'
import { rollupStatus } from './mapping'
import type { MarketStatus, NormalizedLine, NormalizedOrder, ReturnStatus } from './types'

// The calls Myntra makes on a seller's system ("Outbound" in the V4 collection), turned into order
// events. Only order creation carries the whole order; later calls name line ids or a packet, so the
// rest is read from the order we hold. Buyer name, phone, email and street are dropped on arrival:
// Myntra alone talks to the buyer.

export type MyntraModel = 'ppmp' | 'omni'

export type MyntraCallKind = 'order.create' | 'order.event' | 'packet.event' | 'return.create' | 'return.update' | 'inventory.failure' | 'invoice.download'

export interface MyntraCall {
  kind: MyntraCallKind
  sellerOrderId?: string
  packetId?: string
  returnId?: string
  event?: string
}

/** The call for a method and the path segments under the store's Myntra base URL, or null. */
export function matchMyntraRoute(method: string, path: string[]): MyntraCall | null {
  const [a, b, c, d, e, extra] = path.filter(Boolean)
  if (a === 'failureinventory' && b === 'update' && !c) return method === 'POST' ? { kind: 'inventory.failure' } : null
  if (a !== 'storefront' || b !== 'v4' || !d || extra) return null
  if (c === 'order') {
    if (!e) return method === 'POST' ? { kind: 'order.create', sellerOrderId: d } : null
    return method === 'PUT' ? { kind: 'order.event', sellerOrderId: d, event: e } : null
  }
  if (c === 'packet') {
    if (d === 'downloadinvoice') return e && method === 'GET' ? { kind: 'invoice.download', packetId: e } : null
    return e && method === 'PUT' ? { kind: 'packet.event', packetId: d, event: e } : null
  }
  if (c === 'return') {
    if (!e) return method === 'POST' ? { kind: 'return.create', returnId: d } : null
    return e === 'update' && method === 'PUT' ? { kind: 'return.update', returnId: d } : null
  }
  return null
}

type Obj = Record<string, any>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const obj = (v: unknown): Obj => (isObj(v) ? v : {})
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : [])

export const str = (v: unknown): string | null => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() || null : null)
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}
const r2 = (n: number) => Math.round(n * 100) / 100

/** The first value of `key` anywhere in a payload: Myntra's samples nest results differently. */
export function findKey(v: unknown, key: string): unknown {
  if (Array.isArray(v)) {
    for (const x of v) {
      const hit = findKey(x, key)
      if (hit != null && hit !== '') return hit
    }
    return undefined
  }
  if (!isObj(v)) return undefined
  if (v[key] != null && v[key] !== '') return v[key]
  return findKey(Object.values(v).filter(x => typeof x === 'object'), key)
}

/** "yyyy-MM-dd HH:mm:ss" or "dd-MM-yyyy HH:mm:ss" in India time, or a value that names its zone. */
export function myntraTime(v: unknown): string | null {
  let t = NaN
  if (typeof v === 'number') t = v < 1e12 ? v * 1000 : v
  else if (typeof v === 'string' && v.trim()) {
    const s = v.trim()
    const ymd = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?!.*(?:Z|[+-]\d{2}:?\d{2})$)/)
    const dmy = s.match(/^(\d{2})-(\d{2})-(\d{4}) (\d{2}):(\d{2}):(\d{2})/)
    if (ymd) t = Date.parse(`${ymd[1]}-${ymd[2]}-${ymd[3]}T${ymd[4]}:${ymd[5]}:${ymd[6]}+05:30`)
    else if (dmy) t = Date.parse(`${dmy[3]}-${dmy[2]}-${dmy[1]}T${dmy[4]}:${dmy[5]}:${dmy[6]}+05:30`)
    else t = Date.parse(s)
  }
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

const BUYER_KEY = /^(receivername|receiveremail|sendername|senderemail|address|locality|mobile|phone|email|uidx|giftmessage|customizedmessage|createdby)$/i

export function stripBuyer<T>(v: T): T {
  if (Array.isArray(v)) return v.map(stripBuyer) as T
  if (!isObj(v)) return v
  return Object.fromEntries(Object.entries(v).filter(([k]) => !BUYER_KEY.test(k)).map(([k, x]) => [k, stripBuyer(x)])) as T
}

const unmapped = (what: string) => new AdapterUnavailableError('myntra', `Myntra ${what}; it is kept and processed once the mapping is updated.`)

interface ContextLine {
  lineId: string
  sku: string
  /** Every unit on the line, cancelled ones included: line events cover units by index. */
  quantity: number
  /** Units not cancelled or rejected. */
  liveQuantity?: number
  unitPrice: number
  unitTax: number | null
  status: MarketStatus | null
}

/** The order we already hold, for calls that only name line ids or a packet. */
export interface MyntraContext {
  externalOrderId: string
  status: MarketStatus
  total: number | null
  raw: Obj
  lines: ContextLine[]
  packetLines: string[]
  /** We already hold the return this call names, with its lines. */
  returnKnown: boolean
}

export interface MyntraPayload extends MyntraCall {
  body: any
  context?: MyntraContext
}

/** One event per call, from the envelope the webhook route builds: { myntra: { kind, …, body } }. */
export function parseMyntraPush(input: unknown): PushEvent[] {
  const env = obj(obj(input).myntra) as unknown as MyntraPayload
  if (!env.kind) throw unmapped('sent a request we do not recognise')
  const body = stripBuyer(env.body ?? {})
  const b = obj(body)
  const orderId = env.sellerOrderId ?? str(b.sellerOrderId) ?? (env.kind.startsWith('return.') ? str(b.orderId) : null)
  // A re-sent order is the same order whatever its retry counters say.
  const content = env.kind === 'order.create' ? '' : JSON.stringify(body)
  return [
    {
      key: eventKey('myntra', env.kind, env.sellerOrderId, env.packetId, env.returnId, env.event, content),
      type: `myntra.${env.kind}${env.event ? `.${env.event}` : ''}`.slice(0, 100),
      externalOrderId: orderId,
      occurredAt: myntraTime(b.eventTime ?? b.createdOn ?? b.orderDate),
      payload: { ...env, body },
    },
  ]
}

/** A line stands where its least advanced live unit does; it is gone only when every unit is. */
export function contextLine({ statuses, ...line }: Omit<ContextLine, 'status' | 'liveQuantity'> & { statuses: (MarketStatus | null)[] }): ContextLine {
  const cancelled = statuses.filter(s => s === 'cancelled' || s === 'rejected').length
  return { ...line, liveQuantity: line.quantity - cancelled, status: rollupStatus(statuses) }
}

export async function loadContext(externalOrderId: string, packetId: string | null, returnId: string | null): Promise<MyntraContext | null> {
  const o = await queryOne<{ id: string; status: MarketStatus; total: number | null; raw: Obj | null }>(
    `SELECT id, status, order_total::float8 AS total, raw FROM marketplace_orders WHERE channel = 'myntra' AND external_order_id = $1`,
    [externalOrderId]
  )
  if (!o) return null
  const rows = await queryMany<Omit<ContextLine, 'status' | 'liveQuantity'> & { statuses: (MarketStatus | null)[] }>(
    `SELECT external_line_id AS "lineId", min(sku) AS sku, count(*)::int AS quantity, max(unit_price)::float8 AS "unitPrice",
            max(unit_tax)::float8 AS "unitTax", array_agg(status ORDER BY unit_index) AS statuses
       FROM marketplace_order_items WHERE marketplace_order_id = $1 GROUP BY external_line_id ORDER BY external_line_id`,
    [o.id]
  )
  const lines = rows.map(contextLine)
  const packet = packetId
    ? await queryOne<{ line_ids: string[] }>(`SELECT line_ids FROM marketplace_shipments WHERE marketplace_order_id = $1 AND packet_id = $2 LIMIT 1`, [o.id, packetId])
    : null
  const known = returnId ? await queryOne(`SELECT 1 FROM marketplace_returns WHERE channel = 'myntra' AND external_return_id = $1`, [returnId]) : null
  return { externalOrderId, status: o.status, total: o.total, raw: obj(o.raw), lines, packetLines: packet?.line_ids ?? [], returnKnown: !!known }
}

/** SKUs Myntra could not take from our last stock update: flagged so the next run sends them again. */
async function flagFailedStock(body: unknown): Promise<void> {
  for (const row of Array.isArray(body) ? list(body) : [obj(body)]) {
    const sku = str(row.sku)
    if (!sku) continue
    await query(
      `UPDATE marketplace_inventory_state SET push_error = $3, updated_at = now() WHERE channel = 'myntra' AND marketplace_sku = $1 AND ($2 = '' OR warehouse_id = $2)`,
      [sku, str(row.store_code ?? row.storeCode) ?? '', (str(row.remarks) ?? 'Myntra could not apply this stock update').slice(0, 500)]
    )
  }
}

export async function enrichMyntraEvent(event: PushEvent, lookups: { packetOrderId: (packetId: string) => Promise<string | null> }): Promise<PushEvent> {
  const p = event.payload as MyntraPayload
  if (!p?.kind || p.kind === 'order.create') return event
  if (p.kind === 'inventory.failure') {
    await flagFailedStock(p.body)
    return event
  }
  const body = obj(p.body)
  const packetId = p.packetId ?? str(body.packetId) ?? p.returnId?.match(/^cou_(.+)$/)?.[1] ?? null
  let orderId = p.sellerOrderId ?? str(body.sellerOrderId) ?? str(body.orderId)
  if (!orderId && packetId) {
    const held = await queryOne<{ id: string }>(
      `SELECT mo.external_order_id AS id FROM marketplace_shipments s JOIN marketplace_orders mo ON mo.id = s.marketplace_order_id
        WHERE s.channel = 'myntra' AND s.packet_id = $1 ORDER BY s.updated_at DESC LIMIT 1`,
      [packetId]
    )
    orderId = held?.id ?? (await lookups.packetOrderId(packetId))
  }
  const context = orderId ? await loadContext(orderId, packetId, p.returnId ?? (p.kind.startsWith('return.') ? str(body.id) : null)) : null
  // Retried with backoff: the order may still be on its way.
  if (!context) throw new Error(`Myntra order ${orderId ?? `of packet ${packetId}`} is not here yet.`)
  return { ...event, externalOrderId: context.externalOrderId, payload: { ...p, context } }
}

export const gone = (s?: string | null) => s === 'cancelled' || s === 'rejected' || s === 'returned'

const earliest = (values: unknown[]) => values.map(myntraTime).filter((t): t is string => !!t).sort()[0] ?? null

export function createdOrder(body: Obj, model: MyntraModel): NormalizedOrder {
  const orderId = str(body.sellerOrderId)
  if (!orderId) throw unmapped('sent an order without sellerOrderId')
  const entries = list(body.orderLineEntries)
  // PPMP orders arrive released for packing; Omni sellers accept or reject first.
  const status: MarketStatus = /cancel/i.test(str(body.status) ?? '') ? 'cancelled' : model === 'omni' ? 'created' : 'accepted'
  const lines: NormalizedLine[] = entries
    .map((l, i) => {
      const quantity = Math.max(1, Math.round(num(l.quantity) ?? 1))
      const taxes = list(l.taxEntries).map(t => num(t.unitTaxAmount) ?? 0)
      const tax = taxes.length ? r2(taxes.reduce((s, t) => s + t, 0)) : num(l.unitTaxAmount)
      const net = num(l.unitSalePriceWithoutTax)
      return {
        lineId: str(l.orderLineId) ?? `${orderId}-${i + 1}`,
        sku: str(l.sku) ?? '',
        quantity,
        unitPrice: net != null && tax != null ? r2(net + tax) : r2((num(l.lineFinalAmount) ?? 0) / quantity),
        unitTax: tax,
        mrp: num(l.mrp),
        status,
      }
    })
    .filter(l => l.sku)
  if (!lines.length) throw unmapped(`sent order ${orderId} without lines`)
  const warehouse = str(body.warehouse) ?? str(entries[0]?.warehouse)
  return {
    channel: 'myntra',
    externalOrderId: orderId,
    status,
    rawStatus: str(body.status),
    eventAt: myntraTime(body.orderDate),
    placedAt: myntraTime(body.orderDate),
    acceptBy: model === 'omni' ? earliest([body.acceptByTime, ...entries.map(l => l.acceptByTime)]) : null,
    dispatchBy: earliest(entries.map(l => l.packByTime ?? l.shipByTime)),
    currency: 'INR',
    total: r2(lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0)),
    shipping: { city: str(body.city), state: str(body.stateName) ?? str(body.state), postalCode: str(body.zipcode), country: 'IN' },
    lines,
    raw: { warehouse, paymentMethod: str(body.paymentMethod), onHold: body.onHold === true || body.onHold === 'true' },
  }
}

const LINE_CANCELS = ['itemcancellation', 'itemblock', 'itemnsts', 'itemxpacked', 'vfs']

function orderEvent(p: MyntraPayload & { context: MyntraContext }): NormalizedOrder {
  const ctx = p.context
  const body = obj(p.body)
  const entries = list(body.orderLineEntries)
  const event = (p.event ?? '').toLowerCase()
  const at = myntraTime(body.eventTime)
  const base: NormalizedOrder = {
    channel: 'myntra',
    externalOrderId: ctx.externalOrderId,
    status: ctx.status,
    rawStatus: p.event ?? null,
    eventAt: at,
    currency: 'INR',
    total: ctx.total,
    lines: [],
    raw: ctx.raw,
  }
  if (event === 'onhold' || event === 'unhold') return { ...base, raw: { ...ctx.raw, onHold: event === 'onhold' } }
  if (event === 'repromise') {
    return { ...base, dispatchBy: earliest(entries.map(l => l.packByTime)), acceptBy: earliest(entries.map(l => l.acceptByTime)) }
  }
  if (event === 'assignmentupdate') return { ...base, raw: { ...ctx.raw, warehouse: str(entries[0]?.warehouse) ?? ctx.raw.warehouse } }
  if (event === 'reassignreleaseupdate') return base
  if (event === 'trackingnumberupdate') {
    const trackingNumber = str(findKey(body, 'trackingNumber'))
    return { ...base, shipment: trackingNumber ? { trackingNumber, courier: str(findKey(body, 'courierCode')) } : null }
  }
  if (event === 'shipped' || event === 'delivered') return { ...base, status: event }
  if (LINE_CANCELS.includes(event)) {
    const live = ctx.lines.filter(l => !gone(l.status))
    const named = entries.map(l => str(l.orderLineId)).filter(Boolean)
    const hit = named.length ? live.filter(l => named.includes(l.lineId)) : live
    if (!hit.length) return base
    const reason = str(findKey(entries, 'cancellationReason') ?? findKey(entries, 'blockReason') ?? findKey(entries, 'reason') ?? findKey(entries, 'comment'))
    return {
      ...base,
      // No timestamp: a cancellation must not be dropped as older than our own last action.
      eventAt: null,
      status: hit.length === live.length ? 'cancelled' : ctx.status,
      lines: hit.map(l => ({ ...l, status: 'cancelled' })),
      raw: { ...ctx.raw, cancelReason: reason },
    }
  }
  throw unmapped(`sent an order event ("${p.event}") we do not know`)
}

function packetEvent(p: MyntraPayload & { context: MyntraContext }): NormalizedOrder {
  const ctx = p.context
  const event = (p.event ?? '').toLowerCase()
  // A lost parcel is not final: Myntra can still send shipped, delivered or a courier return.
  const status: MarketStatus | null = event === 'shipped' || event === 'lost' ? 'shipped' : event === 'delivered' ? 'delivered' : null
  if (!status) throw unmapped(`sent a packet event ("${p.event}") we do not know`)
  const at = myntraTime(obj(p.body).eventTime)
  const mine = ctx.lines.filter(l => ctx.packetLines.includes(l.lineId) && !gone(l.status))
  return {
    channel: 'myntra',
    externalOrderId: ctx.externalOrderId,
    // A packet whose items are all gone says nothing about the rest of the order.
    status: ctx.packetLines.length && !mine.length ? ctx.status : status,
    rawStatus: event.toUpperCase(),
    eventAt: at,
    currency: 'INR',
    total: ctx.total,
    lines: mine.map(l => ({ ...l, status })),
    shipment: { packetId: p.packetId, dispatchedAt: event === 'shipped' ? at : null, deliveredAt: event === 'delivered' ? at : null },
    raw: ctx.raw,
  }
}

export const RETURN_STATES: Record<string, ReturnStatus> = {
  CREATED: 'initiated',
  CONFIRMED: 'initiated',
  READY_FOR_PICKUP: 'in_transit',
  DELIVERED: 'received',
  CANCELLED: 'cancelled',
  DECLINED: 'cancelled',
}

/** Return items name SKUs and quantities; each of our lines is one Myntra order line. */
function returnedLines(ctx: MyntraContext, body: Obj): string[] {
  // Lines not already returned come first, so a second return of the same SKU names the other unit.
  const live = ctx.lines.filter(l => l.status !== 'cancelled' && l.status !== 'rejected').sort((a, b) => Number(a.status === 'returned') - Number(b.status === 'returned'))
  const ids = [body.orderLineId, ...(Array.isArray(body.orderLineIds) ? body.orderLineIds : [])].map(str).filter(Boolean)
  const named = live.map(l => l.lineId).filter(id => ids.includes(id))
  if (named.length) return named
  const items = list(body.items)
  const taken: string[] = []
  const inPacket = (l: ContextLine) => !ctx.packetLines.length || ctx.packetLines.includes(l.lineId)
  for (const item of items) {
    let wanted = Math.max(1, Math.round(num(item.quantity) ?? 1))
    for (const l of live) {
      if (wanted <= 0) break
      if (l.sku !== str(item.sku) || !inPacket(l) || taken.includes(l.lineId)) continue
      taken.push(l.lineId)
      wanted -= l.liveQuantity ?? l.quantity
    }
  }
  // Items we can't match must not read as "the whole order": that would restock everything.
  if ((items.length || ids.length) && !taken.length) throw unmapped(`returned items we can't match on order ${ctx.externalOrderId}`)
  return items.length ? taken : live.filter(inPacket).map(l => l.lineId)
}

function returnEvent(p: MyntraPayload & { context: MyntraContext }): NormalizedOrder {
  const ctx = p.context
  const body = obj(p.body)
  const returnId = p.returnId ?? str(body.id)
  if (!returnId) throw unmapped('sent a return without an id')
  const created = p.kind === 'return.create'
  const state = (str(body.status) ?? '').toUpperCase()
  const status = RETURN_STATES[state] ?? (created ? 'initiated' : null)
  if (!status) throw unmapped(`sent a return status ("${state}") we do not know`)
  const type = /courier|rto/i.test(str(body.type) ?? '') || returnId.startsWith('cou_') ? 'rto' : 'customer'
  // An update to a return we hold keeps its lines; matching items again could pick different ones.
  const named = created || (!ctx.returnKnown && (!!str(body.orderLineId) || list(body.items).length > 0))
  const lineIds = named ? returnedLines(ctx, body) : []
  const live = ctx.lines.filter(l => !gone(l.status))
  const whole = created && live.every(l => lineIds.includes(l.lineId))
  return {
    channel: 'myntra',
    externalOrderId: ctx.externalOrderId,
    status: whole ? 'returned' : ctx.status,
    rawStatus: type === 'rto' ? `RTO_${state || 'CREATED'}` : `RETURN_${state || 'CREATED'}`,
    eventAt: null,
    currency: 'INR',
    total: ctx.total,
    lines: created ? ctx.lines.filter(l => lineIds.includes(l.lineId)).map(l => ({ ...l, status: 'returned' })) : [],
    returnInfo: { externalReturnId: returnId, type, status, reason: str(body.reason), lineIds, trackingNumber: str(body.trackingNumber) },
    raw: ctx.raw,
  }
}

export function normalizeMyntraEvent(event: PushEvent, model: MyntraModel): NormalizedOrder | null {
  const p = event.payload as MyntraPayload
  if (p?.kind === 'inventory.failure') return null
  if (p?.kind === 'order.create') return createdOrder(obj(p.body), model)
  if (!p?.kind || !p.context) throw unmapped('sent a request we do not recognise')
  const known = p as MyntraPayload & { context: MyntraContext }
  if (p.kind === 'order.event') return orderEvent(known)
  if (p.kind === 'packet.event') return packetEvent(known)
  return returnEvent(known)
}
