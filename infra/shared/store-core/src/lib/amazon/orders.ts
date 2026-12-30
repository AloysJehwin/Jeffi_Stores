import type { PoolClient } from 'pg'
import { queryMany, queryOne, withTransaction } from '@/lib/shared/db'
import { readSetting, writeSettings } from '@/lib/google-ads/notify'
import { withChannelLock, type RunResult } from '@/lib/channels/sync-run'
import { deductOrderStock, InsufficientStockError } from '@/lib/orders/inventory-deduct'
import { restoreOrderStock } from '@/lib/orders/order-stock'
import { amazonOrdersMode, fetchAmazonOrderEvents, fetchAmazonOrderEventsById } from '@/lib/marketplace/amazon'
import { ensureOrderSubscription, orderQueue } from './notifications'
import { processEvents, recordEvents, retryPendingEvents } from '@/lib/marketplace/ingest'

// Amazon orders into Orders (SP-API Orders, polled). importAmazonOrders feeds the shared marketplace
// pipeline (lib/marketplace): each Amazon order becomes one order with source 'amazon' and number
// AMZ-<amazon id>, an order imported before the pipeline is adopted with its stock state carried over,
// and merchant-fulfilled stock moves once each way (FBA never touches it). Off until the owner
// enables it. upsertAmazonOrder and the helpers below are the earlier path, kept for its tests.

export const SETTING_ORDERS = 'amazon_order_import'
/** The poll's own cursor: orders that notifications imported must not move it. */
const SETTING_CURSOR = 'amazon_order_poll_cursor'
const IMPORT_OVERLAP_MS = 2 * 60_000
const FIRST_IMPORT_DAYS = 7

export type AmazonOrderStatus = 'Pending' | 'Unshipped' | 'PartiallyShipped' | 'Shipped' | 'Canceled' | 'Unfulfillable' | 'InvoiceUnconfirmed' | 'PendingAvailability'

/** Our order status for an Amazon status; null keeps the current one. */
export function ourStatus(s: string): string | null {
  switch (s) {
    case 'Pending':
    case 'PendingAvailability':
      return 'pending'
    case 'Unshipped':
    case 'InvoiceUnconfirmed':
      return 'confirmed'
    case 'PartiallyShipped':
      return 'processing'
    case 'Shipped':
      return 'shipped'
    case 'Canceled':
      return 'cancelled'
    default:
      return null
  }
}

export type StockAction = 'deduct' | 'restore' | 'none'

/** What to do with our stock given the order's channel, Amazon status and what was already done. */
export function stockAction(channel: string, status: string, state: string): StockAction {
  if (channel !== 'MFN') return 'none'
  const confirmed = ['Unshipped', 'PartiallyShipped', 'Shipped', 'InvoiceUnconfirmed'].includes(status)
  if (confirmed && (state === 'none' || state === 'short')) return 'deduct'
  if (status === 'Canceled' && state === 'deducted') return 'restore'
  return 'none'
}

const amt = (m: any) => (m?.Amount == null ? null : Number(m.Amount))

export async function ordersEnabled(): Promise<boolean> {
  return (await readSetting(SETTING_ORDERS)) === 'true'
}

interface SkuMatch {
  product_id: string
  variant_id: string | null
  name: string
  variant_name: string | null
  hsn_code: string | null
  gst_rate: string | null
}

async function matchSkus(db: PoolClient, skus: string[]): Promise<Map<string, SkuMatch>> {
  if (!skus.length) return new Map()
  const rows = await db.query<SkuMatch & { sku: string }>(
    `SELECT v.sku, p.id AS product_id, v.id AS variant_id, p.name, v.variant_name, p.hsn_code, p.gst_percentage::text AS gst_rate
       FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.sku = ANY($1::text[])
     UNION ALL
     SELECT p.sku, p.id, NULL, p.name, NULL, p.hsn_code, p.gst_percentage::text FROM products p WHERE p.sku = ANY($1::text[])`,
    [skus]
  )
  const map = new Map<string, SkuMatch>()
  for (const r of rows.rows) if (!map.has(r.sku)) map.set(r.sku, r)
  return map
}

export interface ImportOutcome {
  amazonOrderId: string
  orderId: string
  created: boolean
  stock: StockAction
  stockState: string
}

/** Upserts one Amazon order (and its items) as our order, then applies the stock action. */
export async function upsertAmazonOrder(o: any, items: any[]): Promise<ImportOutcome> {
  const id = String(o.AmazonOrderId)
  const status = String(o.OrderStatus)
  const channel = String(o.FulfillmentChannel ?? 'MFN')
  const outcome = await withTransaction(async db => {
    const existing = await db.query<{ order_id: string | null; stock_state: string }>(
      `SELECT order_id, stock_state FROM amazon_orders WHERE amazon_order_id = $1 FOR UPDATE`,
      [id]
    )
    const prior = existing.rows[0]
    const matches = await matchSkus(db, items.map(i => String(i.SellerSKU ?? '')).filter(Boolean))
    const lines = items.map(i => {
      const qty = Number(i.QuantityOrdered ?? 0)
      const price = amt(i.ItemPrice) ?? 0
      const tax = amt(i.ItemTax) ?? 0
      return { i, qty, price, tax, m: matches.get(String(i.SellerSKU ?? '')) ?? null }
    })
    const itemsTotal = lines.reduce((s, l) => s + l.price, 0)
    const taxTotal = lines.reduce((s, l) => s + l.tax, 0)
    const total = amt(o.OrderTotal) ?? itemsTotal
    const addr = o.ShippingAddress ?? {}
    const next = ourStatus(status)
    const ts = (v: unknown) => (v ? new Date(String(v)).toISOString() : null)

    let orderId = prior?.order_id ?? null
    const created = !orderId
    if (!orderId) {
      const ins = await db.query<{ id: string }>(
        `INSERT INTO orders (order_number, customer_name, status, payment_status, payment_mode, subtotal, tax_amount, total_amount,
           source, needs_delivery, shipping_address_snapshot, admin_notes, created_at, confirmed_at)
         VALUES ($1, 'Amazon customer', $2, $3, 'marketplace', $4, $5, $6, 'amazon', false, $7::jsonb, $8, COALESCE($9::timestamptz, now()), $10)
         RETURNING id`,
        [
          `AMZ-${id}`,
          next ?? 'pending',
          status === 'Pending' || status === 'PendingAvailability' ? 'pending' : status === 'Canceled' ? 'cancelled' : 'paid',
          Math.round((itemsTotal - taxTotal) * 100) / 100,
          taxTotal,
          total,
          JSON.stringify({ city: addr.City ?? null, state: addr.StateOrRegion ?? null, postal_code: addr.PostalCode ?? null, country: addr.CountryCode ?? 'IN' }),
          `Amazon order ${id} (${channel === 'AFN' ? 'fulfilled by Amazon' : 'fulfilled by you'})`,
          ts(o.PurchaseDate),
          next === 'confirmed' ? ts(o.LastUpdateDate) : null,
        ]
      )
      orderId = ins.rows[0].id
      for (const l of lines) {
        if (!l.m) continue
        await db.query(
          `INSERT INTO order_items (order_id, product_id, variant_id, product_name, product_sku, variant_name, quantity, unit_price, tax_amount, total_price, hsn_code, gst_rate)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::numeric)`,
          [orderId, l.m.product_id, l.m.variant_id, l.m.name, l.i.SellerSKU, l.m.variant_name, l.qty, l.qty ? Math.round((l.price / l.qty) * 100) / 100 : 0, l.tax, l.price, l.m.hsn_code, l.m.gst_rate]
        )
      }
    } else if (next) {
      await db.query(
        `UPDATE orders SET status = $2,
           payment_status = CASE WHEN $2::varchar = 'cancelled' THEN payment_status WHEN $2::varchar = 'pending' THEN payment_status ELSE 'paid' END,
           confirmed_at = CASE WHEN $2::varchar IN ('confirmed', 'processing', 'shipped') THEN COALESCE(confirmed_at, now()) ELSE confirmed_at END,
           shipped_at = CASE WHEN $2::varchar = 'shipped' THEN COALESCE(shipped_at, now()) ELSE shipped_at END,
           cancelled_at = CASE WHEN $2::varchar = 'cancelled' THEN COALESCE(cancelled_at, now()) ELSE cancelled_at END,
           total_amount = $3
         WHERE id = $1`,
        [orderId, next, total]
      )
    }

    await db.query(
      `INSERT INTO amazon_orders (amazon_order_id, order_id, status, fulfillment_channel, purchase_date, last_update_date, order_total, currency,
         ship_city, ship_state, ship_postal_code, is_prime, easy_ship, raw, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,now())
       ON CONFLICT (amazon_order_id) DO UPDATE SET order_id = EXCLUDED.order_id, status = EXCLUDED.status, last_update_date = EXCLUDED.last_update_date,
         order_total = EXCLUDED.order_total, raw = EXCLUDED.raw, updated_at = now()`,
      [
        id,
        orderId,
        status,
        channel,
        ts(o.PurchaseDate),
        ts(o.LastUpdateDate),
        total,
        o.OrderTotal?.CurrencyCode ?? 'INR',
        addr.City ?? null,
        addr.StateOrRegion ?? null,
        addr.PostalCode ?? null,
        !!o.IsPrime,
        !!o.EasyShipShipmentStatus,
        JSON.stringify(o),
      ]
    )
    for (const l of lines) {
      await db.query(
        `INSERT INTO amazon_order_items (order_item_id, amazon_order_id, sku, asin, title, quantity, quantity_shipped, item_price, item_tax, product_id, variant_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (order_item_id) DO UPDATE SET quantity = EXCLUDED.quantity, quantity_shipped = EXCLUDED.quantity_shipped,
           item_price = EXCLUDED.item_price, item_tax = EXCLUDED.item_tax, product_id = EXCLUDED.product_id, variant_id = EXCLUDED.variant_id`,
        [String(l.i.OrderItemId), id, l.i.SellerSKU ?? null, l.i.ASIN ?? null, l.i.Title ?? null, l.qty, Number(l.i.QuantityShipped ?? 0), l.price, l.tax, l.m?.product_id ?? null, l.m?.variant_id ?? null]
      )
    }
    const unmatched = channel === 'MFN' && lines.some(l => !l.m)
    return { orderId: orderId!, created, state: prior?.stock_state ?? 'none', unmatched }
  })

  let stockState = outcome.state
  const action = stockAction(channel, status, stockState)
  let note: string | null = null
  if (action === 'deduct') {
    try {
      await deductOrderStock(outcome.orderId)
      stockState = 'deducted'
    } catch (e) {
      if (!(e instanceof InsufficientStockError)) throw e
      stockState = 'short'
      note = e.message.slice(0, 500)
    }
  } else if (action === 'restore') {
    await restoreOrderStock(outcome.orderId)
    stockState = 'restored'
  }
  if (outcome.unmatched && stockState === 'deducted') note = 'Some lines had no matching SKU in your catalogue and did not move stock.'
  if (outcome.unmatched && stockState === 'none') stockState = 'unmatched'
  if (stockState !== outcome.state || note) {
    await queryOne(`UPDATE amazon_orders SET stock_state = $2, stock_note = COALESCE($3, stock_note) WHERE amazon_order_id = $1 RETURNING 1`, [id, stockState, note])
  }
  return { amazonOrderId: id, orderId: outcome.orderId, created: outcome.created, stock: action, stockState }
}

/** Import orders updated since the last run (first run: the last 7 days) through the marketplace pipeline. */
export async function importAmazonOrders(now = new Date()): Promise<RunResult> {
  return withChannelLock('amazon', 'amazon_orders', 'orders', async ({ step }) => {
    // Mock mode has no Amazon to read: orders come from the test-order button.
    if ((await amazonOrdersMode()) === 'mock') return
    if (orderQueue()) await step('notifications', async () => ((await ensureOrderSubscription()) === 'subscribed' ? 1 : 0))
    const cursor =
      (await readSetting(SETTING_CURSOR)) ??
      (
        await queryOne<{ max: string | Date | null }>(
          `SELECT GREATEST((SELECT max(event_at) FROM marketplace_orders WHERE channel = 'amazon'), (SELECT max(last_update_date) FROM amazon_orders)) AS max`
        )
      )?.max
    const since = new Date(cursor ? new Date(cursor).getTime() - IMPORT_OVERLAP_MS : now.getTime() - FIRST_IMPORT_DAYS * 86_400_000)
    // Amazon rejects a last-updated-after within 2 minutes of now.
    const capped = new Date(Math.min(since.getTime(), now.getTime() - 3 * 60_000))
    let events: Awaited<ReturnType<typeof fetchAmazonOrderEvents>>['events'] = []
    let fetchError: string | undefined
    await step('fetched', async () => {
      const r = await fetchAmazonOrderEvents(capped)
      events = r.events
      fetchError = r.error
      return events.length
    })
    let ids: string[] = []
    await step('recorded', async () => {
      ids = (await recordEvents('amazon', events, 'poll')).ids
      // Stored events survive a failed run, so the cursor moves once they are stored.
      const newest = Math.max(0, ...events.map(e => Date.parse(e.occurredAt ?? '') || 0))
      const next = newest || (cursor ? new Date(cursor).getTime() : since.getTime())
      await writeSettings({ [SETTING_CURSOR]: new Date(next).toISOString() })
      return ids.length
    })
    await step('processed', async () => (await processEvents(ids, 120_000)).processed)
    await step('retried', async () => (await retryPendingEvents('amazon', { budgetMs: 60_000 })).done)
    if (fetchError) {
      const message = fetchError
      await step('fetch_error', async () => {
        throw new Error(message)
      })
    }
  })
}

/** Reads the named orders now (order-change notifications). The 15-minute poll covers anything missed. */
export async function importAmazonOrdersById(orderIds: string[]): Promise<{ fetched: number; recorded: number; error?: string }> {
  if ((await amazonOrdersMode()) === 'mock') return { fetched: 0, recorded: 0 }
  const { events, error } = await fetchAmazonOrderEventsById(orderIds)
  const { ids } = await recordEvents('amazon', events, 'push')
  await processEvents(ids, 45_000)
  return { fetched: events.length, recorded: ids.length, ...(error ? { error } : {}) }
}

const SHIP_ITEMS = `(SELECT json_agg(json_build_object('sku', x.sku, 'title', x.title, 'qty', x.qty, 'matched', x.matched))
    FROM (SELECT sku, max(title) AS title, count(*) AS qty, bool_and(product_id IS NOT NULL) AS matched
            FROM marketplace_order_items WHERE marketplace_order_id = mo.id GROUP BY external_line_id, sku) x)`

// The Amazon tab's rows: pipeline orders, plus orders from before it that were never re-imported.
const ROWS = `
  SELECT mo.external_order_id AS amazon_order_id, mo.order_id, o.order_number, COALESCE(mo.raw->>'OrderStatus', mo.raw_status) AS status,
         CASE WHEN mo.logistics = 'fba' THEN 'AFN' ELSE 'MFN' END AS fulfillment_channel, mo.placed_at AS purchase_date, mo.order_total,
         mo.ship_city, mo.ship_state, mo.stock_state, mo.stock_note, COALESCE((mo.raw->>'IsPrime') = 'true', false) AS is_prime, ${SHIP_ITEMS} AS items
    FROM marketplace_orders mo LEFT JOIN orders o ON o.id = mo.order_id WHERE mo.channel = 'amazon'
  UNION ALL
  SELECT a.amazon_order_id, a.order_id, o.order_number, a.status, a.fulfillment_channel, a.purchase_date, a.order_total, a.ship_city, a.ship_state,
         a.stock_state, a.stock_note, a.is_prime,
         (SELECT json_agg(json_build_object('sku', i.sku, 'title', i.title, 'qty', i.quantity, 'matched', i.product_id IS NOT NULL)) FROM amazon_order_items i WHERE i.amazon_order_id = a.amazon_order_id)
    FROM amazon_orders a LEFT JOIN orders o ON o.id = a.order_id
   WHERE NOT EXISTS (SELECT 1 FROM marketplace_orders m WHERE m.channel = 'amazon' AND m.external_order_id = a.amazon_order_id)`

export async function loadAmazonOrders(limit = 300) {
  const [rows, summary] = await Promise.all([
    queryMany<any>(`SELECT * FROM (${ROWS}) r ORDER BY purchase_date DESC NULLS LAST LIMIT $1`, [limit]),
    queryOne<any>(
      `SELECT count(*) FILTER (WHERE purchase_date > now() - interval '30 days') AS orders_30d,
              COALESCE(sum(order_total) FILTER (WHERE purchase_date > now() - interval '30 days' AND status <> 'Canceled'), 0) AS revenue_30d,
              count(*) FILTER (WHERE stock_state IN ('short', 'unmatched')) AS needs_attention
         FROM (${ROWS}) r`
    ),
  ])
  return { rows, summary, enabled: await ordersEnabled() }
}
