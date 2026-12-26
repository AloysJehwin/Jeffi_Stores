// @vitest-environment node
//
// DB-backed (jeffi_test): the shop's "Best sellers" and its other sales rankings count units of orders that sold.
// A draft invoice or a cancelled order sold nothing. Each case runs in a transaction that is rolled back.
import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'
import { UNITS_SOLD_SQL } from '@/lib/queries'

describe.skipIf(!API_DB_ENABLED)('units sold (real DB)', () => {
  let c: PoolClient
  const tag = uniqueSuffix()
  let seq = 0
  const sql = async <T extends Record<string, unknown>>(text: string, params?: unknown[]) => (await c.query<T>(text, params)).rows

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

  const sale = async (productId: string, status: string, qty: number) => {
    const [o] = await sql<{ id: string }>(
      `INSERT INTO orders (order_number, status, payment_status, subtotal, total_amount, source) VALUES ($1, $2, 'paid', 100, 100, 'online') RETURNING id`,
      [`SOLD-${tag}-${++seq}`, status]
    )
    await sql(`INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price) VALUES ($1, $2, 'x', $3, 100, $4)`, [o.id, productId, qty, qty * 100])
  }

  it('counts a confirmed order, not a draft invoice or a cancelled order', async () => {
    const [p] = await sql<{ id: string }>(`INSERT INTO products (name, slug, sku, base_price) VALUES ($1, $1, $1, 100) RETURNING id`, [`units-sold-${tag}`])
    await sale(p.id, 'confirmed', 2)
    await sale(p.id, 'delivered', 1)
    await sale(p.id, 'draft', 5)
    await sale(p.id, 'cancelled', 7)
    const [{ n }] = await sql<{ n: string }>(`SELECT ${UNITS_SOLD_SQL} AS n FROM products p WHERE p.id = $1`, [p.id])
    expect(Number(n)).toBe(3)
  })
})
