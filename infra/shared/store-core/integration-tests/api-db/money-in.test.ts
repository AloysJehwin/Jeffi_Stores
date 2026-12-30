// @vitest-environment node
//
// DB-backed (jeffi_test): money that came in stands on the day it came in with the way it was paid, whatever day the
// invoice has. Months of 2019 no other test sells in.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

describe.skipIf(!API_DB_ENABLED)('money in (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  const tag = uniqueSuffix()
  const orders: string[] = []
  const sales: string[] = []

  type Paid = { paid_at: Date | null; paid_via: string | null; now: Date }
  const order = async (cols: Record<string, unknown>) => {
    const row = { order_number: `IN-${tag}-${orders.length}`, status: 'confirmed', payment_status: 'unpaid', subtotal: 100, total_amount: 100, ...cols }
    const names = Object.keys(row)
    const { id } = (await db.queryOne<{ id: string }>(
      `INSERT INTO orders (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      Object.values(row)
    ))!
    orders.push(id)
    return id
  }
  const set = (id: string, cols: string) => db.query(`UPDATE orders SET ${cols} WHERE id = $1`, [id])
  const paid = async (id: string) => (await db.queryOne<Paid>(`SELECT paid_at, paid_via, now() AS now FROM orders WHERE id = $1`, [id]))!
  const isNow = (p: Paid) => p.paid_at !== null && Math.abs(p.now.getTime() - p.paid_at.getTime()) < 60_000
  const payment = (id: string, gateway: string, amount: number, at: string, response: object = {}, status = 'completed') =>
    db.query(
      `INSERT INTO payments (order_id, payment_method, payment_gateway, amount, status, gateway_response, created_at, updated_at) VALUES ($1, 'online', $2, $3, $4, $5, $6, $6)`,
      [id, gateway, amount, status, JSON.stringify(response), at]
    )

  /** The money in of a period: what the Transactions, Cashflow and Overview pages say of it, which is one figure. */
  const cameIn = async (from: string, to: string) => {
    const { getTransactionsOverview } = await import('@/lib/finance/transactions')
    const { getCashflowOverview } = await import('@/lib/finance/cashflow')
    const { getFinanceOverview } = await import('@/lib/finance/overview')
    const t = await getTransactionsOverview(from, to)
    const c = await getCashflowOverview({ from, to })
    const o = await getFinanceOverview({ from, to }, { withGst: false })
    const inflow = t.current.inflow
    expect(c.current.cash_in).toBe(inflow)
    expect(o.current.inflow).toBe(inflow)
    expect(o.current.net_cash).toBe(inflow - o.current.outflow)
    const days = (rows: Record<string, unknown>[], key: string) => Object.fromEntries(rows.filter(r => r[key]).map(r => [r.label, r[key]]))
    expect(days(c.series as never, 'cash_in')).toEqual(days(t.series as never, 'inflow'))
    expect(days(o.series as never, 'cash_in')).toEqual(days(t.series as never, 'inflow'))
    expect(c.monthly.reduce((sum, m) => sum + m.cash_in, 0)).toBe(inflow)
    // The month table ends on the closing balance the card above it says.
    if (c.monthly.length) expect(c.monthly.at(-1)!.running_balance).toBeCloseTo(c.current.closing_balance, 2)
    const ways = Object.fromEntries(t.by_method.filter(m => m.inflow).map(m => [m.method, m.inflow]))
    expect(Object.fromEntries(o.by_method.map(m => [m.key, m.amount]))).toEqual(ways)
    return {
      inflow,
      days: days(t.series as never, 'inflow'),
      ways,
      sales: Object.fromEntries(o.by_method.map(m => [m.key, m.count])),
      revenue: o.current.revenue,
      opening: c.current.opening_balance,
    }
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
  })
  afterAll(async () => {
    await db.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [orders])
    await db.query(`DELETE FROM cash_sales WHERE id = ANY($1::uuid[])`, [sales])
    await endPool()
  })

  describe('the day an order was paid', () => {
    it('is the day it was marked paid, whoever marks it, and stays through a refund', async () => {
      const id = await order({ created_at: '2019-10-01T10:00:00Z' })
      expect(await paid(id)).toMatchObject({ paid_at: null, paid_via: null })
      await set(id, `payment_status = 'paid', paid_via = 'cheque'`)
      expect(isNow(await paid(id))).toBe(true)

      await set(id, `paid_at = '2019-10-03T10:00:00Z'`)
      const was = { paid_at: new Date('2019-10-03T10:00:00Z'), paid_via: 'cheque' }
      for (const status of ['refunded', 'paid', 'paid']) {
        await set(id, `payment_status = '${status}'`)
        expect(await paid(id)).toMatchObject(was)
      }
      await set(id, `payment_status = 'unpaid'`)
      expect(await paid(id)).toMatchObject({ paid_at: null, paid_via: null })
    })

    it('is the day a writer names, and none for a payment that is not whole or not in yet', async () => {
      const id = await order({ created_at: '2019-10-01T10:00:00Z' })
      for (const status of ['partial', 'cod_pending', 'cod_collected']) {
        await set(id, `payment_status = '${status}'`)
        expect((await paid(id)).paid_at).toBeNull()
      }
      await set(id, `payment_status = 'paid', paid_at = '2019-10-02T10:00:00Z'`)
      expect((await paid(id)).paid_at).toEqual(new Date('2019-10-02T10:00:00Z'))
    })

    it('is the day a shop order was placed when it was placed as paid', async () => {
      const at = '2019-10-04T10:00:00Z'
      expect((await paid(await order({ payment_status: 'paid', created_at: at }))).paid_at).toEqual(new Date(at))
      // A quotation paid when it became an order to deliver; its invoice may come days later.
      expect((await paid(await order({ payment_status: 'paid', source: 'offline', status: 'processing', created_at: at }))).paid_at).toEqual(new Date(at))
      for (const id of orders.slice(-2)) await set(id, `payment_status = 'unpaid'`)
    })

    it("is left to the invoice's day for an invoice typed as paid, its draft and a marketplace order", async () => {
      const typed = await order({ payment_status: 'paid', source: 'offline', status: 'delivered', paid_via: 'upi', created_at: '2019-10-05T10:00:00Z' })
      const draft = await order({ payment_status: 'unpaid', source: 'offline', status: 'draft', created_at: '2019-10-05T10:00:00Z' })
      await set(draft, `payment_status = 'paid', paid_via = 'cash'`)
      expect((await paid(draft)).paid_at).toBeNull()
      await set(draft, `status = 'delivered', invoice_date = '2019-10-06T10:00:00Z'`)
      const amazon = await order({ payment_mode: 'marketplace', source: 'amazon' })
      await set(amazon, `payment_status = 'paid'`)
      expect([await paid(typed), await paid(draft), await paid(amazon)]).toMatchObject([
        { paid_at: null, paid_via: 'upi' },
        { paid_at: null, paid_via: 'cash' },
        { paid_at: null, paid_via: null },
      ])
      // An issued invoice on credit that is paid later is not a draft any more.
      const credit = await order({ source: 'offline', status: 'delivered' })
      await set(credit, `payment_status = 'paid'`)
      expect(isNow(await paid(credit))).toBe(true)
      for (const id of [typed, draft, amazon, credit]) await set(id, `payment_status = 'unpaid'`)
    })
  })

  it('stands on the day it came in, while the sale keeps the day of its invoice', async () => {
    const shop = await order({ total_amount: 20485, subtotal: 20485, created_at: '2019-11-20T10:00:00Z' })
    await payment(shop, 'razorpay', 20485, '2019-11-23T10:00:00Z')
    // 23 November in India is still the 22nd in UTC.
    await set(shop, `payment_status = 'paid', paid_at = '2019-11-22T19:00:00Z', invoice_date = '2019-11-26T10:00:00Z'`)
    expect(await cameIn('2019-11-23', '2019-11-25')).toMatchObject({ inflow: 20485, days: { '2019-11-23': 20485 }, ways: { online: 20485 }, revenue: 0 })
    expect(await cameIn('2019-11-26', '2019-11-30')).toMatchObject({ inflow: 0, days: {}, ways: {}, revenue: 20485 })

    // Paid in November, invoiced in December: December opens with it.
    const { opening } = await cameIn('2019-12-01', '2019-12-31')
    await set(shop, `invoice_date = '2019-12-02T10:00:00Z'`)
    expect(await cameIn('2019-12-01', '2019-12-31')).toMatchObject({ inflow: 0, opening, revenue: 20485 })
    expect(await cameIn('2019-11-01', '2019-11-30')).toMatchObject({ inflow: 20485, revenue: 0 })
    await set(shop, `payment_status = 'unpaid'`)
  })

  it('goes by the way it was paid, not by the terms of the order', async () => {
    const day = '2019-08-10T10:00:00Z'
    const due = { status: 'delivered', invoice_date: '2019-08-01T10:00:00Z', created_at: '2019-08-01T10:00:00Z' }
    const now = (cols = '') => `payment_status = 'paid', paid_at = '${day}'${cols}`
    // Sold on credit, then paid by bank transfer; one that nobody said a way of: credit isn't money that came in.
    await set(await order({ ...due, source: 'offline', payment_mode: 'credit', total_amount: 437.54 }), now(`, paid_via = 'bank_transfer'`))
    await set(await order({ ...due, source: 'offline', payment_mode: 'credit', total_amount: 10 }), now())
    await set(await order({ ...due, source: 'business', payment_mode: 'credit', total_amount: 5 }), now(`, paid_via = 'credit'`))
    // Typed invoices: the way chosen on the form, else cash as before.
    await order({ ...due, source: 'offline', payment_status: 'paid', paid_via: 'upi', total_amount: 20 })
    await order({ ...due, source: 'offline', payment_status: 'paid', total_amount: 30 })
    await order({ ...due, source: 'offline', payment_status: 'paid', paid_via: 'cheque', total_amount: 15 })
    // Shop orders say cash by default: their payment knows, or it was some online one.
    const link = await order({ ...due, total_amount: 40 })
    await payment(link, 'razorpay_link', 40, day)
    await set(link, now())
    await set(await order({ ...due, total_amount: 50 }), now())
    const upi = await order({ ...due, total_amount: 60, payment_mode: 'upi_manual' })
    await payment(upi, 'upi_manual', 60, day)
    await set(upi, now())
    await set(await order({ ...due, total_amount: 70, payment_mode: 'cod' }), now())
    // A counter sale, and one paid by card.
    for (const [mode, amount] of [['cash', 80], ['card', 90]] as const)
      sales.push(
        (await db.queryOne<{ id: string }>(
          `INSERT INTO cash_sales (sale_number, subtotal, tax_amount, total_amount, payment_status, payment_mode, created_at) VALUES ($1, $2, 0, $2, 'paid', $3, $4) RETURNING id`,
          [`IN-${tag}-${mode}`, amount, mode, day]
        ))!.id
      )
    // A free replacement brings nothing in.
    await order({ ...due, payment_status: 'paid', total_amount: 0, original_order_id: link })

    const month = await cameIn('2019-08-01', '2019-08-31')
    expect(month.ways).toEqual({ bank_transfer: 437.54, unknown: 10 + 5, upi: 20 + 60, cash: 30 + 80, cheque: 15, online: 40 + 50, cod: 70, card: 90 })
    expect(month.sales).toEqual({ bank_transfer: 1, unknown: 2, upi: 2, cash: 2, cheque: 1, online: 2, cod: 1, card: 1 })
    expect(month.inflow).toBe(907.54)

    // Money that goes back does so by the same way.
    await payment(orders[orders.length - 11], 'manual', 100, day, { external_refund: { amount: 100, at: '2019-08-20T10:00:00Z' } }, 'refunded')
    const { getTransactionsOverview } = await import('@/lib/finance/transactions')
    expect((await getTransactionsOverview('2019-08-01', '2019-08-31')).by_method.find(m => m.method === 'bank_transfer')).toMatchObject({ inflow: 437.54, outflow: 100 })
  })

  it('counts what a change to a paid order cost on the day that was paid', async () => {
    const id = await order({ total_amount: 1000, created_at: '2019-12-10T10:00:00Z' })
    await payment(id, 'razorpay', 1000, '2019-12-10T10:00:00Z')
    await set(id, `payment_status = 'paid', paid_at = '2019-12-10T10:00:00Z', invoice_date = '2019-12-11T10:00:00Z'`)
    await payment(id, 'upi_manual', 200, '2019-12-15T10:00:00Z', { purpose: 'order_adjustment' })
    await set(id, `total_amount = 1200`)
    expect(await cameIn('2019-12-01', '2019-12-31')).toMatchObject({ inflow: 1200, days: { '2019-12-10': 1000, '2019-12-15': 200 }, ways: { online: 1000, upi: 200 }, sales: { online: 1, upi: 1 }, revenue: 1200 })
  })

  it('is told the same way by the assistant, refunds as money out', async () => {
    const { OPERATIONS_TOOLS } = await import('@/lib/admin-agent/tools/operations')
    const ask = async (name: string, input: Record<string, unknown>) => (await OPERATIONS_TOOLS.find(t => t.name === name)!.handler(input)) as any
    const week = async () => {
      const { receipts, payments } = await ask('get_cashflow_summary', { daysBack: 7 })
      return [receipts.total, payments.total]
    }
    const [came, went] = await week()
    // Ordered and invoiced long ago, paid today; and one of today whose money came long ago.
    const late = await order({ total_amount: 321, created_at: '2019-12-20T10:00:00Z', invoice_date: '2019-12-21T10:00:00Z', source: 'offline', status: 'delivered' })
    await set(late, `payment_status = 'paid', paid_via = 'upi'`)
    await set(await order({ total_amount: 500 }), `payment_status = 'paid', paid_at = '2019-12-20T10:00:00Z'`)
    await payment(late, 'manual', 21, '2019-12-20T10:00:00Z', { external_refund: { amount: 21, at: new Date().toISOString() } }, 'refunded')
    expect(await week()).toEqual([came + 321, went + 21])
    const { transactions } = await ask('list_recent_transactions', { limit: 100 })
    expect(transactions.filter((t: { id: string }) => t.id === late).map((t: Record<string, unknown>) => [t.direction, t.kind, Number(t.amount)])).toEqual(expect.arrayContaining([['inflow', 'order', 321], ['outflow', 'refund', 21]]))
  })
})
