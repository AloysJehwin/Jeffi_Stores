import { createHash } from 'crypto'
import type { PoolClient } from 'pg'
import { exportRate, type ExportType } from '@jeffi/gst'
import { channelStockMode } from '@/lib/channels/channel-stock'
import { withTransaction } from '@/lib/shared/db'
import { exportTermsFor, taxExportRows, writeExport } from '@/lib/gst/export-type'
import { deductOrderStock, InsufficientStockError } from '@/lib/orders/inventory-deduct'
import { restoreOrderStock } from '@/lib/orders/order-stock'
import { newOrderNumber } from '@/lib/orders/order-number'
import { entryNumber } from '@/lib/numbering/entry-number'
import { isInterState } from '@/lib/catalog/gst'
import { getBusinessValues, getFeatureFlags } from '@/lib/catalog/site-controls'
import { matchSkus, type SkuMatch } from './match'
import { ourOrderStatus, paymentStatusFor, stockAction } from './order-state'
import { isCancelled, isLive, liveTotals, loadUnits, planEvent, releaseCancelledUnits, type KnownUnit } from './partial'
import { redactBuyerPii } from './pii'
import { CHANNEL_LABEL, ORDER_PREFIX, STATUS_RANK, type Logistics, type MarketStatus, type OrderChannel, type NormalizedLine, type NormalizedOrder, type StockAction, type StockState } from './types'

// One marketplace order into Orders. Each becomes one order (source = channel, payment_mode
// 'marketplace', needs_delivery false, our own ORD- number, the marketplace id in external_order_id); later events update it.
// Everything, stock included, happens in one transaction under an advisory lock on the order, so a
// replayed or concurrent event can't create a second order or move stock twice. Tracking goes to
// marketplace_shipments, never orders.awb_number (that column means a Delhivery shipment).
// An order that already exists, by (source, external_order_id) or under the legacy AMZ-/MYN-<id> number
// (imported before own numbers), is adopted, and its stock state carried over once, so stock never moves twice.
// Events about some of an order's lines go through partial.ts.

export interface UpsertOutcome {
  marketplaceOrderId: string
  orderId: string
  orderNumber: string
  created: boolean
  /** False when the event was stale and nothing changed. */
  applied: boolean
  status: MarketStatus
  stock: StockAction
  stockState: StockState
  /** Lines of a live order that are returned, whether this event or an earlier one returned them. */
  returnedLineIds?: string[]
  /** Units this event cancelled out of a live order. */
  unitsCancelled?: number
  /** Not written: placed before the way of connecting changed, and not known here. */
  leftOut?: boolean
}

const r2 = (n: number) => Math.round(n * 100) / 100
const iso = (v?: string | null) => {
  const t = v ? Date.parse(v) : NaN
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

/** Legacy order number (<prefix>-<marketplace id>) that orders imported before own numbers still carry (orders.order_number is varchar(50)). */
export function orderNumberFor(channel: OrderChannel, externalOrderId: string): string {
  const prefix = `${ORDER_PREFIX[channel]}-`
  const id = externalOrderId.trim()
  if (prefix.length + id.length <= 50) return prefix + id
  return `${prefix}${id.slice(0, 50 - prefix.length - 9)}-${createHash('sha1').update(id).digest('hex').slice(0, 8)}`
}

/** Order timestamps a status sets (null = leave as is). */
function stamps(s: MarketStatus, at: string) {
  const rank = STATUS_RANK[s]
  const live = s !== 'cancelled' && s !== 'rejected'
  return {
    confirmed: live && rank >= STATUS_RANK.accepted ? at : null,
    shipped: live && rank >= STATUS_RANK.shipped && s !== 'returned' ? at : null,
    delivered: s === 'delivered' ? at : null,
    cancelled: live ? null : at,
  }
}

type Db = PoolClient

// From stored units, so a retry after a failed follow-up reports the same lines again.
const returnedLines = (status: MarketStatus, units: KnownUnit[], now: string[] = []) =>
  isLive(status) ? [...new Set([...units.filter(u => u.status === 'returned').map(u => u.external_line_id), ...now])] : []

const rankSql = (col: string) => `CASE ${col} ${Object.entries(STATUS_RANK).map(([s, r]) => `WHEN '${s}' THEN ${r}`).join(' ')} ELSE 0 END`

/** Mock and sandbox test orders (registry.sendMockTestOrder) carry a TEST- marketplace id. */
const isTestOrder = (ext: string) => ext.startsWith('TEST-')

async function gstSplit(state: string | null | undefined, tax: number) {
  const [flags, bv] = await Promise.all([getFeatureFlags(), getBusinessValues()])
  if (!flags.gstEnabled || tax <= 0) return { cgst: 0, sgst: 0, igst: 0, isIgst: false }
  const isIgst = isInterState(state || '', bv.businessStateCode)
  return isIgst ? { cgst: 0, sgst: 0, igst: r2(tax), isIgst } : { cgst: r2(tax / 2), sgst: r2(tax - r2(tax / 2)), igst: 0, isIgst }
}

async function orderNumberOf(db: Db, orderId: string, fallback: string): Promise<string> {
  const r = await db.query<{ order_number: string }>(`SELECT order_number FROM orders WHERE id = $1`, [orderId])
  return r?.rows?.[0]?.order_number ?? fallback
}

async function insertOrderItems(db: Db, orderId: string, lines: NormalizedLine[], matches: Map<string, SkuMatch>, gst: { on: boolean; isIgst: boolean }): Promise<number> {
  let n = 0
  for (const l of lines) {
    const m = matches.get(l.sku.trim())
    if (!m) continue
    const qty = l.quantity
    const tax = r2((l.unitTax ?? 0) * qty)
    const total = r2(l.unitPrice * qty)
    const charged = gst.on ? tax : 0
    const cgst = gst.isIgst ? 0 : r2(charged / 2)
    await db.query(
      `INSERT INTO order_items (order_id, product_id, variant_id, sub_variant_id, product_name, product_sku, variant_name, sub_variant_name,
         quantity, unit_price, tax_amount, total_price, hsn_code, gst_rate, mrp, taxable_amount, cgst_amount, sgst_amount, igst_amount)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::numeric,$15,$16,$17,$18,$19)`,
      [orderId, m.product_id, m.variant_id, m.sub_variant_id, m.name, l.sku, m.variant_name, m.sub_variant_name, qty, r2(l.unitPrice), tax, total, m.hsn_code, m.gst_rate, l.mrp ?? null,
        r2(total - tax), cgst, gst.isIgst ? 0 : r2(charged - cgst), gst.isIgst ? charged : 0]
    )
    n++
  }
  return n
}

async function upsertUnits(db: Db, marketplaceOrderId: string, o: NormalizedOrder, status: MarketStatus, matches: Map<string, SkuMatch>) {
  const rows = o.lines.flatMap(l => {
    const m = matches.get(l.sku.trim())
    return Array.from({ length: l.quantity }, (_, i) => ({
      line_id: l.lineId,
      unit_index: i + 1,
      sku: l.sku,
      style_id: l.styleId ?? null,
      title: l.title ?? null,
      size: l.size ?? null,
      colour: l.colour ?? null,
      unit_price: l.unitPrice,
      unit_tax: l.unitTax ?? null,
      mrp: l.mrp ?? null,
      status: l.status ?? status,
      product_id: m?.product_id ?? null,
      variant_id: m?.variant_id ?? null,
      sub_variant_id: m?.sub_variant_id ?? null,
      matched_by: m?.matched_by ?? null,
    }))
  })
  if (!rows.length) return
  await db.query(
    `INSERT INTO marketplace_order_items (marketplace_order_id, channel, external_line_id, unit_index, sku, style_id, title, size, colour,
       unit_price, unit_tax, mrp, status, product_id, variant_id, sub_variant_id, matched_by)
     SELECT $1, $2, r.line_id, r.unit_index, r.sku, r.style_id, r.title, r.size, r.colour, r.unit_price, r.unit_tax, r.mrp, r.status,
            r.product_id, r.variant_id, r.sub_variant_id, r.matched_by
       FROM jsonb_to_recordset($3::jsonb) AS r(line_id text, unit_index smallint, sku text, style_id text, title text, size text, colour text,
            unit_price numeric, unit_tax numeric, mrp numeric, status text, product_id uuid, variant_id uuid, sub_variant_id uuid, matched_by text)
     ON CONFLICT (marketplace_order_id, external_line_id, unit_index) DO UPDATE SET
       status = CASE WHEN marketplace_order_items.status IN ('cancelled', 'rejected', 'returned') THEN marketplace_order_items.status
         WHEN ${rankSql('EXCLUDED.status')} < ${rankSql('marketplace_order_items.status')} THEN marketplace_order_items.status
         ELSE EXCLUDED.status END,
       unit_tax = COALESCE(EXCLUDED.unit_tax, marketplace_order_items.unit_tax),
       product_id = COALESCE(marketplace_order_items.product_id, EXCLUDED.product_id),
       variant_id = COALESCE(marketplace_order_items.variant_id, EXCLUDED.variant_id),
       sub_variant_id = COALESCE(marketplace_order_items.sub_variant_id, EXCLUDED.sub_variant_id),
       matched_by = COALESCE(marketplace_order_items.matched_by, EXCLUDED.matched_by),
       updated_at = now()`,
    [marketplaceOrderId, o.channel, JSON.stringify(rows)]
  )
}

/** A whole-order event moves every live unit it gives no status of its own up to the order's, so events
 * without lines (our ship action, packet events) don't leave units behind. */
async function advanceUnits(db: Db, marketplaceOrderId: string, status: MarketStatus, ownStatus: string[]) {
  await db.query(
    `UPDATE marketplace_order_items SET status = $2, updated_at = now()
      WHERE marketplace_order_id = $1 AND NOT (external_line_id = ANY($3::text[]))
        AND COALESCE(status, '') NOT IN ('cancelled', 'rejected', 'returned') AND ${rankSql('status')} < $4`,
    [marketplaceOrderId, status, ownStatus, STATUS_RANK[status]]
  )
}

async function upsertShipment(db: Db, marketplaceOrderId: string, orderId: string, o: NormalizedOrder, status: MarketStatus) {
  const s = o.shipment
  if (!s || !(s.packetId || s.trackingNumber || s.manifestId || s.pickupSlotStart || s.shipConfirmedAt)) return
  const at = iso(o.eventAt) ?? new Date().toISOString()
  const existing = await db.query<{ id: string }>(
    `SELECT id FROM marketplace_shipments WHERE marketplace_order_id = $1 AND ($2::text IS NULL OR packet_id IS NULL OR packet_id = $2)
      ORDER BY (packet_id IS NOT DISTINCT FROM $2) DESC LIMIT 1`,
    [marketplaceOrderId, s.packetId ?? null]
  )
  const vals = [
    s.packetId ?? null,
    s.trackingNumber ?? null,
    s.courier ?? null,
    s.trackingUrl ?? null,
    s.manifestId ?? null,
    status,
    s.lineIds ?? [],
    iso(s.dispatchedAt) ?? (status === 'shipped' ? at : null),
    iso(s.deliveredAt) ?? (status === 'delivered' ? at : null),
    iso(s.pickupSlotStart),
    iso(s.pickupSlotEnd),
    iso(s.shipConfirmedAt),
    s.confirmError ?? null,
    s.docReportRef ?? null,
  ]
  if (existing.rows[0]) {
    await db.query(
      `UPDATE marketplace_shipments SET packet_id = COALESCE($2, packet_id), tracking_number = COALESCE($3, tracking_number), courier = COALESCE($4, courier),
         tracking_url = COALESCE($5, tracking_url), manifest_id = COALESCE($6, manifest_id), status = $7,
         line_ids = CASE WHEN cardinality($8::text[]) > 0 THEN $8::text[] ELSE line_ids END,
         dispatched_at = COALESCE(dispatched_at, $9::timestamptz), delivered_at = COALESCE(delivered_at, $10::timestamptz),
         pickup_slot_start = COALESCE($11::timestamptz, pickup_slot_start), pickup_slot_end = COALESCE($12::timestamptz, pickup_slot_end),
         ship_confirmed_at = COALESCE($13::timestamptz, ship_confirmed_at),
         confirm_error = CASE WHEN $13::timestamptz IS NOT NULL THEN NULL ELSE COALESCE($14, confirm_error) END,
         doc_report_ref = COALESCE($15, doc_report_ref), updated_at = now()
       WHERE id = $1`,
      [existing.rows[0].id, ...vals]
    )
  } else {
    await db.query(
      `INSERT INTO marketplace_shipments (marketplace_order_id, order_id, channel, packet_id, tracking_number, courier, tracking_url, manifest_id, status, line_ids, dispatched_at, delivered_at,
         pickup_slot_start, pickup_slot_end, ship_confirmed_at, confirm_error, doc_report_ref)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::text[],$11,$12,$13,$14,$15,$16,$17)`,
      [marketplaceOrderId, orderId, o.channel, ...vals]
    )
  }
}

async function upsertInTx(db: Db, o: NormalizedOrder): Promise<UpsertOutcome> {
  const channel = o.channel
  let ext = o.externalOrderId.trim()
  const alt = o.altOrderId?.trim() && o.altOrderId.trim() !== ext ? o.altOrderId.trim() : null
  // Either number finds the order, so both are locked, in one order.
  for (const id of [ext, alt].filter((v): v is string => !!v).sort()) await db.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`marketplace_order:${channel}:${id}`])
  const ids = alt ? [ext, alt] : [ext]
  const prior = (
    await db.query<{ id: string; external_order_id: string; order_id: string | null; status: MarketStatus; event_at: string | Date | null; stock_state: StockState; logistics: Logistics; buyer_cancel_requested: boolean; export_type: ExportType | null }>(
      `SELECT id, external_order_id, order_id, status, event_at, stock_state, logistics, buyer_cancel_requested,
              (SELECT o.export_type FROM orders o WHERE o.id = marketplace_orders.order_id) AS export_type
         FROM marketplace_orders WHERE channel = $1 AND (external_order_id = ANY($2::text[]) OR alt_order_id = ANY($2::text[]))
        ORDER BY (external_order_id = $3) DESC, created_at LIMIT 1 FOR UPDATE`,
      [channel, ids, ext]
    )
  ).rows[0]
  if (prior?.external_order_id && prior.external_order_id !== ext) {
    // Known under the other number: the event that knows both (Konnect's) gives the row its id for the calls.
    if (alt && prior.external_order_id === alt) {
      await db.query(`UPDATE marketplace_orders SET external_order_id = $2, alt_order_id = $3, updated_at = now() WHERE id = $1`, [prior.id, ext, alt])
    } else ext = prior.external_order_id
  }
  if (!prior && o.noCreateBefore && o.placedAt && Date.parse(o.placedAt) < Date.parse(o.noCreateBefore)) {
    return { marketplaceOrderId: '', orderId: '', orderNumber: '', created: false, applied: false, status: o.status, stock: 'none', stockState: 'none', returnedLineIds: [], leftOut: true }
  }
  const legacyNumber = orderNumberFor(channel, ext)
  const units = prior ? await loadUnits(db, prior.id) : []
  const plan = planEvent(prior ? { status: prior.status, eventAt: prior.event_at ? new Date(prior.event_at).toISOString() : null } : null, units, o)
  const t = plan.transition
  if (prior && !t.apply) {
    const orderNumber = prior.order_id ? await orderNumberOf(db, prior.order_id, legacyNumber) : legacyNumber
    return { marketplaceOrderId: prior.id, orderId: prior.order_id ?? '', orderNumber, created: false, applied: false, status: prior.status, stock: 'none', stockState: prior.stock_state, returnedLineIds: returnedLines(prior.status, units) }
  }

  const matches = await matchSkus(db, channel, o.lines.map(l => l.sku))
  // Marketplace prices include GST: work it out from the product when no tax is sent.
  const gstOn = o.lines.length ? (await getFeatureFlags()).gstEnabled : false
  // An export keeps the terms and the value it came in with: the letter of undertaking may run out, the rate of exchange moves.
  const terms = prior?.order_id ? null : await exportTermsFor(o.shipping)
  const exported = prior?.order_id ? (prior.export_type ?? null) : (terms?.type ?? null)
  const taxed = (l: NormalizedLine): NormalizedLine => {
    const rate = Number(matches.get(l.sku.trim())?.gst_rate) || 0
    // A tax sent with an export is the buyer's country's, never IGST.
    if (exported) return { ...l, unitTax: r2(l.unitPrice - l.unitPrice / (1 + exportRate(exported, rate) / 100)) }
    return l.unitTax != null || !gstOn || rate <= 0 ? l : { ...l, unitTax: r2(l.unitPrice - l.unitPrice / (1 + rate / 100)) }
  }
  const lines = o.lines.map(taxed)
  // Cancelled lines carry no value; an order that has lost lines keeps the totals worked out from what is left.
  const billable = lines.filter(l => !isCancelled(l.status))
  const valued = billable.length ? billable : lines
  const lostLines = plan.partial || billable.length < o.lines.length || units.some(u => isCancelled(u.status))
  const itemsTotal = valued.reduce((s, l) => s + l.unitPrice * l.quantity, 0)
  const taxTotal = valued.reduce((s, l) => s + (l.unitTax ?? 0) * l.quantity, 0)
  const given = !prior && valued.length < o.lines.length ? itemsTotal : o.total ?? (o.lines.length ? itemsTotal : null)
  const total = prior && lostLines ? null : given
  const at = iso(o.eventAt) ?? new Date().toISOString()
  const st = stamps(t.status, at)
  const label = CHANNEL_LABEL[channel]

  const logistics: Logistics = o.logistics ?? prior?.logistics ?? 'marketplace'
  const buyerCancel = o.buyerCancelRequested ?? prior?.buyer_cancel_requested ?? false
  let orderId = prior?.order_id ?? null
  let orderNumber = ''
  // No marketplace row yet but our order exists (imported before this pipeline, or under the legacy number): adopt it.
  let adopted: { state: StockState; note: string | null } | null = null
  if (!orderId && !prior) {
    const existing =
      (await db.query<{ id: string; order_number: string }>(`SELECT id, order_number FROM orders WHERE source = $1 AND external_order_id = $2 FOR UPDATE`, [channel, ext])).rows[0] ??
      (await db.query<{ id: string; order_number: string }>(`SELECT id, order_number FROM orders WHERE order_number = $1 FOR UPDATE`, [legacyNumber])).rows[0]
    if (existing) {
      orderId = existing.id
      orderNumber = existing.order_number
      adopted = { state: 'none', note: null }
      if (channel === 'amazon') {
        const legacy = (await db.query<{ stock_state: StockState; stock_note: string | null }>(`SELECT stock_state, stock_note FROM amazon_orders WHERE order_id = $1 OR amazon_order_id = $2 LIMIT 1`, [orderId, ext])).rows[0]
        if (legacy) adopted = { state: legacy.stock_state, note: legacy.stock_note }
      }
    }
  }
  let created = false
  if (!orderId) {
    orderNumber = await entryNumber('order', { channel, payment: 'prepaid' }, newOrderNumber, o.shipping?.state)
    const gst = await gstSplit(o.shipping?.state, taxTotal)
    const ins = await db.query<{ id: string }>(
      `INSERT INTO orders (order_number, customer_name, status, payment_status, payment_mode, subtotal, tax_amount, total_amount,
         source, needs_delivery, shipping_address_snapshot, admin_notes, created_at, confirmed_at, shipped_at, delivered_at, cancelled_at,
         external_order_id, is_test, taxable_amount, cgst_amount, sgst_amount, igst_amount, is_igst)
       VALUES ($1, $2, $3, $4, 'marketplace', $5, $6, $7, $8, false, $9::jsonb, $10, COALESCE($11::timestamptz, now()), $12, $13, $14, $15,
         $16, $17, $18, $19, $20, $21, $22)
       RETURNING id`,
      [
        orderNumber,
        `${label} customer`,
        ourOrderStatus(t.status),
        paymentStatusFor(t.status),
        r2((total ?? 0) - taxTotal),
        r2(taxTotal),
        r2(total ?? 0),
        channel,
        JSON.stringify({ city: o.shipping?.city ?? null, state: o.shipping?.state ?? null, postal_code: o.shipping?.postalCode ?? null, country: o.shipping?.country ?? 'IN' }),
        `${label} order ${ext}`,
        iso(o.placedAt),
        st.confirmed,
        st.shipped,
        st.delivered,
        st.cancelled,
        ext,
        isTestOrder(ext),
        r2((total ?? 0) - taxTotal),
        gst.cgst,
        gst.sgst,
        gst.igst,
        gst.isIgst,
      ]
    )
    orderId = ins.rows[0].id
    created = true
    await insertOrderItems(db, orderId, valued, matches, { on: gstOn, isIgst: gst.isIgst })
    if (terms) await writeExport(db, orderId, { terms, country: o.shipping?.country, goods: itemsTotal, total: total ?? itemsTotal })
  } else {
    if (!orderNumber) orderNumber = await orderNumberOf(db, orderId, legacyNumber)
    await db.query(`UPDATE orders SET external_order_id = COALESCE(external_order_id, $2), is_test = is_test OR $3 WHERE id = $1 AND (external_order_id IS NULL OR (is_test = false AND $3))`, [orderId, ext, isTestOrder(ext)])
    if (t.changed) {
      // A cancelled order was never paid to the store; a return stays paid until the marketplace settles it.
      const keepPayment = t.status === 'returned'
      await db.query(
        `UPDATE orders SET status = $2, payment_status = COALESCE($3, payment_status),
           confirmed_at = COALESCE(confirmed_at, $4::timestamptz), shipped_at = COALESCE(shipped_at, $5::timestamptz),
           delivered_at = COALESCE(delivered_at, $6::timestamptz), cancelled_at = COALESCE(cancelled_at, $7::timestamptz),
           total_amount = COALESCE($8, total_amount), updated_at = now()
         WHERE id = $1`,
        [orderId, ourOrderStatus(t.status), keepPayment ? null : paymentStatusFor(t.status), st.confirmed, st.shipped, st.delivered, st.cancelled, total == null || exported ? null : r2(total)]
      )
    }
    if (o.lines.length && !plan.partial) {
      const has = await db.query(`SELECT 1 FROM order_items WHERE order_id = $1 LIMIT 1`, [orderId])
      if (!has.rows.length) {
        await insertOrderItems(db, orderId, valued, matches, { on: gstOn, isIgst: (await gstSplit(o.shipping?.state, taxTotal)).isIgst })
        if (exported) await taxExportRows(db, orderId, itemsTotal)
      }
    }
  }

  const mo = await db.query<{ id: string; ship_state: string | null }>(
    `INSERT INTO marketplace_orders (channel, external_order_id, order_id, status, raw_status, status_rank, event_at, placed_at, accept_by, dispatch_by,
       order_total, currency, ship_city, ship_state, ship_postal_code, invoice_ref, po_number, po_date, po_amount, raw, logistics, buyer_cancel_requested, alt_order_id, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20::jsonb,$21,$22,$23,now())
     ON CONFLICT (channel, external_order_id) DO UPDATE SET
       alt_order_id = COALESCE(marketplace_orders.alt_order_id, NULLIF(EXCLUDED.alt_order_id, marketplace_orders.external_order_id)),
       order_id = EXCLUDED.order_id, status = EXCLUDED.status, raw_status = EXCLUDED.raw_status, status_rank = EXCLUDED.status_rank,
       event_at = COALESCE(EXCLUDED.event_at, marketplace_orders.event_at),
       placed_at = COALESCE(marketplace_orders.placed_at, EXCLUDED.placed_at),
       accept_by = COALESCE(EXCLUDED.accept_by, marketplace_orders.accept_by),
       dispatch_by = COALESCE(EXCLUDED.dispatch_by, marketplace_orders.dispatch_by),
       order_total = COALESCE(EXCLUDED.order_total, marketplace_orders.order_total),
       ship_city = COALESCE(EXCLUDED.ship_city, marketplace_orders.ship_city),
       ship_state = COALESCE(EXCLUDED.ship_state, marketplace_orders.ship_state),
       ship_postal_code = COALESCE(EXCLUDED.ship_postal_code, marketplace_orders.ship_postal_code),
       invoice_ref = COALESCE(EXCLUDED.invoice_ref, marketplace_orders.invoice_ref),
       po_number = COALESCE(EXCLUDED.po_number, marketplace_orders.po_number),
       po_date = COALESCE(EXCLUDED.po_date, marketplace_orders.po_date),
       po_amount = COALESCE(EXCLUDED.po_amount, marketplace_orders.po_amount),
       logistics = EXCLUDED.logistics, buyer_cancel_requested = EXCLUDED.buyer_cancel_requested,
       raw = EXCLUDED.raw, updated_at = now()
     RETURNING id, ship_state`,
    [
      channel,
      ext,
      orderId,
      t.status,
      o.rawStatus ?? null,
      STATUS_RANK[t.status],
      // One line's timestamp says nothing about the whole order.
      plan.partial ? null : iso(o.eventAt),
      iso(o.placedAt),
      iso(o.acceptBy),
      iso(o.dispatchBy),
      total == null ? null : r2(total),
      o.currency || 'INR',
      o.shipping?.city ?? null,
      o.shipping?.state ?? null,
      o.shipping?.postalCode ?? null,
      o.invoiceRef ?? null,
      o.po?.number ?? null,
      iso(o.po?.date),
      o.po?.amount ?? null,
      JSON.stringify(redactBuyerPii(o.raw ?? {})),
      logistics,
      buyerCancel,
      alt && alt !== ext ? alt : null,
    ]
  )
  const marketplaceOrderId = mo.rows[0].id
  await upsertUnits(db, marketplaceOrderId, { ...o, lines: plan.lines.map(taxed) }, plan.partial ? o.status : t.status, matches)
  if (prior && !plan.partial) await advanceUnits(db, marketplaceOrderId, t.status, plan.lines.filter(l => l.status).map(l => l.lineId))
  await upsertShipment(db, marketplaceOrderId, orderId, o, plan.partial ? o.status : t.status)

  const dbState: StockState = prior?.stock_state ?? 'none'
  const priorState: StockState = prior ? dbState : adopted?.state ?? 'none'
  let stockState = priorState
  let note: string | null = adopted?.note ?? null

  // Before any deduct, so cancelled units are never taken from stock.
  let released = 0
  if (plan.cancelled.length) {
    const r = await releaseCancelledUnits(db, { orderId, units: plan.cancelled, deducted: priorState === 'deducted' })
    released = r.restored
    if (r.notes.length) note = r.notes.join(' ').slice(0, 500)
    const left = await liveTotals(db, marketplaceOrderId, gstOn)
    const gst = await gstSplit(mo.rows[0].ship_state, left.tax)
    await db.query(
      `UPDATE orders SET total_amount = $2, tax_amount = $3, subtotal = $4, taxable_amount = $4, cgst_amount = $5, sgst_amount = $6, igst_amount = $7, updated_at = now() WHERE id = $1`,
      [orderId, r2(left.total), r2(left.tax), r2(left.total - left.tax), gst.cgst, gst.sgst, gst.igst]
    )
    const kept = exported ? await taxExportRows(db, orderId, left.total) : left.total
    await db.query(`UPDATE marketplace_orders SET order_total = $2 WHERE id = $1`, [marketplaceOrderId, r2(kept)])
  }

  let action = stockAction(t.status, priorState, logistics)
  if (action === 'deduct') {
    const has = await db.query(`SELECT 1 FROM order_items WHERE order_id = $1 LIMIT 1`, [orderId])
    if (!has.rows.length) {
      action = 'none'
      stockState = 'unmatched'
      note = 'No line matched a SKU in your catalogue, so stock did not move.'
    } else if ((await channelStockMode()) === 'own' || (prior && priorState === 'none' && STATUS_RANK[prior.status] >= STATUS_RANK.shipped)) {
      // With stock validation off nothing is taken from our inventory; what shipped then isn't taken later either.
      action = 'none'
    } else {
      await db.query('SAVEPOINT marketplace_stock')
      try {
        await deductOrderStock(orderId, {}, db)
        await db.query('RELEASE SAVEPOINT marketplace_stock')
        stockState = 'deducted'
        const loose = await db.query(`SELECT 1 FROM marketplace_order_items WHERE marketplace_order_id = $1 AND product_id IS NULL LIMIT 1`, [marketplaceOrderId])
        if (loose.rows.length) note = 'Some lines had no matching SKU in your catalogue and did not move stock.'
      } catch (e) {
        await db.query('ROLLBACK TO SAVEPOINT marketplace_stock')
        if (!(e instanceof InsufficientStockError)) throw e
        stockState = 'short'
        note = e.message.slice(0, 500)
      }
    }
  } else if (action === 'restore') {
    await restoreOrderStock(orderId, db)
    stockState = 'restored'
  }
  if (stockState !== dbState || note) {
    await db.query(`UPDATE marketplace_orders SET stock_state = $2, stock_note = COALESCE($3, stock_note) WHERE id = $1`, [marketplaceOrderId, stockState, note])
  }
  const stock: StockAction = action === 'none' && released > 0 ? 'restore' : action
  return { marketplaceOrderId, orderId, orderNumber, created, applied: true, status: t.status, stock, stockState, returnedLineIds: returnedLines(t.status, units, plan.returnedLineIds), unitsCancelled: plan.cancelled.length }
}

/** Creates or updates the order for a normalised marketplace event, moving stock with it. */
export async function upsertMarketplaceOrder(o: NormalizedOrder): Promise<UpsertOutcome> {
  if (!o.externalOrderId?.trim()) throw new Error('Marketplace order without an id')
  const lines = (o.lines ?? [])
    .filter(l => l && String(l.lineId ?? '').trim() && String(l.sku ?? '').trim())
    .map(l => ({ ...l, lineId: String(l.lineId).trim(), quantity: Math.min(1000, Math.max(1, Math.floor(Number(l.quantity) || 1))), unitPrice: Number(l.unitPrice) || 0 }))
  return withTransaction(db => upsertInTx(db, { ...o, lines }))
}
