import type { PoolClient } from 'pg'
import { query, queryMany, queryOne, withTransaction } from '@/lib/shared/db'
import { restoreOrderStock } from '@/lib/orders/order-stock'
import { RETURN_DECISIONS, type MarketplaceAdapter, type ReturnDecision, type ReturnPiece } from './adapter'
import { redactBuyerPii } from './pii'
import type { UpsertOutcome } from './upsert'
import { CHANNEL_LABEL, STATUS_RANK, type Logistics, type NormalizedOrder, type OrderChannel, type ReturnInfo, type ReturnStatus } from './types'

// Marketplace returns and RTOs. Events create and refresh the row; the store then marks it
// received / QC passed (stock comes back, once) or QC failed (recorded, no restock). A return the
// store has already received or checked keeps its status when later events arrive, and so does one
// the store rejected or marked picked up. Approve, reject, pickup and complete exist for Flipkart
// self-ship returns only.

export const RETURN_ACTIONS = [...RETURN_DECISIONS, 'receive', 'qc_pass', 'qc_fail'] as const
export type ReturnActionKind = (typeof RETURN_ACTIONS)[number]

const LOCAL_STATUSES: ReturnStatus[] = ['received', 'qc_passed', 'qc_failed', 'closed']
const NEXT: Record<ReturnActionKind, ReturnStatus> = { approve: 'initiated', reject: 'cancelled', pickup: 'in_transit', receive: 'received', qc_pass: 'qc_passed', qc_fail: 'qc_failed' }
const FROM: Record<ReturnActionKind, ReturnStatus[]> = {
  approve: ['initiated'],
  reject: ['initiated'],
  pickup: ['initiated'],
  receive: ['initiated', 'in_transit'],
  qc_pass: ['initiated', 'in_transit', 'received'],
  qc_fail: ['initiated', 'in_transit', 'received'],
}

const isDecision = (a: ReturnActionKind): a is ReturnDecision => (RETURN_DECISIONS as readonly string[]).includes(a)
const DECIDED: Record<ReturnDecision, string> = { approve: 'approved', reject: 'rejected', pickup: 'picked up' }

interface SellerRunFields {
  channel: OrderChannel
  external_return_id: string
  return_type: string
  logistics?: Logistics | null
}

/** A return the seller runs on Flipkart. RTO- and RET- ids are our own placeholders. */
const sellerRun = (r: SellerRunFields) => r.channel === 'flipkart' && r.logistics === 'self' && r.return_type === 'customer' && !/^(RTO|RET)-/.test(r.external_return_id)

/** The pre-pickup steps a return can take now. */
export function returnDecisions(r: SellerRunFields & { status: ReturnStatus; decision?: string | null }): ReturnDecision[] {
  if (!sellerRun(r) || r.status !== 'initiated') return []
  return r.decision === 'approve' ? ['pickup'] : [...RETURN_DECISIONS]
}

const liveLineIds = async (marketplaceOrderId: string): Promise<string[]> =>
  (
    await queryMany<{ line_id: string }>(
      `SELECT DISTINCT external_line_id AS line_id FROM marketplace_order_items WHERE marketplace_order_id = $1 AND COALESCE(status, '') NOT IN ('cancelled', 'rejected') ORDER BY 1`,
      [marketplaceOrderId]
    )
  ).map(r => r.line_id)

/** Records the return an event reports. With no return id, a returned order or line gets a row of our
 * own (an RTO, or a return sent without an id) for whatever no other row covers: a row without lines
 * covers the order. Worked out from stored state, so a retried event records what the first try missed. */
export async function recordMarketplaceReturn(
  order: Pick<NormalizedOrder, 'channel' | 'externalOrderId' | 'rawStatus' | 'returnInfo' | 'raw'>,
  outcome: Pick<UpsertOutcome, 'marketplaceOrderId' | 'orderId' | 'status' | 'applied' | 'returnedLineIds'>
): Promise<string | null> {
  let info = order.returnInfo ?? null
  const reported = !!info
  if (!info) {
    const whole = outcome.status === 'returned'
    const returned = outcome.returnedLineIds ?? []
    if (!whole && !returned.length) return null
    const rows = await queryMany<{ status: ReturnStatus; line_ids: string[] | null }>(`SELECT status, line_ids FROM marketplace_returns WHERE marketplace_order_id = $1`, [
      outcome.marketplaceOrderId,
    ])
    if (rows.some(r => !r.line_ids?.length)) return null
    let lines: string[] = []
    // The first row of a returned order names no lines; later ones name only what is left.
    if (!whole || rows.length) {
      const covered = new Set(rows.filter(r => r.status !== 'cancelled').flatMap(r => r.line_ids ?? []))
      lines = (whole ? await liveLineIds(outcome.marketplaceOrderId) : returned).filter(l => !covered.has(l))
      if (!lines.length) return null
    }
    const rto = whole ? /rto/i.test(order.rawStatus ?? '') || !order.rawStatus : /rto|cancel/i.test(order.rawStatus ?? '') || outcome.status === 'shipped'
    info = { externalReturnId: [rto ? 'RTO' : 'RET', order.externalOrderId, ...lines].join('-').slice(0, 200), type: rto ? 'rto' : 'customer', status: 'initiated', lineIds: lines }
  }
  const row = await queryOne<{ id: string; line_ids: string[] | null; status: ReturnStatus }>(
    `INSERT INTO marketplace_returns (channel, external_return_id, marketplace_order_id, order_id, return_type, status, reason, line_ids, refund_amount, tracking_number, raw)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::text[], $9, $10, $11::jsonb)
     ON CONFLICT (channel, external_return_id) DO UPDATE SET
       marketplace_order_id = COALESCE(marketplace_returns.marketplace_order_id, EXCLUDED.marketplace_order_id),
       order_id = COALESCE(marketplace_returns.order_id, EXCLUDED.order_id),
       status = CASE WHEN marketplace_returns.status = ANY($12::text[])
           OR (marketplace_returns.raw->'decision'->>'action' IN ('reject', 'pickup') AND EXCLUDED.status = 'initiated')
         THEN marketplace_returns.status ELSE EXCLUDED.status END,
       reason = COALESCE(EXCLUDED.reason, marketplace_returns.reason),
       line_ids = CASE WHEN cardinality(EXCLUDED.line_ids) > 0 THEN EXCLUDED.line_ids ELSE marketplace_returns.line_ids END,
       refund_amount = COALESCE(EXCLUDED.refund_amount, marketplace_returns.refund_amount),
       tracking_number = COALESCE(EXCLUDED.tracking_number, marketplace_returns.tracking_number),
       raw = EXCLUDED.raw || jsonb_strip_nulls(jsonb_build_object('decision', marketplace_returns.raw->'decision', 'qc', marketplace_returns.raw->'qc')),
       updated_at = now()
     RETURNING id, line_ids, status`,
    [
      order.channel,
      info.externalReturnId,
      outcome.marketplaceOrderId,
      outcome.orderId || null,
      info.type ?? 'customer',
      info.status ?? 'initiated',
      info.reason ?? null,
      info.lineIds ?? [],
      info.refundAmount ?? null,
      info.trackingNumber ?? null,
      JSON.stringify({ ...(redactBuyerPii(order.raw ?? {}) as object), ...(info.pieces ? { pieces: info.pieces } : {}) }),
      LOCAL_STATUSES,
    ]
  )
  // A rejection recorded here still stands, so the order is put back again.
  if (reported) await settleReported(order, outcome, row?.status === 'cancelled' ? { ...info, status: 'cancelled' } : info, row?.line_ids ?? info.lineIds ?? [])
  return row?.id ?? null
}

/** A return the marketplace names replaces the placeholders made from bare statuses. A cancelled one
 * puts its units back, and a cancelled customer return puts a delivered order back. */
async function settleReported(
  order: Pick<NormalizedOrder, 'channel' | 'externalOrderId'>,
  outcome: Pick<UpsertOutcome, 'marketplaceOrderId' | 'orderId'>,
  info: ReturnInfo,
  lineIds: string[]
): Promise<void> {
  const whole = [`RTO-${order.externalOrderId}`, `RET-${order.externalOrderId}`]
  const cancelled = info.status === 'cancelled'
  // Per-line placeholders close when the named return covers them (one without lines covers all, unless cancelled).
  await query(
    `UPDATE marketplace_returns SET status = 'closed', updated_at = now()
      WHERE channel = $1 AND marketplace_order_id = $2 AND external_return_id <> $4 AND status IN ('initiated', 'in_transit')
        AND (external_return_id = ANY($3::text[])
          OR ((starts_with(external_return_id, $5) OR starts_with(external_return_id, $6)) AND ($8::boolean OR (cardinality($7::text[]) > 0 AND line_ids <@ $7::text[]))))`,
    [order.channel, outcome.marketplaceOrderId, whole, info.externalReturnId, `${whole[0]}-`, `${whole[1]}-`, lineIds, !cancelled && !lineIds.length]
  )
  if (cancelled) await reopenReturned(outcome.marketplaceOrderId, outcome.orderId, (info.type ?? 'customer') === 'customer', lineIds)
}

/** Events never move a returned unit back, so a cancelled or rejected return does it here. */
async function reopenReturned(marketplaceOrderId: string, orderId: string | null, customer: boolean, lineIds: string[]): Promise<void> {
  await query(
    `UPDATE marketplace_order_items i SET status = $2, updated_at = now()
      WHERE i.marketplace_order_id = $1 AND i.status = 'returned' AND (cardinality($3::text[]) = 0 OR i.external_line_id = ANY($3::text[]))
        AND NOT EXISTS (SELECT 1 FROM marketplace_returns r WHERE r.marketplace_order_id = $1 AND r.status NOT IN ('cancelled', 'closed')
          AND (cardinality(r.line_ids) = 0 OR i.external_line_id = ANY(r.line_ids)))`,
    [marketplaceOrderId, customer ? 'delivered' : 'shipped', lineIds]
  )
  if (!customer || !orderId) return
  const back = await queryOne(
    `UPDATE orders SET status = 'delivered', updated_at = now()
      WHERE id = $1 AND status = 'return_requested' AND delivered_at IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM marketplace_returns WHERE order_id = $1 AND status NOT IN ('cancelled', 'closed'))
      RETURNING id`,
    [orderId]
  )
  if (back) {
    await query(`UPDATE marketplace_orders SET status = 'delivered', status_rank = $2, updated_at = now() WHERE id = $1 AND status = 'returned'`, [
      marketplaceOrderId,
      STATUS_RANK.delivered,
    ])
  }
}

export interface ReturnTarget {
  id: string
  channel: OrderChannel
  external_return_id: string
  external_order_id?: string | null
  status: ReturnStatus
  restocked: boolean
  line_ids: string[]
  marketplace_order_id: string | null
  order_id: string | null
  return_type: 'customer' | 'rto'
  logistics: Logistics | null
  /** The pre-pickup step already taken. */
  decision: ReturnDecision | null
}

export async function loadReturn(channel: OrderChannel, id: string): Promise<ReturnTarget | null> {
  return queryOne<ReturnTarget>(
    `SELECT r.id, r.channel, r.external_return_id, r.status, r.restocked, r.line_ids, r.marketplace_order_id, r.order_id, r.return_type,
            mo.logistics, mo.external_order_id, r.raw->'decision'->>'action' AS decision
       FROM marketplace_returns r LEFT JOIN marketplace_orders mo ON mo.id = r.marketplace_order_id
      WHERE r.channel = $1 AND r.id = $2`,
    [channel, id]
  )
}

export function returnActionProblem(r: Pick<ReturnTarget, 'status'>, action: ReturnActionKind): string | null {
  if (FROM[action].includes(r.status)) return null
  const step = isDecision(action) ? DECIDED[action] : `marked ${NEXT[action].replace(/_/g, ' ')}`
  return `This return is ${r.status.replace(/_/g, ' ')}; it can't be ${step}.`
}

export interface ReturnActionOutcome {
  status: ReturnStatus
  restocked: boolean
  message: string
}

/** Tells the marketplace (where it has the API), then records the step; QC passed restocks once.
 * Stock comes back for a whole-order return of an order whose stock was deducted; a partial return
 * is recorded without restocking (the order's deduction can't be split by line). */
export async function applyReturnAction(r: ReturnTarget, action: ReturnActionKind, note: string | null, adapter: MarketplaceAdapter | null, pieces?: ReturnPiece[]): Promise<ReturnActionOutcome> {
  // A decision means nothing unless the marketplace hears it.
  if (isDecision(action) && !adapter?.returnAction) throw new Error(`Connect ${CHANNEL_LABEL[r.channel]} first.`)
  let warning = ''
  // Counted pieces decide the step: any bad one fails QC, and only the good ones come back.
  const counted = (action === 'qc_pass' || action === 'qc_fail') && (!!pieces?.length || !!adapter?.countsReturnPieces)
  let allowed: Map<string, number> | null = null
  if (counted) {
    allowed = await returnPieces(r)
    if (!pieces?.length && adapter?.countsReturnPieces && allowed.size) throw new Error('Say how many pieces came back good and how many bad.')
    pieces = pieces?.length ? pieces : [...allowed].map(([lineId, n]) => ({ lineId, good: action === 'qc_pass' ? n : 0, bad: action === 'qc_fail' ? n : 0 }))
    for (const p of pieces) {
      const most = allowed.get(p.lineId)
      if (most == null) throw new Error(`Item ${p.lineId} is not part of this return.`)
      if (p.good + p.bad > most) throw new Error(`Item ${p.lineId}: ${p.good + p.bad} pieces checked, but ${most} came back.`)
    }
    action = pieces.some(p => p.bad > 0) ? 'qc_fail' : 'qc_pass'
  }
  if (adapter?.returnAction) {
    // Flipkart closes a self-ship return once the seller says the goods arrived; QC is recorded either way.
    if (sellerRun(r) && (action === 'qc_pass' || action === 'qc_fail') && (r.status === 'initiated' || r.status === 'in_transit')) {
      const done = await adapter.returnAction({ externalReturnId: r.external_return_id, action: 'receive' }).catch(e => ({ ok: false, message: String((e as Error).message ?? e) }))
      if (!done.ok) warning = ` ${CHANNEL_LABEL[r.channel]} did not take the completion (${done.message || 'no reason given'}); complete it in Seller Hub.`
    }
    const res = await adapter.returnAction({
      externalReturnId: r.external_return_id,
      externalOrderId: r.external_order_id ?? null,
      returnType: r.return_type,
      action,
      note: note ?? undefined,
      ...(pieces?.length ? { pieces } : {}),
    })
    if (!res.ok) throw new Error(res.message || `${CHANNEL_LABEL[r.channel]} did not accept this.`)
  }
  if (isDecision(action)) return recordDecision(r, action, note)
  return withTransaction(async db => {
    const cur = (await db.query<ReturnTarget>(`SELECT id, status, restocked, line_ids, marketplace_order_id, order_id FROM marketplace_returns WHERE id = $1 FOR UPDATE`, [r.id])).rows[0]
    if (!cur) throw new Error('Return not found')
    const problem = returnActionProblem(cur, action)
    if (problem) throw new Error(problem)
    let restocked = cur.restocked
    let message = action === 'qc_fail' ? 'Recorded as QC failed; stock was not restored.' : action === 'qc_pass' ? 'QC passed.' : 'Marked received.'
    let whole = true
    // Every line that left is covered by this return and the ones already checked.
    let done = true
    let checkedBefore = false
    if (cur.marketplace_order_id) {
      // Cancelled lines never left, so a return of everything else is a whole return.
      const lines = (
        await db.query<{ line_id: string }>(
          `SELECT DISTINCT external_line_id AS line_id FROM marketplace_order_items WHERE marketplace_order_id = $1 AND COALESCE(status, '') NOT IN ('cancelled', 'rejected')`,
          [cur.marketplace_order_id]
        )
      ).rows
      const returned = new Set(cur.line_ids ?? [])
      whole = !returned.size || lines.every(l => returned.has(l.line_id))
      const others = (
        await db.query<{ status: ReturnStatus; line_ids: string[] | null }>(
          `SELECT status, line_ids FROM marketplace_returns WHERE marketplace_order_id = $1 AND id <> $2 AND status IN ('qc_passed', 'qc_failed')`,
          [cur.marketplace_order_id, cur.id]
        )
      ).rows
      checkedBefore = others.some(o => o.status === 'qc_passed')
      done = whole || lines.every(l => returned.has(l.line_id) || others.some(o => !o.line_ids?.length || o.line_ids.includes(l.line_id)))
    }
    if (counted && pieces) {
      const good = pieces.reduce((s, p) => s + p.good, 0)
      const bad = pieces.reduce((s, p) => s + p.bad, 0)
      const mo = cur.marketplace_order_id
        ? (await db.query<{ stock_state: string }>(`SELECT stock_state FROM marketplace_orders WHERE id = $1 FOR UPDATE`, [cur.marketplace_order_id])).rows[0]
        : null
      if (restocked) message = `QC recorded: ${good} good, ${bad} bad. Stock for this return was already put back.`
      else if (!cur.order_id || !mo) message = `QC recorded: ${good} good, ${bad} bad. This return is not linked to an order, so stock was not restored.`
      else if (mo.stock_state !== 'deducted') message = `QC recorded: ${good} good, ${bad} bad. Stock was not taken for this order, so nothing was put back.`
      else {
        if (good > 0) await restorePieces(db, cur.order_id, cur.marketplace_order_id!, pieces)
        restocked = good > 0
        message = `${good} good piece(s) back in stock; ${bad} bad piece(s) not.`
      }
    } else if (action === 'qc_pass' && !restocked) {
      const mo = cur.marketplace_order_id
        ? (await db.query<{ stock_state: string }>(`SELECT stock_state FROM marketplace_orders WHERE id = $1 FOR UPDATE`, [cur.marketplace_order_id])).rows[0]
        : null
      if (!cur.order_id || !mo) message = 'QC passed. This return is not linked to an order, so stock was not restored.'
      else if (mo.stock_state !== 'deducted') message = 'QC passed. Stock was not deducted for this order, so nothing was restored.'
      else if (!whole) message = 'QC passed. This return covers only part of the order: adjust stock for the returned units on the product.'
      // Restoring the whole order would count again the units added back by hand for that one.
      else if (checkedBefore) message = 'QC passed. Another return of this order was already checked in: adjust stock for the remaining units on the product.'
      else {
        await restoreOrderStock(cur.order_id, db)
        await db.query(`UPDATE marketplace_orders SET stock_state = 'restored', updated_at = now() WHERE id = $1`, [cur.marketplace_order_id])
        restocked = true
        message = 'QC passed; stock restored.'
      }
    }
    const status = NEXT[action]
    await db.query(
      `UPDATE marketplace_returns SET status = $2, restocked = $3, restocked_at = CASE WHEN $3 AND restocked_at IS NULL THEN now() ELSE restocked_at END,
         raw = raw || jsonb_build_object('qc', jsonb_build_object('action', $4::text, 'note', $5::text, 'at', now())), updated_at = now()
       WHERE id = $1`,
      [cur.id, status, restocked, action, note]
    )
    if (done && cur.order_id && action !== 'receive') {
      await db.query(`UPDATE orders SET status = 'returned', updated_at = now() WHERE id = $1 AND status = 'return_requested'`, [cur.order_id])
    }
    return { status, restocked, message: message + warning }
  })
}

/** The pieces a return may hold per line: what its row says came back, else every unit of its lines. */
async function returnPieces(r: Pick<ReturnTarget, 'id' | 'marketplace_order_id' | 'line_ids'>): Promise<Map<string, number>> {
  const row = await queryOne<{ pieces: Record<string, number> | null }>(`SELECT raw->'pieces' AS pieces FROM marketplace_returns WHERE id = $1`, [r.id])
  const out = new Map<string, number>()
  if (row?.pieces && typeof row.pieces === 'object') {
    for (const [lineId, n] of Object.entries(row.pieces)) if (Number(n) > 0) out.set(lineId, Math.floor(Number(n)))
    if (out.size) return out
  }
  if (!r.marketplace_order_id) return out
  const units = await queryMany<{ line_id: string; n: string }>(
    `SELECT external_line_id AS line_id, count(*) AS n FROM marketplace_order_items
      WHERE marketplace_order_id = $1 AND COALESCE(status, '') NOT IN ('cancelled', 'rejected') AND (cardinality($2::text[]) = 0 OR external_line_id = ANY($2::text[]))
      GROUP BY 1`,
    [r.marketplace_order_id, r.line_ids ?? []]
  )
  for (const u of units) out.set(u.line_id, Number(u.n))
  return out
}

/** Puts the good pieces back, line by line, onto the order lines they were sold on; the ledger caps each at what left. */
async function restorePieces(db: PoolClient, orderId: string, marketplaceOrderId: string, pieces: ReturnPiece[]): Promise<void> {
  const only: { orderItemId: string; quantity: number }[] = []
  for (const p of pieces) {
    if (p.good <= 0) continue
    const unit = (
      await db.query<{ product_id: string | null; variant_id: string | null; sub_variant_id: string | null; sku: string | null }>(
        `SELECT product_id, variant_id, sub_variant_id, sku FROM marketplace_order_items WHERE marketplace_order_id = $1 AND external_line_id = $2 AND product_id IS NOT NULL LIMIT 1`,
        [marketplaceOrderId, p.lineId]
      )
    ).rows[0]
    if (!unit) continue
    const items = (
      await db.query<{ id: string; quantity: string }>(
        `SELECT id, quantity FROM order_items WHERE order_id = $1 AND product_id = $2 AND variant_id IS NOT DISTINCT FROM $3::uuid AND sub_variant_id IS NOT DISTINCT FROM $4::uuid ORDER BY (product_sku IS NOT DISTINCT FROM $5) DESC, id`,
        [orderId, unit.product_id, unit.variant_id, unit.sub_variant_id, unit.sku]
      )
    ).rows
    let left = p.good
    for (const it of items) {
      if (left <= 0) break
      const taken = only.filter(o => o.orderItemId === it.id).reduce((s, o) => s + o.quantity, 0)
      const room = Math.max(0, Number(it.quantity) - taken)
      const n = Math.min(room, left)
      if (n > 0) only.push({ orderItemId: it.id, quantity: n })
      left -= n
    }
  }
  const merged = new Map<string, number>()
  for (const o of only) merged.set(o.orderItemId, (merged.get(o.orderItemId) ?? 0) + o.quantity)
  if (merged.size) await restoreOrderStock(orderId, db, [...merged].map(([orderItemId, quantity]) => ({ orderItemId, quantity })))
}

async function recordDecision(r: ReturnTarget, action: ReturnDecision, note: string | null): Promise<ReturnActionOutcome> {
  const status = NEXT[action]
  const row = await queryOne(
    `UPDATE marketplace_returns SET status = $2,
       raw = raw || jsonb_build_object('decision', jsonb_build_object('action', $3::text, 'note', $4::text, 'at', now())), updated_at = now()
     WHERE id = $1 AND status = 'initiated' RETURNING id`,
    [r.id, status, action, note]
  )
  if (!row) throw new Error('The marketplace took this, but the return changed here meanwhile. Reload it.')
  // A rejected return leaves the buyer with the goods: the order goes back to delivered.
  if (action === 'reject' && r.marketplace_order_id) await reopenReturned(r.marketplace_order_id, r.order_id, true, r.line_ids ?? [])
  return { status, restocked: r.restocked, message: `Return ${DECIDED[action]}.` }
}
