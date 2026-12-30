// @vitest-environment node
//
// DB-backed (jeffi_test): the input tax of the GST returns is that of the goods that arrived, on the day they did, and
// only a supplier with a GSTIN gives tax that can be claimed. The ITC ledger, Finance and the assistant tell one sum.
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

const GSTIN = '33AABCU9603R1ZX'
const NOV = ['2031-11-01', '2031-11-30'] as const
const DEC = ['2031-12-01', '2031-12-31'] as const

interface Line {
  /** Single pieces, and what one costs without tax. */
  pieces: number
  cost: number
  rate?: number
  /** What the line costs with tax; by default from the piece. */
  total?: number
  /** Pieces the order itself notes as received. */
  noted?: number
}

describe.skipIf(!API_DB_ENABLED)('input tax of what arrived (real DB)', () => {
  let c: PoolClient
  let n = 0
  const tag = uniqueSuffix()
  const sql = async <T extends Record<string, unknown>>(text: string, params?: unknown[]) => (await c.query<T>(text, params)).rows
  const id = async (text: string, params: unknown[]) => (await sql<{ id: string }>(`${text} RETURNING id`, params))[0].id

  const order = async (day: string, status: string, lines: Line[], gstin: string | null = GSTIN) => {
    const no = `PO-${tag}-${++n}`
    const supplier = await id(`INSERT INTO suppliers (name, gstin) VALUES ($1, $2)`, [`Supplier ${no}`, gstin])
    const po = await id(`INSERT INTO purchase_orders (po_number, supplier_id, status, order_date) VALUES ($1, $2, $3, $4)`, [no, supplier, status, day])
    const product = await id(`INSERT INTO products (name, slug, sku, base_price) VALUES ($1, $1, $1, 22)`, [`itc-${no}`])
    const items: string[] = []
    for (const l of lines) {
      const rate = l.rate ?? 18
      items.push(
        await id(
          `INSERT INTO purchase_order_items (po_id, product_id, product_name, quantity, unit_cost, tax_rate, total_cost, quantity_received)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [po, product, `Pencil ${items.length + 1}`, l.pieces, l.cost, rate, l.total ?? Math.round(l.pieces * l.cost * (100 + rate)) / 100, l.noted ?? 0]
        )
      )
    }
    return { no, po, supplier, product, items }
  }
  /** Takes in pieces of the order's lines, as the receipt does: at the order's cost, or another typed there. */
  const receive = async (o: Awaited<ReturnType<typeof order>>, day: string, pieces: number[], cost?: number) => {
    const grn = await id(`INSERT INTO grns (grn_number, po_id, supplier_id, received_date) VALUES ($1, $2, $3, $4)`, [`GRN-${tag}-${++n}`, o.po, o.supplier, day])
    for (const [i, qty] of pieces.entries()) {
      if (!qty) continue
      await sql(
        `INSERT INTO grn_items (grn_id, po_item_id, product_id, quantity_received, unit_cost) SELECT $1, id, product_id, $3, COALESCE($4, unit_cost) FROM purchase_order_items WHERE id = $2`,
        [grn, o.items[i], qty, cost ?? null]
      )
      await sql(`UPDATE purchase_order_items SET quantity_received = quantity_received + $2 WHERE id = $1`, [o.items[i], qty])
    }
  }
  const ledger = async ([from, to]: readonly [string, string]) => {
    const { loadItcRows, itcSummary } = await import('@/lib/gst/returns')
    const rows = await loadItcRows(from, to)
    return { ...itcSummary(rows), rows: rows.map(r => [r.po_number, r.received_date, Number(r.quantity), Number(r.taxable_amount), Number(r.tax_amount)]) }
  }
  const finance = async ([from, to]: readonly [string, string]) => (await (await import('@/lib/finance/overview')).periodTotals({ from, to }, true)).gst_itc
  const assistant = async (month: string) => {
    const { OPERATIONS_TOOLS } = await import('@/lib/admin-agent/tools/operations')
    return (await OPERATIONS_TOOLS.find(t => t.name === 'get_gst_summary')!.handler({ month }, {} as never)) as { input_itc: Record<string, unknown>; net_tax_payable: number }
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

  it('counts the pieces that came in, in the month they came in, not those ordered the month before', async () => {
    const o = await order('2031-11-25', 'partial', [{ pieces: 10, cost: 10 }])
    await receive(o, '2031-12-26', [4])
    expect((await ledger(NOV)).rows).toEqual([])
    expect(await finance(NOV)).toBe(0)

    const dec = await ledger(DEC)
    expect(dec.rows).toEqual([[o.no, '2031-12-26', 4, 40, 7.2]])
    expect(dec.summary).toEqual({ lineCount: 1, totalTaxable: 40, totalTax: 7.2, noGstinTaxable: 0, noGstinTax: 0 })
    expect(await finance(DEC)).toBe(7.2)
    const said = await assistant('2031-12')
    expect(said.input_itc).toMatchObject({ taxable: 40, tax: 7.2, line_count: 1 })
    expect(said.net_tax_payable).toBe(-7.2)
  })

  it.each([
    ['no GSTIN', null],
    ['an empty one', ' '],
    ['one of the wrong shape', '33AABCU9603'],
  ])('keeps the goods of a supplier with %s in the ledger, their tax is not claimable', async (_what, gstin) => {
    const without = await order('2031-12-02', 'partial', [{ pieces: 10, cost: 10 }], gstin)
    await receive(without, '2031-12-03', [4])
    const withOne = await order('2031-12-02', 'received', [{ pieces: 5, cost: 100, rate: 12 }], ` ${GSTIN.toLowerCase()} `)
    await receive(withOne, '2031-12-04', [5])

    const dec = await ledger(DEC)
    expect(dec.rows).toEqual([[without.no, '2031-12-03', 4, 40, 7.2], [withOne.no, '2031-12-04', 5, 500, 60]])
    expect(dec.summary).toEqual({ lineCount: 2, totalTaxable: 540, totalTax: 60, noGstinTaxable: 40, noGstinTax: 7.2 })
    expect(dec.supplierSummary.map(s => [s.supplierName, s.claimable, s.poCount, s.taxable, s.tax])).toEqual([
      [`Supplier ${without.no}`, false, 1, 40, 7.2],
      [`Supplier ${withOne.no}`, true, 1, 500, 60],
    ])
    expect(await finance(DEC)).toBe(60)
    expect((await assistant('2031-12')).input_itc).toEqual({
      taxable: 500,
      tax: 60,
      line_count: 1,
      not_claimable_supplier_without_gstin: { taxable: 40, tax: 7.2, line_count: 1 },
    })
  })

  it('takes an order without receipts by what it notes, on the day of its bill, else of the order', async () => {
    const whole = await order('2031-11-10', 'received', [{ pieces: 10, cost: 10 }])
    const billed = await order('2031-11-11', 'received', [{ pieces: 20, cost: 10 }])
    await sql(
      `INSERT INTO expenses (expense_number, supplier_name, amount, tax_amount, total_amount, expense_date, po_id) VALUES ($1, 'Supplier', 200, 36, 236, '2031-12-05', $2)`,
      [`EXP-${tag}`, billed.po]
    )
    const part = await order('2031-11-12', 'partial', [{ pieces: 10, cost: 10, noted: 6 }, { pieces: 10, cost: 10 }])
    await order('2031-11-13', 'partial', [{ pieces: 10, cost: 10 }])
    for (const status of ['draft', 'sent', 'cancelled']) await order('2031-11-14', status, [{ pieces: 10, cost: 10 }])

    expect((await ledger(NOV)).rows).toEqual([[whole.no, '2031-11-10', 10, 100, 18], [part.no, '2031-11-12', 6, 60, 10.8]])
    expect((await ledger(DEC)).rows).toEqual([[billed.no, '2031-12-05', 20, 200, 36]])
    expect([await finance(NOV), await finance(DEC)]).toEqual([28.8, 36])
  })

  it('counts two receipts of one order each in its month, and nothing twice', async () => {
    const o = await order('2031-10-20', 'partial', [{ pieces: 10, cost: 10 }, { pieces: 10, cost: 5, rate: 5 }])
    await receive(o, '2031-11-30', [4, 10])
    await receive(o, '2031-12-01', [3])
    // Two more pieces the order calls received without a receipt.
    await sql(`UPDATE purchase_order_items SET quantity_received = 9 WHERE id = $1`, [o.items[0]])
    expect((await ledger(['2031-10-01', '2031-10-31'])).rows).toEqual([[o.no, '2031-10-20', 2, 20, 3.6]])
    const nov = await ledger(NOV)
    expect(nov.rows).toEqual([[o.no, '2031-11-30', 4, 40, 7.2], [o.no, '2031-11-30', 10, 50, 2.5]])
    expect(nov.supplierSummary.map(s => s.poCount)).toEqual([1])
    expect((await ledger(DEC)).rows).toEqual([[o.no, '2031-12-01', 3, 30, 5.4]])
    // Goods that came in stay in, whatever becomes of the rest of the order.
    await sql(`UPDATE purchase_orders SET status = 'cancelled' WHERE id = $1`, [o.po])
    expect((await ledger(DEC)).summary.totalTax).toBe(5.4)
  })

  it('counts a line bought by the box in pieces, at what the supplier bills for them', async () => {
    // Two boxes of ten for ₹1,600 with tax: a piece costs 67.796…, stored as 67.80.
    const o = await order('2031-12-01', 'received', [{ pieces: 20, cost: 67.8, total: 1600 }])
    await receive(o, '2031-12-02', [20])
    expect((await ledger(DEC)).rows).toEqual([[o.no, '2031-12-02', 20, 1355.93, 244.07]])
    expect(await finance(DEC)).toBe(244.07)
  })

  it("adds up a receipt's lines to its bill, to the paisa, and gives an untaxed line no tax", async () => {
    const o = await order('2031-12-01', 'received', [
      { pieces: 1, cost: 84.75, total: 100 },
      { pieces: 1, cost: 84.75, total: 100 },
      { pieces: 1, cost: 84.75, total: 100 },
      { pieces: 3, cost: 33.33, rate: 0, total: 99.99 },
    ])
    await receive(o, '2031-12-02', [1, 1, 1, 3])
    const dec = await ledger(DEC)
    expect([dec.summary.totalTaxable, dec.summary.totalTax]).toEqual([354.23, 45.76])
    expect(dec.rows[3].slice(2)).toEqual([3, 99.99, 0])
    expect(await finance(DEC)).toBe(45.76)
  })

  it('takes the cost typed at the receipt where it is another than the one ordered', async () => {
    const o = await order('2031-12-01', 'received', [{ pieces: 4, cost: 10 }])
    await receive(o, '2031-12-02', [4], 12)
    expect((await ledger(DEC)).rows).toEqual([[o.no, '2031-12-02', 4, 48, 8.64]])
  })
})
