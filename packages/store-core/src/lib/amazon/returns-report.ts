import { istDate } from '@/lib/channels/report-store'
import { recordMarketplaceReturn } from '@/lib/marketplace/returns'
import { normHeader, parseAmount, parseDate } from '@/lib/marketplace/sheet'
import type { MarketStatus, ReturnStatus } from '@/lib/marketplace/types'
import { createReport, downloadDocument, getReport } from './reports'

// Amazon customer returns from the Reports API: seller-fulfilled return requests, and FBA units
// received back at Amazon. One run requests a report and a later one collects it. Each return goes
// into the shared lifecycle. Only the columns named here are read, so buyer names, addresses and
// comments are never stored.

export const SELLER_RETURNS = 'GET_FLAT_FILE_RETURNS_DATA_BY_RETURN_DATE'
export const FBA_RETURNS = 'GET_FBA_FULFILLMENT_CUSTOMER_RETURNS_DATA'

type Db = { query: (s: string, p?: any[]) => Promise<any> }

export interface AmazonReturnItem {
  sku: string
  asin: string
  /** Empty when the report doesn't say. */
  orderItemId: string
  quantity: number
  /** Amazon's reason code. */
  reason: string
  resolution?: string
  disposition?: string
  unitStatus?: string
  licensePlate?: string
  fulfillmentCenter?: string
}

export interface AmazonReturn {
  amazonOrderId: string
  externalReturnId: string
  type: 'customer' | 'rto'
  status: ReturnStatus
  reason: string | null
  refundAmount: number | null
  trackingNumber: string | null
  items: AmazonReturnItem[]
  raw: Record<string, unknown>
}

/** Data rows of a tab-separated report; headers match ignoring case, spaces and hyphens. */
function tsvRows(tsv: string): ((name: string) => string)[] {
  const [first, ...lines] = tsv.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim())
  if (!first) return []
  const head = first.split('\t').map(normHeader)
  // A changed layout must show as an error, not as a report with no returns.
  if (!head.includes('orderid')) throw new Error('The Amazon returns report has no order id column')
  return lines.map(line => {
    const cells = line.split('\t')
    return (name: string) => (cells[head.indexOf(normHeader(name))] ?? '').trim()
  })
}

function groups<T>(rows: T[], key: (row: T) => string): T[][] {
  const by = new Map<string, T[]>()
  for (const row of rows) by.set(key(row), [...(by.get(key(row)) ?? []), row])
  return [...by.values()]
}

const codes = (values: string[]) => [...new Set(values.filter(Boolean))].join(', ').slice(0, 200) || null
const count = (v: string) => Math.max(1, Math.round(parseAmount(v) ?? 1))
const CALLED_OFF = /cancel|reject|declin|denied|deny/i

/** Seller-fulfilled returns: a row per returned item; the rows of one RMA are one return. */
export function parseSellerReturns(tsv: string): AmazonReturn[] {
  const rows = tsvRows(tsv)
    .filter(r => r('Order ID'))
    .map(r => {
      const orderId = r('Order ID')
      const merchantRmaId = r('Merchant RMA ID')
      const requestDate = r('Return request date')
      const amazonRmaId = r('Amazon RMA ID')
      return {
        orderId,
        id: amazonRmaId || ['SR', orderId, merchantRmaId || (parseDate(requestDate) ?? requestDate)].join('-'),
        refunded: parseAmount(r('Refunded Amount')) ?? 0,
        request: {
          amazonRmaId,
          merchantRmaId,
          requestDate,
          requestStatus: r('Return request status'),
          deliveryDate: r('Return delivery date'),
          returnType: r('Return type'),
          aToZClaim: r('A-to-Z Claim'),
          carrier: r('Return carrier'),
          trackingId: r('Tracking ID'),
        },
        item: {
          sku: r('Merchant SKU'),
          asin: r('ASIN'),
          orderItemId: r('Order Item ID'),
          quantity: count(r('Return quantity')),
          reason: r('Return Reason').slice(0, 100),
          resolution: r('Resolution'),
        },
      }
    })
  return groups(rows, r => `${r.orderId}|${r.id}`).map((group): AmazonReturn => {
    const live = group.filter(r => !CALLED_OFF.test(r.request.requestStatus))
    const used = live.length ? live : group
    const { orderId, id, request } = used[0]
    const refund = Math.round(live.reduce((s, r) => s + r.refunded, 0) * 100) / 100
    const items = used.map(r => r.item)
    return {
      amazonOrderId: orderId,
      externalReturnId: id,
      type: 'customer',
      // Received and QC are the store's own steps; a delivered parcel waits for them.
      status: !live.length ? 'cancelled' : used.some(r => parseDate(r.request.deliveryDate)) ? 'in_transit' : 'initiated',
      reason: codes(items.map(i => i.reason)),
      refundAmount: refund > 0 ? refund : null,
      trackingNumber: used.find(r => r.request.trackingId)?.request.trackingId ?? null,
      items,
      raw: { report: SELLER_RETURNS, orderId, ...request, items },
    }
  })
}

/** The India day of a report timestamp, matching the report windows. */
function istDay(v: string): string {
  // Only a full ISO time with its zone: Date.parse would misread dd-mm-yyyy.
  const t = /T.*(Z|[+-]\d{2}:?\d{2})$/i.test(v) ? Date.parse(v) : NaN
  return Number.isFinite(t) ? istDate(new Date(t)) : (parseDate(v) ?? v)
}

/** FBA returns: a row per unit and disposition, with no return id, so what one order sent back on
 * one day is one return. The units are in Amazon's warehouse: closed, nothing for the store to do. */
export function parseFbaReturns(tsv: string): AmazonReturn[] {
  const rows = tsvRows(tsv)
    .filter(r => r('order-id'))
    .map(r => ({
      orderId: r('order-id'),
      day: istDay(r('return-date')),
      item: {
        sku: r('sku'),
        asin: r('asin'),
        orderItemId: '',
        quantity: count(r('quantity')),
        reason: r('reason').slice(0, 100),
        disposition: r('detailed-disposition'),
        unitStatus: r('status'),
        licensePlate: r('license-plate-number'),
        fulfillmentCenter: r('fulfillment-center-id'),
      },
    }))
  return groups(rows, r => `${r.orderId}|${r.day}`).map((group): AmazonReturn => {
    const { orderId, day } = group[0]
    const items = group.map(r => r.item)
    return {
      amazonOrderId: orderId,
      externalReturnId: `FBA-${orderId}-${day}`,
      type: items.every(i => /^undeliverable/i.test(i.reason)) ? 'rto' : 'customer',
      status: 'closed',
      reason: codes(items.map(i => i.reason)),
      refundAmount: null,
      trackingNumber: null,
      items,
      raw: { report: FBA_RETURNS, orderId, returnDate: day, items },
    }
  })
}

export interface OrderLine {
  id: string
  sku: string | null
  asin: string | null
  units: number
}

const matches = (a: string | null, b: string) => !!b && (a ?? '').trim().toLowerCase() === b.toLowerCase()

/** The line ids a return covers. A partly returned line is written `<id>#<units>` and an item we
 * can't place `sku:<sku>`: the lifecycle then reads the return as partial, so QC passed can't restock
 * more than came back. An empty list would mean the whole order. */
export function returnLineIds(items: Pick<AmazonReturnItem, 'sku' | 'asin' | 'orderItemId' | 'quantity'>[], lines: OrderLine[]): string[] {
  const taken = new Map<string, number>()
  const unplaced = new Set<string>()
  for (const item of items) {
    let found = lines.filter(l => l.id === item.orderItemId)
    if (!found.length) found = lines.filter(l => matches(l.sku, item.sku))
    if (!found.length) found = lines.filter(l => matches(l.asin, item.asin))
    if (!found.length) unplaced.add(`sku:${item.sku || item.asin || 'unknown'}`)
    let left = item.quantity
    for (const l of found) {
      const had = taken.get(l.id) ?? 0
      const n = Math.min(left, l.units - had)
      if (n <= 0) continue
      taken.set(l.id, had + n)
      left -= n
    }
  }
  const placed = lines.filter(l => taken.has(l.id)).map(l => (taken.get(l.id)! >= l.units ? l.id : `${l.id}#${taken.get(l.id)}`))
  return [...placed, ...unplaced]
}

const CHECKED_IN: ReturnStatus[] = ['received', 'qc_passed', 'qc_failed']
const sorted = (ids: string[] | null) => [...(ids ?? [])].sort().join()

/** Records one return against its imported order; false when we have no order or nothing changed. */
async function record(db: Db, r: AmazonReturn): Promise<boolean> {
  const order = (
    await db.query(`SELECT id, order_id, status FROM marketplace_orders WHERE channel = 'amazon' AND external_order_id = $1`, [r.amazonOrderId])
  ).rows[0]
  if (!order) return false
  const known = (
    await db.query(`SELECT status, line_ids, tracking_number, refund_amount FROM marketplace_returns WHERE channel = 'amazon' AND external_return_id = $1`, [r.externalReturnId])
  ).rows[0]
  // Recording again would replace raw and drop the store's QC note.
  if (known && CHECKED_IN.includes(known.status)) return false
  // A request we never had open has nothing to cancel, and must not undo an RTO the order is on.
  if (!known && r.status === 'cancelled' && order.status === 'returned') return false
  const lines: OrderLine[] = (
    await db.query(
      `SELECT external_line_id AS id, max(sku) AS sku, max(style_id) AS asin, count(*)::int AS units FROM marketplace_order_items
        WHERE marketplace_order_id = $1 AND COALESCE(status, '') NOT IN ('cancelled', 'rejected') GROUP BY external_line_id ORDER BY external_line_id`,
      [order.id]
    )
  ).rows
  const lineIds = returnLineIds(r.items, lines)
  // Every report repeats its whole window; an unchanged return keeps its updated_at.
  const unchanged =
    known &&
    (known.status === r.status || known.status === 'closed') &&
    sorted(known.line_ids) === sorted(lineIds) &&
    (!r.trackingNumber || known.tracking_number === r.trackingNumber) &&
    (r.refundAmount == null || Number(known.refund_amount) === r.refundAmount)
  if (unchanged) return false
  await recordMarketplaceReturn(
    {
      channel: 'amazon',
      externalOrderId: r.amazonOrderId,
      returnInfo: {
        externalReturnId: r.externalReturnId,
        type: r.type,
        status: r.status,
        reason: r.reason,
        lineIds,
        refundAmount: r.refundAmount,
        trackingNumber: r.trackingNumber,
      },
      raw: r.raw,
    },
    { marketplaceOrderId: order.id, orderId: order.order_id ?? '', status: order.status as MarketStatus, applied: true }
  )
  return true
}

interface Kind {
  type: string
  days: number
  parse: (tsv: string) => AmazonReturn[]
}

// The seller report allows up to 60 days a request; the FBA one documents no limit.
const KINDS: Kind[] = [
  { type: SELLER_RETURNS, days: 60, parse: parseSellerReturns },
  { type: FBA_RETURNS, days: 30, parse: parseFbaReturns },
]

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

const finish = (db: Db, reportId: string, status: 'done' | 'failed', error: string | null = null) =>
  db.query(`UPDATE amazon_report_requests SET status = $2, error = $3, collected_at = now() WHERE report_id = $1`, [reportId, status, error])

/** Reads one requested report; 0 while Amazon is still preparing it. */
async function collect(db: Db, reportId: string, kind: Kind): Promise<number> {
  const report = await getReport(reportId)
  if (report.processingStatus === 'IN_QUEUE' || report.processingStatus === 'IN_PROGRESS') return 0
  // Amazon cancels a report that has no data.
  if (report.processingStatus === 'CANCELLED') {
    await finish(db, reportId, 'done')
    return 0
  }
  if (report.processingStatus !== 'DONE' || !report.reportDocumentId) {
    await finish(db, reportId, 'failed', report.processingStatus)
    throw new Error(`Report ${report.processingStatus}`)
  }
  let recorded = 0
  let failure = ''
  for (const r of kind.parse(await downloadDocument(report.reportDocumentId))) {
    try {
      if (await record(db, r)) recorded++
    } catch (e) {
      failure ||= `order ${r.amazonOrderId}: ${message(e)}`
    }
  }
  // Left as requested, so the next run reads it again.
  if (failure) throw new Error(failure)
  await finish(db, reportId, 'done')
  return recorded
}

async function request(db: Db, kind: Kind, now: Date): Promise<void> {
  const busy = await db.query(
    `SELECT 1 FROM amazon_report_requests WHERE report_type = $1 AND (status = 'requested' OR requested_at > now() - interval '20 hours') LIMIT 1`,
    [kind.type]
  )
  if (busy.rows.length) return
  const start = istDate(now, kind.days)
  // Through yesterday: Amazon refuses an end time in the future.
  const end = istDate(now, 1)
  const id = await createReport(kind.type, start, end)
  await db.query(`INSERT INTO amazon_report_requests (report_id, report_type, data_start, data_end) VALUES ($1,$2,$3,$4)`, [id, kind.type, start, end])
}

/** Collects the returns reports asked for earlier, then asks for the next ones. Returns how many
 * returns were recorded or changed. One report type failing doesn't stop the other; what failed is
 * thrown at the end. */
export async function syncAmazonReturns(db: Db, now: Date): Promise<number> {
  let recorded = 0
  const errors: string[] = []
  const attempt = async (kind: Kind, fn: () => Promise<void>) => {
    try {
      await fn()
    } catch (e) {
      errors.push(`${kind.type}: ${message(e).slice(0, 200)}`)
    }
  }
  for (const kind of KINDS) {
    await attempt(kind, async () => {
      const pending = await db.query(`SELECT report_id FROM amazon_report_requests WHERE report_type = $1 AND status = 'requested' ORDER BY requested_at`, [kind.type])
      for (const p of pending.rows) {
        await attempt(kind, async () => {
          recorded += await collect(db, p.report_id, kind)
        })
      }
      // A report that can't be collected must not block new requests for ever.
      await db.query(
        `UPDATE amazon_report_requests SET status = 'failed', error = 'Not collected in 2 days', collected_at = now()
          WHERE report_type = $1 AND status = 'requested' AND requested_at < now() - interval '48 hours'`,
        [kind.type]
      )
      await request(db, kind, now)
    })
  }
  if (errors.length) throw new Error(errors.join('; '))
  return recorded
}
