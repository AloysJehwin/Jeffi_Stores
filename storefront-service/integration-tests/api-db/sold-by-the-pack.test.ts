// @vitest-environment node
//
// DB-backed API test (jeffi_test tier): a product goes into the cart and into orders in the unit its page sells, the
// default one, also when the request names no unit (a card's quick add, "bought together", the wishlist, the app, a cart
// from before). One whose default is a piece, or without units, is bought by the piece as before.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeCustomerSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

vi.mock('next-intl/server', async () => (await import('../../../infra/shared/store-core/tests/helpers/next-intl')).server)
vi.mock('@/lib/email', () => ({ sendOrderConfirmationEmail: vi.fn(async () => {}), sendNewOrderNotification: vi.fn(async () => {}), sendPaymentStatusUpdate: vi.fn(async () => {}) }))
vi.mock('@/lib/shared/sms', () => ({ sendOrderConfirmedSMS: vi.fn(async () => {}) }))
vi.mock('@/lib/documents/invoice', () => ({ createDraftInvoice: vi.fn(async () => {}) }))
vi.mock('@/lib/orders/placement', async original => ({ ...(await original<object>()), afterOrderPlaced: vi.fn(async () => {}) }))
vi.mock('@/lib/email/subscription', () => ({ sendSubscriptionStartedEmail: vi.fn(async () => {}) }))
vi.mock('@/lib/payments/razorpay', async original => ({
  ...(await original<object>()),
  getRazorpayInstanceFor: async () => ({
    creds: { key_id: 'rzp_test_pack', key_secret: 's', isOwn: true },
    instance: { plans: { create: async () => ({ id: 'plan_pack' }) }, subscriptions: { create: async () => ({ id: 'sub_pack' }), cancel: async () => ({}) } },
  }),
}))
vi.mock('@/lib/shared/auto-tasks', () => ({ createAutoTask: vi.fn(async () => {}) }))
vi.mock('@/lib/catalog/site-controls', async original => {
  const real = await original<typeof import('@/lib/catalog/site-controls')>()
  return { ...real, getFeatureFlags: async () => ({ ...(await real.getFeatureFlags()), gstEnabled: gst.on, codEnabled: true }) }
})
const gst = vi.hoisted(() => ({ on: true }))

const tag = uniqueSuffix()
const uid = (n: number) => `${tag.slice(0, 8)}-${tag.slice(8, 12)}-4000-8000-0000000000${String(n).padStart(2, '0')}`
const USER = uid(1)
const BUYER = uid(2)
// All cost ₹23.60 a piece with 18% GST (₹20.00 without).
const BOXED = uid(11) // only by the box of 10
const MIXED = uid(12) // by the box, the piece is the other unit
const PLAIN = uid(13) // no units
const FIVES = uid(14) // only by the pack of 4, at least 5 packs, 5 at a time
const SHEET = uid(15) // a sheet of 2.5 m², at ₹23.60 a m²
const OPTIONS = uid(16) // by the piece, one option only by the dozen
const SINGLES = uid(17) // by the piece, the box is the other unit
const [BY_DOZEN, BY_PIECE] = [uid(21), uid(22)]
const ADDRESS = uid(31)
const PRODUCTS = [BOXED, MIXED, PLAIN, FIVES, SHEET, OPTIONS, SINGLES]

describe.skipIf(!API_DB_ENABLED)('a product sold by the pack (real DB)', () => {
  let cart: typeof import('@storefront/app/api/(public)/cart/route')
  let create: typeof import('@storefront/app/api/(public)/orders/create/route')
  let direct: typeof import('@storefront/app/api/(public)/orders/create-direct/route')
  let draft: typeof import('@storefront/app/api/(public)/orders/draft/route')
  let intents: typeof import('@storefront/app/api/(public)/checkout/intents/route')
  let intent: typeof import('@storefront/app/api/(public)/checkout/intents/[token]/route')
  let commit: typeof import('@/lib/orders/order-commit')
  let drafts: typeof import('@/lib/orders/order-draft')
  let prices: typeof import('@/lib/orders/cart-prices')
  let db: typeof import('@/lib/shared/db')
  let sid = ''
  let buyerSid = ''

  const call = async (handler: any, method: string, path: string, body?: unknown, as = sid, ctx?: unknown) => {
    const headers = as === buyerSid ? { 'x-auth-portal': 'business' } : undefined
    const res: Response = await handler((await apiRequest(method, `http://localhost${path}`, { sid: as, body, headers })) as any, ctx)
    return { status: res.status, body: await res.json() }
  }
  const add = (body: object, as = sid) => call(cart.POST, 'POST', '/api/cart', body, as)
  const rows = async (productId: string, user = USER) =>
    (
      await db.queryMany<any>(
        'SELECT quantity::float AS qty, price_at_addition::float AS price, buy_mode, buy_unit, saved_for_later FROM cart_items WHERE user_id = $1 AND product_id = $2 ORDER BY buy_mode',
        [user, productId]
      )
    ).map(r => [r.qty, r.price, r.buy_mode, r.buy_unit, ...(r.saved_for_later ? ['saved'] : [])])
  const oldLine = (productId: string, qty: number, price = 23.6, extra: { variantId?: string; saved?: boolean; user?: string } = {}) =>
    db.query(
      `INSERT INTO cart_items (user_id, product_id, variant_id, quantity, price_at_addition, buy_mode, saved_for_later) VALUES ($1, $2, $3, $4, $5, 'unit', $6)`,
      [extra.user ?? USER, productId, extra.variantId ?? null, qty, price, extra.saved ?? false]
    )
  const lastOrder = async () => {
    const order = await db.queryOne<any>('SELECT id, total_amount::float AS total FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1', [USER])
    const lines = await db.queryMany<any>(
      'SELECT product_id, quantity::float AS qty, unit_price::float AS price, total_price::float AS total, buy_mode, buy_unit FROM order_items WHERE order_id = $1',
      [order.id]
    )
    return { total: order.total, lines: lines.map(l => [l.product_id, l.qty, l.price, l.total, l.buy_mode, l.buy_unit]) }
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    cart = await import('@storefront/app/api/(public)/cart/route')
    create = await import('@storefront/app/api/(public)/orders/create/route')
    direct = await import('@storefront/app/api/(public)/orders/create-direct/route')
    draft = await import('@storefront/app/api/(public)/orders/draft/route')
    intents = await import('@storefront/app/api/(public)/checkout/intents/route')
    intent = await import('@storefront/app/api/(public)/checkout/intents/[token]/route')
    commit = await import('@/lib/orders/order-commit')
    drafts = await import('@/lib/orders/order-draft')
    prices = await import('@/lib/orders/cart-prices')
    await db.query(
      `INSERT INTO users (id, email, first_name, last_name, user_type) VALUES ($1::uuid, $3, 'Pack', 'Tester', 'customer'), ($2::uuid, $4, 'Pack', 'Buyer', 'business')`,
      [USER, BUYER, `apitest-pack-${tag}@jeffi.test`, `apitest-pack-buyer-${tag}@jeffi.test`]
    )
    // No postcode: nothing to quote shipping for.
    await db.query(
      `INSERT INTO addresses (id, user_id, full_name, phone, address_line1, city, state, postal_code) VALUES ($1, $2, 'Pack Tester', '0000000000', 'Test', 'Test', 'Tamil Nadu', '')`,
      [ADDRESS, USER]
    )
    await db.query(
      `INSERT INTO products (id, sku, name, slug, base_price, price_ex_gst, gst_percentage, has_variants, is_cod_allowed, is_active, stock_status, inventory_quantity)
       SELECT id, 'PACK-' || id, 'Pack ' || id, 'pack-' || id, 23.60, 20.00, 18, id = $2, TRUE, TRUE, 'In Stock', 1000 FROM unnest($1::uuid[]) AS id`,
      [PRODUCTS, OPTIONS]
    )
    await db.query(
      `INSERT INTO product_variants (id, product_id, variant_name, sku, price, price_ex_gst, is_active, stock_status, inventory_quantity)
       VALUES ($1::uuid, $3, 'Dozen', 'PACK-' || $1::text, 23.60, 20.00, TRUE, 'In Stock', 1000), ($2::uuid, $3, 'Single', 'PACK-' || $2::text, 23.60, 20.00, TRUE, 'In Stock', 1000)`,
      [BY_DOZEN, BY_PIECE, OPTIONS]
    )
    await db.query(
      `INSERT INTO product_units (product_id, variant_id, unit, display_label, factor, dimension, is_base, min_qty, qty_step) VALUES
         ($1, NULL, 'box', 'Box of 10', 10, 'count', TRUE, 1, 1), ($1, NULL, 'case', NULL, 100, 'count', FALSE, 1, 1),
         ($2, NULL, 'box', NULL, 10, 'count', TRUE, 1, 1), ($2, NULL, 'pc', NULL, 1, 'count', FALSE, 1, 1),
         ($3, NULL, 'pack', NULL, 4, 'count', TRUE, 5, 5), ($4, NULL, 'sheet', NULL, 2.5, 'area', TRUE, 1, 1),
         ($5, $6, 'dozen', NULL, 12, 'count', TRUE, 1, 1),
         ($7, NULL, 'pc', NULL, 1, 'count', TRUE, 1, 1), ($7, NULL, 'box', NULL, 10, 'count', FALSE, 1, 1)`,
      [BOXED, MIXED, FIVES, SHEET, OPTIONS, BY_DOZEN, SINGLES]
    )
    const auth = await import('@/lib/auth/auth-sessions')
    ;({ sid } = await makeCustomerSession(auth, USER))
    ;({ sid: buyerSid } = await auth.createSession({ principalType: 'business', principalId: BUYER, ttlSeconds: 3600 }))
  })

  beforeEach(async () => {
    gst.on = true
    await db.query('DELETE FROM cart_items WHERE user_id = ANY($1::uuid[])', [[USER, BUYER]])
    await db.query('UPDATE products SET moq = 1 WHERE id = $1', [BOXED])
  })

  afterAll(async () => {
    const users = [USER, BUYER]
    await db.query('DELETE FROM cart_items WHERE user_id = ANY($1::uuid[])', [users]).catch(() => {})
    await db.query('DELETE FROM pending_payment_intents WHERE user_id = ANY($1::uuid[])', [users]).catch(() => {})
    await db.query('DELETE FROM payments WHERE order_id IN (SELECT id FROM orders WHERE user_id = ANY($1::uuid[]))', [users]).catch(() => {})
    await db.query('DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE user_id = ANY($1::uuid[]))', [users]).catch(() => {})
    await db.query('DELETE FROM subscription_cycle_orders WHERE subscription_id IN (SELECT id FROM subscriptions WHERE user_id = ANY($1::uuid[]))', [users]).catch(() => {})
    await db.query('DELETE FROM orders WHERE user_id = ANY($1::uuid[])', [users]).catch(() => {})
    await db.query('DELETE FROM subscriptions WHERE user_id = ANY($1::uuid[])', [users]).catch(() => {})
    await db.query('DELETE FROM subscription_plans_cache WHERE product_id = ANY($1::uuid[])', [PRODUCTS]).catch(() => {})
    await db.query('DELETE FROM addresses WHERE user_id = ANY($1::uuid[])', [users]).catch(() => {})
    await db.query('DELETE FROM products WHERE id = ANY($1::uuid[])', [PRODUCTS]).catch(() => {})
    await db.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [users]).catch(() => {})
    await endPool()
  })

  it('goes into the cart as its default pack at the price of the pack, and joins the line the product page made', async () => {
    expect((await add({ productId: BOXED, quantity: 1 })).status).toBe(200)
    expect(await rows(BOXED)).toEqual([[1, 236, 'box', 'box']])
    await add({ productId: BOXED, quantity: 2, buyMode: 'box', buyUnit: 'box' })
    await add({ productId: BOXED, buyMode: 'unit', buyUnit: 'unit' })
    expect(await rows(BOXED)).toEqual([[4, 236, 'box', 'box']])

    await add({ productId: SHEET })
    expect(await rows(SHEET)).toEqual([[1, 59, 'sheet', 'sheet']])
    await add({ productId: OPTIONS, variantId: BY_DOZEN })
    expect(await rows(OPTIONS)).toEqual([[1, 283.2, 'dozen', 'dozen']])

    await db.query('DELETE FROM cart_items WHERE user_id = $1', [USER])
    gst.on = false
    await add({ productId: BOXED })
    expect(await rows(BOXED)).toEqual([[1, 200, 'box', 'box']])
  })

  it('one piece goes in where the page sells pieces or there are no units, the box also where pieces are sold beside it', async () => {
    for (const body of [{ productId: SINGLES }, { productId: PLAIN }, { productId: OPTIONS, variantId: BY_PIECE }]) await add(body)
    expect(await rows(SINGLES)).toEqual([[1, 23.6, 'unit', null]])
    expect(await rows(PLAIN)).toEqual([[1, 23.6, 'unit', null]])
    expect(await rows(OPTIONS)).toEqual([[1, 23.6, 'unit', null]])
    await add({ productId: MIXED })
    await add({ productId: MIXED, buyMode: 'pc', buyUnit: 'pc' })
    expect(await rows(MIXED)).toEqual([[1, 236, 'box', 'box'], [1, 23.6, 'pc', 'pc']])
  })

  it('a unit the product does not sell in, or two different ones, buys no box at the price of a piece', async () => {
    await add({ productId: BOXED, buyMode: 'carton', buyUnit: 'carton' })
    await add({ productId: BOXED, buyMode: 'unit', buyUnit: 'case' })
    expect(await rows(BOXED)).toEqual([[1, 236, 'box', 'box'], [1, 2360, 'case', 'case']])
    await add({ productId: MIXED, buyMode: 'pc', buyUnit: 'box' })
    expect(await rows(MIXED)).toEqual([[1, 236, 'box', 'box']])
  })

  it('a sub-option belongs to its product and brings its option', async () => {
    const SMALL = uid(23)
    await db.query(
      `INSERT INTO product_sub_variants (id, variant_id, product_id, sku, sub_variant_name, price, price_ex_gst, is_active, stock_status, inventory_quantity)
       VALUES ($1::uuid, $2, $3, 'PACK-' || $1::text, 'Small', 23.60, 20.00, TRUE, 'In Stock', 1000)`,
      [SMALL, BY_DOZEN, OPTIONS]
    )
    const line = () => db.queryMany<any>('SELECT product_id, variant_id, sub_variant_id, buy_unit, price_at_addition::float AS price FROM cart_items WHERE user_id = $1', [USER])
    const direct1 = (item: object) => call(direct.POST, 'POST', '/api/orders/create-direct', { paymentMethod: 'cod', item: { qty: 1, ...item } })
    try {
      await add({ productId: OPTIONS, subVariantId: SMALL })
      expect(await line()).toEqual([{ product_id: OPTIONS, variant_id: BY_DOZEN, sub_variant_id: SMALL, buy_unit: 'dozen', price: 283.2 }])
      expect((await direct1({ productId: OPTIONS, subVariantId: SMALL, buyMode: 'dozen', buyUnit: 'dozen' })).status).toBe(200)
      expect((await lastOrder()).total).toBe(283.2)
      // Staff see the size sold, bought at once as from the cart.
      const sold = () =>
        db.queryOne<any>(
          `SELECT i.variant_id, i.sub_variant_id, i.product_name, i.variant_name, i.product_sku
             FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.user_id = $1 ORDER BY o.created_at DESC LIMIT 1`,
          [USER]
        )
      const direct2 = await sold()
      expect(direct2).toMatchObject({ variant_id: BY_DOZEN, sub_variant_id: SMALL, product_sku: `PACK-${SMALL}` })
      expect(direct2.variant_name).toMatch(/ \/ Small$/)
      expect((await call(create.POST, 'POST', '/api/orders/create', { paymentMethod: 'cod' })).status).toBe(200)
      expect(await sold()).toEqual(direct2)

      await db.query('DELETE FROM cart_items WHERE user_id = $1', [USER])
      expect((await add({ productId: PLAIN, subVariantId: SMALL })).status).toBe(404)
      expect((await add({ productId: OPTIONS, variantId: BY_PIECE, subVariantId: SMALL })).status).toBe(404)
      expect((await direct1({ productId: PLAIN, subVariantId: SMALL })).status).toBe(400)
      expect((await direct1({ productId: OPTIONS, variantId: BY_PIECE, subVariantId: SMALL })).status).toBe(400)
      expect(await line()).toEqual([])

      // No order of a line whose option isn't one of its product, or is switched off since.
      const refused = async () => [
        (await call(create.POST, 'POST', '/api/orders/create', { paymentMethod: 'cod' })).status,
        (await call(draft.POST, 'POST', '/api/orders/draft', { addressId: ADDRESS, mode: 'cart' })).status,
      ]
      await oldLine(PLAIN, 1, 5, { variantId: BY_PIECE })
      expect(await refused()).toEqual([422, 422])
      await db.query('DELETE FROM cart_items WHERE user_id = $1', [USER])
      await add({ productId: OPTIONS, subVariantId: SMALL })
      await db.query('UPDATE product_sub_variants SET is_active = FALSE WHERE id = $1', [SMALL])
      expect(await refused()).toEqual([422, 422])
    } finally {
      await db.query('UPDATE order_items SET sub_variant_id = NULL WHERE sub_variant_id = $1', [SMALL])
      await db.query('DELETE FROM product_sub_variants WHERE id = $1', [SMALL])
    }
  })

  it('a product with options is not sold without one, nor an option with sizes without a size', async () => {
    const SMALL = uid(24)
    const everywhere = async (option: object) => {
      const item = { productId: OPTIONS, qty: 1, ...option }
      const answers = [
        await add({ productId: OPTIONS, ...option }),
        await call(intents.POST, 'POST', '/api/checkout/intents', { mode: 'buyNow', ...item }),
        await call(draft.POST, 'POST', '/api/orders/draft', { addressId: ADDRESS, mode: 'buyNow', item }),
        await call(direct.POST, 'POST', '/api/orders/create-direct', { paymentMethod: 'cod', item }),
      ]
      return answers.map(a => (a.status === 200 ? 200 : a.body.error))
    }
    const asked = Array(4).fill('Choose options')
    const linesRefused = async () => [
      (await call(create.POST, 'POST', '/api/orders/create', { paymentMethod: 'cod' })).status,
      (await call(draft.POST, 'POST', '/api/orders/draft', { addressId: ADDRESS, mode: 'cart' })).status,
    ]
    expect(await everywhere({})).toEqual(asked)
    expect(await rows(OPTIONS)).toEqual([])
    // Nor a line from before: nobody could tell what to send.
    await oldLine(OPTIONS, 1, 0)
    expect(await linesRefused()).toEqual([422, 422])
    await db.query('DELETE FROM cart_items WHERE user_id = $1', [USER])
    try {
      expect(await everywhere({ variantId: BY_PIECE })).toEqual([200, 200, 200, 200])
      await db.query(
        `INSERT INTO product_sub_variants (id, variant_id, product_id, sku, sub_variant_name, price, price_ex_gst, is_active, stock_status, inventory_quantity)
         VALUES ($1::uuid, $2, $3, 'PACK-' || $1::text, 'Small', 23.60, 20.00, TRUE, 'In Stock', 1000)`,
        [SMALL, BY_PIECE, OPTIONS]
      )
      expect(await linesRefused()).toEqual([422, 422])
      expect(await everywhere({ variantId: BY_PIECE })).toEqual(asked)
      // Without an option on sale the page sells the product itself.
      await db.query('UPDATE product_variants SET is_active = FALSE WHERE product_id = $1', [OPTIONS])
      expect(await everywhere({})).toEqual([200, 200, 200, 200])
    } finally {
      await db.query('UPDATE product_variants SET is_active = TRUE WHERE product_id = $1', [OPTIONS])
      await db.query('DELETE FROM product_sub_variants WHERE id = $1', [SMALL])
    }
  })

  it('an order from the cart charges the box and says so', async () => {
    await add({ productId: BOXED, quantity: 2 })
    expect((await call(create.POST, 'POST', '/api/orders/create', { paymentMethod: 'cod' })).status).toBe(200)
    expect(await lastOrder()).toEqual({ total: 472, lines: [[BOXED, 2, 236, 472, 'box', 'box']] })
  })

  it('buy now takes the box: in the checkout link, in a draft and in an order paid on delivery', async () => {
    const made = await call(intents.POST, 'POST', '/api/checkout/intents', { productId: BOXED, qty: 1, buyMode: 'unit', buyUnit: null })
    expect(made.status).toBe(200)
    const read = await call(intent.GET, 'GET', '/api/checkout/intents/x', undefined, sid, { params: Promise.resolve({ token: made.body.intent }) })
    expect(read.body).toMatchObject({ qty: 1, buyMode: 'box', buyUnit: 'box', price: 236 })

    const drafted = await call(draft.POST, 'POST', '/api/orders/draft', { addressId: ADDRESS, mode: 'buyNow', item: { productId: BOXED, qty: 1 } })
    expect(drafted.body).toMatchObject({ subtotal: 236 })
    expect((await drafts.verifyDraftToken(drafted.body.draftToken))?.buyNowItem).toMatchObject({ qty: 1, buyMode: 'box', buyUnit: 'box', price: 236 })

    const placed = await call(direct.POST, 'POST', '/api/orders/create-direct', { paymentMethod: 'cod', item: { productId: BOXED, qty: 1 } })
    expect(placed.status).toBe(200)
    expect(await lastOrder()).toEqual({ total: 236, lines: [[BOXED, 1, 236, 236, 'box', 'box']] })
    // The mail to the customer lists the same.
    const { sendOrderConfirmationEmail } = await import('@/lib/email')
    expect(vi.mocked(sendOrderConfirmationEmail).mock.lastCall?.[2]).toMatchObject([{ quantity: 1, unit_price: 236, buy_unit: 'box' }])
  })

  it('puts in at least the least quantity, by whole steps, when nobody named the pack', async () => {
    expect(await add({ productId: FIVES })).toMatchObject({ status: 200, body: { quantity: '5.000', added: 5, unit: { unit: 'pack', display_label: null, dimension: 'count' } } })
    expect(await rows(FIVES)).toEqual([[5, 94.4, 'pack', 'pack']])
    expect((await add({ productId: PLAIN })).body).toMatchObject({ added: 1, unit: null })
    await add({ productId: FIVES, quantity: 2 })
    expect(await rows(FIVES)).toEqual([[10, 94.4, 'pack', 'pack']])
    // The product page says the least quantity: what it asks for is refused, never raised.
    const one = await add({ productId: FIVES, quantity: 1, buyMode: 'pack', buyUnit: 'pack' })
    expect(one).toMatchObject({ status: 400, body: { error: 'Quantity must be in multiples of 5 pack.' } })
    expect(await rows(FIVES)).toEqual([[10, 94.4, 'pack', 'pack']])
    expect(await commit.resolveBuyNowItem({ productId: FIVES, qty: 1 })).toMatchObject({ item: { qty: 5, buyUnit: 'pack', price: 94.4 } })

    await db.query('DELETE FROM cart_items WHERE user_id = $1', [USER])
    await oldLine(FIVES, 7)
    await prices.refreshCartPrices(USER, true)
    expect(await rows(FIVES)).toEqual([[5, 94.4, 'pack', 'pack']])
  })

  it('buy now holds a pack that is named to its least, step and most, as the cart does', async () => {
    const everywhere = async (qty: number, item: object = { productId: FIVES, buyMode: 'pack', buyUnit: 'pack' }) => {
      const answers = [
        await add({ ...item, quantity: qty }),
        await call(intents.POST, 'POST', '/api/checkout/intents', { mode: 'buyNow', ...item, qty }),
        await call(draft.POST, 'POST', '/api/orders/draft', { addressId: ADDRESS, mode: 'buyNow', item: { ...item, qty } }),
        await call(direct.POST, 'POST', '/api/orders/create-direct', { paymentMethod: 'cod', item: { ...item, qty } }),
      ]
      await db.query('DELETE FROM cart_items WHERE user_id = $1', [USER])
      return answers.map(a => (a.status === 200 ? 200 : a.body.error))
    }
    expect(await everywhere(1)).toEqual(Array(4).fill('Minimum quantity is 5 pack.'))
    expect(await everywhere(7)).toEqual(Array(4).fill('Quantity must be in multiples of 5 pack.'))
    expect(await everywhere(5)).toEqual(Array(4).fill(200))
    expect(await everywhere(1.5, { productId: PLAIN })).toEqual(Array(4).fill('Quantity must be a whole number.'))
    await db.query('UPDATE product_units SET max_qty = 10 WHERE product_id = $1', [FIVES])
    try {
      expect((await everywhere(15)).slice(1)).toEqual(Array(3).fill('Maximum quantity is 10 pack.'))
    } finally {
      await db.query('UPDATE product_units SET max_qty = NULL WHERE product_id = $1', [FIVES])
    }
  })

  it('buy now sells the unit it names, or the one the page sells', async () => {
    const bought = (productId: string, unit?: string) =>
      commit.resolveBuyNowItem({ productId, qty: 2, gstEnabled: true, ...(unit && { buyMode: unit, buyUnit: unit }) })
    expect(await bought(MIXED)).toMatchObject({ ok: true, item: { qty: 2, buyMode: 'box', buyUnit: 'box', price: 236 } })
    expect(await bought(MIXED, 'pc')).toMatchObject({ item: { qty: 2, buyMode: 'pc', buyUnit: 'pc', price: 23.6 } })
    expect(await bought(SINGLES)).toMatchObject({ item: { qty: 2, buyMode: 'unit', buyUnit: null, price: 23.6 } })
    expect(await bought(SINGLES, 'box')).toMatchObject({ item: { qty: 2, buyMode: 'box', buyUnit: 'box', price: 236 } })
  })

  it('a line from before is shown as boxes without touching it, and is one when a checkout starts', async () => {
    await oldLine(BOXED, 3)
    await oldLine(OPTIONS, 1, 25, { variantId: BY_DOZEN })
    await oldLine(SINGLES, 2)
    const { body } = await call(cart.GET, 'GET', '/api/cart')
    const line = (id: string) => body.items.find((i: any) => i.product_id === id)
    expect(line(BOXED)).toMatchObject({ quantity: 1, price_at_addition: 236, buy_mode: 'box', buy_unit: 'box', cart_item_unit: { unit: 'box', display_label: 'Box of 10' } })
    expect(Number(line(BOXED).unit_factor)).toBe(10)
    // An option keeps the price it was saved at, for each piece of the dozen.
    expect(line(OPTIONS)).toMatchObject({ price_at_addition: 300, buy_mode: 'dozen' })
    expect(line(SINGLES)).toMatchObject({ buy_mode: 'unit', buy_unit: null })
    expect(await rows(BOXED)).toEqual([[3, 23.6, 'unit', null]])

    expect((await call(intents.POST, 'POST', '/api/checkout/intents', { mode: 'cart' })).status).toBe(200)
    expect(await rows(BOXED)).toEqual([[1, 236, 'box', 'box']])
    // Paid online: the cart the payment is confirmed with is still the one it started from.
    const drafted = await call(draft.POST, 'POST', '/api/orders/draft', { addressId: ADDRESS, mode: 'cart' })
    expect(drafted.body).toMatchObject({ subtotal: 236 + 300 + 47.2 })
    const started = await drafts.verifyDraftToken(drafted.body.draftToken)
    await call(cart.GET, 'GET', '/api/cart')
    expect(started?.cartHash).toBe(drafts.hashCartItems(commit.cartItemsForHash(await commit.loadActiveCart(USER))))

    expect((await call(create.POST, 'POST', '/api/orders/create', { paymentMethod: 'cod' })).status).toBe(200)
    const { total, lines } = await lastOrder()
    expect(total).toBe(236 + 300 + 47.2)
    expect(lines.sort()).toEqual([[BOXED, 1, 236, 236, 'box', 'box'], [SINGLES, 2, 23.6, 47.2, 'unit', null], [OPTIONS, 1, 300, 300, 'dozen', 'dozen']].sort())
  })

  it('pieces from before are as many boxes as hold them, the same shown and saved', async () => {
    const shown = async (saved = '') => {
      const { body } = await call(cart.GET, 'GET', `/api/cart${saved}`)
      return body.items.map((i: any) => [Number(i.quantity), Number(i.price_at_addition), i.buy_unit]).sort()
    }
    const both = async () => {
      const before = await shown()
      await prices.refreshCartPrices(USER, true)
      return [before, await rows(BOXED)]
    }
    const none = () => db.query('DELETE FROM cart_items WHERE user_id = $1', [USER])
    // Ten pieces are one box for the same sum.
    for (const [pieces, boxes] of [[10, 1], [11, 2], [1, 1]]) {
      await none()
      await oldLine(BOXED, pieces)
      expect(await both()).toEqual([[[boxes, 236, 'box']], [[boxes, 236, 'box', 'box']]])
    }

    // Beside boxes they join them, and never pass the most that can be bought.
    await none()
    await add({ productId: BOXED, quantity: 2 })
    await oldLine(BOXED, 3)
    expect(await both()).toEqual([[[1, 236, 'box'], [2, 236, 'box']], [[3, 236, 'box', 'box']]])
    await db.query(`UPDATE product_units SET max_qty = 4 WHERE product_id = $1 AND unit = 'box'`, [BOXED])
    try {
      await oldLine(BOXED, 50)
      expect(await both()).toEqual([[[1, 236, 'box'], [3, 236, 'box']], [[4, 236, 'box', 'box']]])
      await oldLine(BOXED, 3)
      expect(await both()).toEqual([[[4, 236, 'box']], [[4, 236, 'box', 'box']]])

      // A changed quantity counts the boxes shown, and saves them as boxes.
      await none()
      await oldLine(BOXED, 3)
      const { id } = await db.queryOne<any>('SELECT id FROM cart_items WHERE user_id = $1', [USER])
      const change = (quantity: number) => call(cart.PATCH, 'PATCH', '/api/cart', { cartItemId: id, quantity })
      expect((await change(5)).body.code).toBe('UNIT_MAX_EXCEEDED')
      expect((await change(2)).status).toBe(200)
      expect(await rows(BOXED)).toEqual([[2, 236, 'box', 'box']])
    } finally {
      await db.query('UPDATE product_units SET max_qty = NULL WHERE product_id = $1', [BOXED])
    }
  })

  // On the day of the release: what a page opened before it shows is never charged as something else.
  it('a checkout opened while the line was a piece is told so once, and orders nothing it did not show', async () => {
    const orders = async () => (await db.queryOne<any>('SELECT COUNT(*)::int AS n FROM orders WHERE user_id = $1', [USER])).n
    const before = await orders()
    const told = { status: 409, body: { error: 'Cart changed since checkout was started. Please review and try again.', code: 'CART_CHANGED' } }
    await oldLine(BOXED, 1)
    await oldLine(SINGLES, 1)
    expect(await call(create.POST, 'POST', '/api/orders/create', { paymentMethod: 'cod' })).toEqual(told)
    expect(await orders()).toBe(before)
    const { body } = await call(cart.GET, 'GET', '/api/cart')
    expect(body.items.map((i: any) => [i.product_id, Number(i.quantity), Number(i.price_at_addition)]).sort()).toEqual([[BOXED, 1, 236], [SINGLES, 1, 23.6]].sort())
    expect((await call(create.POST, 'POST', '/api/orders/create', { paymentMethod: 'cod' })).status).toBe(200)
    expect((await lastOrder()).total).toBe(259.6)

    await oldLine(BOXED, 1)
    const pay = () => call(draft.POST, 'POST', '/api/orders/draft', { addressId: ADDRESS, mode: 'cart' })
    expect(await pay()).toEqual(told)
    expect((await pay()).body).toMatchObject({ subtotal: 236 })
  })

  it('a buy-now page that showed the price of a piece starts again', async () => {
    const { signIntent } = await import('@/lib/orders/checkout-intent')
    const old = (productId: string) => signIntent({ mode: 'buyNow', productId, variantId: null, subVariantId: null, qty: 1, buyMode: 'unit', buyUnit: null })
    const read = (token: string) => call(intent.GET, 'GET', '/api/checkout/intents/x', undefined, sid, { params: Promise.resolve({ token }) })
    const boxed = await old(BOXED)
    expect((await read(boxed)).status).toBe(400)
    expect(await call(draft.POST, 'POST', '/api/orders/draft', { addressId: ADDRESS, mode: 'buyNow', intent: boxed })).toMatchObject({ status: 409, body: { code: 'CART_CHANGED' } })
    expect(await call(direct.POST, 'POST', '/api/orders/create-direct', { paymentMethod: 'cod', intent: boxed })).toMatchObject({ status: 409, body: { code: 'CART_CHANGED' } })
    // A designed site's checkout sends the line it shows.
    const item = { productId: BOXED, qty: 1, buyMode: 'unit', buyUnit: null }
    expect(await call(direct.POST, 'POST', '/api/orders/create-direct', { paymentMethod: 'cod', item })).toMatchObject({ status: 409, body: { code: 'CART_CHANGED' } })

    const single = await old(SINGLES)
    expect((await read(single)).body).toMatchObject({ qty: 1, buyMode: 'unit', price: 23.6 })
    expect((await call(direct.POST, 'POST', '/api/orders/create-direct', { paymentMethod: 'cod', intent: single })).status).toBe(200)
    expect((await lastOrder()).total).toBe(23.6)
  })

  it('a payment that was open becomes the order it showed, also after a look at the cart, and takes one piece for the price of one', async () => {
    const { commitDraftFromCapture } = await import('@/lib/payments/capture')
    const opened = async (ref: string, draftOf: object) => {
      const token = await drafts.signDraftToken({
        userId: USER, addressId: ADDRESS, couponId: null, shippingAmount: 0, codFeeAmount: 0, cartHash: null, cartItemIds: null, buyNowItem: null,
        notes: null, paymentMethod: 'razorpay', businessDiscountAmount: 0, mode: 'cart', ...draftOf,
      })
      await db.query('INSERT INTO pending_payment_intents (razorpay_order_id, draft_token, user_id, amount_paise) VALUES ($1, $2, $3, 2360)', [ref + tag, token, USER])
      return () => commitDraftFromCapture(ref + tag, { id: `pay_${ref}${tag}`, amount: 2360, currency: 'INR', status: 'captured' }, null)
    }
    await oldLine(BOXED, 1)
    const paid = await opened('cart_', { cartHash: drafts.hashCartItems(commit.cartItemsForHash(await commit.loadActiveCart(USER))) })
    const booked = () =>
      db.queryOne<any>(
        `SELECT sold_unit, sold_unit_factor::float AS factor, base_quantity::float AS pieces FROM order_items
          WHERE order_id = (SELECT id FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1)`,
        [USER]
      )
    await call(cart.GET, 'GET', '/api/cart')
    expect(await paid()).toMatchObject({ status: 'committed', order: { total_amount: '23.60' } })
    expect(await booked()).toEqual({ sold_unit: null, factor: 1, pieces: 1 })

    const bought = await opened('now_', { mode: 'buyNow', buyNowItem: { productId: BOXED, variantId: null, subVariantId: null, qty: 1, buyMode: 'unit', buyUnit: null, price: 23.6 } })
    expect(await bought()).toMatchObject({ status: 'committed', order: { total_amount: '23.60' } })
    expect(await booked()).toEqual({ sold_unit: null, factor: 1, pieces: 1 })
  })

  it('a new subscription is by the pack, in what it says, charges and takes from stock; one from before goes on by the piece', async () => {
    const quote = await import('@storefront/app/api/(public)/subscriptions/quote/route')
    const start = await import('@storefront/app/api/(public)/subscriptions/route')
    const { commitCycle } = await import('@/lib/subscriptions/cycle')
    const { resolveLineUnit } = await import('@/lib/orders/inventory-deduct')
    await db.query(
      `UPDATE products SET is_subscription = TRUE, subscription_intervals = '{monthly,yearly}', subscription_prices = '{"yearly": 20}' WHERE id = ANY($1::uuid[])`,
      [[BOXED, FIVES, PLAIN]]
    )
    const asked = async (productId: string, quantity: number, interval = 'monthly') => {
      const { status, body } = await call(quote.POST, 'POST', '/api/subscriptions/quote', { productId, interval, quantity })
      return status === 200 ? [body.pack?.unit ?? null, body.quantity, body.unitPrice, body.oneTimePrice, body.amount] : body
    }
    expect(await asked(BOXED, 2)).toEqual(['box', 2, 236, 236, 472])
    expect(await asked(BOXED, 1, 'yearly')).toEqual(['box', 1, 200, 236, 200])
    expect(await asked(FIVES, 1)).toEqual(['pack', 5, 94.4, 94.4, 472])
    expect(await asked(PLAIN, 2)).toEqual([null, 2, 23.6, 23.6, 47.2])

    // A page that was open since before shows the price of a piece and names no pack.
    const agreed = { productId: BOXED, interval: 'monthly', quantity: 1, addressId: ADDRESS, consent: true }
    expect(await call(start.POST, 'POST', '/api/subscriptions', agreed)).toMatchObject({ status: 409, body: { error: expect.stringMatching(/^Cart changed/) } })
    expect(await call(start.POST, 'POST', '/api/subscriptions', { ...agreed, buyUnit: 'box' })).toMatchObject({ status: 200, body: { amount: 236 } })
    const begun = await db.queryOne<any>('SELECT id, quantity::float AS qty, unit_price_paise::int AS paise, buy_unit, unit_factor::float AS factor FROM subscriptions WHERE user_id = $1', [USER])
    expect(begun).toMatchObject({ qty: 1, paise: 23600, buy_unit: 'box', factor: 10 })

    const delivered = async (paymentId: string, amountPaise: number) => {
      const { orderId } = await commitCycle({ subscriptionId: begun.id, paymentId: `${paymentId}_${tag}`, amountPaise })
      const line = await db.queryOne<any>('SELECT * FROM order_items WHERE order_id = $1', [orderId])
      const { baseQty } = await resolveLineUnit(db, line)
      return [Number(line.quantity), Number(line.unit_price), line.buy_unit, line.sold_unit, baseQty]
    }
    expect(await delivered('pay_box', 23600)).toEqual([1, 236, 'box', 'box', 10])
    // The order mails read the pack off the kept lines, also off one that names only its unit.
    const { linesWithPacks, packOf } = await import('@/lib/orders/pack-text')
    const mailed = async () => {
      const { id } = (await db.queryOne<any>('SELECT id FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1', [USER]))!
      return (await linesWithPacks(id, [])).map(l => [Number(packOf(l).quantity), packOf(l).unit, Number(packOf(l).factor)])
    }
    expect(await mailed()).toEqual([[1, 'box', 10]])
    await db.query(`UPDATE order_items SET sold_unit = NULL, sold_unit_factor = NULL WHERE order_id = (SELECT id FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1)`, [USER])
    expect(await mailed()).toEqual([[1, 'box', 10]])
    await db.query('UPDATE subscriptions SET buy_unit = NULL, unit_factor = NULL, unit_price_paise = 2360, quantity = 2 WHERE id = $1', [begun.id])
    expect(await delivered('pay_piece', 4720)).toEqual([2, 23.6, null, null, 2])
  })

  it('a line from before joins the box beside it, and leaves the boxes saved for later as they are', async () => {
    await oldLine(BOXED, 1)
    await add({ productId: BOXED })
    expect(await rows(BOXED)).toEqual([[2, 236, 'box', 'box']])

    const savedShown = async () =>
      (await call(cart.GET, 'GET', '/api/cart?saved=1')).body.items.map((i: any) => [Number(i.quantity), Number(i.price_at_addition), i.buy_unit])
    await db.query('UPDATE cart_items SET quantity = 7, saved_for_later = TRUE, saved_at = NOW() WHERE user_id = $1', [USER])
    await oldLine(BOXED, 13)
    for (let i = 0; i < 2; i++) await prices.refreshCartPrices(USER, true)
    expect(await rows(BOXED)).toEqual([[2, 236, 'box', 'box'], [70, 23.6, 'unit', null, 'saved']])
    expect(await savedShown()).toEqual([[7, 236, 'box']])
    // Back in the cart both are one line.
    const { id } = await db.queryOne<any>('SELECT id FROM cart_items WHERE user_id = $1 AND saved_for_later', [USER])
    expect((await call(cart.PATCH, 'PATCH', '/api/cart', { cartItemId: id, savedForLater: false })).status).toBe(200)
    await prices.refreshCartPrices(USER, true)
    expect(await rows(BOXED)).toEqual([[9, 236, 'box', 'box']])

    // Saved for later itself: shown as a box, saved as one once it is back in the cart.
    await db.query('DELETE FROM cart_items WHERE user_id = $1', [USER])
    await oldLine(BOXED, 1, 23.6, { saved: true })
    await prices.refreshCartPrices(USER, true)
    expect(await rows(BOXED)).toEqual([[1, 23.6, 'unit', null, 'saved']])
    expect(await savedShown()).toEqual([[1, 236, 'box']])
  })

  it("counts a line from before in pieces against a business buyer's minimum", async () => {
    await db.query('UPDATE products SET moq = 20 WHERE id = $1', [BOXED])
    await oldLine(BOXED, 20, 23.6, { user: BUYER })
    expect((await call(intents.POST, 'POST', '/api/checkout/intents', { mode: 'cart' }, buyerSid)).status).toBe(200)
    const id = (await db.queryOne<any>('SELECT id FROM cart_items WHERE user_id = $1', [BUYER])).id
    expect((await call(cart.PATCH, 'PATCH', '/api/cart', { cartItemId: id, quantity: 3 }, buyerSid)).status).toBe(200)
    expect((await call(cart.PATCH, 'PATCH', '/api/cart', { cartItemId: id, quantity: 1 }, buyerSid)).body.code).toBe('BELOW_MOQ')
  })
})
