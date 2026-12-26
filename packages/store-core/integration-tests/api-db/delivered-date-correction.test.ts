// @vitest-environment node
//
// DB-backed (jeffi_test): an own-carrier order whose "Delivered" entry is corrected to another day, or deleted and written
// anew, takes that day as its delivery date, so the days to return run from it; nobody is mailed or notified again.
// Same in a store in India and in Germany.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb, FIXTURES, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

const sent = vi.hoisted(() => ({ mails: 0, notices: 0 }))
vi.mock('@/lib/email', async orig => ({
  ...(await orig<any>()),
  sendOrderStatusUpdate: async () => {
    sent.mails++
  },
}))
vi.mock('@/lib/shared/notify', async orig => ({
  ...(await orig<any>()),
  notifyOrderDelivered: async () => {
    sent.notices++
  },
}))
vi.mock('@/lib/google-ads/conversions/queue', () => ({ queueAdsConversion: async () => {} }))

describe.skipIf(!API_DB_ENABLED)('a corrected delivery day (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let tracking: typeof import('@/lib/shipping/manual-tracking')
  let eligible: typeof import('@/lib/catalog/return-policy').checkReturnEligibility
  let invalidateRegion: () => void
  const tag = uniqueSuffix()
  const orderIds: string[] = []
  const productIds: string[] = []
  const DAY = 86_400_000
  const ago = (days: number) => new Date(Date.now() - days * DAY - 60_000).toISOString()
  const GERMANY = { store_country: 'DE', store_currency: 'EUR', store_time_zone: 'Europe/Berlin' }

  const insert = async (sql: string, params: unknown[]) => (await db.queryOne<{ id: string }>(`${sql} RETURNING id`, params as any[]))!.id
  /** An order in processing sent with the store's own carrier three days ago; a product with seven days to return. */
  const shipped = async () => {
    const productId = await insert(`INSERT INTO products (sku, name, slug, base_price, return_window_days, inventory_quantity) VALUES ($1, $1, $1, 10, 7, 5)`, [`dd-${tag}-${productIds.length}`])
    productIds.push(productId)
    const orderId = await insert(
      `INSERT INTO orders (order_number, status, payment_status, source, subtotal, total_amount, user_id, customer_name, customer_email)
       VALUES ($1, 'processing', 'paid', 'online', 10, 10, $2, 'A. Kunde', 'kunde@example.com')`,
      [`DD-${tag}-${orderIds.length}`, FIXTURES.customerId]
    )
    orderIds.push(orderId)
    await db.query(`INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price) VALUES ($1, $2, 'Lamp', 1, 10, 10)`, [orderId, productId])
    expect(await tracking.setManualTracking(orderId, { carrier: 'Test Kurier', trackingNumber: `DD${tag}${orderIds.length}`, shippedAt: ago(3) })).toMatchObject({ ok: true })
    return orderId
  }
  const order = async (id: string) => (await db.queryOne<any>(`SELECT status, delivered_at FROM orders WHERE id = $1`, [id]))!
  const entry = async (id: string, status: string) =>
    (await db.queryOne<{ id: string }>(`SELECT id FROM order_tracking_updates WHERE order_id = $1 AND status = $2 ORDER BY happened_at DESC LIMIT 1`, [id, status]))!.id
  const canReturn = async (id: string) => (await eligible(id, 'refund', new Date((await order(id)).delivered_at))).ok

  const scenario = async () => {
    const id = await shipped()
    const deliveredAt = ago(1)
    const start = { ...sent }
    expect(await tracking.recordTrackingUpdate(id, { status: 'delivered', happenedAt: deliveredAt, source: 'merchant' })).toMatchObject({ ok: true, orderStatus: 'delivered' })
    expect(sent).toEqual({ mails: start.mails + 1, notices: start.notices + 1 })
    expect(new Date((await order(id)).delivered_at).toISOString()).toBe(deliveredAt)
    expect(await canReturn(id)).toBe(true)
    const told = { ...sent }

    // Picked up and delivered three weeks ago, as corrected with "Edit update".
    expect(await tracking.editTrackingUpdate(id, await entry(id, 'picked_up'), { happenedAt: ago(21) })).toEqual({ ok: true })
    const corrected = ago(20)
    expect(await tracking.editTrackingUpdate(id, await entry(id, 'delivered'), { happenedAt: corrected })).toEqual({ ok: true })
    expect(await order(id)).toMatchObject({ status: 'delivered', delivered_at: new Date(corrected) })
    expect(await canReturn(id)).toBe(false)

    // Deleted, the order keeps its day; written anew, it takes the new one.
    expect(await tracking.deleteTrackingUpdate(id, await entry(id, 'delivered'))).toEqual({ ok: true })
    expect((await order(id)).delivered_at).toEqual(new Date(corrected))
    const anew = ago(2)
    expect(await tracking.recordTrackingUpdate(id, { status: 'delivered', happenedAt: anew, source: 'merchant' })).toMatchObject({ ok: true })
    expect(await order(id)).toMatchObject({ status: 'delivered', delivered_at: new Date(anew) })
    expect(await canReturn(id)).toBe(true)
    expect(sent).toEqual(told)
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    tracking = await import('@/lib/shipping/manual-tracking')
    eligible = (await import('@/lib/catalog/return-policy')).checkReturnEligibility
    invalidateRegion = (await import('@/lib/region/store-region-server')).invalidateStoreRegionCache
  })
  afterAll(async () => {
    await db.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [orderIds]).catch(() => {})
    await db.query(`DELETE FROM products WHERE id = ANY($1::uuid[])`, [productIds]).catch(() => {})
    await endPool()
  })

  it('in a store in India', async () => {
    await scenario()
  })

  it('in a store in Germany', async () => {
    const keys = Object.keys(GERMANY)
    const before = (await db.query(`SELECT key, value FROM site_settings WHERE key = ANY($1::text[])`, [keys])).rows
    for (const [key, value] of Object.entries(GERMANY)) {
      await db.query(`INSERT INTO site_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [key, value])
    }
    invalidateRegion()
    try {
      await scenario()
    } finally {
      await db.query(`DELETE FROM site_settings WHERE key = ANY($1::text[])`, [keys])
      for (const r of before) await db.query(`INSERT INTO site_settings (key, value) VALUES ($1, $2)`, [r.key, r.value])
      invalidateRegion()
    }
  })
})
