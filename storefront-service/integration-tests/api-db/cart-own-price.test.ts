// @vitest-environment node
//
// DB-backed API test (jeffi_test tier): what a product without options costs from the cart to the order row.
// It is the GST-inclusive price its page shows, with the GST taken out of it, also for a cart saved without GST.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeCustomerSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

vi.mock('@/lib/email', () => ({ sendOrderConfirmationEmail: vi.fn(async () => {}), sendNewOrderNotification: vi.fn(async () => {}) }))
vi.mock('@/lib/shared/sms', () => ({ sendOrderConfirmedSMS: vi.fn(async () => {}) }))
vi.mock('@/lib/documents/invoice', () => ({ createDraftInvoice: vi.fn(async () => {}) }))
vi.mock('@/lib/orders/placement', async original => ({ ...(await original<object>()), afterOrderPlaced: vi.fn(async () => {}) }))
vi.mock('@/lib/shared/auto-tasks', () => ({ createAutoTask: vi.fn(async () => {}) }))
vi.mock('@/lib/catalog/site-controls', async original => {
  const real = await original<typeof import('@/lib/catalog/site-controls')>()
  return { ...real, getFeatureFlags: async () => ({ ...(await real.getFeatureFlags()), gstEnabled: gst.on, codEnabled: true }) }
})
const gst = vi.hoisted(() => ({ on: true }))

const tag = uniqueSuffix()
const uid = (n: number) => `${tag.slice(0, 8)}-${tag.slice(8, 12)}-4000-8000-00000000000${n}`
const USER = uid(1)
const HAMMER = uid(2)
const ZERO_RATED = uid(3)
const NO_INCLUSIVE = uid(4)
const WITH_OPTIONS = uid(5)
const OPTION = uid(6)
const ADDRESS = uid(7)

describe.skipIf(!API_DB_ENABLED)('price of a product without options (real DB)', () => {
  let cart: typeof import('@storefront/app/api/(public)/cart/route')
  let draft: typeof import('@storefront/app/api/(public)/orders/draft/route')
  let create: typeof import('@storefront/app/api/(public)/orders/create/route')
  let commit: typeof import('@/lib/orders/order-commit')
  let orderDraft: typeof import('@/lib/orders/order-draft')
  let db: typeof import('@/lib/shared/db')
  let sid = ''

  const call = async (handler: any, method: string, path: string, body?: unknown) => {
    const res: Response = await handler((await apiRequest(method, `http://localhost${path}`, { sid, body })) as any)
    return { status: res.status, body: await res.json() }
  }
  const saved = async (productId: string) =>
    Number((await db.queryOne<{ p: string }>('SELECT price_at_addition AS p FROM cart_items WHERE user_id = $1 AND product_id = $2', [USER, productId]))?.p)
  const putOldLine = (productId: string, price: number, variantId: string | null = null, qty = 1) =>
    db.query(`INSERT INTO cart_items (user_id, product_id, variant_id, quantity, price_at_addition, buy_mode) VALUES ($1, $2, $3, $4, $5, 'unit')`, [USER, productId, variantId, qty, price])

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    cart = await import('@storefront/app/api/(public)/cart/route')
    draft = await import('@storefront/app/api/(public)/orders/draft/route')
    create = await import('@storefront/app/api/(public)/orders/create/route')
    commit = await import('@/lib/orders/order-commit')
    orderDraft = await import('@/lib/orders/order-draft')
    await db.query(`INSERT INTO users (id, email, first_name, last_name, user_type) VALUES ($1, $2, 'Price', 'Tester', 'customer')`, [USER, `apitest-price-${tag}@jeffi.test`])
    await db.query(
      `INSERT INTO products (id, sku, name, slug, base_price, price_ex_gst, gst_percentage, has_variants, is_cod_allowed, is_active, stock_status, inventory_quantity)
       SELECT v.id::uuid, 'OWN-' || v.id, v.name, 'own-' || v.id, v.base, v.ex, v.rate, v.opt, TRUE, TRUE, 'In Stock', 100
         FROM (VALUES ($1, 'Hammer', 313050.00, 265296.61, 18, FALSE), ($2, 'Zero rated', 50.00, 50.00, 0, FALSE),
                      ($3, 'No inclusive price', 0.00, 100.00, 18, FALSE), ($4, 'With options', 236.00, 200.00, 18, TRUE))
              AS v(id, name, base, ex, rate, opt)`,
      [HAMMER, ZERO_RATED, NO_INCLUSIVE, WITH_OPTIONS]
    )
    await db.query(
      `INSERT INTO product_variants (id, product_id, variant_name, sku, price, price_ex_gst, is_active, stock_status, inventory_quantity)
       VALUES ($1, $2, 'Large', $3, 236.00, 200.00, TRUE, 'In Stock', 100)`,
      [OPTION, WITH_OPTIONS, `OWN-${OPTION}`]
    )
    await db.query(`INSERT INTO product_units (product_id, unit, factor) VALUES ($1, 'pc', 1), ($1, 'box', 10)`, [HAMMER])
    await db.query(
      `INSERT INTO addresses (id, user_id, full_name, phone, address_line1, city, state, postal_code) VALUES ($1, $2, 'Price Tester', '0000000000', 'Test', 'Test', 'Tamil Nadu', '')`,
      [ADDRESS, USER]
    )
    ;({ sid } = await makeCustomerSession(await import('@/lib/auth/auth-sessions'), USER))
  })

  beforeEach(async () => {
    gst.on = true
    await db.query('DELETE FROM cart_items WHERE user_id = $1', [USER])
  })

  afterAll(async () => {
    const products = [HAMMER, ZERO_RATED, NO_INCLUSIVE, WITH_OPTIONS]
    await db.query('DELETE FROM cart_items WHERE user_id = $1', [USER]).catch(() => {})
    await db.query('DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE user_id = $1)', [USER]).catch(() => {})
    await db.query('DELETE FROM orders WHERE user_id = $1', [USER]).catch(() => {})
    await db.query('DELETE FROM addresses WHERE user_id = $1', [USER]).catch(() => {})
    await db.query('DELETE FROM products WHERE id = ANY($1::uuid[])', [products]).catch(() => {})
    await db.query('DELETE FROM users WHERE id = $1', [USER]).catch(() => {})
    await endPool()
  })

  it('saves the price shown on the page, per unit bought, and the ex-GST one for a store with GST off', async () => {
    for (const body of [{ productId: HAMMER }, { productId: ZERO_RATED }, { productId: NO_INCLUSIVE }, { productId: WITH_OPTIONS, variantId: OPTION }]) {
      expect((await call(cart.POST, 'POST', '/api/cart', body)).status).toBe(200)
    }
    expect(await saved(HAMMER)).toBe(313050)
    expect(await saved(ZERO_RATED)).toBe(50)
    expect(await saved(NO_INCLUSIVE)).toBe(118)
    expect(await saved(WITH_OPTIONS)).toBe(236)

    await db.query('DELETE FROM cart_items WHERE user_id = $1', [USER])
    await call(cart.POST, 'POST', '/api/cart', { productId: HAMMER, buyMode: 'box', buyUnit: 'box' })
    expect(await saved(HAMMER)).toBe(3130500)

    await db.query('DELETE FROM cart_items WHERE user_id = $1', [USER])
    gst.on = false
    await call(cart.POST, 'POST', '/api/cart', { productId: HAMMER })
    expect(await saved(HAMMER)).toBe(265296.61)
  })

  it('adding to a cart saved without GST brings the line to the price shown; an option keeps its saved price', async () => {
    await putOldLine(HAMMER, 265296.61)
    await putOldLine(WITH_OPTIONS, 220, OPTION)
    await call(cart.POST, 'POST', '/api/cart', { productId: HAMMER })
    await call(cart.POST, 'POST', '/api/cart', { productId: WITH_OPTIONS, variantId: OPTION })
    expect(await saved(HAMMER)).toBe(313050)
    expect(await saved(WITH_OPTIONS)).toBe(220)
  })

  it('shows an old cart at the new price without touching the row, so a payment in progress still matches', async () => {
    await putOldLine(HAMMER, 265296.61)
    await putOldLine(WITH_OPTIONS, 220, OPTION)
    const hash = async () => orderDraft.hashCartItems(commit.cartItemsForHash(await commit.loadActiveCart(USER)))
    const before = await hash()
    const { body } = await call(cart.GET, 'GET', '/api/cart')
    const price = Object.fromEntries(body.items.map((i: any) => [i.product_id, Number(i.price_at_addition)]))
    expect(price).toEqual({ [HAMMER]: 313050, [WITH_OPTIONS]: 220 })
    expect(await saved(HAMMER)).toBe(265296.61)
    expect(await hash()).toBe(before)
  })

  it('prices an old cart at the page price when a payment starts, and the cart still matches that draft', async () => {
    await putOldLine(HAMMER, 265296.61, null, 2)
    const { status, body } = await call(draft.POST, 'POST', '/api/orders/draft', { addressId: ADDRESS, mode: 'cart' })
    expect(status).toBe(200)
    expect(body).toMatchObject({ subtotal: 626100, total: 626100 })
    const lines = await commit.loadActiveCart(USER)
    expect((await orderDraft.verifyDraftToken(body.draftToken))?.cartHash).toBe(orderDraft.hashCartItems(commit.cartItemsForHash(lines)))
    expect(commit.cartSubtotal(lines, true)).toBe(626100)
  })

  it('an order from an old cart charges the page price once, with the GST taken out of it', async () => {
    await putOldLine(HAMMER, 265296.61)
    const { status } = await call(create.POST, 'POST', '/api/orders/create', { paymentMethod: 'cod' })
    expect(status).toBe(200)
    const order = await db.queryOne<any>('SELECT subtotal, total_amount, tax_amount, taxable_amount FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1', [USER])
    const item = await db.queryOne<any>(
      'SELECT unit_price, total_price, tax_amount, taxable_amount FROM order_items WHERE order_id = (SELECT id FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1)',
      [USER]
    )
    expect([order.subtotal, order.total_amount, item.unit_price, item.total_price].map(Number)).toEqual([313050, 313050, 313050, 313050])
    expect([order.taxable_amount, order.tax_amount, item.taxable_amount, item.tax_amount].map(Number)).toEqual([265296.61, 47753.39, 265296.61, 47753.39])
  })

  it('with GST off, three boxes of 10 cost the same in the cart answer and in the saved order', async () => {
    gst.on = false
    expect((await call(cart.POST, 'POST', '/api/cart', { productId: HAMMER, buyMode: 'box', buyUnit: 'box', quantity: 3 })).status).toBe(200)
    const { body } = await call(cart.GET, 'GET', '/api/cart')
    const line = body.items.find((i: any) => i.product_id === HAMMER)
    expect(Number(line.unit_factor)).toBe(10)
    expect(Number(line.price_at_addition)).toBe(2652966.1)
    // What the cart and the checkout screens show: the ex-GST price times the box, three times.
    const shown = commit.cartLineTotal(line, false)
    expect(shown).toBe(2652966.1 * 3)

    expect((await call(create.POST, 'POST', '/api/orders/create', { paymentMethod: 'cod' })).status).toBe(200)
    const order = await db.queryOne<any>('SELECT subtotal, total_amount, tax_amount FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1', [USER])
    const item = await db.queryOne<any>(
      'SELECT unit_price, total_price, tax_amount FROM order_items WHERE order_id = (SELECT id FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1)',
      [USER]
    )
    expect(Number(item.unit_price)).toBe(Number(line.price_at_addition))
    expect([order.subtotal, order.total_amount, item.total_price].map(Number)).toEqual([7958898.3, 7958898.3, 7958898.3])
    expect(Number(shown.toFixed(2))).toBe(Number(order.total_amount))
    expect([order.tax_amount, item.tax_amount].map(Number)).toEqual([0, 0])
  })

  it('buy now charges the same price', async () => {
    const price = async (productId: string, variantId: string | null = null) => {
      const r = await commit.resolveBuyNowItem({ productId, variantId, qty: 1, gstEnabled: true })
      return r.ok ? r.item.price : r.error
    }
    expect(await price(HAMMER)).toBe(313050)
    expect(await price(NO_INCLUSIVE)).toBe(118)
    expect(await price(WITH_OPTIONS, OPTION)).toBe(236)
  })
})
