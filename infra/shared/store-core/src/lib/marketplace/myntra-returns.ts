import { queryMany } from '@/lib/shared/db'
import { eventKey, type PushEvent } from './adapter'
import { endpointUrl, type ResolvedEndpoints } from './endpoints'
import type { MarketplaceRequest } from './http'
import { RETURN_STATES, str } from './myntra-push'
import { logMyntraReply, multipart, objectsWith } from './myntra-raw'
import type { ReturnStatus } from './types'

// Return reconciliation (V4 returnRecon): returns Myntra lists that we lack, or that are further
// along than ours, become the same events a push would have made. Warehouse QC stays ours.

const TYPES = ['CUSTOMER_RETURN', 'COURIER_RETURN']
const WINDOW_DAYS = 30
const MAX_PAGES = 20
const MAX_READS = 25
const ORDER: Partial<Record<ReturnStatus, number>> = { initiated: 1, in_transit: 2, received: 3 }

type Read = (req: MarketplaceRequest) => Promise<any>

interface Listed {
  id: string
  type: string | null
  state: string
}

/** dd-MM-yyyy in India time, as in Myntra's example. */
const day = (t: number) => new Date(t + 5.5 * 3600_000).toISOString().slice(0, 10).split('-').reverse().join('-')

async function list(read: Read, ep: ResolvedEndpoints, warehouses: string[], now: number): Promise<Listed[]> {
  const found = new Map<string, Listed>()
  for (const returnType of TYPES) {
    for (let page = 0; page < MAX_PAGES; page++) {
      const body = await read({
        url: endpointUrl(ep, 'returns'),
        method: 'POST',
        body: { startDate: day(now - WINDOW_DAYS * 86_400_000), endDate: day(now + 86_400_000), ...(warehouses.length ? { destinationWarehouseIds: warehouses } : {}), page, returnType },
      })
      const before = found.size
      for (const row of objectsWith(body, 'id')) {
        const id = str(row.id)
        const state = str(row.status)?.toUpperCase()
        if (id && state) found.set(id, { id, state, type: str(row.type) ?? returnType })
        else logMyntraReply('return search row', 'data[] rows with id and status', row)
      }
      if (found.size === before || objectsWith(body, 'hasNextPage')[0]?.hasNextPage === false) break
    }
  }
  return [...found.values()]
}

const event = (kind: 'return.create' | 'return.update', r: Listed, sellerOrderId: string, body: Record<string, unknown>): PushEvent => ({
  key: eventKey('myntra', 'return.recon', r.id, r.state),
  type: `myntra.${kind}.recon`,
  externalOrderId: sellerOrderId,
  occurredAt: null,
  payload: { kind, returnId: r.id, sellerOrderId, body: { id: r.id, type: r.type, status: r.state, ...body } },
})

export async function reconcileMyntraReturns(read: Read, ep: ResolvedEndpoints, warehouses: string[], now = Date.now()): Promise<PushEvent[]> {
  const listed = await list(read, ep, warehouses, now)
  if (!listed.length) return []
  const held = await queryMany<{ id: string; status: ReturnStatus; order_ref: string | null }>(
    `SELECT r.external_return_id AS id, r.status, mo.external_order_id AS order_ref
       FROM marketplace_returns r LEFT JOIN marketplace_orders mo ON mo.id = r.marketplace_order_id
      WHERE r.channel = 'myntra' AND r.external_return_id = ANY($1::text[])`,
    [listed.map(r => r.id)]
  )
  const ours = new Map(held.map(h => [h.id, h]))
  const events: PushEvent[] = []
  const unknown: Listed[] = []
  for (const r of listed) {
    const next = RETURN_STATES[r.state]
    if (!next) {
      logMyntraReply('return status', `one of ${Object.keys(RETURN_STATES).join(', ')}`, r)
      continue
    }
    const have = ours.get(r.id)
    // A return called off before we heard of it moved nothing.
    if (!have) {
      if (next !== 'cancelled') unknown.push(r)
      continue
    }
    const open = ORDER[have.status] != null
    const ahead = next === 'cancelled' ? open && have.status !== 'received' : open && (ORDER[next] ?? 0) > ORDER[have.status]!
    if (ahead && have.order_ref) events.push(event('return.update', r, have.order_ref, {}))
  }

  const details: { r: Listed; rows: Record<string, any>[]; orderId: string }[] = []
  for (const r of unknown.slice(0, MAX_READS)) {
    const reply = await read({ url: endpointUrl(ep, 'returns'), method: 'POST', ...multipart({ id: r.id }) })
    const rows = objectsWith(reply, 'orderLineId')
    const orderId = str(rows[0]?.sellerOrderId)
    if (!orderId) {
      logMyntraReply('return details', 'data[] rows with sellerOrderId and orderLineId', reply)
      continue
    }
    details.push({ r, rows, orderId })
  }
  if (!details.length) return events
  const orders = await queryMany<{ id: string }>(`SELECT external_order_id AS id FROM marketplace_orders WHERE channel = 'myntra' AND external_order_id = ANY($1::text[])`, [
    details.map(d => d.orderId),
  ])
  const have = new Set(orders.map(o => o.id))
  for (const { r, rows, orderId } of details) {
    // An order we lack is the order poll's to bring first; the next run finds the return again.
    if (!have.has(orderId)) continue
    events.push(
      event('return.create', r, orderId, {
        orderLineIds: rows.map(x => str(x.orderLineId)).filter(Boolean),
        reason: str(rows[0].reason),
        trackingNumber: str(rows[0].trackingNumber),
      })
    )
  }
  return events
}
