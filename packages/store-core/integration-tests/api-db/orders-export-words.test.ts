// @vitest-environment node
//
// DB-backed (jeffi_test): the orders export writes the list's words for stored codes ("COD collected", "Picked up"),
// a manual method by its name, and a code it doesn't know as it is. The exports of invoices, counter sales, returns,
// purchase orders and tasks do the same. Runs in a rolled-back transaction.
import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { exportQuery, normalizeQuery } from '@jeffi/list-filters'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

describe.skipIf(!API_DB_ENABLED)('orders export words (real DB)', () => {
  let c: PoolClient
  const tag = uniqueSuffix()
  const sql = async (text: string, params?: unknown[]) => (await c.query(text, params)).rows

  beforeAll(() => requireTestDb())
  beforeEach(async () => {
    const db = await import('@/lib/shared/db')
    c = await db.getClient()
    await c.query('BEGIN')
  })
  afterEach(async () => {
    await c.query('ROLLBACK')
    c.release()
  })
  afterAll(endPool)

  it('words status, payment, shipment and source, names a manual method, keeps an unknown code', async () => {
    const order = async (n: string, status: string, pay: string, mode: string, ship: string | null, source: string) =>
      (
        await sql(
          `INSERT INTO orders (order_number, status, payment_status, payment_mode, shipment_status, subtotal, total_amount, source)
           VALUES ($1, $2, $3, $4, $5, 100, 100, $6) RETURNING id`,
          [`EXW-${n}-${tag}`, status, pay, mode, ship, source]
        )
      )[0].id as string
    const cod = await order('cod', 'delivered', 'cod_collected', 'cod', 'picked_up', 'online')
    const sepa = await order('sepa', 'confirmed', 'pending', 'manual_method', null, 'online')
    const odd = await order('odd', 'confirmed', 'pending', 'barter', null, 'cash_sale')
    await sql(
      `INSERT INTO payments (order_id, payment_method, payment_gateway, transaction_id, amount, status, gateway_response)
       VALUES ($1, 'manual', 'manual_method', $2, 100, 'pending', $3)`,
      [sepa, `man_${tag}`, JSON.stringify({ method: { id: 'm1', type: 'bank', name: 'SEPA transfer' } })]
    )

    const { ORDERS_ENTITY } = await import('@/lib/filters/entities/orders')
    const q = exportQuery(ORDERS_ENTITY, normalizeQuery(ORDERS_ENTITY, new URLSearchParams()), { limit: 10, ids: [cod, sepa, odd] })!
    const rows = await sql(q.sql, q.params)
    const by = Object.fromEntries(rows.map(r => [String(r.order_number).split('-')[1], [r.status, r.payment_status, r.payment_mode, r.shipment_status, r.source, r.customer_type]]))
    expect(by).toEqual({
      cod: ['Delivered', 'COD collected', 'Cash on delivery', 'Picked up', 'Online', 'Guest'],
      sepa: ['Confirmed', 'Pending', 'SEPA transfer', null, 'Online', 'Guest'],
      odd: ['Confirmed', 'Pending', 'barter', null, 'Cash sale', 'Guest'],
    })
  })

  it('words invoices, counter sales, returns, replacements, purchase orders and tasks', async () => {
    const id = async (text: string, params: unknown[]) => (await sql(text, params))[0].id as string
    const { getEntity } = await import('@/lib/filters/registry')
    const exported = async (list: string, row: string, columns: string[]) => {
      const e = getEntity(list)!
      const q = exportQuery(e, normalizeQuery(e, new URLSearchParams()), { limit: 10, ids: [row] })!
      return (await sql(q.sql, q.params)).map(r => columns.map(k => r[k]))
    }
    const order = await id(
      `INSERT INTO orders (order_number, invoice_number, invoice_date, status, payment_status, irn_status, subtotal, total_amount, source)
       VALUES ($1, $2, now(), 'return_requested', 'partially_refunded', 'generated', 100, 100, 'ajio') RETURNING id`,
      [`EXW-inv-${tag}`, `EXI-${tag}`]
    )
    const sale = (n: string, mode: string) =>
      id(
        `INSERT INTO cash_sales (sale_number, invoice_number, payment_mode, subtotal, total_amount) VALUES ($1, $2, $3, 100, 100) RETURNING id`,
        [`EXS-${n}-${tag}`, `EXR-${n}-${tag}`, mode]
      )
    const counter = await sale('qr', 'upi_qr')
    const request = (type: string, status: string, reason: string, condition: string | null) =>
      id(`INSERT INTO return_requests (order_id, type, status, reason, valuation_condition) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [
        order,
        type,
        status,
        reason,
        condition,
      ])

    const invoice = ['source', 'payment_status', 'status', 'irn_status']
    expect(await exported('invoices', order, invoice)).toEqual([['AJIO', 'Partially refunded', 'Return requested', 'Generated']])
    expect(await exported('invoices', counter, invoice)).toEqual([['Cash sale', 'Paid', 'Active', null]])
    expect(await exported('cash_sale', counter, ['payment_mode', 'payment_status', 'status'])).toEqual([['UPI (QR)', 'Paid', 'Active']])
    expect(await exported('cash_sale', await sale('odd', 'barter'), ['payment_mode'])).toEqual([['barter']])
    const back = ['status', 'reason', 'condition']
    expect(await exported('returns', await request('refund', 'pending_approval', 'wrong_item', 'good'), back)).toEqual([['Pending approval', 'Wrong item', 'Good']])
    expect(await exported('replacements', await request('replacement', 'completed', 'not_as_described', null), back)).toEqual([['Completed', 'Not as described', null]])

    const po = await id(`INSERT INTO purchase_orders (po_number, status) VALUES ($1, 'partial') RETURNING id`, [`EXP-${tag}`])
    expect(await exported('purchase-orders', po, ['status'])).toEqual([['Partial']])
    const task = await id(`INSERT INTO tasks (title, type, priority) VALUES ($1, 'subtask', 'urgent') RETURNING id`, [`EXT ${tag}`])
    expect(await exported('tasks', task, ['type', 'priority'])).toEqual([['Sub-task', 'Urgent']])
  })
})
