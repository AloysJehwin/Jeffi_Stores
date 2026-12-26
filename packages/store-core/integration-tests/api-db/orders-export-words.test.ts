// @vitest-environment node
//
// DB-backed (jeffi_test): the orders export writes the list's words for stored codes ("COD collected", "Picked up"),
// a manual method by its name, and a code it doesn't know as it is. Runs in a rolled-back transaction.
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
})
