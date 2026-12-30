// @vitest-environment node
//
// DB-backed API test (jeffi_test tier): a selling unit's name of up to 20 letters fits a cart and an order line, and a pack
// called "unit", which carts take for a single piece, has a name of its own (2026-12-26_unit_names.sql).
import fs from 'fs'
import path from 'path'
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeCustomerSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

vi.mock('next-intl/server', async () => (await import('../../../infra/shared/store-core/tests/helpers/next-intl')).server)
vi.mock('@/lib/email', () => ({ sendOrderConfirmationEmail: vi.fn(async () => {}), sendNewOrderNotification: vi.fn(async () => {}), sendPaymentStatusUpdate: vi.fn(async () => {}) }))
vi.mock('@/lib/shared/sms', () => ({ sendOrderConfirmedSMS: vi.fn(async () => {}) }))
vi.mock('@/lib/documents/invoice', () => ({ createDraftInvoice: vi.fn(async () => {}) }))
vi.mock('@/lib/orders/placement', async original => ({ ...(await original<object>()), afterOrderPlaced: vi.fn(async () => {}) }))
vi.mock('@/lib/shared/auto-tasks', () => ({ createAutoTask: vi.fn(async () => {}) }))
vi.mock('@/lib/catalog/site-controls', async original => {
  const real = await original<typeof import('@/lib/catalog/site-controls')>()
  return { ...real, getFeatureFlags: async () => ({ ...(await real.getFeatureFlags()), gstEnabled: true, codEnabled: true }) }
})

const MIGRATION = fs.readFileSync(path.resolve(__dirname, '../../database/migrations/2026-12-26_unit_names.sql'), 'utf8')

const tag = uniqueSuffix()
const uid = (n: number) => `${tag.slice(0, 8)}-${tag.slice(8, 12)}-4000-8000-0000000000${String(n).padStart(2, '0')}`
const [USER, OTHER] = [uid(1), uid(2)]
// All cost ₹23.60 a piece.
const CARTON = uid(11) // by the "Master carton" of 10
const NAMED = uid(12) // by a pack of 10 called "unit", beside one of 5 called "pack"; its option by one of 12 of its own
const PIECE = uid(13) // by the piece, called "unit"
const PRODUCTS = [CARTON, NAMED, PIECE]
const OPTION = uid(21)
const PACK = uid(31)

describe.skipIf(!API_DB_ENABLED)('the names of selling units (real DB)', () => {
  let cart: typeof import('@storefront/app/api/(public)/cart/route')
  let create: typeof import('@storefront/app/api/(public)/orders/create/route')
  let db: typeof import('@/lib/shared/db')
  let sid = ''

  const call = async (handler: any, method: string, url: string, body?: unknown) => {
    const res: Response = await handler((await apiRequest(method, `http://localhost${url}`, { sid, body })) as any)
    return { status: res.status, body: await res.json() }
  }
  const rows = async (user = USER) =>
    (
      await db.queryMany<any>(
        'SELECT product_id, variant_id, quantity::float AS qty, price_at_addition::float AS price, buy_mode, buy_unit FROM cart_items WHERE user_id = $1 ORDER BY product_id, variant_id NULLS FIRST',
        [user]
      )
    ).map(r => [r.product_id, r.variant_id, r.qty, r.price, r.buy_mode, r.buy_unit])

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    cart = await import('@storefront/app/api/(public)/cart/route')
    create = await import('@storefront/app/api/(public)/orders/create/route')
    await db.query(
      `INSERT INTO users (id, email, first_name, last_name, user_type) VALUES ($1::uuid, $3, 'Unit', 'Tester', 'customer'), ($2::uuid, $4, 'Unit', 'Other', 'customer')`,
      [USER, OTHER, `apitest-unit-${tag}@jeffi.test`, `apitest-unit-other-${tag}@jeffi.test`]
    )
    await db.query(
      `INSERT INTO addresses (user_id, full_name, phone, address_line1, city, state, postal_code) VALUES ($1, 'Unit Tester', '0000000000', 'Test', 'Test', 'Tamil Nadu', '')`,
      [USER]
    )
    await db.query(
      `INSERT INTO products (id, sku, name, slug, base_price, price_ex_gst, gst_percentage, has_variants, is_cod_allowed, is_active, stock_status, inventory_quantity)
       SELECT id, 'UNIT-' || id, 'Unit ' || id, 'unit-' || id, 23.60, 20.00, 18, FALSE, TRUE, TRUE, 'In Stock', 1000 FROM unnest($1::uuid[]) AS id`,
      [PRODUCTS]
    )
    await db.query(
      `INSERT INTO product_variants (id, product_id, variant_name, sku, price, price_ex_gst, is_active, stock_status, inventory_quantity)
       VALUES ($1::uuid, $2, 'Large', 'UNIT-' || $1::text, 23.60, 20.00, TRUE, 'In Stock', 1000)`,
      [OPTION, NAMED]
    )
    await db.query(
      `INSERT INTO product_units (id, product_id, variant_id, unit, factor, dimension, is_base) VALUES
         (DEFAULT, $1, NULL, 'Master carton', 10, 'count', TRUE),
         ($5, $2, NULL, 'unit', 10, 'count', TRUE), (DEFAULT, $2, NULL, 'pack', 5, 'count', FALSE), (DEFAULT, $2, $4, 'Unit', 12, 'count', TRUE),
         (DEFAULT, $3, NULL, 'unit', 1, 'count', TRUE)`,
      [CARTON, NAMED, PIECE, OPTION, PACK]
    )
    ;({ sid } = await makeCustomerSession(await import('@/lib/auth/auth-sessions'), USER))
  })

  afterAll(async () => {
    const users = [USER, OTHER]
    await db.query('DELETE FROM cart_items WHERE user_id = ANY($1::uuid[])', [users]).catch(() => {})
    await db.query('DELETE FROM payments WHERE order_id IN (SELECT id FROM orders WHERE user_id = ANY($1::uuid[]))', [users]).catch(() => {})
    await db.query('DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE user_id = ANY($1::uuid[]))', [users]).catch(() => {})
    await db.query('DELETE FROM orders WHERE user_id = ANY($1::uuid[])', [users]).catch(() => {})
    await db.query('DELETE FROM addresses WHERE user_id = ANY($1::uuid[])', [users]).catch(() => {})
    await db.query('DELETE FROM product_drafts WHERE product_id = ANY($1::uuid[])', [PRODUCTS]).catch(() => {})
    await db.query('DELETE FROM products WHERE id = ANY($1::uuid[])', [PRODUCTS]).catch(() => {})
    await db.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [users]).catch(() => {})
    await endPool()
  })

  it('a unit with a name of 13 letters goes into the cart and the order', async () => {
    expect((await call(cart.POST, 'POST', '/api/cart', { productId: CARTON })).status).toBe(200)
    expect(await rows()).toEqual([[CARTON, null, 1, 236, 'Master carton', 'Master carton']])
    expect((await call(create.POST, 'POST', '/api/orders/create', { paymentMethod: 'cod' })).status).toBe(200)
    expect(
      await db.queryOne(
        `SELECT i.buy_mode, i.buy_unit, o.total_amount::float AS total FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.user_id = $1`,
        [USER]
      )
    ).toEqual({ buy_mode: 'Master carton', buy_unit: 'Master carton', total: 236 })
  })

  it('packs called "unit" get a name of their own, with the cart lines and drafts that mean them', async () => {
    const line = (user: string, product: string, option: string | null, qty: number, price: number, unit: string, named = true) =>
      db.query(
        `INSERT INTO cart_items (user_id, product_id, variant_id, quantity, price_at_addition, buy_mode, buy_unit) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [user, product, option, qty, price, unit, named ? unit : null]
      )
    await db.query('DELETE FROM cart_items WHERE user_id = $1', [USER])
    // From the product page: the line names the pack and holds a piece's price. A quick add names none.
    await line(USER, NAMED, null, 2, 23.6, 'unit')
    await line(USER, NAMED, OPTION, 1, 283.2, 'Unit')
    await line(USER, PIECE, null, 3, 23.6, 'unit')
    await line(OTHER, NAMED, null, 2, 23.6, 'unit', false)
    const units = [{ id: PACK, unit: 'unit', factor: '10', is_base: true }, { id: 'draft-1', unit: 'unit', factor: 1 }]
    await db.query('INSERT INTO product_drafts (product_id, units) VALUES ($1, $2::jsonb)', [NAMED, JSON.stringify(units)])

    for (let run = 0; run < 2; run++) {
      await db.query(MIGRATION)
      expect(
        (await db.queryMany<any>('SELECT product_id, variant_id, unit, factor::int FROM product_units WHERE product_id = ANY($1::uuid[]) ORDER BY product_id, variant_id NULLS FIRST, factor', [PRODUCTS]))
          .map(u => [u.product_id, u.variant_id, u.unit, u.factor])
      ).toEqual([
        [CARTON, null, 'Master carton', 10],
        [NAMED, null, 'pack', 5],
        [NAMED, null, 'pack-2', 10],
        [NAMED, OPTION, 'pack', 12],
        [PIECE, null, 'unit', 1],
      ])
      expect(await rows()).toEqual([
        [NAMED, null, 2, 236, 'pack-2', 'pack-2'],
        [NAMED, OPTION, 1, 283.2, 'pack', 'pack'],
        [PIECE, null, 3, 23.6, 'unit', 'unit'],
      ])
      expect(await rows(OTHER)).toEqual([[NAMED, null, 2, 23.6, 'unit', null]])
      expect((await db.queryOne<any>('SELECT units FROM product_drafts WHERE product_id = $1', [NAMED])).units).toEqual([{ ...units[0], unit: 'pack-2' }, units[1]])
    }

    // What the cart shows is what is charged: 2 × ₹236, ₹283.20 and 3 × ₹23.60.
    const { body } = await call(cart.GET, 'GET', '/api/cart')
    expect(body.items.map((i: any) => [i.product_id, Number(i.quantity), Number(i.price_at_addition), i.unit_factor && Number(i.unit_factor)]).sort()).toEqual([
      [NAMED, 1, 283.2, 12],
      [NAMED, 2, 236, 10],
      [PIECE, 3, 23.6, null],
    ])
    expect((await call(create.POST, 'POST', '/api/orders/create', { paymentMethod: 'cod' })).status).toBe(200)
    const { total } = await db.queryOne<any>('SELECT total_amount::float AS total FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1', [USER])
    expect(total).toBe(2 * 236 + 283.2 + 3 * 23.6)
  })
})
