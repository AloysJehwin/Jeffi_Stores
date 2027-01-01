// @vitest-environment node
//
// DB-backed (jeffi_test): what the store takes off Amazon. Its stock there goes to 0 once, with or without the automatic
// stock push; nothing reprices it; what Amazon stores itself is counted, not touched.
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

const amazon = vi.hoisted(() => ({ patch: vi.fn(), del: vi.fn() }))
vi.mock('@/lib/amazon/client', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/amazon/client')>()),
  AMAZON_PUSH_DISABLED: false,
  patchListingsItem: amazon.patch,
  deleteListingsItem: amazon.del,
}))

describe.skipIf(!API_DB_ENABLED)('products taken off Amazon (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let pushAmazonStock: typeof import('@/lib/amazon/stock').pushAmazonStock
  let stockDue: typeof import('@/lib/amazon/stock').stockDue
  let deleteTakenOff: typeof import('@/lib/amazon/taken-off').deleteTakenOff
  let unlistedOnAmazon: typeof import('@/lib/amazon/taken-off').unlistedOnAmazon
  let repricerProposals: typeof import('@/lib/amazon/console').repricerProposals
  let setListed: typeof import('@/lib/channels/product-choice').setListed
  const tag = uniqueSuffix()
  const actor = { adminId: null, email: 'taken-off@jeffi.test' }
  const sku = (s: string) => `AMZ-${s}-${tag}`
  let plain = ''
  let family = ''
  const option: Record<string, string> = {}
  const quantities = () => amazon.patch.mock.calls.map(c => [c[0], c[2][0].value[0].quantity]).sort()

  async function setting(key: string, value: string) {
    await db.query(`INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [key, value])
  }

  async function listed(s: string, channel: string | null = 'DEFAULT') {
    await db.query(
      `INSERT INTO amazon_listing_status (sku, title, status, price, summaries) VALUES ($1, $1, 'approved', '100', $2::jsonb)`,
      [s, JSON.stringify([{ status: ['BUYABLE', 'DISCOVERABLE'], productType: 'TOOLS', fulfillmentChannel: channel }])]
    )
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    ;({ pushAmazonStock, stockDue } = await import('@/lib/amazon/stock'))
    ;({ deleteTakenOff, unlistedOnAmazon } = await import('@/lib/amazon/taken-off'))
    ;({ repricerProposals } = await import('@/lib/amazon/console'))
    ;({ setListed } = await import('@/lib/channels/product-choice'))
    const add = async (name: string, over: { variants?: boolean; sync?: boolean } = {}) =>
      (
        await db.queryMany<{ id: string }>(
          `INSERT INTO products (name, slug, sku, base_price, inventory_quantity, inventory_sync, is_active, is_draft, has_variants) VALUES ($1, lower($2), $2, 100, 7, $3, true, false, $4) RETURNING id`,
          [name, sku(name), over.sync ?? true, over.variants ?? false]
        )
      )[0].id
    plain = await add('PLAIN')
    family = await add('FAMILY', { variants: true, sync: false })
    for (const v of ['S', 'M', 'FBA']) {
      option[v] = (
        await db.queryMany<{ id: string }>(
          `INSERT INTO product_variants (product_id, sku, variant_name, price, inventory_quantity, is_active) VALUES ($1, $2, $3, 100, 5, true) RETURNING id`,
          [family, sku(v), v]
        )
      )[0].id
    }
    await listed(sku('PLAIN'))
    await listed(sku('S'))
    await listed(sku('M'))
    await listed(sku('FBA'), 'AMAZON')
    await listed(sku('FAMILY'), null)
  })

  beforeEach(() => {
    amazon.patch.mockReset().mockResolvedValue({ status: 'ACCEPTED' })
    amazon.del.mockReset().mockResolvedValue(undefined)
  })

  afterAll(async () => {
    await db.query(`DELETE FROM products WHERE id = ANY($1::uuid[])`, [[plain, family]])
    await db.query(`DELETE FROM amazon_listing_status WHERE sku LIKE $1`, [`%${tag}`])
    await db.query(`DELETE FROM amazon_inventory_state WHERE sku LIKE $1`, [`%${tag}`])
    await db.query(`DELETE FROM amazon_offers WHERE sku LIKE $1`, [`%${tag}`])
    await db.query(`DELETE FROM amazon_repricer_rules WHERE sku LIKE $1`, [`%${tag}`])
    await db.query(`DELETE FROM site_settings WHERE key IN ('amazon_stock_push', 'amazon_new_products')`)
    await endPool()
  })

  it('nothing is due while the stock push is off and nobody took anything off', async () => {
    await setting('amazon_stock_push', 'false')
    expect(await unlistedOnAmazon()).toEqual([])
    expect(await stockDue()).toBe(false)
    await pushAmazonStock()
    expect(amazon.patch).not.toHaveBeenCalled()
  })

  it('goes to 0 once, although the stock push is off and the product counts no stock', async () => {
    await setListed('amazon', { units: [{ productId: family, variantId: option.S }] }, false, actor)
    expect((await unlistedOnAmazon()).map(r => r.sku)).toEqual([sku('S')])
    expect(await stockDue()).toBe(true)
    await pushAmazonStock()
    expect(quantities()).toEqual([[sku('S'), 0]])
    expect(await stockDue()).toBe(false)
    await pushAmazonStock()
    expect(amazon.patch).toHaveBeenCalledTimes(1)
  })

  it('tries again when Amazon refused it', async () => {
    await setListed('amazon', { units: [{ productId: family, variantId: option.M }] }, false, actor)
    amazon.patch.mockResolvedValueOnce({ status: 'INVALID', issues: [{ severity: 'ERROR', message: 'no' }] })
    await pushAmazonStock()
    expect(await stockDue()).toBe(true)
    await pushAmazonStock()
    expect(quantities()).toEqual([[sku('M'), 0], [sku('M'), 0]])
    expect(await stockDue()).toBe(false)
  })

  it('leaves what Amazon stores and ships alone, and counts it', async () => {
    await setListed('amazon', { productIds: [family] }, false, actor)
    const off = await unlistedOnAmazon([family])
    expect(off.filter(r => r.fba).map(r => r.sku)).toEqual([sku('FBA')])
    expect(off.map(r => r.sku)).toContain(sku('FAMILY'))
    await pushAmazonStock()
    expect(amazon.patch).not.toHaveBeenCalled()
  })

  it('the family stays while one of its options is listed', async () => {
    await setListed('amazon', { units: [{ productId: family, variantId: option.M }] }, true, actor)
    expect((await unlistedOnAmazon([family])).map(r => r.sku).sort()).toEqual([sku('FBA'), sku('S')].sort())
  })

  it('with the stock push on, our own count comes back when the product is chosen again', async () => {
    await setting('amazon_stock_push', 'true')
    await setListed('amazon', { productIds: [plain] }, false, actor)
    await pushAmazonStock()
    // The option still listed shows our count too, although its product keeps no stock by orders.
    expect(quantities()).toEqual([[sku('M'), 5], [sku('PLAIN'), 0]])
    amazon.patch.mockClear()
    await setListed('amazon', { productIds: [plain] }, true, actor)
    await pushAmazonStock()
    expect(quantities()).toEqual([[sku('PLAIN'), 7]])
  })

  it('a listing Amazon had before anybody chose the product keeps its stock', async () => {
    await setting('amazon_new_products', 'wait')
    const id = (await db.queryMany<{ id: string }>(`INSERT INTO products (name, slug, sku, base_price, inventory_quantity, inventory_sync) VALUES ('NEW', lower($1), $1, 100, 4, true) RETURNING id`, [sku('NEW')]))[0].id
    await listed(sku('NEW'))
    expect(await unlistedOnAmazon([id])).toMatchObject([{ sku: sku('NEW'), takenOff: false }])
    await pushAmazonStock()
    expect(quantities()).toEqual([])
    await setListed('amazon', { productIds: [id] }, true, actor)
    await pushAmazonStock()
    expect(quantities()).toEqual([[sku('NEW'), 4]])
    await db.query('DELETE FROM products WHERE id = $1', [id])
    await setting('amazon_new_products', 'list')
  })

  it('is not repriced', async () => {
    await db.query(`INSERT INTO amazon_offers (sku, asin, our_price, buybox_price, buybox_is_ours) VALUES ($1, 'B0', 100, 90, false)`, [sku('PLAIN')])
    await db.query(`INSERT INTO amazon_repricer_rules (sku, strategy, beat_by, min_margin_pct, auto_apply, enabled) VALUES ($1, 'match_buybox', 0, 0, false, true)`, [sku('PLAIN')])
    const mine = async () => (await repricerProposals()).filter(p => p.sku === sku('PLAIN')).length
    expect(await mine()).toBe(1)
    await setListed('amazon', { productIds: [plain] }, false, actor)
    expect(await mine()).toBe(0)
  })

  it('is deleted at Amazon on request, options first, never what Amazon stores', async () => {
    await setListed('amazon', { productIds: [family] }, false, actor)
    amazon.del.mockImplementation(async (s: string) => {
      if (s === sku('M')) throw new Error('refused')
    })
    expect(await deleteTakenOff([family])).toEqual({ deleted: 2, fba: 1, errors: [{ sku: sku('M'), error: 'refused' }] })
    expect(amazon.del.mock.calls.at(-1)![0]).toBe(sku('FAMILY'))
    expect((await unlistedOnAmazon([family])).map(r => r.sku).sort()).toEqual([sku('FBA'), sku('M')].sort())
    expect(await deleteTakenOff([])).toEqual({ deleted: 0, fba: 0, errors: [] })
  })
})
