// @vitest-environment node
//
// DB-backed (jeffi_test): the mails, posts and chat messages of a store say what the shop asks. "From …" where a product's options
// cost differently, a whole pack's price where only packs are sold, and for a cart line the price of the unit that lies in the cart.
// Each case runs in a transaction that is rolled back; no mail leaves.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

const tx = vi.hoisted(() => ({ client: null as PoolClient | null, mails: [] as Array<{ to: string; html: string; text?: string }> }))
vi.mock('@/lib/shared/db', async importOriginal => {
  const real = await importOriginal<typeof import('@/lib/shared/db')>()
  const run = async (sql: string, params?: unknown[]) => tx.client!.query(sql, params)
  // A sweep's own read-only transaction becomes a savepoint of the case's.
  const own = {
    query: (sql: string, params?: unknown[]) =>
      run(/^BEGIN/.test(sql) ? 'SAVEPOINT sweep' : /^ROLLBACK/.test(sql) ? 'ROLLBACK TO SAVEPOINT sweep' : sql, params),
    release: () => {},
  }
  return {
    ...real,
    query: (sql: string, params?: unknown[]) => (tx.client ? run(sql, params) : real.query(sql, params)),
    queryOne: async (sql: string, params?: unknown[]) => (tx.client ? ((await run(sql, params)).rows[0] ?? null) : real.queryOne(sql, params)),
    queryMany: async (sql: string, params?: unknown[]) => (tx.client ? (await run(sql, params)).rows : real.queryMany(sql, params)),
    getClient: async () => (tx.client ? own : real.getClient()),
  }
})
vi.mock('@/lib/shared/mail-audit', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/shared/mail-audit')>()),
  sendAuditedMail: async (mail: { to: string; html: string }) => {
    tx.mails.push(mail)
    return { messageId: 'kept-here' }
  },
}))

vi.mock('@/lib/tenant-registry/shared', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/tenant-registry/shared')>()),
  controlPlanePool: () => ({ query: (sql: string, params?: unknown[]) => tx.client!.query(sql, params) }),
}))

describe.skipIf(!API_DB_ENABLED)('the prices in the mails a store sends (real DB)', () => {
  let c: PoolClient
  let user = ''
  let category = ''
  let ids: Record<string, string> = {}
  const tag = uniqueSuffix()
  const email = `apitest-mail-price-${tag}@jeffi.test`
  const sql = async (text: string, params?: unknown[]) => (await c.query(text, params)).rows
  const id = async (text: string, params: unknown[]) => (await sql(`${text} RETURNING id`, params))[0].id as string

  const product = (name: string, price: number, options = false) =>
    id(`INSERT INTO products (name, slug, sku, base_price, has_variants, category_id, is_active, stock_status) VALUES ($1, $1, $1, $2, $3, $4, true, 'In Stock')`, [
      `${name}-${tag}`, price, options, category,
    ])
  const option = (of: string, name: string, price: number) =>
    id(`INSERT INTO product_variants (product_id, sku, variant_name, price, is_active, stock_status) VALUES ($1, $2, $2, $3, true, 'In Stock')`, [ids[of], `${name}-${tag}`, price])
  const subOption = (of: string, variant: string, name: string, price: number) =>
    id(`INSERT INTO product_sub_variants (product_id, variant_id, sku, sub_variant_name, price) VALUES ($1, $2, $3, $3, $4)`, [ids[of], variant, `${name}-${tag}`, price])
  const inCart = (of: string, quantity: number, each: number, unit = 'unit', variant: string | null = null, subVariant: string | null = null) =>
    sql(
      `INSERT INTO cart_items (user_id, product_id, variant_id, sub_variant_id, quantity, price_at_addition, buy_mode, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW() - INTERVAL '1 day')`,
      [user, ids[of], variant, subVariant, quantity, each, unit]
    )

  /** The mails that `send` sends, as what each says of every product in it: [quantity, price]. */
  const said = async (kind: string, send: (campaign: any) => Promise<unknown>) => {
    const campaign = (
      await sql(
        `INSERT INTO campaigns (kind, name, subject_template, body_template) VALUES ($1, $1, 'Hello', '{itemsHtml}')
         ON CONFLICT (kind) DO UPDATE SET enabled = true, body_template = '{itemsHtml}', template_mode = 'richtext', email_template_slug = NULL,
           coupon_id = NULL, discount_percent = 0, parameters = '{}' RETURNING *`,
        [kind]
      )
    )[0]
    await sql('DELETE FROM email_campaigns_sent WHERE user_id = $1', [user])
    tx.mails.length = 0
    await send(campaign)
    const rows = tx.mails.flatMap(mail => [...mail.html.matchAll(/font-size:15px;">([^<]+)<\/(?:a|span)>([\s\S]*?)<\/tr>/g)])
    return Object.fromEntries(
      rows.map(([, name, rest]) => [name.replace(`-${tag}`, ''), [rest.match(/Qty: ([^<]+)</)?.[1] ?? null, rest.match(/white-space:nowrap;">([\s\S]*?)<\/td>/)?.[1]]])
    )
  }

  beforeAll(() => requireTestDb())
  beforeEach(async () => {
    const db = await import('@/lib/shared/db')
    c = await db.getClient()
    await c.query('BEGIN')
    tx.client = c
    user = await id(`INSERT INTO users (email, first_name, last_name) VALUES ($1, 'Price', 'Tester')`, [email])
    category = await id(`INSERT INTO categories (name, slug) VALUES ($1, $1)`, [`mail-${tag}`])
    ids = {}
    ids.mug = await product('mug', 0, true)
    ids.red = await option('mug', 'red', 120)
    await option('mug', 'blue', 100)
    // Both its own price and its option's are from before it was sold by the size.
    ids.tea = await product('tea', 999, true)
    ids.loose = await option('tea', 'loose', 40)
    ids.half = await subOption('tea', ids.loose, 'half', 75)
    await subOption('tea', ids.loose, 'quarter', 60)
    ids.pin = await product('pin', 999, true)
    for (const name of ['round', 'square']) await option('pin', name, 30)
    ids.nails = await product('nails', 23.6)
    await sql(`INSERT INTO product_units (product_id, unit, factor, dimension, is_base, min_qty, qty_step) VALUES ($1, 'box', 10, 'count', true, 1, 1)`, [ids.nails])
    ids.cup = await product('cup', 25)
    // The price history starts with the finished products, not with the steps of making them.
    const all = [Object.values(ids)]
    await sql('DELETE FROM product_price_history WHERE product_id = ANY($1::uuid[])', all)
    await sql('SELECT record_product_prices(id) FROM products WHERE id = ANY($1::uuid[])', all)
  })
  afterEach(async () => {
    tx.client = null
    await c.query('ROLLBACK')
    c.release()
  })
  afterAll(endPool)

  const OFFERED = { mug: [null, 'From ₹100'], tea: [null, 'From ₹60'], pin: [null, '₹30'], nails: [null, '₹236 / box'], cup: [null, '₹25'] }
  const goods = () => (['mug', 'tea', 'pin', 'nails', 'cup'] as const).map(name => [name, ids[name]] as const)

  it('the mails that suggest a product', async () => {
    const { viewedProduct } = await import('@/lib/campaigns/scenarios/viewed-product')
    const { viewedCategory } = await import('@/lib/campaigns/scenarios/viewed-category')
    const { replenishment } = await import('@/lib/campaigns/scenarios/replenishment')
    const { wishlistReminder } = await import('@/lib/campaigns/scenarios/wishlist-reminder')
    for (const scenario of [viewedProduct, replenishment]) {
      const each: Record<string, unknown> = {}
      for (const [, product_id] of goods())
        Object.assign(each, await said(scenario.kind, campaign => scenario.send({ user_id: user, product_id } as any, { campaign, params: scenario.defaultParams } as any)))
      expect([scenario.kind, each]).toEqual([scenario.kind, OFFERED])
    }
    for (const [, pid] of goods()) await sql(`INSERT INTO wishlist_items (user_id, product_id) VALUES ($1, $2)`, [user, pid])
    const many = { maxItemsPerEmail: 9 }
    expect(await said('wishlist_reminder', campaign => wishlistReminder.send({ user_id: user } as any, { campaign, params: { ...wishlistReminder.defaultParams, ...many } } as any))).toEqual(OFFERED)
    expect(
      await said('viewed_category', campaign => viewedCategory.send({ user_id: user, category_id: category } as any, { campaign, params: { ...viewedCategory.defaultParams, ...many } } as any))
    ).toEqual(OFFERED)
  })

  it("the mails about a cart, at the price of the unit that lies in it", async () => {
    const { abandonedCart } = await import('@/lib/campaigns/scenarios/abandoned-cart')
    const { highValueCart } = await import('@/lib/campaigns/scenarios/high-value-cart')
    const { abandonedCheckout } = await import('@/lib/campaigns/scenarios/abandoned-checkout')
    const { signDraftToken } = await import('@/lib/orders/order-draft')
    await inCart('nails', 2, 236, 'box')
    await inCart('tea', 1, 75, 'unit', ids.loose, ids.half)
    await inCart('mug', 3, 120, 'unit', ids.red)
    const CART = { nails: ['2 box', '₹236'], tea: ['1', '₹75'], mug: ['3', '₹120'] }
    expect(await said('abandoned_cart', campaign => abandonedCart.send({ user_id: user, sequence: 1 } as any, { campaign, params: abandonedCart.defaultParams } as any))).toEqual(CART)
    expect(await said('high_value_cart', campaign => highValueCart.send({ user_id: user } as any, { campaign, params: highValueCart.defaultParams } as any))).toEqual(CART)

    const unpaid = (draft_token: string | null) => ({ id: ids.cup, user_id: user, order_number: '', total_amount: '907.00', source: 'intent', razorpay_order_id: null, draft_token })
    const checkout = (row: unknown) => said('abandoned_checkout', campaign => abandonedCheckout.send(row as any, { campaign, params: abandonedCheckout.defaultParams } as any))
    expect(await checkout(unpaid(null))).toEqual(CART)
    // "Buy now" of three boxes: the draft holds the price of one.
    const buyNowItem = { productId: ids.nails, variantId: null, subVariantId: null, qty: 3, buyMode: 'box', buyUnit: 'box', price: 236 }
    expect(await checkout(unpaid(await signDraftToken({ userId: user, mode: 'buyNow', addressId: ids.cup, buyNowItem } as any)))).toEqual({ nails: ['3 box', '₹236'] })
  })

  it('pieces from before of goods sold by the pack: as many packs as the cart shows, at the price of one', async () => {
    const { abandonedCart } = await import('@/lib/campaigns/scenarios/abandoned-cart')
    const { highValueCart } = await import('@/lib/campaigns/scenarios/high-value-cart')
    const { abandonedCheckout } = await import('@/lib/campaigns/scenarios/abandoned-checkout')
    const { cartPriceDrop } = await import('@/lib/campaigns/scenarios/cart-price-drop')
    const unpaid = { id: ids.cup, user_id: user, order_number: '', total_amount: '70.80', source: 'intent', razorpay_order_id: null, draft_token: null }
    const everyMail = async () => [
      await said('abandoned_cart', campaign => abandonedCart.send({ user_id: user, sequence: 1 } as any, { campaign, params: abandonedCart.defaultParams } as any)),
      await said('high_value_cart', campaign => highValueCart.send({ user_id: user } as any, { campaign, params: highValueCart.defaultParams } as any)),
      await said('abandoned_checkout', campaign => abandonedCheckout.send(unpaid as any, { campaign, params: abandonedCheckout.defaultParams } as any)),
    ]
    await inCart('cup', 3, 25)
    await inCart('nails', 3, 23.6)
    expect(await everyMail()).toEqual(Array(3).fill({ cup: ['3', '₹25'], nails: ['1 box', '₹236'] }))
    await sql('UPDATE cart_items SET quantity = 11 WHERE user_id = $1 AND product_id = $2', [user, ids.nails])
    expect(await everyMail()).toEqual(Array(3).fill({ cup: ['3', '₹25'], nails: ['2 box', '₹236'] }))

    await sql('UPDATE products SET base_price = 20 WHERE id = $1', [ids.nails])
    const params = cartPriceDrop.defaultParams
    expect(await said('cart_price_drop', campaign => cartPriceDrop.send({ user_id: user } as any, { campaign, params } as any))).toEqual({ nails: [null, '₹200 / box'] })
  })

  it('a cheaper cart: only when the unit in it costs less than when it was added', async () => {
    const { cartPriceDrop } = await import('@/lib/campaigns/scenarios/cart-price-drop')
    const params = { ...cartPriceDrop.defaultParams, maxRecipientsPerSweep: 100000 }
    const found = async () =>
      (await cartPriceDrop.findEligible({ campaign: { kind: 'cart_price_drop', delay_hours: 0 }, params } as any)).filter((r: any) => r.user_id === user).length
    await inCart('nails', 2, 236, 'box')
    await inCart('tea', 1, 75, 'unit', ids.loose, ids.half)
    await inCart('mug', 3, 120, 'unit', ids.red)
    expect(await found()).toBe(0)

    await sql(`UPDATE product_price_history SET recorded_at = NOW() - INTERVAL '10 days' WHERE product_id = ANY($1::uuid[])`, [Object.values(ids)])
    await sql('UPDATE products SET base_price = 20 WHERE id = $1', [ids.nails])
    await sql('UPDATE product_sub_variants SET price = 50 WHERE id = $1', [ids.half])
    expect(await found()).toBe(1)
    const mail = () => said('cart_price_drop', campaign => cartPriceDrop.send({ user_id: user } as any, { campaign, params } as any))
    expect(await mail()).toEqual({ nails: [null, '₹200 / box'], tea: [null, '₹50'] })
    // The lowest price of the last 30 days, for the same box.
    expect(tx.mails[0].html).toMatch(/data-prior-price[^>]*>[^<]*₹236</)
  })

  it('a saved product that got cheaper: by its options, as it is sold, and once', async () => {
    const { priceDrop } = await import('@/lib/campaigns/scenarios/price-drop')
    const params = { ...priceDrop.defaultParams, maxWatchesPerSweep: 100000 }
    await said('price_drop', async () => {})
    const [campaign] = await sql(`UPDATE campaigns SET body_template = '{productCard}' WHERE kind = 'price_drop' RETURNING *`)
    const name = (row: any) => row.product_name.replace(`-${tag}`, '')
    const found = async () => {
      await sql('DELETE FROM email_campaigns_sent WHERE user_id = $1', [user])
      return (await priceDrop.findEligible({ campaign, params } as any)).filter((r: any) => r.user_id === user)
    }
    ids.cap = await product('cap', 500)
    for (const pid of Object.values(ids).filter(pid => ![ids.red, ids.loose, ids.half].includes(pid))) await sql(`INSERT INTO wishlist_items (user_id, product_id) VALUES ($1, $2)`, [user, pid])
    expect(await found()).toEqual([])

    // A cheaper option that is new, and a product that has options since: nothing got cheaper.
    const green = await option('mug', 'green', 50)
    await sql('UPDATE products SET has_variants = true WHERE id = $1', [ids.cap])
    const small = await option('cap', 'small', 90)
    expect(await found()).toEqual([])
    await sql('UPDATE product_variants SET is_active = false WHERE id = $1', [green])

    await sql(`UPDATE product_price_history SET recorded_at = NOW() - INTERVAL '10 days' WHERE product_id = ANY($1::uuid[])`, [Object.values(ids)])
    // A row of 0 from before is no price it ever had.
    await sql(`INSERT INTO product_price_history (product_id, variant_id, price, recorded_at) VALUES ($1, $2, 0, NOW() - INTERVAL '5 days')`, [ids.cap, small])
    await sql('UPDATE product_variants SET price = 70 WHERE id = $1', [small])
    await sql('UPDATE product_variants SET price = 80 WHERE product_id = $1 AND price = 100', [ids.mug])
    await sql('UPDATE product_sub_variants SET price = 50 WHERE product_id = $1 AND price = 60', [ids.tea])
    await sql('UPDATE product_variants SET price = 20 WHERE product_id = $1', [ids.pin])
    await sql('UPDATE products SET base_price = 20 WHERE id = ANY($1::uuid[])', [[ids.nails, ids.cup]])
    const cheaper = await found()
    expect(Object.fromEntries(cheaper.map((r: any) => [name(r), [r.snapshot_price, r.current_price]]))).toEqual({
      mug: ['100.00', '80.00'], tea: ['60.00', '50.00'], pin: ['30.00', '20.00'], nails: ['236.00', '200.00'], cup: ['25.00', '20.00'], cap: ['90.00', '70.00'],
    })

    const cards: Record<string, unknown> = {}
    for (const row of cheaper) {
      await sql('DELETE FROM email_campaigns_sent WHERE user_id = $1', [user])
      tx.mails.length = 0
      expect(await priceDrop.send(row, { campaign, params } as any)).toMatchObject({ ok: true })
      const { html } = tx.mails[0]
      cards[name(row)] = [/line-through;font-size:14px;">([^<]+)</, /font-size:22px;">([^<]+)<\/strong>/, /data-prior-price[^>]*>[^<]*(₹[\d,]+)</].map(part => html.match(part)?.[1])
    }
    // (The green mug was on sale for ₹50 within the 30 days.)
    expect(cards).toEqual({
      mug: ['₹100', 'From ₹80', '₹50'], tea: ['₹60', 'From ₹50', '₹60'], pin: ['₹30', '₹20', '₹30'], nails: ['₹236', '₹200 / box', '₹236'], cup: ['₹25', '₹20', '₹25'], cap: ['₹90', '₹70', '₹90'],
    })
    // The mail is sent: only a further cut counts. (The clock stands still within the transaction, so the cuts move back.)
    await sql(`UPDATE product_price_history SET recorded_at = recorded_at - INTERVAL '1 day' WHERE product_id = ANY($1::uuid[])`, [Object.values(ids)])
    expect(await found()).toEqual([])
    await sql('UPDATE product_variants SET price = 60 WHERE product_id = $1 AND price = 80', [ids.mug])
    expect((await found()).map((r: any) => [name(r), r.current_price])).toEqual([['mug', '60.00']])
  })

  it('the posts it sends by itself about a price drop', async () => {
    const { runAutopost } = await import('@/lib/social/jobs')
    const template = await id(`INSERT INTO social_templates (name, caption) VALUES ($1, 'Now {price}, was {old_price}')`, [tag])
    await sql(`UPDATE social_autopost_rules SET enabled = false`)
    await sql(`INSERT INTO social_autopost_rules (trigger, platforms, template_id, min_drop_pct) VALUES ('price_drop', '{fb}', $1, 10)`, [template])
    for (const [, pid] of goods()) await sql(`INSERT INTO product_images (product_id, image_url, file_name) VALUES ($1, 'https://cdn.example/a.jpg', 'a.jpg')`, [pid])
    const run = async () => {
      await sql('DELETE FROM scheduled_social_posts WHERE product_id = ANY($1::uuid[])', [Object.values(ids)])
      const { posted } = await runAutopost(null)
      const posts = await sql(`SELECT title, caption FROM scheduled_social_posts WHERE product_id = ANY($1::uuid[])`, [Object.values(ids)])
      // The clock stands still within the transaction: what is recorded so far moves back, as before the next run.
      await sql(`UPDATE product_price_history SET recorded_at = recorded_at - INTERVAL '1 day' WHERE product_id = ANY($1::uuid[])`, [Object.values(ids)])
      expect(posted).toBe(posts.length)
      return Object.fromEntries(posts.map(p => [p.title.replace(`-${tag}`, ''), p.caption]))
    }
    expect(await run()).toEqual({}) // The first run only looks.
    // A cheaper option that is new is no price drop.
    await option('mug', 'small', 5)
    expect(await run()).toEqual({})

    await sql(`UPDATE product_variants SET price = price * 0.8 WHERE product_id = ANY($1::uuid[])`, [[ids.mug, ids.pin]])
    await sql(`UPDATE product_sub_variants SET price = price * 0.8 WHERE product_id = $1`, [ids.tea])
    await sql(`UPDATE products SET base_price = base_price * 0.8 WHERE id = ANY($1::uuid[])`, [[ids.nails, ids.cup]])
    expect(await run()).toEqual({
      mug: 'Now from Rs 4, was Rs 5',
      tea: 'Now from Rs 48, was Rs 60',
      pin: 'Now Rs 24, was Rs 30',
      nails: 'Now Rs 189 / box, was Rs 236',
      cup: 'Now Rs 20, was Rs 25',
    })
    expect(await run()).toEqual({})
  })

  it('a product sent into a chat, and what an assistant says of it', async () => {
    const { loadMatch } = await import('@/lib/support/inbox/catalog')
    const { askedText } = await import('@/lib/support/inbox/asked')
    const { getCustomerTool } = await import('@/lib/customer-agent/tools')
    const sent: Record<string, string> = {}
    const told: Record<string, unknown> = {}
    for (const [name, pid] of goods()) {
      sent[name] = await askedText((await loadMatch(pid))!, 'en')
      const p = (await getCustomerTool('get_product')!.handler({ id: pid }, { authenticatedUserId: user })) as any
      told[name] = [p.price, p.price_from, p.price_per]
    }
    expect(sent).toEqual({ mug: 'From ₹100', tea: 'From ₹60', pin: '₹30', nails: '₹236 / box', cup: '₹25' })
    expect(told).toEqual({
      mug: ['100.00', true, undefined],
      tea: ['60.00', true, undefined],
      pin: ['30.00', undefined, undefined],
      nails: ['236.00', undefined, 'box'],
      cup: ['25.00', undefined, undefined],
    })
    // One option of it, sold in a pack of its own.
    const [red] = await sql('SELECT id FROM product_variants WHERE product_id = $1 AND price = 120', [ids.mug])
    expect(await askedText((await loadMatch(ids.mug, red.id))!, 'en')).toBe('₹120')
    await sql(`INSERT INTO product_units (product_id, variant_id, unit, factor, dimension, is_base) VALUES ($1, $2, 'pair', 2, 'count', true)`, [ids.mug, red.id])
    expect(await askedText((await loadMatch(ids.mug, red.id))!, 'en')).toBe('₹240 / pair')
  })

  it("a merchant's own campaign, saved before or built today", async () => {
    const { compileScenarioSpec } = await import('@/lib/campaigns/scenario-builder')
    const { runCustomScenario } = await import('@/lib/campaigns/custom-runner')
    const kind = `own_${tag}`.toLowerCase()
    await sql(`INSERT INTO scenarios (kind, name) VALUES ($1, 'Own')`, [kind])
    const own = async (products: Record<string, unknown>, saved = (built: string) => built) => {
      const built = compileScenarioSpec({ groups: [], products: { pick: 'selected', ids: goods().map(([, pid]) => pid), limit: 9, ...products } })
      await sql(
        `INSERT INTO custom_scenarios (kind, name, ai_prompt, generated_sql, product_sql, enabled) VALUES ($1, 'Own', '', $2, $3, true)
         ON CONFLICT (kind) DO UPDATE SET product_sql = EXCLUDED.product_sql`,
        [kind, built.sql.replace('WHERE ', `WHERE u.id = '${user}' AND `), saved(built.productSql!)]
      )
      return said(kind, async campaign => expect(await runCustomScenario(kind, campaign)).toMatchObject({ sent: 1 }))
    }
    expect(await own({})).toEqual(OFFERED)
    // As the builder wrote it until now.
    const OLD = `SELECT p.id::text AS product_id, p.name AS name, p.slug AS slug, p.base_price::float AS price FROM products p WHERE p.id IN (${goods().map(([, pid]) => `'${pid}'`).join(', ')}) LIMIT 9`
    expect(await own({}, () => OLD)).toEqual(OFFERED)
    // The product's own price said 0 and 999. (It reads no sub-options: the tea is found by its option's price.)
    expect(Object.keys(await own({ minPrice: 26, maxPrice: 110 })).sort()).toEqual(['mug', 'pin', 'tea'])
    // MRP of its options, or its own.
    await sql('UPDATE product_variants SET mrp = 200 WHERE product_id = $1', [ids.mug])
    await sql('UPDATE products SET mrp = 50 WHERE id = ANY($1::uuid[])', [[ids.cup, ids.pin]])
    expect(Object.keys(await own({ pick: 'on_sale', categoryIds: [category] })).sort()).toEqual(['cup', 'mug', 'pin'])
  })

  it('the announcement the assistant sends', async () => {
    const { sendProductAnnouncement } = await import('@/lib/admin-agent/actions/messaging')
    tx.mails.length = 0
    const done = await sendProductAnnouncement({
      payload: { productIds: goods().map(([, pid]) => pid), audience: 'test_only', testEmail: email, subject: 'New', intro: 'Hello' },
    } as any)
    expect(done).toMatchObject({ error: null, result: { sent: 1, productCount: 5 } })
    const prices = [...tx.mails[0].html.matchAll(/font-weight:600;color:#0f172a;font-size:14px;">([^<]+)</g)].map(m => m[1])
    expect(prices.sort()).toEqual(['From ₹100.00', 'From ₹60.00', '₹236.00 / box', '₹25.00', '₹30.00'])
  })
})
