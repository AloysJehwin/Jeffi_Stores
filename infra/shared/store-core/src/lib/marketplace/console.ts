import { queryMany, queryOne } from '@/lib/shared/db'
import { STORE_TZ } from '@/lib/filters/entities/shared'
import type { ReturnDecision } from './adapter'
import { returnDecisions } from './returns'
import { salesChannel } from './channels'
import type { Logistics, MarketplaceMode, MarketStatus, OrderChannel, ReturnStatus } from './types'
import type { ChannelCounts, FulfilmentAction, MarketplaceOrderDetail } from './fulfilment-contract'
import { actionSpecs } from './order-actions'
import { BUCKET_STATUSES, QUEUE_BUCKETS, type QueueBucket } from './queue-buckets'

// Read models behind the marketplace consoles and the Orders page: overview KPIs, the orders queue
// (one channel or all), the per-order fulfilment detail and returns.

export { QUEUE_BUCKETS, BUCKET_STATUSES, type QueueBucket }

const BUCKET_ORDER: Record<QueueBucket, string> = {
  new: 'mo.accept_by ASC NULLS LAST, mo.placed_at ASC NULLS LAST',
  to_pack: 'mo.dispatch_by ASC NULLS LAST, mo.updated_at ASC',
  rtd: 'mo.updated_at ASC',
  shipped: 'mo.updated_at DESC',
  closed: 'mo.updated_at DESC',
}

const OPEN_RETURNS: ReturnStatus[] = ['initiated', 'in_transit', 'received']

export interface MarketplaceKpis {
  ordersToday: number
  orders7d: number
  sales7d: number
  awaitingAccept: number
  breachingSla: number
  rtdPending: number
  returnsOpen: number
  stockIssues: number
}

export interface MarketplaceEventRow {
  id: string
  received_at: string
  event_type: string | null
  external_order_id: string | null
  status: string
  source: string
  attempts: number
  last_error: string | null
}

export interface MarketplaceOverview {
  kpis: MarketplaceKpis
  counts: Record<QueueBucket, number>
  lastPushAt: string | null
  pendingEvents: number
  failedEvents: number
  recentEvents: MarketplaceEventRow[]
}

const n = (v: unknown) => Number(v ?? 0) || 0

export async function bucketCounts(channel: OrderChannel): Promise<Record<QueueBucket, number>> {
  const rows = await queryMany<{ status: MarketStatus; n: string }>(`SELECT status, count(*) AS n FROM marketplace_orders WHERE channel = $1 GROUP BY status`, [channel])
  const counts = Object.fromEntries(QUEUE_BUCKETS.map(b => [b, 0])) as Record<QueueBucket, number>
  for (const r of rows) {
    const b = QUEUE_BUCKETS.find(k => BUCKET_STATUSES[k].includes(r.status))
    if (b) counts[b] += n(r.n)
  }
  return counts
}

export async function marketplaceOverview(channel: OrderChannel): Promise<MarketplaceOverview> {
  const [k, returns, events, recentEvents, counts] = await Promise.all([
    queryOne<Record<string, string>>(
      `SELECT
         count(*) FILTER (WHERE COALESCE(placed_at, created_at) >= (date_trunc('day', now() AT TIME ZONE ${STORE_TZ}) AT TIME ZONE ${STORE_TZ})) AS today,
         count(*) FILTER (WHERE COALESCE(placed_at, created_at) >= now() - interval '7 days') AS week,
         COALESCE(sum(order_total) FILTER (WHERE COALESCE(placed_at, created_at) >= now() - interval '7 days' AND status NOT IN ('cancelled', 'rejected')), 0) AS sales,
         count(*) FILTER (WHERE status = 'created') AS awaiting,
         count(*) FILTER (WHERE (status = 'created' AND accept_by < now()) OR (status IN ('accepted', 'packed') AND dispatch_by < now())) AS breaching,
         count(*) FILTER (WHERE status IN ('accepted', 'packed')) AS rtd_pending,
         count(*) FILTER (WHERE stock_state IN ('short', 'unmatched') AND status NOT IN ('cancelled', 'rejected')) AS stock_issues
       FROM marketplace_orders WHERE channel = $1`,
      [channel]
    ),
    queryOne<{ n: string }>(`SELECT count(*) AS n FROM marketplace_returns WHERE channel = $1 AND status = ANY($2::text[])`, [channel, OPEN_RETURNS]),
    queryOne<{ last_push: string | null; pending: string; failed: string }>(
      `SELECT max(received_at) FILTER (WHERE source = 'push') AS last_push, count(*) FILTER (WHERE status = 'pending') AS pending,
              count(*) FILTER (WHERE status = 'failed') AS failed
         FROM marketplace_webhook_events WHERE channel = $1`,
      [channel]
    ),
    queryMany<MarketplaceEventRow>(
      `SELECT id, received_at, event_type, external_order_id, status, source, attempts, last_error
         FROM marketplace_webhook_events WHERE channel = $1 ORDER BY received_at DESC LIMIT 10`,
      [channel]
    ),
    bucketCounts(channel),
  ])
  return {
    kpis: {
      ordersToday: n(k?.today),
      orders7d: n(k?.week),
      sales7d: n(k?.sales),
      awaitingAccept: n(k?.awaiting),
      breachingSla: n(k?.breaching),
      rtdPending: n(k?.rtd_pending),
      returnsOpen: n(returns?.n),
      stockIssues: n(k?.stock_issues),
    },
    counts,
    lastPushAt: events?.last_push ? new Date(events.last_push).toISOString() : null,
    pendingEvents: n(events?.pending),
    failedEvents: n(events?.failed),
    recentEvents,
  }
}

export interface QueueOrderRow {
  id: string
  channel: OrderChannel
  logistics: Logistics
  /** Actions valid from this row's status, channel and logistics (fulfilment-contract.ts). */
  actions: FulfilmentAction[]
  external_order_id: string
  order_id: string | null
  order_number: string | null
  status: MarketStatus
  raw_status: string | null
  placed_at: string | null
  accept_by: string | null
  dispatch_by: string | null
  order_total: string | null
  stock_state: string
  stock_note: string | null
  invoice_ref: string | null
  invoice_number: string | null
  po_number: string | null
  ship_city: string | null
  ship_state: string | null
  updated_at: string
  packet_id: string | null
  tracking_number: string | null
  courier: string | null
  tracking_url: string | null
  manifest_id: string | null
  units: number
  items: string | null
  unmatched: boolean
}

/** Per channel and bucket order counts, for the cross-channel queue's filter chips. */
export async function channelBucketCounts(): Promise<ChannelCounts> {
  const rows = await queryMany<{ channel: OrderChannel; status: MarketStatus; n: string }>(`SELECT channel, status, count(*) AS n FROM marketplace_orders GROUP BY channel, status`)
  const out: ChannelCounts = {}
  for (const r of rows) {
    const b = QUEUE_BUCKETS.find(k => BUCKET_STATUSES[k].includes(r.status))
    if (!b) continue
    const c = (out[r.channel] ??= {})
    c[b] = (c[b] ?? 0) + n(r.n)
  }
  return out
}

/** Orders in a bucket for one channel, or every channel with `'all'`. `modes` fills each row's actions (mock mode has no manual-only steps). */
export async function queueOrders(
  channel: OrderChannel | 'all',
  bucket: QueueBucket,
  q?: string | null,
  limit = 300,
  modes: Partial<Record<OrderChannel, MarketplaceMode>> = {}
): Promise<QueueOrderRow[]> {
  const like = q?.trim() ? `%${q.trim().replace(/[%_\\]/g, m => `\\${m}`)}%` : null
  const rows = await queryMany<QueueOrderRow>(
    `SELECT mo.id, mo.channel, mo.logistics, mo.external_order_id, mo.order_id, o.order_number, mo.status, mo.raw_status, mo.placed_at, mo.accept_by, mo.dispatch_by,
            mo.order_total, mo.stock_state, mo.stock_note, mo.invoice_ref, o.invoice_number, mo.po_number, mo.ship_city, mo.ship_state, mo.updated_at,
            s.packet_id, s.tracking_number, s.courier, s.tracking_url, s.manifest_id,
            COALESCE(i.units, 0) AS units, i.items, COALESCE(i.unmatched, false) AS unmatched
       FROM marketplace_orders mo
       LEFT JOIN orders o ON o.id = mo.order_id
       LEFT JOIN LATERAL (SELECT packet_id, tracking_number, courier, tracking_url, manifest_id FROM marketplace_shipments ms
                           WHERE ms.marketplace_order_id = mo.id ORDER BY ms.created_at DESC LIMIT 1) s ON true
       LEFT JOIN LATERAL (SELECT count(*)::int AS units, string_agg(DISTINCT COALESCE(NULLIF(title, ''), sku) || COALESCE(' (' || size || ')', ''), ', ') AS items,
                                 bool_or(product_id IS NULL) AS unmatched
                            FROM marketplace_order_items mi WHERE mi.marketplace_order_id = mo.id) i ON true
      WHERE ($1::text = 'all' OR mo.channel = $1) AND mo.status = ANY($2::text[])
        AND ($3::text IS NULL OR mo.external_order_id ILIKE $3 OR o.order_number ILIKE $3 OR s.packet_id ILIKE $3 OR s.tracking_number ILIKE $3)
      ORDER BY ${BUCKET_ORDER[bucket]}
      LIMIT $4`,
    [channel, BUCKET_STATUSES[bucket], like, Math.min(Math.max(limit, 1), 500)]
  )
  return rows.map(r => ({ ...r, actions: actionSpecs({ channel: r.channel, status: r.status, logistics: r.logistics, mode: modes[r.channel] }).map(a => a.action) }))
}

export interface ReturnRow {
  id: string
  external_return_id: string
  return_type: 'customer' | 'rto'
  status: ReturnStatus
  reason: string | null
  line_ids: string[]
  refund_amount: string | null
  tracking_number: string | null
  restocked: boolean
  restocked_at: string | null
  created_at: string
  updated_at: string
  marketplace_order_id: string | null
  external_order_id: string | null
  order_id: string | null
  order_number: string | null
  stock_state: string | null
  logistics: Logistics | null
  decision: ReturnDecision | null
  /** Approve, reject or pickup, where the marketplace takes them. */
  decisions: ReturnDecision[]
  /** What came back per line, to check piece by piece: the return's own pieces, else every unit of its lines. */
  pieces: { lineId: string; label: string; quantity: number }[] | null
}

export async function listReturns(channel: OrderChannel, scope: 'open' | 'all' = 'open', limit = 300): Promise<ReturnRow[]> {
  const rows = await queryMany<Omit<ReturnRow, 'decisions'>>(
    `SELECT r.id, r.external_return_id, r.return_type, r.status, r.reason, r.line_ids, r.refund_amount, r.tracking_number, r.restocked, r.restocked_at,
            r.created_at, r.updated_at, r.marketplace_order_id, mo.external_order_id, r.order_id, o.order_number, mo.stock_state,
            mo.logistics, r.raw->'decision'->>'action' AS decision,
            (SELECT jsonb_agg(jsonb_build_object('lineId', u.line_id, 'label', COALESCE(u.sku, u.line_id),
                      'quantity', LEAST(u.n, COALESCE((r.raw->'pieces'->>u.line_id)::int, u.n))) ORDER BY u.line_id)
               FROM (SELECT external_line_id AS line_id, max(sku) AS sku, count(*)::int AS n FROM marketplace_order_items
                      WHERE marketplace_order_id = r.marketplace_order_id AND COALESCE(status, '') NOT IN ('cancelled', 'rejected')
                      GROUP BY 1) u
              WHERE CASE WHEN jsonb_typeof(r.raw->'pieces') = 'object' THEN r.raw->'pieces' ? u.line_id
                         ELSE cardinality(r.line_ids) = 0 OR u.line_id = ANY(r.line_ids) END) AS pieces
       FROM marketplace_returns r
       LEFT JOIN marketplace_orders mo ON mo.id = r.marketplace_order_id
       LEFT JOIN orders o ON o.id = r.order_id
      WHERE r.channel = $1 AND ($2::boolean OR r.status = ANY($3::text[]))
      ORDER BY r.updated_at DESC
      LIMIT $4`,
    [channel, scope === 'all', OPEN_RETURNS, Math.min(Math.max(limit, 1), 500)]
  )
  return rows.map(r => ({ ...r, decisions: returnDecisions({ ...r, channel }) }))
}

const PORTAL_URL: Partial<Record<OrderChannel, (id: string) => string>> = {
  amazon: id => `https://sellercentral.amazon.in/orders-v3/order/${encodeURIComponent(id)}`,
  flipkart: () => 'https://seller.flipkart.com/index.html#dashboard/orders',
  myntra: () => 'https://partners.myntra.com',
  ajio: () => 'https://seller.ajio.com',
}

// A channel of the description: its order page, {orderId} filled in.
const orderPortalUrl = (channel: string, id: string): string | null => salesChannel(channel)?.orderUrl?.replace('{orderId}', encodeURIComponent(id)) ?? null

interface DetailRow {
  id: string
  channel: OrderChannel
  external_order_id: string
  status: MarketStatus
  raw_status: string | null
  logistics: Logistics
  placed_at: string | null
  accept_by: string | null
  dispatch_by: string | null
  stock_state: string
  stock_note: string | null
  buyer_cancel_requested: boolean
}

interface ShipmentRow {
  packet_id: string | null
  tracking_number: string | null
  courier: string | null
  tracking_url: string | null
  manifest_id: string | null
  pickup_slot_start: string | null
  dispatched_at: string | null
  delivered_at: string | null
  label_key: string | null
  doc_report_ref: string | null
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)

function documentList(row: DetailRow, s: ShipmentRow | null, mode: MarketplaceMode): MarketplaceOrderDetail['documents'] {
  // AJIO has no seller API, so its documents are only on Seller Central.
  if (row.channel === 'ajio' && mode !== 'mock') {
    return (['label', 'invoice', 'manifest'] as const).map(kind => ({ kind, available: false, hint: 'Download from AJIO Seller Central.' }))
  }
  const hasPacket = !!(s?.packet_id || s?.doc_report_ref || s?.label_key)
  const packable = row.logistics === 'marketplace' && hasPacket
  const labelHint = row.logistics === 'fba' ? 'The marketplace fulfils this order.' : row.logistics === 'self' ? 'Self-shipped orders use your own courier label.' : 'Available once the order is packed.'
  // The marketplace serves its own tax invoice; Amazon's invoice comes from our own Orders.
  const invoiceOk = packable && row.channel !== 'amazon'
  return [
    { kind: 'label', available: packable || (mode === 'mock' && row.logistics === 'marketplace' && row.status !== 'created'), ...(packable ? {} : { hint: labelHint }) },
    { kind: 'invoice', available: invoiceOk, ...(invoiceOk ? {} : { hint: row.channel === 'amazon' ? 'Amazon invoices come from your own Orders page.' : labelHint }) },
    { kind: 'manifest', available: !!s?.manifest_id, ...(s?.manifest_id ? {} : { hint: 'No manifest has been created for this order yet.' }) },
  ]
}

/** The fulfilment detail of our order `orderId`; null when it is not a marketplace order. */
export async function marketplaceOrderDetail(orderId: string, mode: MarketplaceMode): Promise<MarketplaceOrderDetail | null> {
  const row = await queryOne<DetailRow>(
    `SELECT id, channel, external_order_id, status, raw_status, logistics, placed_at, accept_by, dispatch_by, stock_state, stock_note, buyer_cancel_requested
       FROM marketplace_orders WHERE order_id = $1 ORDER BY created_at LIMIT 1`,
    [orderId]
  )
  if (!row) return null
  const [ship, returns, events] = await Promise.all([
    queryOne<ShipmentRow>(
      `SELECT packet_id, tracking_number, courier, tracking_url, manifest_id, pickup_slot_start, dispatched_at, delivered_at, label_key, doc_report_ref
         FROM marketplace_shipments WHERE marketplace_order_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [row.id]
    ),
    queryMany<{ id: string; external_return_id: string; return_type: string | null; status: string; reason: string | null; refund_amount: string | null; restocked: boolean }>(
      `SELECT id, external_return_id, return_type, status, reason, refund_amount, restocked FROM marketplace_returns WHERE marketplace_order_id = $1 ORDER BY created_at DESC`,
      [row.id]
    ),
    queryMany<{ received_at: string; event_type: string | null; status: string; last_error: string | null }>(
      `SELECT received_at, event_type, status, last_error FROM marketplace_webhook_events WHERE channel = $1 AND external_order_id = $2 ORDER BY received_at DESC LIMIT 10`,
      [row.channel, row.external_order_id]
    ),
  ])
  return {
    marketplaceOrderId: row.id,
    channel: row.channel,
    externalOrderId: row.external_order_id,
    status: row.status,
    rawStatus: row.raw_status,
    logistics: row.logistics,
    mode,
    placedAt: iso(row.placed_at),
    acceptBy: iso(row.accept_by),
    dispatchBy: iso(row.dispatch_by),
    stockState: row.stock_state,
    stockNote: row.stock_note,
    buyerCancelRequested: row.buyer_cancel_requested,
    actions: actionSpecs({ channel: row.channel, status: row.status, logistics: row.logistics, mode }),
    documents: documentList(row, ship, mode),
    shipment: ship
      ? {
          packetId: ship.packet_id,
          trackingNumber: ship.tracking_number,
          courier: ship.courier,
          trackingUrl: ship.tracking_url,
          manifestId: ship.manifest_id,
          pickupAt: iso(ship.pickup_slot_start),
          dispatchedAt: iso(ship.dispatched_at),
          deliveredAt: iso(ship.delivered_at),
        }
      : null,
    returns: returns.map(r => ({ id: r.id, externalReturnId: r.external_return_id, type: r.return_type, status: r.status, reason: r.reason, refundAmount: r.refund_amount, restocked: r.restocked })),
    recentEvents: events.map(e => ({ receivedAt: iso(e.received_at)!, type: e.event_type, status: e.status, lastError: e.last_error })),
    portalUrl: PORTAL_URL[row.channel]?.(row.external_order_id) ?? orderPortalUrl(row.channel, row.external_order_id),
  }
}

export interface MarketplaceOrderSummary {
  status: MarketStatus
  rawStatus: string | null
  settlement: { net: number; settledOn: string | null; ref: string | null } | null
}

/** The marketplace's status for an order and what has settled for it so far (null when it isn't a marketplace order). */
export async function marketplaceOrderSummary(orderId: string): Promise<MarketplaceOrderSummary | null> {
  const mo = await queryOne<{ id: string; status: MarketStatus; raw_status: string | null }>(`SELECT id, status, raw_status FROM marketplace_orders WHERE order_id = $1 ORDER BY created_at LIMIT 1`, [orderId])
  if (!mo) return null
  const s = await queryOne<{ n: string | null; settled_on: string | null; ref: string | null }>(
    `SELECT SUM(l.net_amount) AS n, MAX(st.settled_on)::text AS settled_on, (array_agg(st.settlement_ref ORDER BY st.settled_on DESC NULLS LAST))[1] AS ref
       FROM marketplace_settlement_lines l JOIN marketplace_settlements st ON st.id = l.settlement_id
      WHERE l.marketplace_order_id = $1 OR l.order_id = $2`,
    [mo.id, orderId]
  )
  return { status: mo.status, rawStatus: mo.raw_status, settlement: s?.n == null ? null : { net: Number(s.n), settledOn: s.settled_on, ref: s.ref } }
}
