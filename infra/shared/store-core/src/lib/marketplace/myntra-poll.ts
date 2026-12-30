import { queryMany } from '@/lib/shared/db'
import { eventKey, type PushEvent } from './adapter'
import { endpointUrl, type ResolvedEndpoints } from './endpoints'
import { MarketplaceApiError, type MarketplaceRequest } from './http'
import { rollupStatus } from './mapping'
import { createdOrder, gone, loadContext, str, stripBuyer, type MyntraContext, type MyntraModel } from './myntra-push'
import { logMyntraReply, objectsWith } from './myntra-raw'
import { STATUS_RANK, type MarketStatus, type NormalizedOrder } from './types'

// The fallback for a missed push. V4 documents the order search request but not its reply, so only
// order ids are taken from it and each order is read by id, whose fields are documented. A push that
// arrives later still applies: statuses only move forward.

/** The status codes the order search filters by. */
const SEARCH: Record<string, MarketStatus> = { RFR: 'accepted', WP: 'accepted', PK: 'packed', SH: 'shipped', DL: 'delivered', IC: 'cancelled' }
/** Line status_code values: the search codes, and C (complete) from Myntra's sample. */
const LINE: Record<string, MarketStatus> = { ...SEARCH, C: 'delivered' }

const MAX_PAGES = 20
const MAX_READS = 40

type Read = (req: MarketplaceRequest) => Promise<any>

interface PollPayload {
  kind: 'order.poll'
  sellerOrderId: string
  code: string
  body: Record<string, any>
  context?: MyntraContext | null
}

export const isMyntraPoll = (e: PushEvent) => (e.payload as { kind?: string })?.kind === 'order.poll'

const istDay = (d: Date) => new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10)

const hasRows = (v: unknown): boolean =>
  Array.isArray(v) ? v.length > 0 : !!v && typeof v === 'object' && Object.values(v).some(hasRows)

async function search(read: Read, ep: ResolvedEndpoints, statusCode: string, startDate: string, endDate: string): Promise<string[]> {
  const ids = new Set<string>()
  for (let page = 0; page < MAX_PAGES; page++) {
    const body = await read({ url: endpointUrl(ep, 'orderList', { page: String(page), statusCode, startDate, endDate }) }).catch(e => {
      // An empty result may come back as an error.
      if (e instanceof MarketplaceApiError && (e.status === 404 || /no (orders?|records?|data)/i.test(e.message))) return null
      throw e
    })
    if (hasRows(body)) logMyntraReply('order search', 'every order carries sellerOrderId; pages are read until one adds nothing', body)
    const before = ids.size
    for (const o of objectsWith(body, 'sellerOrderId')) {
      const id = str(o.sellerOrderId)
      if (id) ids.add(id)
    }
    if (ids.size === before) break
  }
  return [...ids]
}

/** Orders the search names that we lack or that look further along than ours. */
async function behind(found: Map<string, string[]>): Promise<{ id: string; code: string }[]> {
  if (!found.size) return []
  const held = await queryMany<{ id: string; status: MarketStatus }>(
    `SELECT external_order_id AS id, status FROM marketplace_orders WHERE channel = 'myntra' AND external_order_id = ANY($1::text[])`,
    [[...found.keys()]]
  )
  const ours = new Map(held.map(h => [h.id, h.status]))
  const wanted: { id: string; code: string; order: number }[] = []
  for (const [id, codes] of found) {
    const forward = codes.filter(c => c !== 'IC').sort((a, b) => STATUS_RANK[SEARCH[b]] - STATUS_RANK[SEARCH[a]])[0]
    const code = forward ?? 'IC'
    const status = ours.get(id)
    if (!status) wanted.push({ id, code, order: 0 })
    else if (gone(status)) continue
    else if (forward && STATUS_RANK[SEARCH[forward]] > STATUS_RANK[status]) wanted.push({ id, code, order: 1 })
    // Some lines of a live order may be cancelled: only the order itself says which.
    else if (codes.includes('IC')) wanted.push({ id, code, order: 2 })
  }
  return wanted.sort((a, b) => a.order - b.order).slice(0, MAX_READS)
}

export async function pollMyntraOrders(read: Read, ep: ResolvedEndpoints, since: Date): Promise<PushEvent[]> {
  const startDate = istDay(since)
  // endDate is exclusive.
  const endDate = istDay(new Date(Date.now() + 86_400_000))
  const found = new Map<string, string[]>()
  for (const code of Object.keys(SEARCH)) {
    for (const id of await search(read, ep, code, startDate, endDate)) found.set(id, [...(found.get(id) ?? []), code])
  }
  const events: PushEvent[] = []
  for (const { id, code } of await behind(found)) {
    const reply = await read({ url: endpointUrl(ep, 'shipmentDetails', { orderId: id }) }).catch(e => {
      console.error(`[myntra] could not read order ${id}:`, e instanceof Error ? e.message : e)
      return null
    })
    if (!reply) continue
    const order = objectsWith(reply, 'orderLineEntries')[0]
    const entries: any[] = Array.isArray(order?.orderLineEntries) ? order.orderLineEntries : []
    if (!entries.length || !entries.every(l => str(l?.orderLineId) && str(l?.sku))) {
      logMyntraReply('order by id', 'orderLineEntries each with orderLineId and sku', reply)
      continue
    }
    const state = entries.map(l => [str(l.orderLineId), str(l.status_code), str(l.cancelledOn), str(l.packetId)])
    events.push({
      key: eventKey('myntra', 'order.poll', id, code, JSON.stringify(state)),
      type: `myntra.order.poll.${code}`,
      externalOrderId: id,
      occurredAt: null,
      payload: { kind: 'order.poll', sellerOrderId: id, code, body: stripBuyer({ ...order, sellerOrderId: id }) } satisfies PollPayload,
    })
  }
  return events
}

export async function hydrateMyntraPoll(event: PushEvent): Promise<PushEvent> {
  const p = event.payload as PollPayload
  return { ...event, payload: { ...p, context: await loadContext(p.sellerOrderId, null, null) } }
}

export function normalizeMyntraPoll(event: PushEvent, model: MyntraModel): NormalizedOrder | null {
  const p = event.payload as PollPayload
  const entries = new Map<string, Record<string, any>>((p.body.orderLineEntries as any[]).map(l => [str(l.orderLineId)!, l]))
  const stated = (lineId: string): MarketStatus | undefined => {
    const l = entries.get(lineId)
    if (!l) return undefined
    return str(l.cancelledOn) ? 'cancelled' : LINE[(str(l.status_code) ?? '').toUpperCase()]
  }
  // A cancellation is only ever taken from the line itself.
  const searched = p.code === 'IC' || p.code === 'RFR' ? undefined : SEARCH[p.code]
  const shipmentOf = (lineIds: string[]) => {
    const packetId = lineIds.map(id => str(entries.get(id)?.packetId)).find(Boolean)
    if (!packetId) return null
    const mine = lineIds.filter(id => str(entries.get(id)?.packetId) === packetId)
    return { packetId, trackingNumber: str(p.body.trackingNumber), lineIds: mine }
  }

  const ctx = p.context
  if (!ctx) {
    const created = createdOrder(p.body, model)
    const lines = created.lines.map(l => ({ ...l, status: stated(l.lineId) ?? searched ?? created.status }))
    return {
      ...created,
      status: rollupStatus(lines.map(l => l.status)) ?? created.status,
      rawStatus: p.code,
      eventAt: null,
      lines,
      shipment: shipmentOf(lines.filter(l => !gone(l.status)).map(l => l.lineId)),
    }
  }

  const live = ctx.lines.filter(l => !gone(l.status))
  const moved = live.flatMap(l => {
    const next = stated(l.lineId) ?? searched
    if (!next) return []
    const ahead = next === 'cancelled' || STATUS_RANK[next] > STATUS_RANK[l.status ?? ctx.status]
    return ahead ? [{ ...l, status: next }] : []
  })
  if (!moved.length) return null
  const after = new Map(moved.map(l => [l.lineId, l.status]))
  return {
    channel: 'myntra',
    externalOrderId: ctx.externalOrderId,
    status: rollupStatus(live.map(l => after.get(l.lineId) ?? l.status ?? ctx.status)) ?? ctx.status,
    rawStatus: p.code,
    eventAt: null,
    currency: 'INR',
    total: ctx.total,
    lines: moved,
    shipment: shipmentOf(moved.filter(l => !gone(l.status)).map(l => l.lineId)),
    raw: ctx.raw,
  }
}
