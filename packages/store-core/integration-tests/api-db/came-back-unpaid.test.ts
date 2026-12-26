// @vitest-environment node
//
// DB-backed (jeffi_test): goods that come back on an order nobody had paid for count in the GST returns like a refund.
// All of them back within the invoice's month: the invoice leaves the totals, on every page that says them. Later, or a
// part: the invoice stays and "Refunded in this period" names what came back, with its value and tax.
// Each case runs in a transaction that is rolled back, in months no other test writes to.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

// One client: the queries run one after the other.
const tx = vi.hoisted(() => ({ client: null as PoolClient | null, last: Promise.resolve() as Promise<unknown> }))
vi.mock('@/lib/shared/db', async importOriginal => {
  const real = await importOriginal<typeof import('@/lib/shared/db')>()
  const rows = (client: PoolClient, sql: string, params?: unknown[]) => {
    const run = tx.last.then(() => client.query(sql, params))
    tx.last = run.catch(() => null)
    return run.then(r => r.rows)
  }
  return {
    ...real,
    queryOne: async (sql: string, params?: unknown[]) => (tx.client ? ((await rows(tx.client, sql, params))[0] ?? null) : real.queryOne(sql, params)),
    queryMany: async (sql: string, params?: unknown[]) => (tx.client ? rows(tx.client, sql, params) : real.queryMany(sql, params)),
  }
})

const NOV = ['2001-11-01', '2001-11-30'] as const
const DEC = ['2001-12-01', '2001-12-31'] as const
type Period = readonly [string, string]
const r2 = (v: number) => Math.round(v * 100) / 100

/** Pieces, what one costs with tax, the GST rate, and the price of an add-on (18%) on the line. */
type Line = [qty: number, price: number, rate?: number, addon?: number]

describe.skipIf(!API_DB_ENABLED)('goods that came back unpaid, in the GST returns (real DB)', () => {
  let c: PoolClient
  let n = 0
  const tag = uniqueSuffix()
  const sql = async <T extends Record<string, unknown>>(text: string, params?: unknown[]) => (await c.query<T>(text, params)).rows
  const id = async (text: string, params: unknown[]) => (await sql<{ id: string }>(`${text} RETURNING id`, params))[0].id
  const split = (gross: number, rate: number) => {
    const taxable = r2((gross * 100) / (100 + rate))
    return { taxable, half: r2((gross - taxable) / 2) }
  }

  const order = async (invoiced: string, lines: Line[], o: { status?: string; payment?: string; changed?: string; gstin?: string } = {}) => {
    const no = `CB-${tag}-${++n}`
    const parts = lines.flatMap(([qty, price, rate = 18, addon]) => [split(qty * price, rate), ...(addon ? [split(addon, 18)] : [])])
    const total = r2(lines.reduce((s, [qty, price, , addon = 0]) => s + qty * price + addon, 0))
    const taxable = r2(parts.reduce((s, p) => s + p.taxable, 0))
    const half = r2(parts.reduce((s, p) => s + p.half, 0))
    const orderId = await id(
      `INSERT INTO orders (order_number, invoice_number, invoice_date, status, payment_status, source, subtotal, total_amount, taxable_amount, cgst_amount, sgst_amount, created_at, updated_at, buyer_gstin)
       VALUES ($1, $1, $2, $3, $4, 'offline', $5, $5, $6, $7, $7, $2, $8, $9)`,
      [no, invoiced, o.status ?? 'delivered', o.payment ?? 'unpaid', total, taxable, half, o.changed ?? invoiced, o.gstin ?? null]
    )
    const items: string[] = []
    for (const [qty, price, rate = 18, addon] of lines) {
      const s = split(qty * price, rate)
      const item = await id(
        `INSERT INTO order_items (order_id, product_name, quantity, unit_price, total_price, gst_rate, taxable_amount, cgst_amount, sgst_amount) VALUES ($1, 'Pencil', $2, $3, $4, $5, $6, $7, $7)`,
        [orderId, qty, price, qty * price, rate, s.taxable, s.half]
      )
      items.push(item)
      if (!addon) continue
      const a = split(addon, 18)
      await sql(
        `INSERT INTO order_item_addons (order_id, order_item_id, kind, name, quantity, unit_price, total_price, gst_rate, taxable_amount, cgst_amount, sgst_amount) VALUES ($1, $2, 'service', 'Engraving', 1, $3, $3, 18, $4, $5, $5)`,
        [orderId, item, addon, a.taxable, a.half]
      )
    }
    return { no, id: orderId, items, lines }
  }
  type Order = Awaited<ReturnType<typeof order>>

  /** A return of `back` ([line, pieces]; none = one that names no lines), as the return review leaves it: closed with the
   * order returned, or (received) waiting open for the payment of a part. */
  const comesBack = async (o: Order, day: string, back: [number, number][], r: { type?: string; status?: string } = {}) => {
    const status = r.status ?? 'completed'
    const request = await id(
      `INSERT INTO return_requests (order_id, type, status, reason, received_at, resolved_at, created_at, updated_at) VALUES ($1, $2, $3, 'damaged', $4, $5, $4, $4)`,
      [o.id, r.type ?? 'refund', status, day, status === 'completed' ? day : null]
    )
    for (const [line, qty] of back)
      await sql(`INSERT INTO return_request_items (return_request_id, order_item_id, quantity, unit_price, refund_amount) VALUES ($1, $2, $3, $4, $5)`, [
        request,
        o.items[line],
        qty,
        o.lines[line][1],
        r2(qty * o.lines[line][1]),
      ])
    await sql(`UPDATE orders SET status = $2 WHERE id = $1`, [o.id, { completed: 'returned', rejected: 'return_rejected' }[status] ?? 'return_received'])
  }

  const gstr1 = async ([from, to]: Period) => (await import('@/lib/gst/returns')).getGstr1(from, to)
  /** The invoices and tax of the period, once every place that says them was asked and they agree. */
  const totals = async ([from, to]: Period) => {
    const { getGstr3b } = await import('@/lib/gst/returns')
    const { periodTotals } = await import('@/lib/finance/overview')
    const { OPERATIONS_TOOLS } = await import('@/lib/admin-agent/tools/operations')
    const one = (await gstr1([from, to])).summary
    const three = (await getGstr3b(from, to)).summary
    const finance = await periodTotals({ from, to }, true)
    expect([three.totalInvoices, three.totalTax, finance.gst_output]).toEqual([one.totalInvoices, one.totalTax, one.totalTax])
    if (from.slice(0, 7) === to.slice(0, 7) && Number(to.slice(8)) >= 30) {
      const said = (await OPERATIONS_TOOLS.find(t => t.name === 'get_gst_summary')!.handler({ month: from.slice(0, 7) }, {} as never)) as { net_tax_payable: number }
      expect(said.net_tax_payable).toBe(one.totalTax)
    }
    return [one.totalInvoices, one.totalTax]
  }
  /** What the list "Refunded in this period" says: invoice, day, amount, taxable value and tax by rate, and its notes. */
  const listed = async (p: Period) =>
    (await gstr1(p)).refunds.map(r => [
      r.invoice_number,
      new Date(r.refunded_at).toISOString().slice(0, 10),
      r.amount,
      r.lines.map(l => [l.rate, l.taxable, r2(l.cgst + l.sgst + l.igst)]),
      [r.unpaid && 'unpaid', r.full && 'all', r.left_out && 'not in the totals'].filter(Boolean).join(', '),
    ])
  const leftOut = async (o: Order) => {
    const { gstLeftOut } = await import('@/lib/gst/invoice-set')
    return (await sql<{ out: boolean }>(`SELECT ${gstLeftOut('o')} AS out FROM orders o WHERE o.id = $1`, [o.id]))[0].out
  }

  beforeAll(() => requireTestDb())
  beforeEach(async () => {
    const db = await import('@/lib/shared/db')
    c = await db.getClient()
    await c.query('BEGIN')
    tx.client = c
  })
  afterEach(async () => {
    tx.client = null
    await c.query('ROLLBACK')
    c.release()
  })
  afterAll(endPool)

  it('takes an unpaid invoice out of its month when all of it came back in that month, and names it', async () => {
    const o = await order('2001-12-05T10:00:00Z', [[10, 100]])
    await comesBack(o, '2001-12-20T10:00:00Z', [[0, 10]])
    // Up to the day before, it counts.
    expect(await totals(['2001-12-01', '2001-12-19'])).toEqual([1, 152.54])
    expect(await listed(['2001-12-01', '2001-12-19'])).toEqual([])
    expect(await totals(DEC)).toEqual([0, 0])
    expect(await listed(DEC)).toEqual([[o.no, '2001-12-20', 1000, [[18, 847.46, 152.54]], 'unpaid, all, not in the totals']])
    expect(await leftOut(o)).toBe(true)
  })

  it('leaves the month of the invoice alone when all of it came back in the next one, which names it', async () => {
    const o = await order('2001-11-25T10:00:00Z', [[10, 100]])
    await comesBack(o, '2001-12-20T10:00:00Z', [[0, 10]])
    expect(await totals(NOV)).toEqual([1, 152.54])
    expect(await listed(NOV)).toEqual([])
    expect(await totals(DEC)).toEqual([0, 0])
    expect(await listed(DEC)).toEqual([[o.no, '2001-12-20', 1000, [[18, 847.46, 152.54]], 'unpaid, all']])
    expect(await totals(['2001-11-01', '2001-12-31'])).toEqual([1, 152.54])
    expect(await leftOut(o)).toBe(false)
  })

  it('the month ends in the store’s time', async () => {
    // 30 November 23:45 and 1 December 00:15 in India.
    const before = await order('2001-11-25T10:00:00Z', [[1, 118]])
    await comesBack(before, '2001-11-30T18:15:00Z', [[0, 1]])
    const after = await order('2001-11-25T10:00:00Z', [[1, 236]])
    await comesBack(after, '2001-11-30T18:45:00Z', [[0, 1]])
    expect(await totals(NOV)).toEqual([1, 36])
    expect((await listed(NOV)).map(r => r[0])).toEqual([before.no])
    expect((await listed(DEC)).map(r => r[0])).toEqual([after.no])
  })

  it('names a part that came back with the value and tax of those lines, add-ons with their line; the invoice stays', async () => {
    const o = await order('2001-12-05T10:00:00Z', [[4, 59], [10, 105, 5], [1, 118, 18, 59]])
    await comesBack(o, '2001-12-20T10:00:00Z', [[1, 3], [2, 1]])
    const [, tax] = await totals(DEC)
    expect(tax).toBe(r2(36 + 50 + 18 + 9))
    expect(await listed(DEC)).toEqual([[o.no, '2001-12-20', 433, [[5, 300, 15], [18, 150, 27]], 'unpaid']])
    expect(await leftOut(o)).toBe(false)
  })

  it('names a part that waits for the payment from the day it came in, until the order is paid', async () => {
    const o = await order('2001-12-05T10:00:00Z', [[10, 118]])
    await comesBack(o, '2001-12-20T10:00:00Z', [[0, 4]], { status: 'received' })
    expect(await totals(DEC)).toEqual([1, 180])
    expect(await listed(DEC)).toEqual([[o.no, '2001-12-20', 472, [[18, 400, 72]], 'unpaid']])
    // Once it is paid the refund of the part is money back, on its own day.
    await sql(`UPDATE orders SET payment_status = 'paid' WHERE id = $1`, [o.id])
    expect(await listed(DEC)).toEqual([])
    expect(await totals(DEC)).toEqual([1, 180])
  })

  it('counts a return of everything only once it is closed', async () => {
    const o = await order('2001-12-05T10:00:00Z', [[10, 118]])
    await comesBack(o, '2001-12-20T10:00:00Z', [[0, 10]], { status: 'received' })
    expect(await listed(DEC)).toEqual([])
    expect(await totals(DEC)).toEqual([1, 180])
  })

  it('counts nothing for a return that was refused, and the one asked for after it', async () => {
    const o = await order('2001-12-05T10:00:00Z', [[10, 118]])
    await comesBack(o, '2001-12-10T10:00:00Z', [[0, 10]], { status: 'rejected' })
    expect([await totals(DEC), await listed(DEC), await leftOut(o)]).toEqual([[1, 180], [], false])
    await comesBack(o, '2001-12-20T10:00:00Z', [[0, 4]])
    expect([await totals(DEC), await listed(DEC), await leftOut(o)]).toEqual([[1, 180], [[o.no, '2001-12-20', 472, [[18, 400, 72]], 'unpaid']], false])
  })

  it('counts a return that names no lines as all of the order', async () => {
    const o = await order('2001-12-05T10:00:00Z', [[2, 118], [1, 105, 5]], { payment: 'cod_pending' })
    await comesBack(o, '2001-12-20T10:00:00Z', [])
    expect(await totals(DEC)).toEqual([0, 0])
    expect(await listed(DEC)).toEqual([[o.no, '2001-12-20', 341, [[5, 100, 5], [18, 200, 36]], 'unpaid, all, not in the totals']])
  })

  it('counts a cash-on-delivery parcel that came home undelivered, on the day its goods went back to stock', async () => {
    const o = await order('2001-11-25T10:00:00Z', [[1, 118]], { status: 'returned', payment: 'cod_pending', changed: '2001-12-28T10:00:00Z' })
    const restocked = (day: string, notes: string | null = null) =>
      sql(`INSERT INTO inventory_transactions (transaction_type, quantity_change, quantity_after, reference_type, reference_id, created_at, notes) VALUES ('return', 1, 1, 'order', $1, $2, $3)`, [o.id, day, notes])
    // No stock entry but a correction's, which is no parcel coming home: the day the order was last changed.
    await restocked('2001-11-28T10:00:00Z', 'correction')
    expect(await totals(NOV)).toEqual([1, 18])
    expect(await listed(DEC)).toEqual([[o.no, '2001-12-28', 118, [[18, 100, 18]], 'unpaid, all']])
    await restocked('2001-11-29T10:00:00Z')
    expect(await totals(NOV)).toEqual([0, 0])
    expect(await listed(NOV)).toEqual([[o.no, '2001-11-29', 118, [[18, 100, 18]], 'unpaid, all, not in the totals']])
    expect(await listed(DEC)).toEqual([])
  })

  it('keeps the invoice of an order whose goods were replaced: they went out again', async () => {
    const o = await order('2001-12-05T10:00:00Z', [[1, 118]])
    await comesBack(o, '2001-12-20T10:00:00Z', [[0, 1]], { type: 'replacement' })
    expect(await totals(DEC)).toEqual([1, 18])
    expect(await listed(DEC)).toEqual([])
    expect(await leftOut(o)).toBe(false)
  })

  it('leaves a paid order to its refund, and lists no cancelled order or one without an invoice', async () => {
    const paid = await order('2001-12-05T10:00:00Z', [[1, 118]], { payment: 'paid' })
    await comesBack(paid, '2001-12-20T10:00:00Z', [[0, 1]])
    expect(await totals(DEC)).toEqual([1, 18])
    expect(await listed(DEC)).toEqual([])
    await sql(`UPDATE orders SET payment_status = 'refunded' WHERE id = $1`, [paid.id])
    await sql(`INSERT INTO payments (order_id, payment_method, payment_gateway, transaction_id, amount, status, gateway_response) VALUES ($1, 'upi', 'manual', NULL, 118, 'refunded', $2)`, [
      paid.id,
      JSON.stringify({ external_refund: { id: `ext_${tag}`, amount: 118, purpose: 'return', at: '2001-12-21T10:00:00Z' } }),
    ])
    expect(await totals(DEC)).toEqual([0, 0])
    expect((await listed(DEC)).map(r => [r[0], r[1], r[4]])).toEqual([[paid.no, '2001-12-21', 'all, not in the totals']])

    const cancelled = await order('2001-12-05T10:00:00Z', [[1, 118]])
    await comesBack(cancelled, '2001-12-20T10:00:00Z', [[0, 1]])
    await sql(`UPDATE orders SET status = 'cancelled' WHERE id = $1`, [cancelled.id])
    const none = await order('2001-12-05T10:00:00Z', [[1, 118]])
    await comesBack(none, '2001-12-20T10:00:00Z', [[0, 1]])
    await sql(`UPDATE orders SET invoice_number = NULL WHERE id = $1`, [none.id])
    expect((await listed(DEC)).map(r => r[0])).toEqual([paid.no])
  })

  const GSTIN = '33AAAPS1234S1ZH'

  it('names a buyer with a GSTIN on what went back: the credit note is made out to it', async () => {
    const back = await order('2001-12-07T10:00:00Z', [[1, 590]], { gstin: GSTIN })
    await comesBack(back, '2001-12-20T10:00:00Z', [[0, 1]])
    const paid = await order('2001-12-08T10:00:00Z', [[1, 118]], { payment: 'partially_refunded', gstin: GSTIN })
    await sql(`INSERT INTO payments (order_id, payment_method, payment_gateway, transaction_id, amount, status, gateway_response) VALUES ($1, 'upi', 'manual', NULL, 118, 'completed', $2)`, [
      paid.id,
      JSON.stringify({ external_refund: { id: `ext_${tag}`, amount: 59, purpose: 'return', at: '2001-12-21T10:00:00Z' } }),
    ])
    expect((await gstr1(DEC)).refunds.map(r => [r.invoice_number, r.amount, r.buyer_gstin])).toEqual([[back.no, 590, GSTIN], [paid.no, 59, GSTIN]])
  })

  it('the assistant offers the GSTR-1 file with its own numbers: paid or not, the counter too, without what came back', async () => {
    await order('2001-12-05T10:00:00Z', [[1, 118]], { gstin: GSTIN })
    await order('2001-12-06T10:00:00Z', [[1, 236]])
    await comesBack(await order('2001-12-07T10:00:00Z', [[1, 590]], { gstin: GSTIN }), '2001-12-20T10:00:00Z', [[0, 1]])
    const sale = await id(
      `INSERT INTO cash_sales (sale_number, invoice_number, invoice_date, created_at, subtotal, total_amount, taxable_amount, cgst_amount, sgst_amount) VALUES ($1, $1, $2, $2, 59, 59, 50, 4.5, 4.5)`,
      [`CB-${tag}-till`, '2001-12-09T10:00:00Z']
    )
    await sql(`INSERT INTO cash_sale_items (sale_id, product_name, quantity, unit_price, total_price, gst_rate, taxable_amount, cgst_amount, sgst_amount) VALUES ($1, 'Pencil', 1, 59, 59, 18, 50, 4.5, 4.5)`, [sale])

    expect((await gstr1(DEC)).summary).toMatchObject({ totalInvoices: 3, b2bCount: 1, b2cCount: 2, totalInvoiceValue: 413 })
    const { OPERATIONS_TOOLS } = await import('@/lib/admin-agent/tools/operations')
    const said = (await OPERATIONS_TOOLS.find(t => t.name === 'propose_export_gstr1')!.handler({ month: '2001-12' }, {} as never)) as any
    expect(said.payload).toMatchObject({ rowCount: 3, b2bCount: 1, b2cCount: 2 })
    expect(said.ui_blocks[1].pairs.at(-1)).toEqual({ key: 'Invoice value', value: '₹413.00' })
  })

  it('the invoices overview asks for an e-invoice only where there is one to make', async () => {
    const { loadInvoiceOverview } = await import('@/lib/overviews/invoices')
    const { istToday } = await import('@/lib/overview/period')
    const now = new Date().toISOString()
    const waits = await order(now, [[1, 118]], { gstin: GSTIN })
    // One that came back, and goods at 0%.
    await comesBack(await order(now, [[1, 118]], { gstin: GSTIN }), now, [[0, 1]])
    await order(now, [[1, 100, 0]], { gstin: GSTIN })
    const mine = { empty: false, and: (at: number, kind: string) => ({ sql: ` AND ${kind === 'order' ? 'o' : 'cs'}.invoice_number LIKE $${at}`, params: [`CB-${tag}-%`] }) }
    const eInvoices = async () => {
      const d = await loadInvoiceOverview({ from: istToday(), to: istToday() }, mine as never)
      return [d.kpis.current.invoices, d.kpis.current.b2b, d.kpis.current.b2bIrn, d.attention.find(a => a.key === 'irn')?.i18n?.params]
    }
    expect(await eInvoices()).toEqual([3, 1, 0, { count: 1 }])
    await sql(`UPDATE orders SET irn = 'IRN-1', irn_status = 'generated' WHERE id = $1`, [waits.id])
    expect(await eInvoices()).toEqual([3, 1, 1, undefined])
  })
})
