// @vitest-environment node
//
// DB-backed (jeffi_test): eBay's own rows. An account deletion removes the buyer's name, street, phone and mail
// and a later poll can't bring them back; the order and its town stay. Only what changed is sent again.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { cleanupRows, endPool } from '../db/helpers'

describe.skipIf(!API_DB_ENABLED)('eBay rows (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let store: typeof import('@/lib/marketplace/ebay/store')
  const tag = uniqueSuffix()
  const orders: string[] = []
  const products: string[] = []
  const ship = { fullName: 'Pat Buyer', line1: '1 Market St', line2: null, city: 'San Jose', state: 'CA', postalCode: '95125', country: 'US', phone: '+1 555 0100', email: 'pat@example.com', referenceId: null }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    store = await import('@/lib/marketplace/ebay/store')
  })
  afterAll(async () => {
    await db.query(`DELETE FROM ebay_offers WHERE our_sku LIKE $1`, [`EB${tag}%`])
    await db.query(`DELETE FROM ebay_category_choices WHERE ebay_category_id = $1`, [`c${tag}`])
    await cleanupRows(db, [{ table: 'orders', ids: orders }, { table: 'products', ids: products }])
    await endPool()
  })

  const order = async () => {
    const row = await db.queryOne<{ id: string }>(
      `INSERT INTO orders (order_number, subtotal, total_amount, source) VALUES ($1, 10, 10, 'ebay') RETURNING id`,
      [`EBY-${tag}-${orders.length + 1}`],
    )
    orders.push(row!.id)
    return row!.id
  }

  it('forgets a deleted buyer and keeps the town for tax', async () => {
    const ref = `r${tag}`.slice(0, 32)
    const a = await order()
    const b = await order()
    await store.saveContact(a, ship, ref, [{ name: 'IOSS', value: 'IM2760000742' }])
    await store.saveContact(b, ship, ref, [])
    expect((await store.contactFor(a))!.shipTo.fullName).toBe('Pat Buyer')

    expect(await store.forgetBuyer(ref)).toBe(2)
    const gone = (await store.contactFor(a))!
    expect(gone.forgotten).toBe(true)
    expect(gone.shipTo).toMatchObject({ fullName: null, line1: null, phone: null, email: null, city: 'San Jose', postalCode: '95125', country: 'US' })
    expect(gone.customs).toEqual([{ name: 'IOSS', value: 'IM2760000742' }])
    expect(await db.queryOne(`SELECT 1 FROM orders WHERE id = $1`, [a])).toBeTruthy()

    await store.saveContact(a, ship, ref, [])
    expect((await store.contactFor(a))!.shipTo.fullName).toBeNull()
  })

  it('gives the slip the full address and customs numbers, and the town once the buyer is forgotten', async () => {
    const { orderAddressSql } = await import('@jeffi/gst')
    const id = await order()
    await db.query(`UPDATE orders SET shipping_address_snapshot = '{"city":"Berlin","postal_code":"10115","country_code":"DE"}'::jsonb WHERE id = $1`, [id])
    const ref = `s${tag}`
    await store.saveContact(id, { ...ship, city: 'Berlin', postalCode: '10115', country: 'DE', referenceId: 'EBAY-GSP-5309' }, ref, [{ name: 'IOSS', value: 'IM2760000742' }])
    const slip = async () =>
      store.withEbayAddress((await db.queryOne(`SELECT ${orderAddressSql('o')} AS shipping_address, ${store.ebayAddressSql('o')} AS ebay_address, ${store.ebayParcelSql('o')} FROM orders o WHERE o.id = $1`, [id]))!)
    expect(await slip()).toMatchObject({ shipping_address: { full_name: 'Pat Buyer', address_line1: '1 Market St', country_code: 'DE' }, customs_refs: [{ name: 'IOSS', value: 'IM2760000742' }], ship_to_reference: 'EBAY-GSP-5309' })
    await store.forgetBuyer(ref)
    expect((await slip()).shipping_address).toEqual({ city: 'Berlin', postal_code: '10115', country_code: 'DE' })
  })

  it('keeps the dollars beside the store currency', async () => {
    const id = await order()
    const ebay = { foreign: { currency: 'USD', subtotal: 49.8, shipping: 12, total: 67.21, ebayTax: 5.41 }, storeCurrency: 'INR', rate: 85.25, shipTo: ship, buyerRef: `q${tag}`, customs: [] }
    await store.recordOrderExtras(id, { ebay } as any)
    expect(await db.queryOne(`SELECT foreign_currency, foreign_total::float8 AS t, exchange_rate::float8 AS r FROM orders WHERE id = $1`, [id])).toEqual({ foreign_currency: 'USD', t: 67.21, r: 85.25 })
    await store.recordOrderExtras(id, { ebay: { ...ebay, storeCurrency: 'USD' } } as any)
    expect(await db.queryOne(`SELECT foreign_currency, foreign_total FROM orders WHERE id = $1`, [id])).toEqual({ foreign_currency: null, foreign_total: null })
  })

  it('keeps one eBay SKU per site and sends only what changed', async () => {
    const productId = (await db.queryOne<{ id: string }>(`INSERT INTO products (sku, name, slug, base_price) VALUES ($1::text, 'Cap', lower($1::text), 100) RETURNING id`, [`EB${tag}A`]))!.id
    products.push(productId)
    await store.saveOfferRows([
      { productId, ourSku: `EB${tag}A`, site: 'EBAY_US', ebaySku: `EB${tag}AUS`, offerId: `o${tag}1`, status: 'listed' },
      { productId, ourSku: `EB${tag}A`, site: 'EBAY_DE', ebaySku: `EB${tag}ADE`, offerId: `o${tag}2`, status: 'listed' },
    ])
    const us = (await store.skuRows('EBAY_US')).filter(r => r.ourSku === `EB${tag}A`)
    expect(us).toEqual([{ ourSku: `EB${tag}A`, site: 'EBAY_US', ebaySku: `EB${tag}AUS`, offerId: `o${tag}1` }])
    expect((await store.takenSkus()).has(`EB${tag}ADE`)).toBe(true)

    // A second save without an offer id keeps the one eBay gave.
    await store.saveOfferRows([{ productId, ourSku: `EB${tag}A`, site: 'EBAY_US', ebaySku: `EB${tag}AUS`, status: 'listed' }])
    expect((await store.skuRows('EBAY_US')).find(r => r.ourSku === `EB${tag}A`)!.offerId).toBe(`o${tag}1`)

    await store.recordSent([{ ebaySku: `EB${tag}AUS`, offerId: `o${tag}1`, quantity: 4, price: { value: 24.99, currency: 'USD' } }])
    expect((await store.lastSent('EBAY_US')).get(`o${tag}1`)).toEqual({ quantity: 4, price: 24.99 })

    expect(await store.setTypedPrice(`EB${tag}A`, 'EBAY_DE', 21.95)).toBe(true)
    expect((await store.typedPrices('EBAY_DE')).get(`EB${tag}A`)).toBe(21.95)
    await store.setTypedPrice(`EB${tag}A`, 'EBAY_DE', null)
    expect((await store.typedPrices('EBAY_DE')).has(`EB${tag}A`)).toBe(false)
  })

  it('remembers the eBay category per store category and site', async () => {
    const choice = { ebayCategoryId: `c${tag}`, ebayCategoryName: 'Headphones', aspects: [{ name: 'Brand', required: true }], condition: 'NEW' }
    await store.saveCategoryChoice(null, 'EBAY_GB', choice)
    await store.saveCategoryChoice(null, 'EBAY_GB', { ...choice, condition: 'USED_EXCELLENT' })
    expect(await store.categoryChoice(null, 'EBAY_GB')).toEqual({ ...choice, condition: 'USED_EXCELLENT' })
    await db.query(`DELETE FROM ebay_category_choices WHERE category_id IS NULL AND site = 'EBAY_GB'`)
  })
})
